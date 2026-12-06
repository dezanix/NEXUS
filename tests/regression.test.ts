import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';
import {
  canAccess,
  canChangeMemberRole,
  canInviteWithRole,
  canRemoveWorkspaceMember,
  evaluateAccess,
  getAssignableInviteRoles,
  getWorkspaceCapabilities,
  getWorkspaceCapabilityList,
  hasCapability,
  hasPermission,
  normalizeInvitableRole,
  normalizeWorkspaceRole,
  ROLE_CAPABILITIES,
  WORKSPACE_ROLES,
  type WorkspacePermission,
} from '../src/lib/auth/rbac.ts';
import {
  classifyWorkspaceError,
  extractActionErrorMessage,
} from '../src/lib/workspaceErrors.ts';
import {
  createAuthService,
  hashPassword,
  SqliteAuthSessionStore,
  verifyPassword,
} from '../src/lib/auth/session.ts';
import {
  buildWorkspaceRelationalJoin,
  filterByWorkspaceIsolation,
} from '../src/lib/workspaceJoin.ts';
import {
  buildTaskFormSnapshot,
  extractChangedTaskFields,
  hasProjectFormChanges,
  hasTaskFormChanges,
  hasTaskSnapshotChanges,
} from '../src/lib/taskDiff.ts';
import {
  buildContributorStats,
  buildDailyActivitySeries,
  classifyActivityCategory,
  enrichActivityLogs,
  filterActivities,
  groupActivitiesByDateBucket,
  serializeActivityCsv,
  toLocalDayKey,
} from '../src/lib/activityFeed.ts';
import { computeWorkspaceAnalytics } from '../src/lib/analytics.ts';
import {
  evaluatePasswordStrength,
  mapAuthErrorMessage,
  validateDisplayName,
  validateEmail,
  validatePassword,
} from '../src/lib/auth/authValidation.ts';
import { createGuestDemoData, generateGuestId } from '../src/lib/guestDemoData.ts';
import {
  clearGuestSandbox,
  getGuestSandboxSnapshot,
  guestAddSubtask,
  guestAddTaskComment,
  guestCreateProject,
  guestCreateTask,
  guestCreateWorkspaceWithStarterData,
  guestMarkNotificationRead,
  guestSendWorkspaceInvitationsBatch,
  guestToggleSubtask,
  guestUpdateTaskWithVersionCheck,
  guestUpdateUserPublicProfile,
  initGuestSandbox,
} from '../src/lib/guestSandbox.ts';
import { parseBulkInviteEmails } from '../src/lib/inviteBatch.ts';

const ROOT = process.cwd();
const BASE_URL = process.env.NEXUS_TEST_URL || 'http://127.0.0.1:3000';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

