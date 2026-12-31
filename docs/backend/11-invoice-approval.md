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
3. **Warehouse**: a final bill waits for an Admin or Superadmin to choose the processing warehouse.
   The warehouse dispatches the approved bill or approved children. **Stock moves only on delivery**. Undo, close-the-rest and returns are unchanged.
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
| PUT `/invoices/:id` | change | records.edit | the same body; allowed while `draft`, `pending` or `declined` (409 on `final`). Saving a `pending` bill without `submit` puts it back to `draft`; with `submit` it stays/becomes `pending` (a declined bill sent again) |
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
6. Notify: the maker gets "Bill SB-1042 approved"; the warehouse sees it after an admin sends it to a site.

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

## Warehouse sub-invoices

After warehouse assignment a final dealer invoice can have multiple numbered sub-invoices before the first dispatch.
The generated API reference lists the handoff and review routes. Verify the deployed books projection for each role.

| Route | Status | Contract |
|---|---|---|
| POST `/invoices/:id/sub-invoices` | listed in API reference | Accept date and lines of productId and qty. Allocate a permanent child number and submit it as pending for individual review. |
| POST `/invoices/:id/sub-invoices/:number/review` | listed in API reference | Accept decision approved or declined. Decline requires a trimmed reason of 3–500 characters. |
| DELETE `/invoices/:id/sub-invoices/:number` | listed in API reference | Cancel an undispatched child and release its allocation. |
| POST `/deliveries` | listed in API reference | Accept optional subInvoiceId (child number) and dispatch its exact lines once. |

Use the parent UUID in route paths and the invoice number in books. Return
`subInvoices: [{ id, invoiceId, date, status, decidedByName?, decidedOn?, decisionNote?, lines: [{ productId, qty }] }]` in GET /books,
including dispatched children. Return subInvoiceId on linked deliveries. Display
parent number/child number. Legacy deliveries fall back to parent number/delivery number.
Filter reads by company and parent access. Allow planning and cancellation with sales
or delivery edit rights and require delivery edit rights for dispatch. Bump books version
and audit each write. Honor idempotency keys on retries.

Lock the parent in each transaction. Require a final warehouse invoice, distinct products
and positive quantities within ordered less delivered, closed and pending units per product.
Planning moves no stock and adds no reservation beyond the parent's existing hold.
Reject ordinary delivery and close-remainder while any child is pending. Check all
dispatch paths including courier and trips. Reject invoice line changes that invalidate allocations.
Dispatch requires an approved child, verifies stock and links one delivery atomically.
Undo restores the approved child to the dispatch queue without changing its number.

### Individual review

Plan all sub-invoices before the first dispatch. The API refuses further planning after an active delivery. Send for approval creates one child under the selected final parent and puts it in
the Sell approval queue. Superadmins and admins explicitly granted `subInvoices.approve`
can decide each pending child independently. Review never approves siblings or changes
the parent sale. Authorize against current server grants on every request. Return 403
for missing authority and 409 for stale decisions. Lock the parent and child together.
Derive the actor and timestamp from the signed-in session and server clock. Keep
submission, review, reason, cancellation and dispatch events in the audit log.
Unreviewed and declined children cannot dispatch. An undispatched child holds its
units until cancelled, even after decline. Replace an incorrect child by cancelling
and submitting a new one. A linked active delivery determines dispatched status.
Returns remain separate credits. Never reuse cancelled numbers.

Example: create SI-1 for 4 soaps and SI-2 for 6 soaps and 5 towels against an order
of 10 soaps and 5 towels. Approve each separately and dispatch SI-2 first. Only 4 soaps remain for SI-1.
Printing uses gross parent rates before discounts and tax. Mixed rates for the same
product omit the shipment total. Office costs stay private. The parent owns all
payments, taxes, discounts and receivables.

### Payments after dispatch

Both the parent and every dispatched sub-invoice offer Record payment while the
parent has an outstanding balance. Pending children have no payment action.
Use the existing POST /collections with the parent invoice UUID and its dealer.
The child is an entry point to the same debt. A payment from either screen reduces
that debt once. No child receivable is created. Allow partial payments after the
last delivery. Keep the invoice in sales history and show Paid at zero. Reopen
payment if a collection is reversed. Print applied credits separately from cash.

For invoice-specific payments verify sell or cashbook edit rights, dealer ownership,
positive currency amount and the latest outstanding amount in the transaction.
Reject an excess or duplicate payment instead of applying it to another invoice.

## Warehouse handoff after parent approval

| Route | Status | Contract |
|---|---|---|
| POST `/invoices/:id/send-to-warehouse` | listed in API reference | Admin or Superadmin. Body includes siteId and date. Return the warehouse assignment. |

1. Finalizing a warehouse sale books the dealer balance and reserves stock once.
   Emit an explicit null warehouseId until assignment. Show the invoice in Sales →
   Awaiting warehouse. Keep it out of dispatch queues and loading lists.
2. On handoff lock the parent, check status, goods remaining and active company site.
   Reject a competing assignment. Store warehouseId, warehouseSentOn and the
   authenticated sender. Record the audit event, bump books version and honor
   Idempotency-Key. Do not post stock, income or another receivable.
3. Warehouse → Dealer invoices lists assigned parents with remaining units and
   child decisions. Children inherit the parent site. Warehouse or Delivery editors
   process the assignment. Enforce company and any site scope on reads and writes.
   The site dropdown is a filter, not an authorization control.
4. An approved parent permits one full-balance dispatch when no outstanding child
   exists. Partial dispatch requires an individually approved child. Validate the
   selected site's stock and aggregate stock in the delivery transaction. Derive
   Delivery.siteId from the parent, reject mismatches and debit only that site.
   Undo restores that site's units. Enforce the same rules for trips and couriers.
5. Counter sales handed over immediately stay outside the queue. For pre-migration
   books the missing field preserves the existing delivery flow. Preserve active
   plans and delivery history during migration. Never serialize a new unassigned
   invoice by dropping the null field.

### Tracking across roles

The Warehouse → Dealer invoices and Delivery → Warehouse invoices tabs use the
same role-filtered GET /books projection. Return final, assigned dealer invoices
including completed and closed bills for sites the caller can view. Keep one
parent per invoice with its plans and dispatches. Include dealer contact details,
products, units and site labels needed for processing. A role with only warehouse
view must be able to read its handoffs without needing Sell access. Keep drafts,
unassigned sales and unrelated sites out of this projection for warehouse-only users.
Enforce scope on the server. The site selector narrows data already authorized.

Return warehouseSentById and warehouseSentOn on the parent, createdBy and date
on submissions, decidedBy, decidedOn and decisionNote on reviews, and subInvoiceId,
siteId, date and receivedBy on dispatches. Where the caller cannot read the user
directory, include warehouseSentByName, createdByName and decidedByName as safe
display names. Derive actors from authenticated sessions. The client never submits
actor IDs to the handoff, plan or review endpoints.

Sales lists each invoice once by latest dated activity. A sub-invoice submitted for
review appears in the reviewer queue with its warehouse and submitter. Keep approved
and declined decisions visible to the originating site. Dispatched children leave
the open review counts but retain their decisions in the parent history. Dates
describe business events, not a read receipt. Keep cancelled and reversed actions
in the server audit log independently of the current books projection.
