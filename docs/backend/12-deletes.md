# 12 · Deleting: every delete in the app, its route, its rule, and the question first

Every delete in the app asks first – a dialog "Delete …?" that says what will happen, with
**Delete** (red) and **Cancel** – and only then sends the request. `npm run test:deletes` fails
the build when a delete is added without that question. The server is still the authority: it
refuses with a message (400 / 403 / 404 / 409) that the app shows as it is, and nothing is half-done
(one transaction).

Rules every delete route follows:

- Answer `{ ok: true }` (plus what else changed, e.g. `stockMoves`, `removedExpenses`).
- 404 "That … was not found." for an unknown id; 409 with a message saying **what to do instead**
  when something depends on the record ("FO-12 has goods received. Use Change order …").
- Stock that comes back is a dated stock move (the stock history shows it). Money that goes away
  leaves the cashbook the same way it came in.
- Audit `<thing>.removed` (or `.cancelled`) with the record's main fields.
- `Idempotency-Key` as on every change: a repeated DELETE answers the first result.

## Route added for the app (built in exin-be 2026-11-30)

| Method & path | Status | Who | Rule → answer |
|---|---|---|---|
| DELETE `/factory-orders/:id` | built | factory-orders: edit | Only an order **nothing came of yet**: no receipt, no factory bill, no material settlement (409 otherwise: "FO-12 has goods received. It cannot be deleted; use Change order to stop waiting for the rest." / "… has a factory bill. … correct the bill under Correct records first." / "… has material taken back or written off. …"). In one transaction: the materials given come back into stock (stock moves dated today, note "FO-12 deleted"), the order's payments (the advance) are removed – they leave the cashbook –, the estimate it came from goes back to `approved` (orderId cleared), trips linked to it are unlinked. → `{ ok, stockMoves, removedPayments }`. Audit `factory_order.removed` |

Shared logic: `removeFactoryOrder` in `shared/domain/actions.ts` (copy with `npm run sync:shared`).

## Every delete the app offers

| Where in the app | Action | Request | What the question says |
|---|---|---|---|
| Company → Logo → Remove | `saveCompany { logo: '' }` | DELETE `/company/logo` | Bills and the menu show the name without a logo |
| Company → custom field ✕ | `removeField` | DELETE `/fields/:id` | Taken off the forms; saved values no longer shown |
| Roles → trash | `removeRole` | DELETE `/roles/:id` | (refused while people use it) |
| People / Admins → user → Remove user | – | DELETE `/users/:id` | Signed out; past work stays |
| Products → category → Delete | `removeCategory` | DELETE `/categories/:id` | Only an empty category |
| Products → product → Delete | `removeProduct` | DELETE `/products/:id` | Only a product never used (else archive) |
| Factory orders → order → **Delete order** | `removeFactoryOrder` | DELETE `/factory-orders/:id` | Materials back to stock, advance off the cashbook, estimate approved again |
| Factory orders → estimate → Delete | `removeEstimate` | DELETE `/factory-estimates/:id` | |
| Warehouse → site → Delete | `removeWarehouse` | DELETE `/warehouses/:id` | Refused while it holds stock |
| Warehouse → transfer → Undo | `cancelTransfer` | DELETE `/stock-transfers/:id` | Goods go back to where they came from |
| Warehouse / Suppliers → bill → Cancel | `cancelPurchase` | DELETE `/purchases/:id` | Only waiting and unpaid |
| Dealers → dealer → Delete dealer | – | DELETE `/dealers/:id` | Only without bills or payments |
| Suppliers → supplier → Delete supplier | – | DELETE `/suppliers/:id` | Only without purchases or payments |
| Sell → bill (not final) → Delete | `removeInvoice` | DELETE `/invoices/:id` | Nothing was billed yet |
| Sell → estimate → Delete | `removeQuote` | DELETE `/quotes/:id` | Not once billed |
| Delivery → delivery → Undo | `undoDelivery` | DELETE `/deliveries/:id` | Goods back to stock, bill waits again |
| Delivery → Remove sample data | `removeSampleDelivery` | DELETE `/samples/deliveries` | Only sample rows |
| Courier → Remove test parcels | `removeSampleParcels` | DELETE `/parcels/test` | Only test-mode parcels |
| Shipments → cost → Delete | `removeImportCost` | DELETE `/shipments/:id/costs/:costId` | |
| Shipments → tracking update → Delete | `removeTrackEvent` | DELETE `/shipments/:id/events/:eventId` | Taken off the timeline |
| Shipments → Delete shipment | `removeShipment` | DELETE `/shipments/:id` | Only before stock moved |
| Expenses → regular account → entry → Delete | `removeExpenseEntry` | DELETE `/expense-entries/:id` | |
| Employees → history → Delete | `removeJobEvent` | DELETE `/employees/:id/history/:eventId` | |
| Employees → workplace → Delete | `removePlace` | DELETE `/workplaces/:id` | |
| Employees → transfer order → Cancel | `cancelStaffTransfer` | DELETE `/staff-transfers/:id` | |
| My work / Employees → leave → Withdraw | `cancelLeave` / `leave()` | DELETE `/leave/:id` | Approved days come off the register |
| Cashbook → transfer → Delete | `removeTransfer` | DELETE `/account-transfers/:id` | |
| Accounts → tax payment → Delete | `removeTaxPayment` | DELETE `/tax/payments/:id` | |
| Accounts → change note → Delete | `removeChangeNote` | DELETE `/change-notes/:id` | |
| Fixed assets → asset → Delete | `removeAsset` | DELETE `/fixed-assets/:id` | |
| Investors → money entry → Delete | `removeInvestorTxn` | DELETE `/investor-money/:id` | |
| Investors → distribution → Undo | `undoDistribution` | DELETE `/profit-distributions/:id` | |
| Any form → attached file ✕ | – | DELETE `/files?id=` | The file is deleted |
| Correct records → Remove this record | – | DELETE `/<kind>/:id?reason=` (09 corrections) | Says what changes (dues, stock, cash); a reason is required |

`<kind>`: `collections`, `supplier-payments`, `factory-payments`, `factory-bills`, `expenses`,
`advances`, `payroll/runs`, `returns`, `stock/adjustments`, `productions`, `invoices` (final).
