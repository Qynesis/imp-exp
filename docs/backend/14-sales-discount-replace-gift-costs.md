# 14 · Dealer bills: line discount, replacement, gifts and sales-cost heads

What exin-be must change so a bill can carry a **discount on each product line**, **replacement goods**
given against returned or damaged goods, **gift items** taken from their own stock, and **company costs
picked from the expense heads** set up under Expenses, with a **Sales costs** report under Expenses.
The app side is built (see §8). It extends [11 · Bill approval](11-invoice-approval.md); everything there
still holds.

## 1. The business rule (from the owner)

> প্রডাক্ট সিলেক্ট অপশনে ইন্ডিভিজুয়াল প্রতিটি প্রডাক্টে ডিস্কাউন্ট দেওয়ার অপশন থাকতে হবে। রিটার্ন আসা বা ডেমেজ
> প্রডাক্টের বীপরিতে রিপ্লেস দিতে হয় তাই রিপ্লেস অপশন থাকতে হবে। নিয়মিত গিফট এর একটা লিস্ট থাকবে, সেখান থেকে
> গিফট সিলেক্ট করে কোয়ান্টিটি বসানো হবে; গিফট এর স্টক থাকবে (অর্ডার করে বানানো হয়)। সেলস কস্টগুলো এক্সপেন্স
> এর আন্ডারে যাবে, এক্সপেন্স থেকে এক ক্লিকে নির্দিষ্ট সময়ের সেলস কস্টের সামারি ও বিস্তারিত দেখা যাবে, আর ইনভয়েসে
> খরচের নাম এক্সপেন্সে সেট করা নাম থেকে সিলেক্ট করা যাবে।

In short:

1. **Line discount**: each sold line can have its own discount, as an amount of money. The app also
   accepts a percent such as `5%`, but it always sends the amount. The bill's own `discount` still
   applies on top.
2. **Replacement**: a finished product given **free** in place of goods that came back or were
   damaged. It can point to the sales return it makes good.
3. **Gift**: a gift item (bag, T-shirt…) given **free**. Gift items are products of a new kind, `gift`.
   They are stocked, bought or ordered from a factory, received and counted like packaging. Only gift
   items go on gift lines.
4. **Free lines leave stock through Delivery** like any line: they are reserved when the bill is final
   and leave the warehouse when it is delivered. Their cost counts as **cost of the sale** (COGS) in
   profit, so they are **not** posted as expenses as well. Posting them would count them twice.
5. **Sales-cost names are written**: each company cost of a sale (office copy) has a **written name**.
   The app suggests the built-in heads and every expense head marked **sales cost** under Expenses →
   Heads, but any name is accepted. The name becomes the expense head; a new name starts a new head
   in the expense ledger.
6. **Sales costs report** (Expenses → Sales costs): for a period, the company costs booked from final
   bills, grouped by head, with every entry. The free goods (replacements and gifts at cost) are shown
   apart.
7. **Replacement after the bill is done**: on an approved (final) bill, replacements can be **added,
   changed or removed** later (Invoice → Delivery → "Give a replacement" / "Edit replacements"). They
   stay free, so the dealer's due never changes. A new or larger replacement needs free stock and waits
   in Delivery. A replacement can never go below what was already delivered or closed of that product
   on the bill.

## 2. Data

```prisma
enum ProductKind { finished raw packaging gift }              // + gift

model InvoiceLine {
  // … existing: productId, qty, price, name, unit, cost …
  discount  Decimal  @default(0) @db.Decimal(14, 2)  // money off this line (whole line, not per unit)
  free      FreeLineKind?                             // null = sold
  returnId  String?  @db.Uuid                         // replacement: the SalesReturn it makes good
  givenOn   DateTime? @db.Date                        // replacement added after approval: the day given (API: `date`)
}
enum FreeLineKind { replacement gift bonus }

model QuoteLine {                                     // estimates keep the same line shape
  // … existing …
  discount  Decimal  @default(0) @db.Decimal(14, 2)
  free      FreeLineKind?
  returnId  String?  @db.Uuid
}

model InvoiceOfficeCost {
  // … existing: kind, label, amount, method, expenseId, sort …
  head      String?                                   // expense head picked from Expenses (max 80)
}

model AccountHead {
  // … existing …
  salesCost Boolean  @default(false)                  // offered on invoices as a company cost of the sale
}
```

Migration `sales_line_discount_free_gift`: add the columns with the defaults above. Existing rows need
no backfill: discount 0, not free, no head.

