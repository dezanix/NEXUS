# NEXUS Firestore Security Specification

## 1. Data Invariants
1. **Identity & PII Isolation**: User email, theme, and notification preferences reside strictly in `users_private/{userId}`, readable/writable only by `userId` or a verified platform admin. Public collaboration metadata lives in `users_public/{userId}`, and exact-email invite resolution uses SHA-256 `user_directory/{emailHash}` (no list scraping allowed).
2. **Workspace Tenant Isolation**: Every workspace-scoped document (`projects`, `boards`, `columns`, `tasks`, `subtasks`, `comments`, `attachments`, `dependencies`, `labels`, `invitations`, `activity`, `widgets`, `meta/manifest`) belongs to a single `workspaceId`. Reads and writes require verified membership in `workspaces/{workspaceId}/members/{uid}`.
3. **5-Tier RBAC & Last-Owner Protection**: Roles are `OWNER`, `ADMIN`, `MANAGER`, `MEMBER`, `VIEWER` (`GUEST` treated as `VIEWER` legacy alias). Viewers are strictly read-only on workspace content. The workspace `ownerId` cannot be removed or downgraded unless ownership is atomically transferred in the same transaction/batch.
4. **Atomic Invitation Acceptance & Visibility Sync**: Invited recipients (`PENDING`, matching verified email) can atomically accept an invitation only for the exact invited `role`, adding their `uid` to `workspaces/{wsId}.memberUids` and creating `members/{uid}` + `user_workspaces/{uid}_{wsId}` in one batch. Verified members may sync `memberUids` on child documents only to equal `workspaces/{wsId}.memberUids`.
5. **List Query Containment & Optimistic Concurrency**: All `allow list` rules evaluate `resource.data` directly with zero `get()` or `exists()` lookups. `createdAt`, `creatorId`, `ownerId` (except explicit owner transfer), and `workspaceId` remain immutable.

## 2. Adversarial Test Vectors ("Dirty Dozen")
1. Unauthenticated read on `workspaces/{wsId}/tasks/{taskId}` -> `PERMISSION_DENIED`
2. Unverified email user creating a workspace -> `PERMISSION_DENIED`
3. Shadow field injection (`isAdmin: true`) in `users_private/{uid}` -> `PERMISSION_DENIED`
4. Reading another user's `users_private/{otherUid}` PII -> `PERMISSION_DENIED`
5. Self-promotion in `admins/{uid}` by non-bootstrap user -> `PERMISSION_DENIED`
6. Oversized 2KB ID string in `{taskId}` path variable -> `PERMISSION_DENIED`
7. Blanket `list` query on `notifications` or `user_directory` -> `PERMISSION_DENIED`
8. Spoofing `creatorId` on task creation to another user's UID -> `PERMISSION_DENIED`
9. Modifying `createdAt` or `workspaceId` during task update -> `PERMISSION_DENIED`
10. Viewer/Guest role attempting to create, edit, comment on, or delete tasks/projects -> `PERMISSION_DENIED`
11. Invited user attempting to self-escalate `role` to `OWNER`/`ADMIN` while accepting a `MEMBER`/`VIEWER` invite -> `PERMISSION_DENIED`
12. Removing or downgrading the last workspace `OWNER` without atomic ownership transfer -> `PERMISSION_DENIED`
