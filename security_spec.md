# CricPlay Security Specification (Firestore)

## Data Invariants
1. Default-deny catch-all closes every unspecified path.
2. `/users/{userId}` holds private profile info (including email). Only the owning verified user (`request.auth.uid == userId`) can `get`, `create`, `update`, or `delete` their own profile. `list` on `/users` is denied.
3. `/matches/{matchId}` belongs strictly to `ownerId == request.auth.uid`. Verified ownership is required for `get`, `list`, `create`, `update`, and `delete`.
4. All document IDs (`userId`, `matchId`) must satisfy `isValidId` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. `ownerId`, `id`, `code`, and `createdAt` on `/matches/{matchId}` are immutable after creation.
6. `uid`, `email`, and `createdAt` on `/users/{userId}` are immutable after creation.
7. `createdAt` and `updatedAt` must equal `request.time` (server timestamps only).
8. Strict `hasAll` + `hasOnly` key allowlists prevent shadow fields on `create`, and `affectedKeys().hasOnly(...)` guards every `update`.
9. Every string and list enforces explicit `.size()` bounds.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `/matches/{matchId}` -> `PERMISSION_DENIED`.
2. User A reading User B's `/users/{userB}` email profile -> `PERMISSION_DENIED`.
3. Blanket list query on `/users` -> `PERMISSION_DENIED`.
4. Blanket list query on `/matches` without `ownerId == request.auth.uid` -> `PERMISSION_DENIED`.
5. Creating a match with `ownerId` set to another user's UID -> `PERMISSION_DENIED`.
6. Creating a match with unverified email token (`email_verified: false`) -> `PERMISSION_DENIED`.
7. Creating a match with shadow field (`isAdmin: true`) -> `PERMISSION_DENIED`.
8. Updating a match to reassign `ownerId` -> `PERMISSION_DENIED`.
9. Updating a match with client-forged `updatedAt` instead of `serverTimestamp()` -> `PERMISSION_DENIED`.
10. Updating a match with an oversized `title` (> 120 chars) -> `PERMISSION_DENIED`.
11. Creating a match with poisoned `matchId` containing spaces or > 128 chars -> `PERMISSION_DENIED`.
12. Deleting another user's match -> `PERMISSION_DENIED`.