Books projection (`GET /books`, the app's `Db`):

- `InvoiceLine` / quote line: `discount?` (only when > 0), `free?: 'replacement' | 'gift'`, `returnId?`,
  `date?` (replacement added after approval).
- `OfficeCost.head?`.
- `AccountHead.salesCost?` (only when true).
- `Product.kind` may be `gift`.

## 3. Money rules (the same functions as the app: `shared/domain/calc/dealers.ts`)

```
lineAmount(l) = l.qty × l.price − (l.discount ?? 0)      // free lines: price 0, discount 0 → 0
invSubtotal   = Σ lineAmount
invTotal      = invSubtotal − invoice.discount + exclusive taxes
```

Taxes still work on the bill after both discounts. Sales analytics (`saleFacts`) spread the bill
discount over the lines in proportion to `lineAmount`. A line's `cost` (frozen at finalize) × qty is
cost of sales for **every** line, free ones included.

## 4. Routes and DTO changes

| Method & path | Status | Who | Change |
|---|---|---|---|
| POST `/invoices`, PUT `/invoices/:id` | change | sell: edit | `lines[]` gets `discount?`, `free?`, `returnId?`; `officeCosts[]` gets `head?` |
| POST `/quotes`, PUT `/quotes/:id` | change | sell: edit | `lines[]` gets `discount?`, `free?`, `returnId?` |
| POST `/account-heads`, PUT `/account-heads/:id` | change | expenses: edit | `salesCost?: boolean` (ignored unless `group = expense`) |
| POST/PUT `/products` | change | products or raw-materials: edit | `kind` may be `gift` |
| PUT `/invoices/:id/replacements` | planned | sell or deliveries: edit | §4a – the full list of the final bill's replacement lines |
| GET `/expenses/sales-costs` | new | expenses or reports: view | `?from&to` → §6 (the app derives it from `/books` today; the route is for exports and the API) |

### `InvoiceBody.lines[]` / `QuoteBody.lines[]`

| Field | Type | Required | Notes |
|---|---|---|---|
| `productId` | uuid | yes | |
| `qty` | number | yes | > 0, 3 decimals |
| `price` | number | yes | > 0 on a sold line; **must be 0** on a free line |
| `discount` | number | | ≥ 0, ≤ qty × price, 2 decimals; **must be 0 / absent** on a free line |
| `free` | `replacement` \| `gift` | | absent = sold |
| `returnId` | uuid | | only with `free: replacement`; must be a return of the same company (same dealer recommended, not enforced) |

### `InvoiceBody.officeCosts[]`

| Field | Type | Required | Notes |
|---|---|---|---|
| `kind` | `transport` \| `cod` \| `loading` \| `packing` \| `other` | yes | unchanged enum (no new kinds) |
| `head` | string | | 1–80, the written cost name. The app sends `kind` = the built-in kind when the name is a built-in head (e.g. "Delivery transport" → `transport`, no `head`), otherwise `kind: other` + `head` = the name. Any name is accepted; it need not exist as an `AccountHead` |
| `label` | string | | max 200: what it was ("truck to Agrabad"). Older clients: `kind: other` with no `head` uses `label` as the name |
| `amount` | number | yes | > 0, 2 decimals |
| `method` | string | yes | 1–40 |

### Checks on save (POST/PUT, draft or not) – mirror `checkLines` in `shared/domain/actions.ts`

| Rule | Status | Message |
|---|---|---|
| free line with price ≠ 0 or a discount | 400 | `<product> is given free: its price and discount must be 0.` |
| `free: gift` on a product whose kind is not `gift` | 400 | `<product> is not a gift item.` |
| `free: replacement` on a product that is not `finished` | 400 | `<product> cannot be given as a replacement.` |
| `returnId` not found | 400 | `The return this replacement is for no longer exists.` |
| a gift item on a sold line | 400 | `<product> is a gift item: add it as a gift, not a sale.` |
| line discount < 0 or > qty × price | 400 | `The discount on <product> cannot be more than the line.` |
| `kind: other` with neither `head` nor `label` | 400 | `Pick an expense head or write a name for each "Other" company cost.` |

### 4a. `PUT /invoices/:id/replacements` – replacements on an approved bill

Body: `{ date, lines: [{ productId, qty, returnId?, date? }] }`. `lines` is the **whole** new list of
the bill's replacement lines (send `[]` to remove them all). `date` is the day for new lines. A line
that already existed sends back its own `date`.
Answer: the bill. Mirrors `saveReplacements` in `shared/domain/actions.ts`, in one transaction:

1. The bill must be `final` and not sample → otherwise 409 `Add replacements while making the bill; this one is not approved yet.`
2. Each line: a `finished` product, `qty > 0`, `returnId` exists (400 messages as in the table below).
   Freeze `name`, `unit`, `cost` from the product now; `price = 0`, `free = replacement`, `givenOn = line.date ?? date`.
3. Per product: `sold qty + new replacement qty ≥ delivered + closed` on this bill → otherwise 400
   `<n> <unit> of <product> already went out on this bill; the replacement cannot be less.`
4. Per product: the **increase** over the old replacement qty ≤ free stock (stock − held for delivery
   on all final bills) → otherwise 400 `Only <n> <unit> of <product> is free in stock.`
5. Replace the bill's replacement lines; sold and gift lines stay untouched. Dealer due, taxes and
   office costs do not change. Audit `invoice.replacements` with before/after; notify deliveries: edit
   when there is something new to deliver.

### Making a bill final (11 §3, one transaction) – changes

1. **Free stock** is checked **per product across all lines**: a product sold and also given as a
   replacement on the same bill needs `Σ qty` free (stock − reserved).
2. Freeze `name`, `unit`, `cost` on every line, free lines too (their cost is the cost of the sale).
3. Office cost → `Expense`:
   - `head = officeCost.head ?? (kind = other ? label : built-in head of kind)`
     Built-in heads: transport → *Delivery transport*, cod → *COD collection charge*, loading →
     *Loading and unloading*, packing → *Packing*, other → *Other sales cost*.
   - `details = "Bill <no>"` + ` · <label>` (except when the label already is the head).
   - `invoiceId` as before. **Free lines post no expense.**

## 5. Delivery, reservations and returns

- One **delivery row per product** (`invoiceDelivery` in `calc/delivery.ts`): sold and free lines of
  the same product are added together (`ordered = Σ qty`). `stillToGo` already works per product, so
  `POST /deliveries`, close-the-rest and undo do not change.
- `reservedQty` / `availableQty` count free lines, gifts included. Gift items reserve their own stock.
- A **return's credit per unit** is what the dealer paid per unit on the sold line:
  `(qty × price − discount) ÷ qty`. A product given only free credits 0.
- A replacement does not change the return it points to. The return keeps its own `credit` (usually
  0 when goods are replaced). `returnId` is only a link for the office and for reports.

## 6. Sales costs report – `GET /expenses/sales-costs?from&to`

The same rows as `salesCostRows(db, from, to)` in `shared/domain/calc/expenses.ts`:

```json
{
  "from": "2026-12-01", "to": "2026-12-31",
  "rows": [
    { "id": "…", "date": "2026-12-01", "invoiceId": "SB-1042", "dealerId": "…", "head": "Delivery transport",
      "details": "Bill SB-1042 · truck to Agrabad", "amount": 300, "source": "expense", "method": "Cash" },
    { "id": "SB-1042:2", "date": "2026-12-01", "invoiceId": "SB-1042", "dealerId": "…", "head": "Dealer gift",
      "details": "Bill SB-1042 · 3 pcs Bag", "amount": 450, "source": "free", "method": "From stock" }
  ],
  "byHead": [ { "head": "Delivery transport", "amount": 300, "count": 1, "source": "expense" } ],
  "totals": { "expense": 300, "free": 450, "all": 750, "bills": 1 }
}
```

- `source: expense`: every `Expense` with `invoiceId` whose date is in the period. These are already
  in the cashbook and P&L as expenses.
- `source: free`: each free line of a final, non-sample bill dated in the period. The amount is
  `qty × frozen cost`. The head is *Dealer gift* or *Product replacement*. A replacement added
  after approval counts on its own `date`, not the bill's. These are **not**
  expenses; they are already in cost of sales.
- **Masking**: amounts are cost figures. Without `see.cost`, leave out the `free` rows and amounts,
  as for other cost data.

## 7. Errors and edge cases

- An expense head renamed under Expenses → Heads renames `Expense.head` (as today), and also
  `InvoiceOfficeCost.head` on bills that are **not final**. Final bills keep the head as booked.
- An archived sales-cost head is no longer offered for new bills. Bills that already use it keep it.
- Gift items appear on the **Raw materials** screen (filter "Gift items"). Purchases, factory orders,
  receiving, stock adjustments, labels and low-stock alerts work for them without change. They never
  appear in the sell product picker or sales price lists.
- Old bills have no `discount`/`free`. Every total is unchanged for them.

## 7a. Payment on the bill: full, advance / part, or nothing now (COD stays due until delivery)

> টোটাল টাকার থেকে এডভান্স অথবা ফুল পেমেন্ট অথবা পার্শিয়াল পেমেন্ট এর অপশন থাকতে হবে … সিওডি টাকা "ডিউ ০"
> দেখাচ্ছে কিন্তু প্রডাক্ট রিসিভ হওয়ার আগে বিল ডিউ থেকে যায়।

- `terms` stays `cod | credit`. It only says **when the rest is paid**: COD on delivery, credit on account.
- `received` is what was **actually paid when the bill was made**: the full total, an advance / part,
  or 0. **COD no longer means `received = total`.** The server must not force it, and must accept any
  `0 ≤ received ≤ total` for both terms. `method` is how that payment came (Cash, Bank, bKash, Nagad, Rocket).
- A COD bill's due (`total − received − collections`) is shown and owed until the cash is collected.
  The collection is an ordinary `POST /collections { dealerId, invoiceId, date, amount, method }`
  (unchanged route), made by the app at delivery time from:
  - **Deliver** (Delivery / Invoice): "Cash collected now", which defaults to the bill's due, for COD
    bills not going by courier.
  - **Trip → Mark delivered**: the same field.
  - Courier COD: the parcel's `cod` is the bill's due (unchanged). The money is recorded as a
    collection when the courier pays it out.
- Old COD bills saved with `received = total` stay as they are (paid).
- Printed bill: when a COD bill still has something due, the due line reads "Due (cash on delivery)".
  Free lines (replacement, gift) print rate and amount as `0.00`.
- Validation (unchanged message): `received > total` → 400 `Received now cannot be more than the invoice total.`
- Test: `tests/api/sync.test.ts`, case "bills: COD with an advance stays due…".

## 7b. Free products as an offer (`free: bonus`)

> ১০ পিস নিলে ১ বা ৩ বা আরও ফ্রি প্রডাক্ট দেওয়া হবে – ইনভেন্টরিতে প্রভাব পড়বে এবং ট্র্যাক করা যাবে।

- A third kind of free line: `free: 'bonus'`, free units of a **finished** product given as an offer
  (the same product as a sold line, e.g. 10 + 1, or another product). Enum: `FreeLineKind = replacement | gift | bonus`.
- Same rules as the other free lines: `price = 0`, no discount (400 `<product> is given free: its price and discount must be 0.`);
  a non-finished product → 400 `<product> cannot be given as a free product.`
- **Inventory**: held for delivery when the bill is final, and taken out of stock when the warehouse
  delivers it. Free stock is checked per product across sold and free lines.
- **Money**: nothing is added to the bill or the dealer's due. The frozen `cost × qty` counts in the
  cost of sales.
- **Tracking**: Sales costs report rows with head *Free products (offer)*. `GET /expenses/sales-costs`
  also returns `byProduct: [{ productId, name, unit, bonus, replacement, gift, cost, bills }]`
  (= `freeGoodsByProduct(db, from, to)` in `calc/expenses.ts`).
- Printed on both copies as "<product> · Free product" with rate and amount 0.00.
- Test: `tests/api/sync.test.ts`, case "bills: free products as an offer…".

## 8. In the app (built)

- **Sell** → each line has **Discount** (amount or `5%`). **Add replacement** opens a sheet that can be
  tied to one of the dealer's returns, which fills in the product and quantity. **Add gift** picks a gift
  item and a quantity. Free lines show price 0.00, count in stock checks and print as
  "Gift" / "Replacement" with rate and amount 0.00 on both copies.
- **Company costs of this sale**: the cost name is a **text field** with suggestions (built-in heads and
  every expense head marked *sales cost*); any name can be written. A "Manage cost heads" link opens Expenses → Heads.
- **Invoice (approved)** → Delivery box: **Give a replacement** / **Edit replacements** opens a sheet
  to add, change or remove replacement lines (product, quantity, the return it is for, the day given).
  The replacements are listed under Delivery and print on both copies as "Replacement" with rate and amount 0.00.
  Action `saveReplacements` → `PUT /invoices/:id/replacements`. `npm run test:commands` reports it as
  "waiting for exin-be" until the route exists.
- **Expenses → Heads**: a "sales cost" tick on expense heads.
- **Expenses → Sales costs**: period chips, four totals, summary by head (click one to filter),
  every entry (click to open the bill), CSV download.
- **Raw materials**: "Add gift item", "Gift items" filter; product kind `gift`.
- Commands: `saveInvoice` and `saveQuote` send `discount`, `free`, `returnId` per line (return ids
  mapped to server uuids); `saveAccountHead` sends `salesCost`.
- `src/core/backend/api.requests.ts` is generated from exin-be's zod schemas. Run `npm run gen:api`
  after the DTOs above change.
- Shared logic (copy to exin-be with `npm run sync:shared`): `InvoiceLine.discount/free/returnId/date`, action `saveReplacements`,
  `OfficeCost.head`, `AccountHead.salesCost`, `ProductKind 'gift'`, `lineAmount`, `checkLines`,
  `OFFICE_COST_HEAD`, `officeCostHead`, `officeCostWhat`, `salesCostHeads`, `salesCostRows`,
  and the per-product `invoiceDelivery`.
- Tests: `tests/api/sync.test.ts`, cases "bills: line discount, replacement and gift lines…" and
  "bills: replacements after approval…".
