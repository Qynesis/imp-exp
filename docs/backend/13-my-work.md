# 13 · My work: every login except the Superadmin

**Rule (from the owner, 2026-12-01):** every person who signs in has **My work**, whatever their role:
staff, managers, warehouse, sales, and **admins**. The **Superadmin does not**: they run the company
and see everything else. Each person's My work shows only their own records: sales, dealers they
handle, attendance with check-in and check-out, leave, written reports, pay and job history.

My work needs a login **linked to an employee** (`User.employeeId`). **Only the Superadmin links logins**,
for staff and admins alike. Admins see who is not linked and ask the Superadmin.

## 1. In the app (built)

| Where | What |
|---|---|
| Menu | My work for every login except the Superadmin. An unlinked login opens it and reads "Ask the Superadmin to link it". |
| Administration → People | "Not linked" badge on every login (except the Superadmin's) with no employee, and a warning listing them; for an own-profile role it adds "can open nothing else". |
| People → a login → Linked employee | Superadmin: PATCH `/users/:id { employeeId }` (`null` unlinks). The own-profile role can't be saved without an employee. |
| Employees → a person | Shows which login they sign in as. Superadmin: "Link an existing login…" → PATCH `/users/:id { employeeId }`; "Create login" → POST `/users` with the own-profile role. Admins: a note to ask the Superadmin. |
| My account (Superadmin) | No staff-list link (removed). |

Errors shown as the server sends them: 409 "That employee already has a login (Rina).", 400 "That
employee has left.", 404, 403 for anyone but the Superadmin.

## 2. Backend changes needed

The backend currently lets the Superadmin link their own login (`PATCH /me { employeeId }`, built
2026-12-01) and gives a linked Superadmin `access['my-work'] = 'view'`. Under the owner's rule:

1. **`levelFor(…, 'my-work')`** (`modules/roles/domain/permissions.ts`): `none` for the Superadmin role,
   whatever `employeeId` is. Everyone else: `view` when linked (unchanged).
   ```ts
   if (page === 'my-work') return role.key === SYSTEM_ROLES.superadmin.key ? 'none' : employeeId ? 'view' : 'none';
   ```
2. **`PATCH /me`**: take `employeeId` out of `UpdateOwnProfileBody` again, or refuse it:
   400 "The Superadmin has no My work." (field `employeeId`). Clear any link the Superadmin already
   has, with a one-off migration: `UPDATE "User" SET "employeeId" = NULL WHERE "roleId" = '00000000-0000-4000-8000-000000000001'`.
3. **POST `/users`, PATCH `/users/:id`**: unchanged (Superadmin only). They already refuse the
   Superadmin's own account.
4. **Routes My work calls** (`GET /my-work`, POST `attendance/check`, POST/DELETE `leave`,
   `work-reports`): for the Superadmin, 403 "The Superadmin has no My work." instead of "Your login is
   not linked to an employee".
5. **Books** (`books-mask.ts`): no change. The Superadmin sees the full books.

### Tests

- `levelFor(superadmin, someEmployeeId, 'my-work') === 'none'`; `levelFor(admin, id, 'my-work') === 'view'`;
  `levelFor(staff, null, 'my-work') === 'none'`.
- PATCH `/me { employeeId }` → 400 (or the field is ignored), and `GET /me` has `access['my-work'] === 'none'`.
- PATCH `/users/:adminId { employeeId }` by the Superadmin → 200; the admin's `GET /me` has `access['my-work'] === 'view'`.
- The same PATCH by an admin → 403.
