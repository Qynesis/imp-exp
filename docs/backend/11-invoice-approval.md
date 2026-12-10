# 11 · Dealer bills: approval, office and customer copies, edit and delete

What the backend must do so a bill made by a manager or the warehouse waits for an admin, carries
the company's own costs on an office copy only, and is changed or deleted safely. The app side is
built (see "In the app" at the end); every route is built in exin-be (2026-11-30, migration `invoice_approval`).

## 1. The business rule (from the owner)

> ইনভয়েস এর দুটি পার্ট: অফিস কপি এবং কাস্টমার কপি। কাস্টমার কপিতে লিমিটেড বিষয়, অফিস কপিতে ফুল
> ডিটেইলস – যেমন পন্যের পরিবহন ভাড়া বা COD ক্যাশ রিসিভ করার খরচ, যা কোম্পানী বহন করে। শুধু অফিস কপিতে
> থাকা বিষয় গুলো মেইন একাউন্টে প্রভাব রাখবে। ইনভয়েস এডমিন এপ্রুভ করার পর ওয়ারহাউসে চলে যাবে এবং
> ম্যানেজার ফুল অথবা পার্শিয়াল ডেলিভারি দিবেন যা স্টকে হিট করবে। স্টক সরাসরি ইনভয়েস নয় বরং ওয়ারহাউস থেকে।

In short:

1. **Who makes a bill**: anyone whose role has **Sell → edit** (managers, warehouse staff… – the admin
   decides per role). Making a bill does not touch money or stock.
2. **Approval**: a bill made by someone who is not an admin waits (**pending**). The Superadmin or an
   admin **approves** it (it becomes **final**: numbered, owed by the dealer) or **declines** it with a
   reason (**declined**: the maker can change it and send it again, or delete it). An admin's own bill
   can be made final at once.
3. **Warehouse**: a final bill waits in Delivery. The warehouse delivers all or part; **stock moves only
   on delivery** (`POST /deliveries` – unchanged). Undo, close-the-rest and returns are unchanged.
4. **Two copies**: the **customer copy** shows the goods, prices, discount, tax, total, paid and due.
   The **office copy** shows the same plus the company's own costs of the sale (transport fare, COD
   collection charge, loading, packing, other), an office note, who made / approved it, and what is
   left after those costs.
5. **Accounts**: only what is on the office copy beyond the customer copy – the company's costs – is
   booked as company expense, when the bill becomes final. The customer's due never includes them.

## 2. Data

```prisma
enum InvoiceStatus { draft pending declined final }          // + pending, declined

model Invoice {
  // … existing fields …
  officeNote        String   @default("")
  submittedById     String?  @db.Uuid      // User who sent it for approval
  submittedAt       DateTime?
  decidedById       String?  @db.Uuid      // User who approved / declined
  decidedAt         DateTime?
  decisionNote      String   @default("")  // decline reason, or approval note
  officeCosts       InvoiceOfficeCost[]
}

model InvoiceOfficeCost {
  id        String  @id @default(uuid()) @db.Uuid
  invoiceId String  @db.Uuid
  kind      OfficeCostKind                  // transport | cod | loading | packing | other
  label     String  @default("")           // max 200
  amount    Decimal @db.Decimal(14, 2)      // > 0
  method    String                          // Cash, Bank, bKash, Nagad, Rocket, Courier deduction … (max 40)
  expenseId String? @db.Uuid                // the Expense posted when the bill became final
  sort      Int     @default(0)
}

model Expense { /* … */ invoiceId String? @db.Uuid }  // set on expenses posted from a bill's office costs
```