describe('NEXUS Comprehensive Regression Suite', () => {
  test('1. Workspace creation + member visibility synchronization invariants', () => {
    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const contextSrc = readProjectFile('src/context/NexusContext.tsx');
    const hookSrc = readProjectFile('src/hooks/useWorkspaceData.ts');

    // Creator sets memberUids on workspace, members, projects, boards, columns, tasks, labels, widgets, manifest
    assert.ok(serviceSrc.includes("doc(db, `workspaces/${workspaceId}/meta`, 'manifest')"));
    assert.ok(serviceSrc.includes('syncWorkspaceMemberAccess(wsId, nextMemberUids, params.user.uid)'));
    assert.ok(serviceSrc.includes('syncWorkspaceMemberAccess(params.workspaceId, nextMemberUids, params.invitedByUid)'));

    // Client context reconciles drift when activeWorkspace.memberUids includes new members
    assert.ok(contextSrc.includes('syncWorkspaceMemberAccess(activeWorkspace.id, authMemberUids, user.uid)'));
    assert.ok(hookSrc.includes("where('memberUids', 'array-contains', uid)"));
  });

  test('2. Invited member immediately sees projects, boards, columns, tasks, analytics, members, and activity', () => {
    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const rulesSrc = readProjectFile('firestore.rules');

    // Every workspace subcollection is synchronized during syncWorkspaceMemberAccess
    for (const subcol of [
      'members',
      'invitations',
      'labels',
      'projects',
      'boards',
      'columns',
      'tasks',
      'activity',
      'widgets',
    ]) {
      assert.ok(
        serviceSrc.includes(`workspaces/\${workspaceId}/${subcol}`),
        `Expected sync coverage for subcollection ${subcol}`
      );
      assert.ok(
        rulesSrc.includes(`match /${subcol}/`),
        `Expected firestore.rules match block for ${subcol}`
      );
    }

    // Child subcollections of tasks (subtasks, comments, attachments, dependencies) are also synchronized
    for (const nested of ['subtasks', 'comments', 'attachments', 'dependencies']) {
      assert.ok(
        serviceSrc.includes(`/${nested}`),
        `Expected nested sync coverage for ${nested}`
      );
      assert.ok(
        rulesSrc.includes(`match /${nested}/`),
        `Expected firestore.rules match block for ${nested}`
      );
    }
  });

  test('3. 5-tier RBAC permission matrix across Owner, Admin, Manager, Member, and Viewer', () => {
    assert.deepEqual(WORKSPACE_ROLES, ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER', 'VIEWER']);

    // Backward-compatibility: legacy GUEST normalizes to VIEWER
    assert.equal(normalizeWorkspaceRole('GUEST'), 'VIEWER');
    assert.equal(normalizeWorkspaceRole('viewer'), 'VIEWER');
    assert.equal(normalizeWorkspaceRole(undefined), 'VIEWER');
    assert.equal(normalizeInvitableRole('OWNER'), 'ADMIN');

    const ownerOnly: WorkspacePermission[] = ['workspace:delete', 'workspace:transfer_ownership'];
    const adminOrOwnerOnly: WorkspacePermission[] = [
      'workspace:update',
      'member:manage_roles',
      'member:remove',
      'project:delete',
      'board:delete',
      'column:delete',
      'task:delete',
      'comment:delete',
      'attachment:delete',
      'label:delete',
    ];
    const managerAndAbove: WorkspacePermission[] = [
      'member:invite',
      'project:create',
      'project:update',
      'board:create',
      'board:update',
      'column:manage',
      'task:create',
      'task:update',
      'label:manage',
    ];
    const contributorPerms: WorkspacePermission[] = [
      'comment:create',
      'attachment:upload',
    ];

    for (const perm of ownerOnly) {
      assert.equal(hasPermission('OWNER', perm), true, `OWNER should have ${perm}`);
      assert.equal(hasPermission('ADMIN', perm), false, `ADMIN should not have ${perm}`);
      assert.equal(hasPermission('MANAGER', perm), false, `MANAGER should not have ${perm}`);
      assert.equal(hasPermission('MEMBER', perm), false, `MEMBER should not have ${perm}`);
      assert.equal(hasPermission('VIEWER', perm), false, `VIEWER should not have ${perm}`);
    }

    for (const perm of adminOrOwnerOnly) {
      assert.equal(hasPermission('OWNER', perm), true, `OWNER should have ${perm}`);
      assert.equal(hasPermission('ADMIN', perm), true, `ADMIN should have ${perm}`);
      assert.equal(hasPermission('MANAGER', perm), false, `MANAGER should not have ${perm}`);
      assert.equal(hasPermission('MEMBER', perm), false, `MEMBER should not have ${perm}`);
      assert.equal(hasPermission('VIEWER', perm), false, `VIEWER should not have ${perm}`);
    }

    for (const perm of managerAndAbove) {
      assert.equal(hasPermission('OWNER', perm), true, `OWNER should have ${perm}`);
      assert.equal(hasPermission('ADMIN', perm), true, `ADMIN should have ${perm}`);
      assert.equal(hasPermission('MANAGER', perm), true, `MANAGER should have ${perm}`);
      assert.equal(hasPermission('MEMBER', perm), false, `MEMBER should not have ${perm}`);
      assert.equal(hasPermission('VIEWER', perm), false, `VIEWER should not have ${perm}`);
    }

    for (const perm of contributorPerms) {
      assert.equal(hasPermission('OWNER', perm), true, `OWNER should have ${perm}`);
      assert.equal(hasPermission('ADMIN', perm), true, `ADMIN should have ${perm}`);
      assert.equal(hasPermission('MANAGER', perm), true, `MANAGER should have ${perm}`);
      assert.equal(hasPermission('MEMBER', perm), true, `MEMBER should have ${perm}`);
      assert.equal(hasPermission('VIEWER', perm), false, `VIEWER should not have ${perm}`);
    }

    // Viewer can still read workspace & activity and leave workspace
    assert.equal(hasPermission('VIEWER', 'workspace:read'), true);
    assert.equal(hasPermission('VIEWER', 'activity:read'), true);
    assert.equal(hasPermission('VIEWER', 'workspace:leave'), true);

    // Invitable roles by tier
    assert.deepEqual(getAssignableInviteRoles('OWNER'), ['ADMIN', 'MANAGER', 'MEMBER', 'VIEWER']);
    assert.deepEqual(getAssignableInviteRoles('ADMIN'), ['ADMIN', 'MANAGER', 'MEMBER', 'VIEWER']);
    assert.deepEqual(getAssignableInviteRoles('MANAGER'), ['MEMBER', 'VIEWER']);
    assert.deepEqual(getAssignableInviteRoles('MEMBER'), []);
    assert.deepEqual(getAssignableInviteRoles('VIEWER'), []);
    assert.equal(canInviteWithRole('MANAGER', 'ADMIN'), false);
    assert.equal(canInviteWithRole('MANAGER', 'MEMBER'), true);
  });

  test('4. Cross-workspace isolation enforced in Firestore rules & useWorkspaceData hook', () => {
    const rulesSrc = readProjectFile('firestore.rules');
    const hookSrc = readProjectFile('src/hooks/useWorkspaceData.ts');

    // Rules disallow unauthenticated access and enforce isWorkspaceMember + memberUids scoping
    assert.ok(rulesSrc.includes('function isWorkspaceMember(workspaceId)'));
    assert.ok(rulesSrc.includes('function isMemberSyncOnly(workspaceId, hasUpdatedAt)'));
    assert.ok(rulesSrc.includes('request.auth.uid in resource.data.memberUids'));
    assert.match(rulesSrc, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);

    // Hook verifies user belongs to activeWorkspaceId before opening subcollection listeners or hydration requests
    assert.ok(hookSrc.includes('!workspaces.some((w) => w.workspaceId === activeWorkspaceId)'));
    assert.ok(hookSrc.includes("code: 'NOT_MEMBER'"));
  });

  test('5. Privilege escalation and last-owner removal protections', () => {
    // Cannot downgrade or remove the last owner
    const downgradeLastOwner = canChangeMemberRole({
      actorRole: 'OWNER',
      targetCurrentRole: 'OWNER',
      nextRole: 'ADMIN',
      isSelf: false,
      ownerCount: 1,
    });
    assert.equal(downgradeLastOwner.allowed, false);

    const removeLastOwnerSelf = canRemoveWorkspaceMember({
      actorRole: 'OWNER',
      targetRole: 'OWNER',
      isSelf: true,
      ownerCount: 1,
    });
    assert.equal(removeLastOwnerSelf.allowed, false);

    const removeOwnerByAdmin = canRemoveWorkspaceMember({
      actorRole: 'ADMIN',
      targetRole: 'OWNER',
      isSelf: false,
      ownerCount: 1,
    });
    assert.equal(removeOwnerByAdmin.allowed, false);

    // Admin cannot grant OWNER or modify another ADMIN
    assert.equal(
      canChangeMemberRole({
        actorRole: 'ADMIN',
        targetCurrentRole: 'MEMBER',
        nextRole: 'OWNER',
        isSelf: false,
        ownerCount: 1,
      }).allowed,
      false
    );
    assert.equal(
      canChangeMemberRole({
        actorRole: 'ADMIN',
        targetCurrentRole: 'ADMIN',
        nextRole: 'MEMBER',
        isSelf: false,
        ownerCount: 1,
      }).allowed,
      false
    );

    // Owner CAN demote an Admin to Manager
    assert.equal(
      canChangeMemberRole({
        actorRole: 'OWNER',
        targetCurrentRole: 'ADMIN',
        nextRole: 'MANAGER',
        isSelf: false,
        ownerCount: 1,
      }).allowed,
      true
    );

    // Viewer/Member/Manager cannot manage roles or remove other members
    assert.equal(
      canChangeMemberRole({
        actorRole: 'MANAGER',
        targetCurrentRole: 'MEMBER',
        nextRole: 'VIEWER',
        isSelf: false,
        ownerCount: 1,
      }).allowed,
      false
    );
    assert.equal(
      canRemoveWorkspaceMember({
        actorRole: 'MANAGER',
        targetRole: 'MEMBER',
        isSelf: false,
        ownerCount: 1,
      }).allowed,
      false
    );
  });

  test('6. Role changes reflect immediately via reactive membership state', () => {
    const contextSrc = readProjectFile('src/context/NexusContext.tsx');
    assert.ok(contextSrc.includes('const memberRole = effectiveMembers.find((m) => m.uid === actorUid)?.role;'));
    assert.ok(contextSrc.includes("return normalizeWorkspaceRole(memberRole || linkRole || 'VIEWER');"));
  });

  test('7. Sign-out confirmation safety: backdrop disabled, exact prompt copy, signOut awaited before clear', () => {
    const contextSrc = readProjectFile('src/context/NexusContext.tsx');
    const primitivesSrc = readProjectFile('src/components/ui/Primitives.tsx');

    // Exact confirmation copy and safe logout sequencing
    assert.ok(contextSrc.includes("title: 'Are you sure you want to sign out?'"));
    assert.ok(
      contextSrc.includes(
        "description: 'You will be signed out of your account and will need to log in again to continue.'"
      )
    );
    assert.match(
      contextSrc,
      /const logout = useCallback\(async \(\) => \{\s*await signOut\(auth\);\s*disconnectSocket\(\);\s*clearSessionState\(\);/
    );

    // ConfirmDialogHost disables backdrop dismissal, guards double submit, surfaces inline errors
    assert.ok(primitivesSrc.includes('closeOnBackdrop={false}'));
    assert.ok(primitivesSrc.includes('closeOnEscape={!busy}'));
    assert.ok(primitivesSrc.includes('if (busy) return;'));
    assert.ok(primitivesSrc.includes('setErrorMessage('));
  });

  test('8. Destructive action confirmations wired across Workspace, Projects, Kanban, Admin, and Settings', () => {
    const workspaceSrc = readProjectFile('src/components/workspace/WorkspaceView.tsx');
    const projectsSrc = readProjectFile('src/components/projects/ProjectsView.tsx');
    const kanbanSrc = readProjectFile('src/components/kanban/KanbanView.tsx');
    const adminSrc = readProjectFile('src/components/admin/AdminView.tsx');
    const settingsSrc = readProjectFile('src/components/settings/SettingsView.tsx');

    assert.match(workspaceSrc, /deleteWorkspace\(/);
    assert.match(workspaceSrc, /removeWorkspaceMember\(/);
    assert.match(workspaceSrc, /transferWorkspaceOwnership\(/);
    assert.match(workspaceSrc, /revokeInvitation\(/);
    assert.match(projectsSrc, /requestConfirm\([\s\S]*deleteProject\(/);
    assert.match(kanbanSrc, /requestConfirm\([\s\S]*deleteBoard\(/);
    assert.match(kanbanSrc, /requestConfirm\([\s\S]*deleteTask\(/);
    assert.match(adminSrc, /requestConfirm\([\s\S]*revokePlatformAdmin\(/);
    assert.match(settingsSrc, /requestConfirm\([\s\S]*deleteUserAccount\(/);
  });

  test('9. Error classification & UI separation from empty state / zero metrics', () => {
    const permErr = classifyWorkspaceError(
      new Error('FirebaseError: Missing or insufficient permissions.'),
      'workspaces/ws_1/projects'
    );
    assert.equal(permErr.code, 'PERMISSION_DENIED');
    assert.equal(permErr.retryable, true);

    const notMemberErr = classifyWorkspaceError(new Error('You are not a member of this workspace.'));
    assert.equal(notMemberErr.code, 'NOT_MEMBER');
    assert.equal(notMemberErr.retryable, false);

    const invalidErr = classifyWorkspaceError(new Error('Workspace no longer exists (not-found).'));
    assert.equal(invalidErr.code, 'INVALID_WORKSPACE');

    const netErr = classifyWorkspaceError(new Error('Failed to fetch: network unavailable'));
    assert.equal(netErr.code, 'NETWORK');
    assert.equal(netErr.retryable, true);

    const unauthErr = classifyWorkspaceError(new Error('401 unauthenticated'));
    assert.equal(unauthErr.code, 'PERMISSION_DENIED');

    assert.equal(
      extractActionErrorMessage(new Error('{"error":"Missing or insufficient permissions."}')),
      'Permission denied: your current workspace role cannot perform this action.'
    );
    assert.match(
      extractActionErrorMessage(new Error('Firebase: auth/requires-recent-login')),
      /sign out and sign in again/i
    );

    for (const viewFile of [
      'src/components/dashboard/DashboardView.tsx',
      'src/components/projects/ProjectsView.tsx',
      'src/components/kanban/KanbanView.tsx',
      'src/components/analytics/AnalyticsView.tsx',
      'src/components/calendar/CalendarTimelineView.tsx',
      'src/components/workspace/WorkspaceView.tsx',
    ]) {
      const content = readProjectFile(viewFile);
      assert.ok(
        content.includes('WorkspaceErrorState'),
        `Expected ${viewFile} to render WorkspaceErrorState on errors instead of empty/0 metrics`
      );
    }
  });

  test('10 & 11. Invitation lifecycle, duplicate prevention, and token/email/expiry validation', () => {
    const serviceSrc = readProjectFile('src/lib/nexusService.ts');

    // Duplicate pending invitation & active member rejection present in sendWorkspaceInvitation
    assert.match(serviceSrc, /A pending invitation already exists for/);
    assert.match(serviceSrc, /already an active member of this workspace/);
    assert.match(serviceSrc, /expireInvitation\(params\.workspaceId,\s*inv\.id\)/);

    // Token validation, email match, status rejection, expiration check in validateInvitationForUser
    assert.match(serviceSrc, /invite\.token !== tokenCheck/);
    assert.match(serviceSrc, /invite\.email\.trim\(\)\.toLowerCase\(\) !== normalizedUserEmail/);
    assert.match(serviceSrc, /invite\.status === 'REVOKED'/);
    assert.match(serviceSrc, /invite\.status === 'REJECTED'/);
    assert.match(serviceSrc, /invite\.status === 'ACCEPTED'/);
    assert.match(serviceSrc, /Date\.parse\(invite\.expiresAtIso\) <= Date\.now\(\)/);
  });

  test('12. Optimistic concurrency control / version conflict detection on task edits', () => {
    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const kanbanSrc = readProjectFile('src/components/kanban/KanbanView.tsx');
    const calSrc = readProjectFile('src/components/calendar/CalendarTimelineView.tsx');

    assert.ok(serviceSrc.includes('params.expectedVersion !== undefined && current.version > params.expectedVersion'));
    assert.ok(serviceSrc.includes('return { conflict: true, latestVersion: current.version };'));
    assert.ok(kanbanSrc.includes('expectedVersion: draggedTask.version'));
    assert.ok(kanbanSrc.includes('if (res.conflict)'));
    assert.ok(calSrc.includes('expectedVersion: task.version'));
    assert.ok(calSrc.includes('if (res.conflict)'));
  });

  test('13. Argon2id password hashing, SQLite opaque sessions, multi-tab logout & account-switch cleanup', async () => {
    const store = new SqliteAuthSessionStore(':memory:');
    try {
      const auth = createAuthService(store);

      const user = await auth.registerUser({
        email: 'engineer@nexus.dev',
        password: 'CorrectHorseBatteryStaple!99',
        displayName: 'Lead Engineer',
        role: 'ADMIN',
        emailVerified: true,
      });
      assert.equal(user.email, 'engineer@nexus.dev');
      assert.equal(user.role, 'ADMIN');

      // Wrong password rejected
      const badLogin = await auth.loginWithPassword({
        email: 'engineer@nexus.dev',
        password: 'WrongPassword123!',
      });
      assert.equal(badLogin, null);

      // Valid login creates opaque session token that verifies cleanly
      const goodLogin = await auth.loginWithPassword({
        email: 'engineer@nexus.dev',
        password: 'CorrectHorseBatteryStaple!99',
        ipAddress: '127.0.0.1',
        userAgent: 'RegressionSuite/1.0',
      });
      assert.ok(goodLogin);
      assert.ok(goodLogin.token.startsWith('nx_sess_'));

      const verified = await auth.verifySession(goodLogin.token);
      assert.ok(verified);
      assert.equal(verified.user.id, user.id);

      // Tampered or unknown token rejected
      assert.equal(await auth.verifySession(`${goodLogin.token}tampered`), null);
      assert.equal(await auth.verifySession('invalid_token'), null);

      // Session deletion immediately invalidates token
      const deleted = await auth.deleteSession(goodLogin.token);
      assert.equal(deleted, true);
      assert.equal(await auth.verifySession(goodLogin.token), null);

      // Direct Argon2id helper verification
      const hashed = await hashPassword('AnotherStrongSecret!42');
      assert.ok(hashed.startsWith('$argon2id$'));
      assert.equal(await verifyPassword(hashed, 'AnotherStrongSecret!42'), true);
      assert.equal(await verifyPassword(hashed, 'wrong'), false);
    } finally {
      store.close();
    }

    // Account switch & multi-tab logout sync in NexusContext & App
    const contextSrc = readProjectFile('src/context/NexusContext.tsx');
    const appSrc = readProjectFile('src/App.tsx');
    assert.ok(contextSrc.includes('if (prevUidRef.current !== nextUid)'));
    assert.ok(contextSrc.includes('BroadcastChannel(AUTH_SYNC_CHANNEL)'));
    assert.ok(contextSrc.includes("window.addEventListener('storage'"));
    assert.ok(appSrc.includes('!authReady || (user && !workspacesLoaded)'));
  });

  test('14. Live Express & Socket.IO server authorization boundaries (port 3000)', async () => {
    // Health endpoint returns ok
    const healthResp = await fetch(`${BASE_URL}/api/health`);
    assert.equal(healthResp.status, 200);
    const healthJson = (await healthResp.json()) as { status: string };
    assert.equal(healthJson.status, 'ok');

    // Admin metrics requires valid Firebase auth & platform admin role
    const unauthMetrics = await fetch(`${BASE_URL}/api/admin/metrics`);
    assert.equal(unauthMetrics.status, 401);

    const forgedMetrics = await fetch(`${BASE_URL}/api/admin/metrics`, {
      headers: { Authorization: 'Bearer forged.jwt.token' },
    });
    assert.equal(forgedMetrics.status, 401);

    // Attachment upload & download reject unauthenticated callers
    const unauthUpload = await fetch(`${BASE_URL}/api/attachments/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: 'ws_other',
        taskId: 'tsk_1',
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        base64Data: Buffer.from('secret').toString('base64'),
      }),
    });
    assert.equal(unauthUpload.status, 401);

    const unauthDownload = await fetch(`${BASE_URL}/api/attachments/file/ws_other/secret.txt`);
    assert.equal(unauthDownload.status, 401);

    // Socket.IO rejects unauthenticated connections
    await new Promise<void>((resolve, reject) => {
      const sock = ioClient(BASE_URL, {
        transports: ['websocket', 'polling'],
        reconnection: false,
        timeout: 4000,
      });
      const timer = setTimeout(() => {
        sock.close();
        reject(new Error('Timed out waiting for unauthorized Socket.IO rejection'));
      }, 4500);

      sock.on('connect', () => {
        clearTimeout(timer);
        sock.close();
        reject(new Error('Unauthenticated Socket.IO client should not connect'));
      });

      sock.on('connect_error', (err) => {
        clearTimeout(timer);
        sock.close();
        try {
          assert.match(err.message, /UNAUTHORIZED/i);
          resolve();
        } catch (assertionErr) {
          reject(assertionErr);
        }
      });
    });
  });

  test('15. Firestore security rules enforce strict RBAC, ownership, and invite transitions', () => {
    const rulesSrc = readProjectFile('firestore.rules');
    assert.ok(rulesSrc.includes("function isWorkspaceOwner(workspaceId)"));
    assert.ok(rulesSrc.includes("function isWorkspaceAdmin(workspaceId)"));
    assert.ok(rulesSrc.includes("function isWorkspaceManager(workspaceId)"));
    assert.ok(rulesSrc.includes("function isWorkspaceContributor(workspaceId)"));
    assert.ok(rulesSrc.includes("workspaceRole(workspaceId) in ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER']"));
    assert.ok(rulesSrc.includes("workspaceRole(workspaceId) in ['OWNER', 'ADMIN', 'MANAGER']"));
    assert.ok(rulesSrc.includes('match /user_invitations/{inviteId}'));
    assert.ok(rulesSrc.includes('match /user_directory/{emailHash}'));
    // Ensure non-admin roles cannot delete tasks/columns/boards/projects/subtasks/comments/attachments/labels
    assert.doesNotMatch(
      rulesSrc,
      /allow delete:[^\n]*isWorkspaceContributor/
    );
    assert.doesNotMatch(
      rulesSrc,
      /allow delete:[^\n]*isWorkspaceManager/
    );
    // Ensure standard MEMBER (contributor) cannot update tasks or subtasks directly
    const taskBlockMatch = rulesSrc.match(
      /match \/tasks\/\{taskId\}\s*\{[\s\S]*?allow update:([\s\S]*?)allow delete:/
    );
    assert.ok(taskBlockMatch && taskBlockMatch[1]);
    assert.ok(taskBlockMatch[1].includes('isWorkspaceManager(workspaceId)'));
    assert.doesNotMatch(taskBlockMatch[1], /isWorkspaceContributor/);
  });

  test('16. useWorkspaceData relational join & workspaceId strict tenant isolation', () => {
    // filterByWorkspaceIsolation rejects foreign workspace records
    const mixed = [
      { id: 'p1', workspaceId: 'ws_a', name: 'Alpha' },
      { id: 'p2', workspaceId: 'ws_b', name: 'Foreign Leak' },
    ];
    const isolated = filterByWorkspaceIsolation('ws_a', mixed);
    assert.equal(isolated.length, 1);
    assert.equal(isolated[0].id, 'p1');

    // buildWorkspaceRelationalJoin joins members, projects, boards, columns, tasks, and labels strictly within ws_a
    const joined = buildWorkspaceRelationalJoin({
      workspaceId: 'ws_a',
      workspace: {
        id: 'ws_a',
        name: 'Alpha Space',
        slug: 'alpha',
        ownerId: 'u_owner',
        memberUids: ['u_owner', 'u_member'],
      },
      members: [
        {
          id: 'u_owner',
          uid: 'u_owner',
          workspaceId: 'ws_a',
          displayName: 'Owner',
          role: 'OWNER',
          memberUids: ['u_owner', 'u_member'],
        },
        {
          id: 'u_member',
          uid: 'u_member',
          workspaceId: 'ws_a',
          displayName: 'Invited Member',
          role: 'GUEST' as never,
          memberUids: ['u_owner', 'u_member'],
        },
        {
          id: 'u_foreign',
          uid: 'u_foreign',
          workspaceId: 'ws_b',
          displayName: 'Foreign Member',
          role: 'ADMIN',
          memberUids: ['u_foreign'],
        },
      ],
      invitations: [],
      labels: [
        { id: 'lbl_1', workspaceId: 'ws_a', name: 'Core', color: '#6366F1', memberUids: ['u_owner', 'u_member'] },
      ],
      projects: [
        {
          id: 'prj_1',
          workspaceId: 'ws_a',
          key: 'AL',
          name: 'Alpha Launch',
          color: '#6366F1',
          status: 'ACTIVE',
          priority: 'HIGH',
          ownerId: 'u_owner',
          memberUids: ['u_owner', 'u_member'],
        },
        {
          id: 'prj_leak',
          workspaceId: 'ws_b',
          key: 'BK',
          name: 'Secret Workspace B',
          color: '#DC2626',
          status: 'ACTIVE',
          priority: 'HIGH',
          ownerId: 'u_foreign',
          memberUids: ['u_foreign'],
        },
      ],
      boards: [
        {
          id: 'brd_1',
          workspaceId: 'ws_a',
          projectId: 'prj_1',
          name: 'Main Board',
          isDefault: true,
          position: 0,
          memberUids: ['u_owner', 'u_member'],
        },
      ],
      columns: [
        {
          id: 'col_done',
          workspaceId: 'ws_a',
          projectId: 'prj_1',
          boardId: 'brd_1',
          name: 'Done',
          color: '#16A34A',
          position: 0,
          isDoneState: true,
          memberUids: ['u_owner', 'u_member'],
        },
      ],
      tasks: [
        {
          id: 'tsk_1',
          workspaceId: 'ws_a',
          projectId: 'prj_1',
          boardId: 'brd_1',
          columnId: 'col_done',
          sequenceNumber: 1,
          taskKey: 'AL-1',
          title: 'Joined Task',
          priority: 'HIGH',
          position: 0,
          assigneeId: 'u_member',
          creatorId: 'u_owner',
          labelIds: ['lbl_1'],
          version: 1,
          memberUids: ['u_owner', 'u_member'],
        },
        {
          id: 'tsk_leak',
          workspaceId: 'ws_b',
          projectId: 'prj_leak',
          boardId: 'brd_1',
          columnId: 'col_done',
          sequenceNumber: 9,
          taskKey: 'BK-9',
          title: 'Leaked Task',
          priority: 'URGENT',
          position: 0,
          creatorId: 'u_foreign',
          labelIds: [],
          version: 1,
          memberUids: ['u_foreign'],
        },
      ],
      activityLogs: [],
      widgets: [],
    });

    assert.equal(joined.members.length, 2);
    assert.equal(joined.membersByUid['u_member']?.role, 'VIEWER');
    assert.equal(joined.membersByUid['u_foreign'], undefined);
    assert.equal(joined.projects.length, 1);
    assert.equal(joined.joinedProjects[0].ownerMember?.displayName, 'Owner');
    assert.equal(joined.joinedProjects[0].taskCount, 1);
    assert.equal(joined.joinedProjects[0].completedTaskCount, 1);
    assert.equal(joined.joinedTasks.length, 1);
    assert.equal(joined.joinedTasks[0].projectKey, 'AL');
    assert.equal(joined.joinedTasks[0].columnName, 'Done');
    assert.equal(joined.joinedTasks[0].columnIsDone, true);
    assert.equal(joined.joinedTasks[0].assigneeMember?.displayName, 'Invited Member');
    assert.equal(joined.joinedTasks[0].taskLabels[0]?.name, 'Core');
  });

  test('17. workspacesLoaded hydration gate & live workspace hydrate/members endpoints enforce auth', async () => {
    const contextSrc = readProjectFile('src/context/NexusContext.tsx');
    const hookSrc = readProjectFile('src/hooks/useWorkspaceData.ts');

    // Verify workspacesLoaded waits for BOTH workspacesIndexLoaded AND hydratedWorkspaceId === activeWorkspaceId
    assert.ok(contextSrc.includes('useWorkspaceData({'));
    assert.ok(contextSrc.includes('hydratedWorkspaceId === activeWorkspaceId'));
    assert.ok(contextSrc.includes('workspacesLoaded:waiting_for_relational_hydration'));
    assert.ok(contextSrc.includes('workspacesLoaded:resolved'));
    assert.ok(hookSrc.includes('/api/workspaces/${encodeURIComponent(wsId)}/hydrate'));

    // Unauthenticated & forged-token requests to new workspace hydration endpoints must return 401
    const unauthHydrate = await fetch(`${BASE_URL}/api/workspaces/ws_test_123/hydrate`);
    assert.equal(unauthHydrate.status, 401);

    const forgedHydrate = await fetch(`${BASE_URL}/api/workspaces/ws_test_123/hydrate`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(forgedHydrate.status, 401);

    const unauthMembers = await fetch(`${BASE_URL}/api/workspaces/ws_test_123/members`);
    assert.equal(unauthMembers.status, 401);
  });

  test('18. Centralized canAccess(role, action, scope) enforces RBAC, workspace isolation, and UI denied feedback', async () => {
    // Role-based action + scope checks
    assert.equal(canAccess('OWNER', 'delete', 'workspace'), true);
    assert.equal(canAccess('ADMIN', 'delete', 'workspace'), false);
    assert.equal(canAccess('ADMIN', 'invite', 'member'), true);
    assert.equal(canAccess('MANAGER', 'invite', 'member'), true);
    assert.equal(canAccess('MEMBER', 'invite', 'member'), false);
    assert.equal(canAccess('MANAGER', 'create', 'task'), true);
    assert.equal(canAccess('MANAGER', 'update', 'task'), true);
    assert.equal(canAccess('MEMBER', 'create', 'task'), false);
    assert.equal(canAccess('MEMBER', 'update', 'task'), false);
    assert.equal(canAccess('VIEWER', 'create', 'task'), false);
    assert.equal(canAccess('VIEWER', 'update', 'task'), false);
    assert.equal(canAccess('VIEWER', 'read', 'workspace'), true);
    assert.equal(canAccess('VIEWER', 'upload', 'attachment'), false);

    // Every deletion scope requires Admin or Owner (Workspace delete requires Owner)
    for (const scope of ['project', 'board', 'column', 'task', 'comment', 'attachment', 'label', 'member'] as const) {
      assert.equal(canAccess('OWNER', 'delete', scope), true, `OWNER should delete ${scope}`);
      assert.equal(canAccess('ADMIN', 'delete', scope), true, `ADMIN should delete ${scope}`);
      assert.equal(canAccess('MANAGER', 'delete', scope), false, `MANAGER must NOT delete ${scope}`);
      assert.equal(canAccess('MEMBER', 'delete', scope), false, `MEMBER must NOT delete ${scope}`);
      assert.equal(canAccess('VIEWER', 'delete', scope), false, `VIEWER must NOT delete ${scope}`);
    }

    // Workspace-level data isolation blocks cross-workspace access even for OWNER
    assert.equal(
      canAccess('OWNER', 'read', 'workspace', {
        isMember: true,
        workspaceId: 'ws_alpha',
        resourceWorkspaceId: 'ws_beta',
      }),
      false
    );
    assert.equal(
      canAccess('OWNER', 'update', {
        scope: 'task',
        isMember: true,
        workspaceId: 'ws_alpha',
        resourceWorkspaceId: 'ws_beta',
      }),
      false
    );
    assert.equal(
      canAccess('OWNER', 'read', 'project', {
        isMember: false,
        workspaceId: 'ws_alpha',
        resourceWorkspaceId: 'ws_alpha',
      }),
      false
    );

    // Platform admin isolation
    assert.equal(canAccess('OWNER', 'read', 'admin', { isPlatformAdmin: false }), false);
    assert.equal(canAccess('VIEWER', 'read', 'admin', { isPlatformAdmin: true }), true);

    // Denied evaluation provides clear reason string
    const deniedDecision = evaluateAccess('VIEWER', 'create', 'project', {
      isMember: true,
      workspaceId: 'ws_alpha',
      resourceWorkspaceId: 'ws_alpha',
    });
    assert.equal(deniedDecision.allowed, false);
    assert.match(deniedDecision.reason || '', /Viewer role cannot create project/i);

    const caps = getWorkspaceCapabilities('MANAGER', {
      isMember: true,
      workspaceId: 'ws_alpha',
      resourceWorkspaceId: 'ws_alpha',
    });
    assert.equal(caps['member:invite'], true);
    assert.equal(caps['task:create'], true);
    assert.equal(caps['task:update'], true);
    assert.equal(caps['task:delete'], false);
    assert.equal(caps['workspace:delete'], false);

    // Explicit capability mappings (EDIT_TASK, DELETE_WORKSPACE, ADD_TASK, etc.)
    assert.ok(ROLE_CAPABILITIES.OWNER.has('DELETE_WORKSPACE'));
    assert.equal(ROLE_CAPABILITIES.ADMIN.has('DELETE_WORKSPACE'), false);
    assert.equal(hasCapability('OWNER', 'EDIT_TASK'), true);
    assert.equal(hasCapability('ADMIN', 'EDIT_TASK'), true);
    assert.equal(hasCapability('MANAGER', 'EDIT_TASK'), true);
    assert.equal(hasCapability('MEMBER', 'EDIT_TASK'), false);
    assert.equal(hasCapability('MEMBER', 'CREATE_TASK'), false);
    assert.equal(hasCapability('MEMBER', 'ADD_TASK'), false);
    assert.equal(hasCapability('MANAGER', 'CREATE_TASK'), true);
    assert.equal(hasCapability('MANAGER', 'ADD_TASK'), true);
    assert.equal(hasCapability('VIEWER', 'EDIT_TASK'), false);
    assert.equal(canAccess('MANAGER', 'EDIT_TASK', 'task'), true);
    assert.equal(canAccess('MEMBER', 'EDIT_TASK', 'task'), false);
    assert.equal(canAccess('VIEWER', 'EDIT_TASK', 'task'), false);
    assert.equal(canAccess('OWNER', 'DELETE_WORKSPACE', 'workspace'), true);
    assert.equal(canAccess('ADMIN', 'DELETE_WORKSPACE', 'workspace'), false);
    assert.equal(canAccess('Owner', 'DELETE_WORKSPACE', 'workspace'), true);
    assert.equal(canAccess('Admin', 'ADD_TASK', 'task'), true);
    assert.equal(canAccess('Manager', 'ADD_TASK', 'task'), true);
    assert.equal(canAccess('Manager', 'add', 'task'), true);
    assert.equal(canAccess('Member', 'ADD_TASK', 'task'), false);
    assert.equal(canAccess('Member', 'add', 'task'), false);
    assert.equal(canAccess('Viewer', 'EDIT_TASK', 'task'), false);
    assert.ok(getWorkspaceCapabilityList('MANAGER').includes('INVITE_MEMBER'));
    assert.ok(getWorkspaceCapabilityList('MANAGER').includes('ADD_TASK'));

    // Server, Context, and UI wiring verification
    const serverSrc = readProjectFile('server.ts');
    const contextSrc = readProjectFile('src/context/NexusContext.tsx');
    const shellSrc = readProjectFile('src/components/layout/AppShell.tsx');
    const projectsSrc = readProjectFile('src/components/projects/ProjectsView.tsx');
    const kanbanSrc = readProjectFile('src/components/kanban/KanbanView.tsx');

    assert.ok(fs.existsSync(path.resolve(ROOT, 'src/lib/auth/rbac.ts')));
    assert.ok(serverSrc.includes('./src/lib/auth/rbac.ts'));
    assert.ok(contextSrc.includes('../lib/auth/rbac'));
    assert.ok(contextSrc.includes('hasCapability'));
    assert.ok(serverSrc.includes("app.get('/api/workspaces/:workspaceId/access'"));
    assert.ok(serverSrc.includes('evaluateAccess('));
    assert.ok(contextSrc.includes('guardAccess'));
    assert.ok(contextSrc.includes('accessDeniedNotice'));
    assert.ok(shellSrc.includes('accessDeniedNotice'));
    assert.ok(projectsSrc.includes("guardAccess('create', 'project')"));
    assert.ok(kanbanSrc.includes("guardAccess('update', 'task'"));

    // Live /api/workspaces/:workspaceId/access rejects unauthenticated & forged callers
    const unauthAccess = await fetch(`${BASE_URL}/api/workspaces/ws_test_123/access?action=read&scope=workspace`);
    assert.equal(unauthAccess.status, 401);

    const forgedAccess = await fetch(`${BASE_URL}/api/workspaces/ws_test_123/access?action=create&scope=task`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(forgedAccess.status, 401);
  });

  test('19. No-op Save Changes prevention across TaskDrawer, nexusService, ProjectsView, and WorkspaceView', () => {
    const sampleTask = {
      id: 'tsk_1',
      workspaceId: 'ws_1',
      projectId: 'prj_1',
      boardId: 'brd_1',
      columnId: 'col_1',
      sequenceNumber: 1,
      taskKey: 'NX-1',
      title: 'Harden RBAC',
      description: 'Verify rules',
      priority: 'HIGH' as const,
      position: 1000,
      startDate: '2026-11-01',
      dueDate: '2026-11-10',
      estimatedHours: 6,
      assigneeId: 'u_1',
      assigneeName: 'Alice',
      creatorId: 'u_owner',
      labelIds: ['lbl_b', 'lbl_a'],
      version: 2,
      memberUids: ['u_owner', 'u_1'],
    };

    // Identical values (even with extra whitespace, equivalent numeric hours, reordered labels) => no change
    assert.equal(
      hasTaskFormChanges(sampleTask, {
        title: '  Harden RBAC ',
        description: 'Verify rules  ',
        priority: 'HIGH',
        columnId: 'col_1',
        assigneeId: 'u_1',
        startDate: '2026-11-01',
        dueDate: '2026-11-10',
        estimatedHours: '6.0',
        labelIds: ['lbl_a', 'lbl_b'],
      }),
      false
    );

    // Changing a single field triggers change detection
    assert.equal(
      hasTaskFormChanges(sampleTask, {
        title: 'Harden RBAC v2',
        description: 'Verify rules',
        priority: 'HIGH',
        columnId: 'col_1',
        assigneeId: 'u_1',
        startDate: '2026-11-01',
        dueDate: '2026-11-10',
        estimatedHours: '6',
        labelIds: ['lbl_b', 'lbl_a'],
      }),
      true
    );

    // extractChangedTaskFields skips DB write when no fields changed
    const noOpDiff = extractChangedTaskFields(sampleTask, {
      title: 'Harden RBAC',
      description: 'Verify rules',
      priority: 'HIGH',
      columnId: 'col_1',
      assigneeId: 'u_1',
      assigneeName: 'Alice',
      startDate: '2026-11-01',
      dueDate: '2026-11-10',
      estimatedHours: 6,
      labelIds: ['lbl_a', 'lbl_b'],
    });
    assert.equal(noOpDiff.hasChanges, false);
    assert.deepEqual(noOpDiff.changedFields, {});

    // When priority changes, only priority is extracted
    const changedDiff = extractChangedTaskFields(sampleTask, {
      title: 'Harden RBAC',
      priority: 'URGENT',
      labelIds: ['lbl_a', 'lbl_b'],
    });
    assert.equal(changedDiff.hasChanges, true);
    assert.deepEqual(changedDiff.changedFields, { priority: 'URGENT' });

    // Initial snapshot tracking & comparison
    const openedSnapshot = buildTaskFormSnapshot(sampleTask);
    assert.equal(hasTaskSnapshotChanges(openedSnapshot, { ...openedSnapshot }), false);
    assert.equal(
      hasTaskSnapshotChanges(openedSnapshot, { ...openedSnapshot, estimatedHours: '' }),
      true
    );

    // Clearing estimatedHours is extracted as a real change
    const clearHoursDiff = extractChangedTaskFields(sampleTask, {
      estimatedHours: undefined,
    });
    assert.equal(clearHoursDiff.hasChanges, true);
    assert.ok('estimatedHours' in clearHoursDiff.changedFields);

    // Project edit form diff detection
    const sampleProject = {
      id: 'prj_1',
      workspaceId: 'ws_1',
      key: 'NX',
      name: 'Core Launch',
      description: 'Main initiative',
      color: '#6366F1',
      status: 'ACTIVE' as const,
      priority: 'HIGH' as const,
      startDate: '2026-11-01',
      deadline: '2026-12-01',
      ownerId: 'u_owner',
      memberUids: ['u_owner'],
    };
    assert.equal(
      hasProjectFormChanges(sampleProject, {
        name: ' Core Launch ',
        description: 'Main initiative',
        color: '#6366F1',
        priority: 'HIGH',
        status: 'ACTIVE',
        startDate: '2026-11-01',
        deadline: '2026-12-01',
      }),
      false
    );
    assert.equal(
      hasProjectFormChanges(sampleProject, {
        name: 'Core Launch',
        description: 'Main initiative',
        color: '#6366F1',
        priority: 'URGENT',
        status: 'ACTIVE',
        startDate: '2026-11-01',
        deadline: '2026-12-01',
      }),
      true
    );

    // Wire-up checks across UI and service layers
    const drawerSrc = readProjectFile('src/components/kanban/TaskDrawer.tsx');
    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const projectsSrc = readProjectFile('src/components/projects/ProjectsView.tsx');
    const kanbanSrc = readProjectFile('src/components/kanban/KanbanView.tsx');
    const workspaceSrc = readProjectFile('src/components/workspace/WorkspaceView.tsx');

    assert.ok(drawerSrc.includes('buildTaskFormSnapshot('));
    assert.ok(drawerSrc.includes('hasTaskSnapshotChanges('));
    assert.ok(drawerSrc.includes("title: 'No changes detected'"));
    assert.ok(drawerSrc.includes('if (res.noChanges)'));
    assert.ok(drawerSrc.includes('disabled={saving || !hasChanges || !title.trim()}'));
    assert.ok(serviceSrc.includes('assertWorkspaceAccess('));
    assert.ok(serviceSrc.includes('extractChangedTaskFields(current, params.updates)'));
    assert.ok(serviceSrc.includes('if (!hasChanges)'));
    assert.ok(projectsSrc.includes('hasProjectFormChanges('));
    assert.ok(projectsSrc.includes('if (editingProject && !hasProjectChanges)'));
    assert.ok(kanbanSrc.includes("const canDeleteColumn = canAccess('delete', 'column')"));
    assert.ok(kanbanSrc.includes("title: 'No changes detected'"));
    assert.ok(workspaceSrc.includes("const canManageInvitations = canAccess('delete', 'member')"));
  });

  test('20. Team Activity Feed classification, 7-day momentum, contributor stats, grouping & CSV export', () => {
    const now = new Date(2026, 10, 30, 15, 0, 0).getTime();
    const yesterday = now - 26 * 60 * 60 * 1000;
    const threeDaysAgo = now - 3 * 24 * 60 * 60 * 1000;

    assert.equal(classifyActivityCategory({ action: 'TASK_MOVED', entityType: 'task' }), 'TASK');
    assert.equal(classifyActivityCategory({ action: 'COMMENT_ADDED', entityType: 'comment' }), 'COMMENT');
    assert.equal(classifyActivityCategory({ action: 'PROJECT_CREATED', entityType: 'project' }), 'PROJECT');
    assert.equal(classifyActivityCategory({ action: 'MEMBER_JOINED', entityType: 'member' }), 'TEAM');

    const enriched = enrichActivityLogs({
      nowMs: now,
      membersByUid: {
        u_1: {
          id: 'u_1',
          uid: 'u_1',
          workspaceId: 'ws_1',
          displayName: 'Alice Chen',
          avatarUrl: 'https://example.com/alice.png',
          role: 'ADMIN',
          memberUids: ['u_1', 'u_2'],
        },
      },
      projects: [
        {
          id: 'prj_1',
          workspaceId: 'ws_1',
          key: 'NX',
          name: 'Nexus Core',
          color: '#4F46E5',
          status: 'ACTIVE',
          priority: 'HIGH',
          ownerId: 'u_1',
          memberUids: ['u_1', 'u_2'],
        },
      ],
      tasks: [
        {
          id: 'tsk_1',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          columnId: 'col_1',
          sequenceNumber: 1,
          taskKey: 'NX-1',
          title: 'Deploy telemetry',
          priority: 'HIGH',
          position: 1000,
          creatorId: 'u_1',
          labelIds: [],
          version: 1,
          memberUids: ['u_1', 'u_2'],
        },
      ],
      logs: [
        {
          id: 'act_1',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          taskId: 'tsk_1',
          actorId: 'u_1',
          actorName: 'Alice',
          action: 'TASK_MOVED',
          entityType: 'task',
          entityId: 'tsk_1',
          summary: 'moved NX-1 to Done',
          memberUids: ['u_1', 'u_2'],
          createdAt: new Date(now - 30 * 60 * 1000).toISOString(),
        },
        {
          id: 'act_2',
          workspaceId: 'ws_1',
          taskId: 'tsk_1',
          actorId: 'u_2',
          actorName: 'Bob Patel',
          action: 'COMMENT_ADDED',
          entityType: 'comment',
          entityId: 'cmt_1',
          summary: 'commented on NX-1: "Ready for QA"',
          memberUids: ['u_1', 'u_2'],
          createdAt: new Date(yesterday).toISOString(),
        },
        {
          id: 'act_3',
          workspaceId: 'ws_1',
          actorId: 'u_1',
          actorName: 'Alice',
          action: 'MEMBER_JOINED',
          entityType: 'member',
          entityId: 'u_2',
          summary: 'joined the workspace',
          memberUids: ['u_1', 'u_2'],
          createdAt: new Date(threeDaysAgo).toISOString(),
        },
      ],
    });

    assert.equal(enriched.length, 3);
    assert.equal(enriched[0].actorDisplayName, 'Alice Chen');
    assert.equal(enriched[0].task?.taskKey, 'NX-1');
    assert.equal(enriched[0].project?.key, 'NX');

    // Category, timeframe, day, and search filters
    assert.equal(filterActivities(enriched, { category: 'COMMENT', nowMs: now }).length, 1);
    assert.equal(filterActivities(enriched, { timeframe: '24H', nowMs: now }).length, 1);
    assert.equal(filterActivities(enriched, { dayKey: toLocalDayKey(yesterday), nowMs: now }).length, 1);
    assert.equal(filterActivities(enriched, { search: 'ready for qa', nowMs: now }).length, 1);

    // Daily series + contributor breakdown + grouping + CSV
    const series = buildDailyActivitySeries(enriched, 7, now);
    assert.equal(series.length, 7);
    assert.equal(series.reduce((sum, pt) => sum + pt.total, 0), 3);

    const contributors = buildContributorStats(enriched);
    assert.equal(contributors[0].actorId, 'u_1');
    assert.equal(contributors[0].count, 2);
    assert.equal(contributors[0].sharePct, 67);

    const groups = groupActivitiesByDateBucket(enriched, now);
    assert.deepEqual(
      groups.map((g) => g.key),
      ['today', 'yesterday', 'this_week']
    );

    const csv = serializeActivityCsv(enriched);
    assert.ok(csv.startsWith('Timestamp,Actor,Category,Action,Summary,Project,Task'));
    assert.ok(csv.includes('Alice Chen'));
    assert.ok(csv.includes('"commented on NX-1: ""Ready for QA"""'));

    // Profile avatar overrides & explicit clearing-to-initials handling
    const profileEnriched = enrichActivityLogs({
      nowMs: now,
      membersByUid: {
        u_1: {
          id: 'u_1',
          uid: 'u_1',
          workspaceId: 'ws_1',
          displayName: 'Alice Chen',
          avatarUrl: 'https://example.com/old-alice.png',
          role: 'ADMIN',
          memberUids: ['u_1', 'u_2'],
        },
        u_2: {
          id: 'u_2',
          uid: 'u_2',
          workspaceId: 'ws_1',
          displayName: 'Bob Patel',
          avatarUrl: 'https://example.com/bob.png',
          role: 'MEMBER',
          memberUids: ['u_1', 'u_2'],
        },
      },
      publicProfilesByUid: {
        u_1: {
          uid: 'u_1',
          displayName: 'Alice C.',
          avatarUrl: '/api/avatars/file/u_1_1700000000000.png',
        },
        u_2: {
          uid: 'u_2',
          displayName: 'Bob Patel',
          avatarUrl: '',
        },
      },
      projects: [],
      tasks: [],
      logs: [
        {
          id: 'act_p1',
          workspaceId: 'ws_1',
          actorId: 'u_1',
          actorName: 'Alice',
          action: 'TASK_CREATED',
          entityType: 'task',
          entityId: 'tsk_1',
          summary: 'created NX-1',
          memberUids: ['u_1', 'u_2'],
          createdAt: new Date(now).toISOString(),
        },
        {
          id: 'act_p2',
          workspaceId: 'ws_1',
          actorId: 'u_2',
          actorName: 'Bob',
          action: 'COMMENT_ADDED',
          entityType: 'comment',
          entityId: 'cmt_1',
          summary: 'commented on NX-1',
          memberUids: ['u_1', 'u_2'],
          createdAt: new Date(now - 60_000).toISOString(),
        },
      ],
    });
    assert.equal(profileEnriched[0].actorDisplayName, 'Alice C.');
    assert.equal(profileEnriched[0].actorAvatarUrl, '/api/avatars/file/u_1_1700000000000.png');
    assert.equal(profileEnriched[1].actorDisplayName, 'Bob Patel');
    assert.equal(profileEnriched[1].actorAvatarUrl, undefined);

    // UI wiring across TeamActivityFeed, TaskDrawer, AdminView, Primitives Avatar, and SettingsView
    const feedSrc = readProjectFile('src/components/activity/TeamActivityFeed.tsx');
    const workspaceSrc = readProjectFile('src/components/workspace/WorkspaceView.tsx');
    const dashboardSrc = readProjectFile('src/components/dashboard/DashboardView.tsx');
    const drawerSrc = readProjectFile('src/components/kanban/TaskDrawer.tsx');
    const adminSrc = readProjectFile('src/components/admin/AdminView.tsx');
    const primitivesSrc = readProjectFile('src/components/ui/Primitives.tsx');
    const settingsSrc = readProjectFile('src/components/settings/SettingsView.tsx');
    const serverSrc = readProjectFile('server.ts');

    assert.ok(feedSrc.includes('7-Day Activity Momentum'));
    assert.ok(feedSrc.includes('Contributor Breakdown'));
    assert.ok(feedSrc.includes('useActorProfiles('));
    assert.ok(workspaceSrc.includes('<TeamActivityFeed variant="full"'));
    assert.ok(dashboardSrc.includes('<TeamActivityFeed variant="compact"'));
    assert.ok(drawerSrc.includes('useActorProfiles('));
    assert.ok(drawerSrc.includes('<Avatar name={actor.displayName} src={actor.avatarUrl} size="xs" />'));
    assert.ok(adminSrc.includes('useActorProfiles('));
    assert.ok(adminSrc.includes('<Avatar name={actor.displayName} src={actor.avatarUrl} size="xs" />'));
    assert.ok(primitivesSrc.includes('onError={() => setImgFailed(true)}'));
    assert.ok(settingsSrc.includes('/api/avatars/upload'));
    assert.ok(serverSrc.includes("app.post('/api/avatars/upload'"));
  });

  test('21. Owner deleteBoard / deleteProject / deleteTask / deleteWorkspace list queries enforce memberUids array-contains without composite indexes', () => {
    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const rulesSrc = readProjectFile('firestore.rules');

    const deleteProjectFn = serviceSrc.match(/export async function deleteProject[\s\S]*?^export async function createBoard/m)?.[0] || '';
    const deleteBoardFn = serviceSrc.match(/export async function deleteBoard[\s\S]*?^export async function createColumn/m)?.[0] || '';
    const deleteTaskFn = serviceSrc.match(/export async function deleteTask[\s\S]*?^export async function addSubtask/m)?.[0] || '';
    const deleteWorkspaceFn = serviceSrc.match(/export async function deleteWorkspace[\s\S]*?^export async function deleteUserAccount/m)?.[0] || '';

    for (const [fnName, body] of [
      ['deleteProject', deleteProjectFn],
      ['deleteBoard', deleteBoardFn],
      ['deleteTask', deleteTaskFn],
      ['deleteWorkspace', deleteWorkspaceFn],
    ] as const) {
      assert.ok(body.includes('const callerUid = await assertWorkspaceAccess('), `${fnName} must resolve callerUid via assertWorkspaceAccess`);
      // Every getDocs inside delete functions must use query(..., where('memberUids', 'array-contains', callerUid))
      const getDocsCalls = body.match(/getDocs\([^\n]+/g) || [];
      assert.ok(getDocsCalls.length > 0, `${fnName} should contain getDocs calls`);
      for (const call of getDocsCalls) {
        assert.ok(
          call.includes("where('memberUids', 'array-contains', callerUid)"),
          `${fnName} getDocs query missing memberUids array-contains filter: ${call}`
        );
        // Must not mix boardId/projectId equality with memberUids array-contains (composite index hazard)
        assert.equal(
          call.includes("where('boardId'") || call.includes("where('projectId'"),
          false,
          `${fnName} should filter boardId/projectId client-side to avoid composite index requirements: ${call}`
        );
      }
    }

    assert.ok(rulesSrc.includes('(isWorkspaceOwner(workspaceId) && request.auth.uid in resource.data.memberUids)'));
  });

  test('22. Analytics computation, cross-filtering, and dark-safe Recharts tooltip/cursor configuration', () => {
    const now = new Date(2026, 10, 30, 12, 0, 0).getTime();
    const twoDaysAgo = new Date(now - 2 * 86400000).toISOString();
    const fiveDaysAgo = new Date(now - 5 * 86400000).toISOString();

    const result = computeWorkspaceAnalytics({
      projects: [
        {
          id: 'prj_1',
          workspaceId: 'ws_1',
          key: 'NX',
          name: 'Nexus Core',
          color: '#6366F1',
          status: 'ACTIVE',
          priority: 'HIGH',
          ownerId: 'u_1',
          memberUids: ['u_1', 'u_2'],
        },
      ],
      columns: [
        {
          id: 'col_todo',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          name: 'To Do',
          color: '#64748B',
          position: 0,
          isDoneState: false,
          memberUids: ['u_1', 'u_2'],
        },
        {
          id: 'col_done',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          name: 'Done',
          color: '#10B981',
          position: 1,
          isDoneState: true,
          memberUids: ['u_1', 'u_2'],
        },
      ],
      tasks: [
        {
          id: 'tsk_done',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          columnId: 'col_done',
          sequenceNumber: 1,
          taskKey: 'NX-1',
          title: 'Ship RBAC',
          priority: 'HIGH',
          position: 1000,
          estimatedHours: 4,
          assigneeId: 'u_1',
          assigneeName: 'Alice',
          creatorId: 'u_1',
          labelIds: [],
          version: 1,
          memberUids: ['u_1', 'u_2'],
          createdAt: fiveDaysAgo,
          completedAt: twoDaysAgo,
        },
        {
          id: 'tsk_overdue',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          columnId: 'col_todo',
          sequenceNumber: 2,
          taskKey: 'NX-2',
          title: 'Fix chart cursor',
          priority: 'URGENT',
          position: 2000,
          dueDate: '2026-11-25',
          estimatedHours: 2.5,
          assigneeId: 'u_2',
          assigneeName: 'Bob',
          creatorId: 'u_1',
          labelIds: [],
          version: 1,
          memberUids: ['u_1', 'u_2'],
          createdAt: twoDaysAgo,
        },
        {
          id: 'tsk_unassigned',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          columnId: 'col_todo',
          sequenceNumber: 3,
          taskKey: 'NX-3',
          title: 'Audit rules',
          priority: 'MEDIUM',
          position: 3000,
          estimatedHours: 1.5,
          creatorId: 'u_1',
          labelIds: [],
          version: 1,
          memberUids: ['u_1', 'u_2'],
          createdAt: twoDaysAgo,
        },
      ],
      members: [
        {
          id: 'u_1',
          uid: 'u_1',
          workspaceId: 'ws_1',
          displayName: 'Alice Chen',
          role: 'OWNER',
          memberUids: ['u_1', 'u_2'],
        },
        {
          id: 'u_2',
          uid: 'u_2',
          workspaceId: 'ws_1',
          displayName: 'Bob Patel',
          role: 'MEMBER',
          memberUids: ['u_1', 'u_2'],
        },
      ],
      filters: {
        projectId: 'ALL',
        rangeDays: 30,
        priorityFilter: 'ALL',
        statusScope: 'ALL',
        nowMs: now,
      },
    });

    assert.equal(result.metrics.totalTasks, 3);
    assert.equal(result.metrics.completed, 1);
    assert.equal(result.metrics.active, 2);
    assert.equal(result.metrics.overdue, 1);
    assert.equal(result.metrics.unassigned, 1);
    assert.equal(result.metrics.completionRate, 33);
    assert.equal(result.metrics.totalEstHours, 8);
    assert.equal(result.metrics.completedEstHours, 4);
    assert.equal(result.metrics.remainingEstHours, 4);
    assert.equal(result.velocitySeries.length, 10);
    assert.equal(result.focusTasks[0].task.taskKey, 'NX-2');
    assert.equal(result.focusTasks[0].isOverdue, true);
    assert.equal(result.focusTasks[0].daysOverdue, 5);
    assert.ok(result.productivityData.some((m) => m.uid === '__UNASSIGNED__' && m.total === 1));

    // Cross-filtering by priority preserves full priority breakdown counts while scoping tasks
    const urgentOnly = computeWorkspaceAnalytics({
      projects: [
        {
          id: 'prj_1',
          workspaceId: 'ws_1',
          key: 'NX',
          name: 'Nexus Core',
          color: '#6366F1',
          status: 'ACTIVE',
          priority: 'HIGH',
          ownerId: 'u_1',
          memberUids: ['u_1', 'u_2'],
        },
      ],
      columns: [
        {
          id: 'col_todo',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          name: 'To Do',
          color: '#64748B',
          position: 0,
          isDoneState: false,
          memberUids: ['u_1', 'u_2'],
        },
      ],
      tasks: [
        {
          id: 'tsk_overdue',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          columnId: 'col_todo',
          sequenceNumber: 2,
          taskKey: 'NX-2',
          title: 'Fix chart cursor',
          priority: 'URGENT',
          position: 2000,
          creatorId: 'u_1',
          labelIds: [],
          version: 1,
          memberUids: ['u_1', 'u_2'],
          createdAt: twoDaysAgo,
        },
        {
          id: 'tsk_low',
          workspaceId: 'ws_1',
          projectId: 'prj_1',
          boardId: 'brd_1',
          columnId: 'col_todo',
          sequenceNumber: 4,
          taskKey: 'NX-4',
          title: 'Cleanup docs',
          priority: 'LOW',
          position: 3000,
          creatorId: 'u_1',
          labelIds: [],
          version: 1,
          memberUids: ['u_1', 'u_2'],
          createdAt: twoDaysAgo,
        },
      ],
      members: [],
      filters: {
        projectId: 'ALL',
        rangeDays: 30,
        priorityFilter: 'URGENT',
        statusScope: 'ALL',
        nowMs: now,
      },
    });
    assert.equal(urgentOnly.metrics.totalTasks, 1);
    assert.equal(urgentOnly.priorityData.find((p) => p.priority === 'LOW')?.count, 1);

    // Ensure AnalyticsView & DashboardView never use bare Recharts Tooltip default white/gray cursor
    const analyticsSrc = readProjectFile('src/components/analytics/AnalyticsView.tsx');
    const dashboardSrc = readProjectFile('src/components/dashboard/DashboardView.tsx');
    const tooltipSrc = readProjectFile('src/components/analytics/ChartTooltip.tsx');

    assert.ok(analyticsSrc.includes('WorkspaceErrorState'));
    assert.ok(analyticsSrc.includes('cursor={barCursor}'));
    assert.ok(analyticsSrc.includes('cursor={areaCursor}'));
    assert.ok(analyticsSrc.includes('cursor={false}'));
    assert.ok(analyticsSrc.includes('activeBar={false}'));
    assert.ok(analyticsSrc.includes('<ChartTooltip'));
    assert.ok(dashboardSrc.includes('cursor={getAreaHoverCursor(isDark)}'));
    assert.ok(dashboardSrc.includes('<ChartTooltip'));
    assert.ok(tooltipSrc.includes('rgba(99, 102, 241, 0.08)'));
  });

  test('23. Clicking an unread notification in NotificationsView marks it as read cleanly', () => {
    const notificationsSrc = readProjectFile('src/components/notifications/NotificationsView.tsx');
    const rulesSrc = readProjectFile('firestore.rules');

    assert.ok(notificationsSrc.includes('handleNotificationClick'));
    assert.ok(notificationsSrc.includes('onClick={() => handleNotificationClick(item.id, item.isRead)}'));
    assert.ok(notificationsSrc.includes('if (currentlyRead || togglingId === id) return;'));
    assert.ok(notificationsSrc.includes('await handleToggleRead(id, true);'));
    assert.ok(notificationsSrc.includes('markNotificationRead(id, nextRead)'));
    assert.ok(rulesSrc.includes("incoming().diff(existing()).affectedKeys().hasOnly(['isRead'])"));
  });

  test('24. Registered platform user directory is not exposed in WorkspaceView or publicly listable in Firestore rules', () => {
    const workspaceSrc = readProjectFile('src/components/workspace/WorkspaceView.tsx');
    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const rulesSrc = readProjectFile('firestore.rules');

    assert.equal(workspaceSrc.includes('Quick-Add Registered Platform Users'), false);
    assert.equal(workspaceSrc.includes('fetchDiscoverableUsers'), false);
    assert.equal(workspaceSrc.includes('addWorkspaceMemberDirectly'), false);
    assert.equal(serviceSrc.includes('fetchDiscoverableUsers'), false);

    const usersPublicBlock =
      rulesSrc.match(/match \/users_public\/\{userId\}[\s\S]*?\n    \}/)?.[0] || '';
    assert.ok(usersPublicBlock.includes('allow list: if isAdmin();'));
    assert.equal(usersPublicBlock.includes('resource.data.isDiscoverable == true'), false);
  });

  test('25. Full interactive Guest Sandbox + Guest ID generator, Email/Password/Reset validation & Three.js login canvas', () => {
    // Email, display name, and password validators + strength evaluation
    assert.equal(validateEmail('invalid-email').valid, false);
    assert.equal(validateEmail('').valid, false);
    assert.equal(validateEmail('builder@nexus.dev').valid, true);

    assert.equal(validateDisplayName('A').valid, false);
    assert.equal(validateDisplayName('Aria Vance').valid, true);

    assert.equal(validatePassword('123', 'signin').valid, false);
    assert.equal(validatePassword('secret12', 'signin').valid, true);
    assert.equal(validatePassword('onlyletters', 'signup').valid, false);
    assert.equal(validatePassword('Nexus2026!', 'signup').valid, true);
    assert.equal(evaluatePasswordStrength('Nexus2026!').score, 4);
    assert.match(
      mapAuthErrorMessage({ code: 'auth/operation-not-allowed' }),
      /Firebase.*Console|Guest/i
    );

    // Unique Guest ID generation + OWNER-level Guest Demo Bundle
    const idA = generateGuestId();
    const idB = generateGuestId();
    assert.match(idA, /^guest_[a-z0-9]{8}$/);
    assert.match(idB, /^guest_[a-z0-9]{8}$/);
    assert.notEqual(idA, idB);

    const demo = createGuestDemoData(idA, 'Test Guest');
    assert.equal(demo.guestUid, idA);
    assert.equal(demo.workspace.id, 'ws_guest_preview');
    assert.equal(demo.workspace.ownerId, idA);
    assert.equal(demo.workspaceLinks[0].role, 'OWNER');
    assert.ok(demo.projects.length >= 3);
    assert.ok(demo.boards.length >= 3);
    assert.ok(demo.columns.length >= 6);
    assert.ok(demo.tasks.length >= 8);
    assert.ok(demo.notifications.some((n) => !n.isRead));
    assert.ok(demo.tasks.every((t) => t.workspaceId === demo.workspace.id));
    assert.ok(demo.widgets.length >= 4);

    // Full interactive Guest Sandbox mutations (non-read-only)
    const initialState = initGuestSandbox(idA);
    assert.equal(initialState.active, true);
    assert.equal(initialState.guestId, idA);
    assert.equal(initialState.publicProfile.uid, idA);

    const createdWsId = guestCreateWorkspaceWithStarterData({
      uid: idA,
      displayName: 'Test Guest',
      name: 'Guest Lab',
      description: 'Sandbox test workspace',
      withStarterProject: true,
    });
    const createdProj = guestCreateProject({
      workspaceId: createdWsId,
      ownerId: idA,
      ownerName: 'Test Guest',
      memberUids: [idA],
      key: 'GLAB',
      name: 'Alpha Test Project',
      color: '#6366F1',
      priority: 'HIGH',
    });
    const createdSnap = getGuestSandboxSnapshot();
    assert.ok(createdSnap);
    const defaultCol = createdSnap.columns.find((c) => c.boardId === createdProj.boardId);
    assert.ok(defaultCol);

    const createdTaskId = guestCreateTask({
      workspaceId: createdWsId,
      projectId: createdProj.projectId,
      projectKey: 'GLAB',
      boardId: createdProj.boardId,
      columnId: defaultCol.id,
      sequenceNumber: 1,
      title: 'Verify guest full edit mode',
      priority: 'HIGH',
      position: 0,
      creatorId: idA,
      creatorName: 'Test Guest',
      memberUids: [idA],
    });
    const updateRes = guestUpdateTaskWithVersionCheck({
      workspaceId: createdWsId,
      taskId: createdTaskId,
      expectedVersion: 1,
      updates: { title: 'Verified guest full edit mode' },
    });
    assert.equal(updateRes.conflict, false);
    assert.equal(updateRes.latestVersion, 2);

    const subtaskId = guestAddSubtask({
      workspaceId: createdWsId,
      taskId: createdTaskId,
      title: 'Check interactive subtask toggle',
      position: 0,
      memberUids: [idA],
    });
    guestToggleSubtask(createdWsId, createdTaskId, subtaskId, true);
    guestAddTaskComment({
      workspaceId: createdWsId,
      taskId: createdTaskId,
      taskKey: 'GLAB-1',
      authorId: idA,
      authorName: 'Test Guest',
      body: 'Sandbox comment saved cleanly.',
      memberUids: [idA],
    });
    const unreadNotif = initialState.notifications.find((n) => !n.isRead);
    assert.ok(unreadNotif);
    guestMarkNotificationRead(unreadNotif.id, true);

    const updatedSnap = getGuestSandboxSnapshot();
    assert.ok(updatedSnap);
    assert.equal(
      updatedSnap.tasks.find((t) => t.id === createdTaskId)?.title,
      'Verified guest full edit mode'
    );
    assert.equal(
      updatedSnap.subtasks.find((s) => s.id === subtaskId)?.isCompleted,
      true
    );
    assert.ok(updatedSnap.comments.some((c) => c.taskId === createdTaskId));
    assert.equal(
      updatedSnap.notifications.find((n) => n.id === unreadNotif.id)?.isRead,
      true
    );
    clearGuestSandbox();
    assert.equal(getGuestSandboxSnapshot(), null);

    // UI, Service & Context integration checks
    const authViewSrc = readProjectFile('src/components/auth/AuthView.tsx');
    const threeCanvasSrc = readProjectFile('src/components/auth/ThreeAuthCanvas.tsx');
    const contextSrc = readProjectFile('src/context/NexusContext.tsx');
    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const appSrc = readProjectFile('src/App.tsx');
    const shellSrc = readProjectFile('src/components/layout/AppShell.tsx');
    const actorProfilesSrc = readProjectFile('src/hooks/useActorProfiles.ts');
    const notificationsSrc = readProjectFile('src/components/notifications/NotificationsView.tsx');
    const settingsSrc = readProjectFile('src/components/settings/SettingsView.tsx');

    // Preserve Test 13 session-hydration expression in App.tsx
    assert.ok(appSrc.includes('!authReady || (user && !workspacesLoaded)'));
    assert.ok(appSrc.includes('!user && !isGuestMode'));

    // Guest mode wiring, Guest ID visibility & Firestore read guard
    assert.ok(contextSrc.includes('enterGuestMode'));
    assert.ok(contextSrc.includes('exitGuestMode'));
    assert.ok(contextSrc.includes('guestId'));
    assert.ok(contextSrc.includes('initGuestSandbox'));
    assert.ok(serviceSrc.includes('isGuestSandboxActive'));
    assert.ok(actorProfilesSrc.includes('if (!uidsKey || !user || isGuestMode)'));
    assert.ok(notificationsSrc.includes('markNotificationRead'));
    assert.ok(shellSrc.includes('Guest Sandbox'));
    assert.ok(shellSrc.includes('guestId'));
    assert.ok(shellSrc.includes('exitGuestMode'));
    assert.ok(settingsSrc.includes('guestId'));

    // Three.js WebGL disposal, software-WebGL pacing, reduced-motion fallback & AuthView flows
    assert.ok(threeCanvasSrc.includes('StaticArchitecturalFallback'));
    assert.ok(threeCanvasSrc.includes('isSoftwareGl'));
    assert.ok(threeCanvasSrc.includes('renderer.dispose()'));
    assert.ok(threeCanvasSrc.includes('RoomEnvironment'));
    assert.ok(authViewSrc.includes('ThreeAuthCanvas'));
    assert.ok(authViewSrc.includes('MagneticActionButton'));
    assert.ok(authViewSrc.includes('FloatingField'));
    assert.ok(authViewSrc.includes('Test as Guest'));
    assert.ok(authViewSrc.includes('Forgot password?'));
  });

  test('26. Updating displayName or avatarUrl propagates to workspace members & resolves live across Workspace, Dashboard, Kanban & TaskDrawer', () => {
    const guestId = generateGuestId();
    initGuestSandbox(guestId);
    guestUpdateUserPublicProfile(guestId, { displayName: 'Fahim Updated' });
    const snap = getGuestSandboxSnapshot();
    assert.ok(snap);
    assert.equal(snap.publicProfile.displayName, 'Fahim Updated');
    assert.equal(snap.members.find((m) => m.uid === guestId)?.displayName, 'Fahim Updated');
    clearGuestSandbox();

    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const rulesSrc = readProjectFile('firestore.rules');
    const workspaceSrc = readProjectFile('src/components/workspace/WorkspaceView.tsx');
    const dashboardSrc = readProjectFile('src/components/dashboard/DashboardView.tsx');
    const kanbanSrc = readProjectFile('src/components/kanban/KanbanView.tsx');
    const drawerSrc = readProjectFile('src/components/kanban/TaskDrawer.tsx');

    // nexusService propagates displayName/avatarUrl to Firebase Auth + workspaces/*/members/{uid}
    assert.ok(serviceSrc.includes('updateProfile(auth.currentUser'));
    assert.ok(serviceSrc.includes("doc(db, `workspaces/${wsId}/members`, uid)"));

    // Firestore rules allow self-service displayName/avatarUrl sync without role escalation
    const memberRuleBlock =
      rulesSrc.match(/match \/members\/\{memberId\}[\s\S]*?\n      \}/)?.[0] || '';
    assert.ok(memberRuleBlock.includes('memberId == request.auth.uid'));
    assert.ok(memberRuleBlock.includes('incoming().role == existing().role'));
    assert.ok(memberRuleBlock.includes("affectedKeys().hasOnly(['displayName', 'avatarUrl'])"));

    // UI views resolve member names/avatars live via useActorProfiles
    assert.ok(workspaceSrc.includes('useActorProfiles'));
    assert.ok(workspaceSrc.includes('resolveActor(m.uid, m.displayName)'));
    assert.ok(dashboardSrc.includes('useActorProfiles'));
    assert.ok(kanbanSrc.includes('useActorProfiles'));
    assert.ok(drawerSrc.includes('resolveActor(assigneeMember.uid, assigneeMember.displayName)'));
  });

  test('27. Unlimited multi-person batch invitations: email parser, Guest Sandbox batching & chunked Firestore service', () => {
    const parsed = parseBulkInviteEmails(
      'Alice <Alice@Company.com>, bob@company.com; charlie@company.com\ndave@company.com not-an-email bob@company.com',
      ['existing@company.com']
    );
    assert.deepEqual(parsed.validEmails, [
      'alice@company.com',
      'bob@company.com',
      'charlie@company.com',
      'dave@company.com',
    ]);
    assert.deepEqual(parsed.invalidTokens, ['not-an-email']);
    assert.equal(parsed.duplicateCount, 1);

    // Ensure no upper cap on parsed or dispatched batch invitations
    const manyEmails = Array.from({ length: 260 }, (_, i) => `member${i}@nexus-team.dev`);
    const manyParsed = parseBulkInviteEmails(manyEmails.join(', '));
    assert.equal(manyParsed.validEmails.length, 260);

    const guestId = generateGuestId();
    const state = initGuestSandbox(guestId);
    const ws = state.workspaces[0];
    const batchRes = guestSendWorkspaceInvitationsBatch({
      workspaceId: ws.id,
      workspaceName: ws.name,
      workspaceSlug: ws.slug,
      emails: [
        state.members[0].email || `${guestId}@guest.nexus`,
        'bad-address',
        ...manyEmails.slice(0, 120),
      ],
      actorRole: 'OWNER',
      role: 'MEMBER',
      invitedByUid: guestId,
      invitedByName: 'Guest Owner',
      currentMemberUids: ws.memberUids,
      currentMembers: state.members,
      existingInvitations: state.invitations,
    });
    assert.equal(batchRes.sent.length, 120);
    assert.equal(batchRes.skipped.length, 2);
    const afterSnap = getGuestSandboxSnapshot();
    assert.ok(afterSnap);
    assert.equal(afterSnap.invitations.length, 120);
    clearGuestSandbox();

    const serviceSrc = readProjectFile('src/lib/nexusService.ts');
    const workspaceSrc = readProjectFile('src/components/workspace/WorkspaceView.tsx');
    assert.ok(serviceSrc.includes('export async function sendWorkspaceInvitationsBatch'));
    assert.ok(serviceSrc.includes('await commitOperationsInChunks(ops);'));
    assert.ok(workspaceSrc.includes('sendWorkspaceInvitationsBatch'));
    assert.ok(workspaceSrc.includes('parseBulkInviteEmails'));
    assert.ok(workspaceSrc.includes('Bulk Paste'));
    assert.ok(workspaceSrc.includes('Copy All Links'));
  });
});