Books projection (`GET /books`, the app's `Db`): `Invoice.status` may be `pending` / `declined`;
`Invoice.officeCosts?: { kind, label?, amount, method }[]`, `Invoice.officeNote?`,
`Invoice.approval?: { submittedBy?, submittedByName?, submittedOn?, decidedBy?, decidedByName?, decidedOn?, note? }`
(`submittedOn` / `decidedOn` are business days `YYYY-MM-DD`), and `Expense.invoiceId?`.

**Masking**: office costs and the office note are company figures. Send them only to people who may
see costs (`see.cost`) or who may approve (admins); leave them out otherwise (the app shows "—").

## 3. Routes

| Method & path | Status | Who | Body → answer |
|---|---|---|---|
| POST `/invoices` | change | sell: edit | `InvoiceBody` + `officeCosts?`, `officeNote?`, `submit?`. `final: true` from someone who may not approve → **403** "Only an admin can make a bill final. Send it for approval." `submit: true` → status `pending`, `submittedBy` = the caller |
| PUT `/invoices/:id` | change | sell: edit | the same body; allowed while `draft`, `pending` or `declined` (409 on `final`). Saving a `pending` bill without `submit` puts it back to `draft`; with `submit` it stays/becomes `pending` (a declined bill sent again) |
| POST `/invoices/:id/approve` | built | **admin** (Superadmin or Admin) | `{ date, note? }` → the final bill. Only from `pending` (409 otherwise) |
| POST `/invoices/:id/decline` | built | **admin** | `{ reason (3–500) }` → the bill, status `declined`. Only from `pending` |
| DELETE `/invoices/:id` | change | sell: edit (draft, pending, declined – the maker or an admin); final: `records.delete` + `?reason=` (see 09 "corrections") | → `{ ok }` |

### `InvoiceBody` additions

| Field | Type | Required | Notes |
|---|---|---|---|
| `submit` | boolean | | send for approval (status `pending`) |
| `officeNote` | string | | max 1000 |
| `officeCosts` | object[] | | max 20 |
| `officeCosts[].kind` | `transport` \| `cod` \| `loading` \| `packing` \| `other` | yes | |
| `officeCosts[].label` | string | | max 200 |
| `officeCosts[].amount` | number | yes | > 0, 2 decimals |
| `officeCosts[].method` | string | yes | 1–40 |

### Making a bill final (approve, or an admin's `final: true`) – one transaction

1. Check again what the app checked: the dealer exists; every line's product exists, qty > 0, price > 0;
   **free stock** (stock − already billed but not delivered) covers each line; a COD-only dealer has no
   credit due; the credit limit (warn only, as today). A failure → 400 with the message, nothing saved.
2. Number it (`invoicePrefix + seq`), set `stockOnDelivery = true`, freeze line `name`, `unit`, `cost`.
3. For each office cost: an `Expense { date: bill date, head, details: "Bill <no>[ · label]", amount,
   method, invoiceId }`; store its id in `expenseId`. Heads: transport → *Delivery transport*, cod →
   *COD collection charge*, loading → *Loading and unloading*, packing → *Packing*, other → *Other sales cost*.
   So they reach the cashbook (by `method`, as every expense) and profit and loss.
4. The estimate it came from → `invoiced`. `deliverNow` (counter sale) → a delivery as today.
5. `decidedBy/At/Note` on approve; audit `invoice.approved` (or `invoice.finalized` for an admin's own).
6. Notify: the maker gets "Bill SB-1042 approved"; the warehouse (deliveries: edit) sees it in Delivery.

Decline: audit `invoice.declined` with the reason; the maker gets "Bill … declined: <reason>".
Submit: audit `invoice.submitted`; every admin gets an alert "Bill waiting for approval: <dealer>, Tk …"
(`notifications`, kind `sales`, for admins only), cleared when decided.

### Changing or deleting

- `draft` / `pending` / `declined`: changed with PUT, deleted with DELETE (no reason). The maker or an admin.
- `final`: not changed with PUT. Removing it is the corrections rule (09): `records.delete` + reason,
  only while nothing hangs on it (delivery, return, payment, parcel, trip). The posted office-cost
  expenses are removed with it, in the same transaction.
- An office cost of a final bill is corrected as an expense (`PATCH/DELETE /expenses/:id`, corrections).

### Reads

- `GET /invoices?status=pending` – the approval queue (admins); `status=declined&mine=true` – the
  maker's sent-back bills. Add `pending`, `declined` to the `status` filter and a `mine` flag.
- Sales, dues, cash, tax, stock reservations, insights: **final only** (unchanged – pending and
  declined bills count nowhere).

## 4. Errors (messages are shown to people as they are)

| When | Status | Message |
|---|---|---|
| non-admin sends `final: true` | 403 | Only an admin can make a bill final. Send it for approval. |
| approve / decline a bill that is not pending | 409 | Only a bill waiting for approval can be approved. |
| decline without a reason | 400 | Write why the bill is declined (at least 3 characters). |
| PUT on a final bill | 409 | This bill is already approved. Correct it under Correct records, or record a return. |
| not enough free stock at approval | 400 | Only 30 pcs of Soap is free to sell (50 in the warehouse, 20 waiting for delivery). |
| an office cost without amount or method | 400 | Each company cost needs an amount above zero. |

## 5. In the app (built)

- **Sell**: "Company costs – office copy only" (kind, what, amount, paid by) and an office note.
  An admin sees **Approve and print**; everyone else **Send for approval**. Drafts as before.
- **Waiting for approval** list on Sell (admins): Approve / Decline with a reason.
- A bill not yet final opens with **Edit** (back into the form, `#/sell/edit/<id>`) and **Delete**.
  A declined bill shows the reason; sending it again sets it back to pending.
- **Print**: Customer copy, Office copy, or both (two pages).
- Actions → routes: `saveInvoice` (POST/PUT `/invoices`), `approveInvoice` (POST `/invoices/:id/approve`),
  `declineInvoice` (POST `/invoices/:id/decline`), `removeInvoice` (DELETE `/invoices/:id`).
  `npm run test:commands` lists the planned routes as "waiting for exin-be" until they exist.
- Shared logic (`shared/domain`, copied to exin-be with `npm run sync:shared`): `InvoiceStatus`,
  `OfficeCost`, `InvoiceApproval`, `Expense.invoiceId`, actions `saveInvoice` (`submit`),
  `approveInvoice`, `declineInvoice`, `removeInvoice`, and `finalizeInvoice` (posts the office costs).
