import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { deleteUser, updateProfile, type User } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  canChangeMemberRole,
  canInviteWithRole,
  canRemoveWorkspaceMember,
  evaluateAccess,
  normalizeInvitableRole,
  normalizeWorkspaceRole,
  type AccessAction,
  type AccessScope,
} from './rbac';
import { createId, slugify } from './utils';
import { extractChangedTaskFields } from './taskDiff';
import {
  guestAddSubtask,
  guestAddTaskComment,
  guestAddTaskDependency,
  guestCreateBoard,
  guestCreateColumn,
  guestCreateLabel,
  guestCreateProject,
  guestCreateTask,
  guestCreateWorkspaceWithStarterData,
  guestDeleteBoard,
  guestDeleteColumn,
  guestDeleteProject,
  guestDeleteSubtask,
  guestDeleteTask,
  guestDeleteTaskAttachment,
  guestDeleteWorkspace,
  guestExpireInvitation,
  guestLogActivity,
  guestMarkAllNotificationsRead,
  guestMarkNotificationRead,
  guestRecordTaskAttachment,
  guestRemoveTaskDependency,
  guestRemoveWorkspaceMember,
  guestRevokeInvitation,
  guestSendNotification,
  guestSendWorkspaceInvitation,
  guestSendWorkspaceInvitationsBatch,
  guestToggleDashboardWidget,
  guestToggleSubtask,
  guestTransferWorkspaceOwnership,
  guestUpdateColumn,
  guestUpdateProject,
  guestUpdateTaskWithVersionCheck,
  guestUpdateUserPrivateSettings,
  guestUpdateUserPublicProfile,
  guestUpdateWorkspaceDetails,
  guestUpdateWorkspaceMemberRole,
  isGuestSandboxActive,
  isGuestSandboxNotification,
  isGuestSandboxUid,
  isGuestSandboxWorkspace,
} from './guestSandbox';
import type {
  Attachment,
  Board,
  Column,
  DashboardWidget,
  DependencyType,
  InvitableRole,
  Invitation,
  Label,
  NotificationType,
  Priority,
  Project,
  ProjectStatus,
  Task,
  ThemePreference,
  UserDirectoryEntry,
  UserInvitationRecord,
  UserPrivate,
  UserPublic,
  Workspace,
  WorkspaceManifest,
  WorkspaceMember,
  WorkspaceRole,
} from '../types/nexus';

const BOOTSTRAP_ADMIN_EMAIL = 'mhfahim4504@gmail.com';
const DEFAULT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function assertWorkspaceAccess(
  workspaceId: string,
  action: AccessAction,
  scope: AccessScope
): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required before modifying workspace data.');
  }
  const isBootstrapAdmin =
    currentUser.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL && currentUser.emailVerified;
  const memberSnap = await getDoc(doc(db, `workspaces/${workspaceId}/members`, currentUser.uid));
  if (!memberSnap.exists()) {
    if (isBootstrapAdmin) return currentUser.uid;
    throw new Error('Access denied: you are not an active member of this workspace.');
  }
  const memberData = memberSnap.data() as WorkspaceMember;
  const decision = evaluateAccess(memberData.role, action, scope, {
    isMember: true,
    workspaceId: memberData.workspaceId || workspaceId,
    resourceWorkspaceId: workspaceId,
  });
  if (!decision.allowed) {
    throw new Error(
      decision.reason || `Permission denied: ${memberData.role} role cannot ${action} ${scope} resources.`
    );
  }
  return currentUser.uid;
}

export async function hashEmail(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function commitOperationsInChunks(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>
) {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    await batch.commit();
  }
}

async function registerManifestPaths(
  workspaceId: string,
  memberUids: string[],
  paths: string[]
) {
  if (paths.length === 0) return;
  try {
    const manifestRef = doc(db, `workspaces/${workspaceId}/meta`, 'manifest');
    await setDoc(
      manifestRef,
      {
        workspaceId,
        memberUids: memberUids.slice(0, 50),
        childPaths: arrayUnion(...paths),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal fallback; owner/admin reconciliation can rebuild manifest
  }
}

export async function syncUserProfileOnLogin(user: User): Promise<{
  publicProfile: UserPublic;
  privateProfile: UserPrivate;
  isAdmin: boolean;
}> {
  const pubPath = `users_public/${user.uid}`;
  const privPath = `users_private/${user.uid}`;

  let publicProfile: UserPublic;
  let privateProfile: UserPrivate;

  try {
    const pubRef = doc(db, 'users_public', user.uid);
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      const payload: Record<string, unknown> = {
        uid: user.uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Nexus Member').slice(0, 100),
        jobTitle: 'Product Engineer',
        bio: '',
        isDiscoverable: true,
        lastActiveAt: serverTimestamp(),
      };
      if (user.photoURL) payload.avatarUrl = user.photoURL.slice(0, 2000);
      await setDoc(pubRef, payload);
      publicProfile = {
        uid: user.uid,
        displayName: String(payload.displayName),
        jobTitle: 'Product Engineer',
        bio: '',
        avatarUrl: user.photoURL || undefined,
        isDiscoverable: true,
      };
    } else {
      await updateDoc(pubRef, {
        lastActiveAt: serverTimestamp(),
      });
      publicProfile = pubSnap.data() as UserPublic;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, pubPath);
  }

  try {
    const privRef = doc(db, 'users_private', user.uid);
    const privSnap = await getDoc(privRef);
    if (!privSnap.exists()) {
      const defaults = {
        uid: user.uid,
        email: (user.email || 'user@nexus.local').trim().toLowerCase().slice(0, 254),
        themePreference: 'DARK' as ThemePreference,
        reducedMotion: false,
        highContrast: false,
        keyboardShortcuts: true,
        notificationPrefs: {
          inAppAssigned: true,
          inAppComments: true,
          inAppDeadlines: true,
          emailDigest: 'INSTANT',
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(privRef, defaults);
      privateProfile = {
        uid: defaults.uid,
        email: defaults.email,
        themePreference: defaults.themePreference,
        reducedMotion: defaults.reducedMotion,
        highContrast: defaults.highContrast,
        keyboardShortcuts: defaults.keyboardShortcuts,
        notificationPrefs: {
          inAppAssigned: true,
          inAppComments: true,
          inAppDeadlines: true,
          emailDigest: 'INSTANT',
        },
      };
    } else {
      privateProfile = privSnap.data() as UserPrivate;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, privPath);
  }

  // Upsert hashed email lookup entry so invitations by email recognize registered accounts safely
  if (user.email) {
    try {
      const emailHash = await hashEmail(user.email);
      const dirPayload: Record<string, unknown> = {
        emailHash,
        uid: user.uid,
        displayName: publicProfile.displayName.slice(0, 100),
        isDiscoverable: publicProfile.isDiscoverable !== false,
        updatedAt: serverTimestamp(),
      };
      if (publicProfile.avatarUrl) {
        dirPayload.avatarUrl = publicProfile.avatarUrl.slice(0, 2000);
      }
      await setDoc(doc(db, 'user_directory', emailHash), dirPayload);
    } catch {
      // Non-critical if directory sync fails transiently
    }
  }

  let isAdmin = user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
  try {
    const adminRef = doc(db, 'admins', user.uid);
    const adminSnap = await getDoc(adminRef);
    if (adminSnap.exists()) {
      isAdmin = true;
    } else if (user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified) {
      await setDoc(adminRef, {
        uid: user.uid,
        email: user.email.toLowerCase(),
        role: 'SUPER_ADMIN',
        createdAt: serverTimestamp(),
      });
      isAdmin = true;
    }
  } catch {
    // Non-admins cannot read/write admins collection except own doc
  }

  return { publicProfile, privateProfile, isAdmin };
}

export async function updateUserPublicProfile(
  uid: string,
  updates: Partial<Pick<UserPublic, 'displayName' | 'jobTitle' | 'bio' | 'avatarUrl' | 'isDiscoverable'>>,
  email?: string | null
) {
  if (isGuestSandboxActive() && isGuestSandboxUid(uid)) {
    guestUpdateUserPublicProfile(uid, updates);
    return;
  }
  const path = `users_public/${uid}`;
  try {
    const clean: Record<string, unknown> = { lastActiveAt: serverTimestamp() };
    if (updates.displayName !== undefined) clean.displayName = updates.displayName.slice(0, 100);
    if (updates.jobTitle !== undefined) clean.jobTitle = updates.jobTitle.slice(0, 100);
    if (updates.bio !== undefined) clean.bio = updates.bio.slice(0, 500);
    if (updates.avatarUrl !== undefined && updates.avatarUrl.length <= 2000) clean.avatarUrl = updates.avatarUrl;
    if (updates.isDiscoverable !== undefined) clean.isDiscoverable = updates.isDiscoverable;
    await updateDoc(doc(db, 'users_public', uid), clean);

    if (email) {
      const emailHash = await hashEmail(email);
      const dirRef = doc(db, 'user_directory', emailHash);
      const dirUpdates: Record<string, unknown> = {
        emailHash,
        uid,
        displayName: (updates.displayName || 'Nexus Member').slice(0, 100),
        isDiscoverable: updates.isDiscoverable !== false,
        updatedAt: serverTimestamp(),
      };
      if (updates.avatarUrl) dirUpdates.avatarUrl = updates.avatarUrl.slice(0, 2000);
      await setDoc(dirRef, dirUpdates, { merge: true }).catch(() => undefined);
    }

    if (updates.displayName !== undefined && auth.currentUser?.uid === uid) {
      const cleanAuthName = updates.displayName.trim().slice(0, 100);
      if (cleanAuthName) {
        await updateProfile(auth.currentUser, { displayName: cleanAuthName }).catch(() => undefined);
      }
    }

    if (updates.displayName !== undefined || updates.avatarUrl !== undefined) {
      const memberUpdates: Record<string, unknown> = {};
      if (updates.displayName !== undefined && updates.displayName.trim()) {
        memberUpdates.displayName = updates.displayName.trim().slice(0, 100);
      }
      if (updates.avatarUrl !== undefined) {
        const cleanAvatar = updates.avatarUrl.trim();
        memberUpdates.avatarUrl = cleanAvatar ? cleanAvatar.slice(0, 2000) : deleteField();
      }
      if (Object.keys(memberUpdates).length > 0) {
        const linksSnap = await getDocs(
          query(collection(db, 'user_workspaces'), where('uid', '==', uid), limit(50))
        ).catch(() => null);
        if (linksSnap && !linksSnap.empty) {
          await Promise.allSettled(
            linksSnap.docs.map((linkDoc) => {
              const wsId = (linkDoc.data() as { workspaceId?: string }).workspaceId;
              if (!wsId) return Promise.resolve();
              return updateDoc(doc(db, `workspaces/${wsId}/members`, uid), memberUpdates);
            })
          );
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchPublicProfilesByUids(
  uids: string[]
): Promise<Record<string, UserPublic>> {
  const uniqueUids = Array.from(
    new Set(uids.map((id) => id?.trim()).filter((id): id is string => Boolean(id)))
  ).slice(0, 60);

  if (uniqueUids.length === 0) return {};

  const entries = await Promise.all(
    uniqueUids.map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'users_public', uid));
        if (!snap.exists()) return null;
        return [uid, snap.data() as UserPublic] as const;
      } catch {
        return null;
      }
    })
  );

  const result: Record<string, UserPublic> = {};
  for (const entry of entries) {
    if (entry) {
      result[entry[0]] = entry[1];
    }
  }
  return result;
}

export async function updateUserPrivateSettings(
  uid: string,
  updates: Partial<Pick<UserPrivate, 'themePreference' | 'reducedMotion' | 'highContrast' | 'keyboardShortcuts' | 'notificationPrefs'>>
) {
  if (isGuestSandboxActive() && isGuestSandboxUid(uid)) {
    guestUpdateUserPrivateSettings(updates);
    return;
  }
  const path = `users_private/${uid}`;
  try {
    await updateDoc(doc(db, 'users_private', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function provisionDefaultWidgetsForMember(
  workspaceId: string,
  userId: string,
  memberUids: string[]
) {
  const existing = await getDocs(
    query(collection(db, `workspaces/${workspaceId}/widgets`), where('userId', '==', userId))
  );
  if (!existing.empty) return;

  const widgetDefs: Array<{ type: DashboardWidget['widgetType']; title: string; colSpan: number }> = [
    { type: 'TASK_SUMMARY', title: 'Workspace Velocity', colSpan: 2 },
    { type: 'VELOCITY_CHART', title: 'Throughput Trend', colSpan: 2 },
    { type: 'UPCOMING_DEADLINES', title: 'Upcoming Deadlines', colSpan: 1 },
    { type: 'TEAM_WORKLOAD', title: 'Team Workload', colSpan: 1 },
    { type: 'RECENT_ACTIVITY', title: 'Live Activity Stream', colSpan: 1 },
  ];
  const batch = writeBatch(db);
  widgetDefs.forEach((w, idx) => {
    const wId = createId('wgt');
    batch.set(doc(db, `workspaces/${workspaceId}/widgets`, wId), {
      workspaceId,
      userId,
      widgetType: w.type,
      title: w.title,
      position: idx,
      colSpan: w.colSpan,
      isVisible: true,
      memberUids: memberUids.slice(0, 50),
    });
  });
  await batch.commit();
}

export async function createWorkspaceWithStarterData(params: {
  user: Pick<User, 'uid' | 'email' | 'photoURL'>;
  displayName: string;
  name: string;
  description?: string;
  withStarterProject?: boolean;
}): Promise<string> {
  if (isGuestSandboxActive() && isGuestSandboxUid(params.user.uid)) {
    return guestCreateWorkspaceWithStarterData({
      uid: params.user.uid,
      email: params.user.email,
      avatarUrl: params.user.photoURL,
      displayName: params.displayName,
      name: params.name,
      description: params.description,
      withStarterProject: params.withStarterProject,
    });
  }
  const workspaceId = createId('ws');
  const slug = `${slugify(params.name)}-${workspaceId.slice(-4)}`;
  const memberUids = [params.user.uid];
  const childPaths: string[] = [`workspaces/${workspaceId}/members/${params.user.uid}`];

  // Step 1: Create workspace + owner member + user_workspaces index atomically
  try {
    const batch1 = writeBatch(db);
    const wsRef = doc(db, 'workspaces', workspaceId);
    const wsData: Record<string, unknown> = {
      name: params.name.trim().slice(0, 120),
      slug,
      ownerId: params.user.uid,
      memberUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.description?.trim()) {
      wsData.description = params.description.trim().slice(0, 500);
    }
    batch1.set(wsRef, wsData);

    const memberRef = doc(db, `workspaces/${workspaceId}/members`, params.user.uid);
    const memberData: Record<string, unknown> = {
      uid: params.user.uid,
      workspaceId,
      email: (params.user.email || '').toLowerCase(),
      displayName: params.displayName.slice(0, 100),
      role: 'OWNER',
      memberUids,
      joinedAt: serverTimestamp(),
    };
    if (params.user.photoURL) {
      memberData.avatarUrl = params.user.photoURL.slice(0, 2000);
    }
    batch1.set(memberRef, memberData);

    const linkId = `${params.user.uid}_${workspaceId}`;
    batch1.set(doc(db, 'user_workspaces', linkId), {
      uid: params.user.uid,
      workspaceId,
      workspaceName: params.name.trim().slice(0, 120),
      workspaceSlug: slug,
      role: 'OWNER',
      joinedAt: serverTimestamp(),
    });

    await batch1.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `workspaces/${workspaceId}`);
  }

  // Step 2: Provision default dashboard widgets, labels, starter project/board/tasks, and manifest
  try {
    const batch2 = writeBatch(db);

    const widgetDefs: Array<{ type: DashboardWidget['widgetType']; title: string; colSpan: number }> = [
      { type: 'TASK_SUMMARY', title: 'Workspace Velocity', colSpan: 2 },
      { type: 'VELOCITY_CHART', title: 'Throughput Trend', colSpan: 2 },
      { type: 'UPCOMING_DEADLINES', title: 'Upcoming Deadlines', colSpan: 1 },
      { type: 'TEAM_WORKLOAD', title: 'Team Workload', colSpan: 1 },
      { type: 'RECENT_ACTIVITY', title: 'Live Activity Stream', colSpan: 1 },
    ];
    widgetDefs.forEach((w, idx) => {
      const wId = createId('wgt');
      batch2.set(doc(db, `workspaces/${workspaceId}/widgets`, wId), {
        workspaceId,
        userId: params.user.uid,
        widgetType: w.type,
        title: w.title,
        position: idx,
        colSpan: w.colSpan,
        isVisible: true,
        memberUids,
      });
    });

    const labelDefs = [
      { id: createId('lbl'), name: 'Architecture', color: '#6366F1' },
      { id: createId('lbl'), name: 'Security', color: '#DC2626' },
      { id: createId('lbl'), name: 'Design', color: '#0EA5E9' },
      { id: createId('lbl'), name: 'Performance', color: '#16A34A' },
    ];
    for (const lbl of labelDefs) {
      const path = `workspaces/${workspaceId}/labels/${lbl.id}`;
      childPaths.push(path);
      batch2.set(doc(db, `workspaces/${workspaceId}/labels`, lbl.id), {
        workspaceId,
        name: lbl.name,
        color: lbl.color,
        memberUids,
        createdAt: serverTimestamp(),
      });
    }

    if (params.withStarterProject !== false) {
      const projectId = createId('prj');
      const boardId = createId('brd');
      const today = new Date();
      const isoPlusDays = (d: number) => {
        const dt = new Date(today.getTime() + d * 86400000);
        return dt.toISOString().slice(0, 10);
      };

      childPaths.push(`workspaces/${workspaceId}/projects/${projectId}`);
      batch2.set(doc(db, `workspaces/${workspaceId}/projects`, projectId), {
        workspaceId,
        key: 'NX',
        name: 'Core Platform Launch',
        description: 'Primary enterprise release roadmap covering architecture, real-time sync, and design craft.',
        color: '#6366F1',
        status: 'ACTIVE',
        priority: 'HIGH',
        startDate: isoPlusDays(-5),
        deadline: isoPlusDays(24),
        ownerId: params.user.uid,
        memberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      childPaths.push(`workspaces/${workspaceId}/boards/${boardId}`);
      batch2.set(doc(db, `workspaces/${workspaceId}/boards`, boardId), {
        workspaceId,
        projectId,
        name: 'Execution Board',
        description: 'Sprint delivery workflow across engineering and product.',
        isDefault: true,
        position: 0,
        memberUids,
        createdAt: serverTimestamp(),
      });

      const cols = [
        { id: createId('col'), name: 'Backlog', color: '#64748B', isDoneState: false },
        { id: createId('col'), name: 'In Progress', color: '#6366F1', isDoneState: false },
        { id: createId('col'), name: 'In Review', color: '#D97706', isDoneState: false },
        { id: createId('col'), name: 'Done', color: '#16A34A', isDoneState: true },
      ];
      cols.forEach((col, idx) => {
        childPaths.push(`workspaces/${workspaceId}/columns/${col.id}`);
        batch2.set(doc(db, `workspaces/${workspaceId}/columns`, col.id), {
          workspaceId,
          projectId,
          boardId,
          name: col.name,
          color: col.color,
          position: idx,
          isDoneState: col.isDoneState,
          memberUids,
          createdAt: serverTimestamp(),
        });
      });

      const starterTasks = [
        {
          seq: 1,
          colIdx: 1,
          title: 'Implement real-time presence & board cursor synchronization',
          description: 'Synchronize active workspace members and throttled board cursor coordinates via Socket.IO.',
          priority: 'URGENT' as Priority,
          startOffset: -2,
          dueOffset: 3,
          hours: 8,
          labels: [labelDefs[0].id, labelDefs[3].id],
        },
        {
          seq: 2,
          colIdx: 2,
          title: 'Harden workspace RBAC & Firestore tenant isolation rules',
          description: 'Verify member roles (OWNER, ADMIN, MANAGER, MEMBER, VIEWER) and prevent cross-tenant list scraping.',
          priority: 'HIGH' as Priority,
          startOffset: -4,
          dueOffset: 1,
          hours: 6,
          labels: [labelDefs[1].id],
        },
        {
          seq: 3,
          colIdx: 0,
          title: 'Design multi-context skeleton loaders and command palette shortcuts',
          description: 'Ensure smooth 60 FPS transitions and Cmd+K global navigation across projects and views.',
          priority: 'MEDIUM' as Priority,
          startOffset: 1,
          dueOffset: 7,
          hours: 5,
          labels: [labelDefs[2].id],
        },
        {
          seq: 4,
          colIdx: 3,
          title: 'Configure telemetry analytics & Gantt timeline schedule engine',
          description: 'Deliver interactive Recharts throughput breakdowns and drag-reschedulable timeline bars.',
          priority: 'HIGH' as Priority,
          startOffset: -7,
          dueOffset: -1,
          hours: 10,
          labels: [labelDefs[0].id],
          completed: true,
        },
      ];

      starterTasks.forEach((t, idx) => {
        const taskId = createId('tsk');
        childPaths.push(`workspaces/${workspaceId}/tasks/${taskId}`);
        const taskPayload: Record<string, unknown> = {
          workspaceId,
          projectId,
          boardId,
          columnId: cols[t.colIdx].id,
          sequenceNumber: t.seq,
          taskKey: `NX-${t.seq}`,
          title: t.title,
          description: t.description,
          priority: t.priority,
          position: idx * 1000,
          startDate: isoPlusDays(t.startOffset),
          dueDate: isoPlusDays(t.dueOffset),
          estimatedHours: t.hours,
          assigneeId: params.user.uid,
          assigneeName: params.displayName.slice(0, 100),
          creatorId: params.user.uid,
          labelIds: t.labels,
          version: 1,
          memberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (t.completed) {
          taskPayload.completedAt = new Date().toISOString();
        }
        batch2.set(doc(db, `workspaces/${workspaceId}/tasks`, taskId), taskPayload);

        if (idx === 0) {
          const sub1 = createId('sub');
          const sub2 = createId('sub');
          childPaths.push(
            `workspaces/${workspaceId}/tasks/${taskId}/subtasks/${sub1}`,
            `workspaces/${workspaceId}/tasks/${taskId}/subtasks/${sub2}`
          );
          batch2.set(doc(db, `workspaces/${workspaceId}/tasks/${taskId}/subtasks`, sub1), {
            workspaceId,
            taskId,
            title: 'Verify WebSocket room isolation per workspaceId',
            isCompleted: true,
            position: 0,
            memberUids,
            createdAt: serverTimestamp(),
          });
          batch2.set(doc(db, `workspaces/${workspaceId}/tasks/${taskId}/subtasks`, sub2), {
            workspaceId,
            taskId,
            title: 'Render peer cursor labels with spring interpolation',
            isCompleted: false,
            position: 1,
            memberUids,
            createdAt: serverTimestamp(),
          });
        }
      });

      const actId = createId('act');
      childPaths.push(`workspaces/${workspaceId}/activity/${actId}`);
      batch2.set(doc(db, `workspaces/${workspaceId}/activity`, actId), {
        workspaceId,
        projectId,
        actorId: params.user.uid,
        actorName: params.displayName.slice(0, 100),
        action: 'WORKSPACE_CREATED',
        entityType: 'workspace',
        entityId: workspaceId,
        summary: `Created workspace "${params.name}" with project Core Platform Launch`,
        memberUids,
        createdAt: serverTimestamp(),
      });
    }

    batch2.set(doc(db, `workspaces/${workspaceId}/meta`, 'manifest'), {
      workspaceId,
      memberUids,
      childPaths,
      updatedAt: serverTimestamp(),
    });

    await batch2.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}`);
  }

  return workspaceId;
}

export async function logActivity(params: {
  workspaceId: string;
  projectId?: string;
  taskId?: string;
  actorId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  memberUids: string[];
}) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    guestLogActivity(params);
    return;
  }
  const id = createId('act');
  const path = `workspaces/${params.workspaceId}/activity/${id}`;
  try {
    const payload: Record<string, unknown> = {
      workspaceId: params.workspaceId,
      actorId: params.actorId,
      actorName: params.actorName.slice(0, 100),
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      summary: params.summary.slice(0, 300),
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    };
    if (params.projectId) payload.projectId = params.projectId;
    if (params.taskId) payload.taskId = params.taskId;
    await setDoc(doc(db, `workspaces/${params.workspaceId}/activity`, id), payload);
    await registerManifestPaths(params.workspaceId, params.memberUids, [path]);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function sendNotification(params: {
  recipientId: string;
  actorId: string;
  actorName: string;
  workspaceId?: string;
  type: NotificationType;
  title: string;
  message: string;
  actionUrl?: string;
}) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    guestSendNotification(params);
    return;
  }
  const id = createId('ntf');
  const path = `notifications/${id}`;
  try {
    const payload: Record<string, unknown> = {
      recipientId: params.recipientId,
      actorId: params.actorId,
      actorName: params.actorName.slice(0, 100),
      type: params.type,
      title: params.title.slice(0, 120),
      message: params.message.slice(0, 400),
      isRead: false,
      createdAt: serverTimestamp(),
    };
    if (params.workspaceId) payload.workspaceId = params.workspaceId;
    if (params.actionUrl) payload.actionUrl = params.actionUrl.slice(0, 300);
    await setDoc(doc(db, 'notifications', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createProject(params: {
  workspaceId: string;
  ownerId: string;
  ownerName: string;
  memberUids: string[];
  key: string;
  name: string;
  description?: string;
  color: string;
  priority: Priority;
  startDate?: string;
  deadline?: string;
}): Promise<{ projectId: string; boardId: string }> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestCreateProject(params);
  }
  const projectId = createId('prj');
  const boardId = createId('brd');
  const path = `workspaces/${params.workspaceId}/projects/${projectId}`;
  const createdPaths = [path, `workspaces/${params.workspaceId}/boards/${boardId}`];

  try {
    const batch = writeBatch(db);
    const projectPayload: Record<string, unknown> = {
      workspaceId: params.workspaceId,
      key: params.key.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'PRJ',
      name: params.name.trim().slice(0, 120),
      color: params.color,
      status: 'ACTIVE' as ProjectStatus,
      priority: params.priority,
      ownerId: params.ownerId,
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.description?.trim()) projectPayload.description = params.description.trim().slice(0, 2000);
    if (params.startDate) projectPayload.startDate = params.startDate;
    if (params.deadline) projectPayload.deadline = params.deadline;

    batch.set(doc(db, `workspaces/${params.workspaceId}/projects`, projectId), projectPayload);

    batch.set(doc(db, `workspaces/${params.workspaceId}/boards`, boardId), {
      workspaceId: params.workspaceId,
      projectId,
      name: 'Main Board',
      description: 'Default execution board',
      isDefault: true,
      position: 0,
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    });

    const defaultCols = [
      { name: 'Backlog', color: '#64748B', isDoneState: false },
      { name: 'In Progress', color: '#6366F1', isDoneState: false },
      { name: 'Review', color: '#D97706', isDoneState: false },
      { name: 'Done', color: '#16A34A', isDoneState: true },
    ];
    defaultCols.forEach((c, i) => {
      const colId = createId('col');
      createdPaths.push(`workspaces/${params.workspaceId}/columns/${colId}`);
      batch.set(doc(db, `workspaces/${params.workspaceId}/columns`, colId), {
        workspaceId: params.workspaceId,
        projectId,
        boardId,
        name: c.name,
        color: c.color,
        position: i,
        isDoneState: c.isDoneState,
        memberUids: params.memberUids,
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();
    await registerManifestPaths(params.workspaceId, params.memberUids, createdPaths);
    await logActivity({
      workspaceId: params.workspaceId,
      projectId,
      actorId: params.ownerId,
      actorName: params.ownerName,
      action: 'PROJECT_CREATED',
      entityType: 'project',
      entityId: projectId,
      summary: `Created project ${projectPayload.key} — ${projectPayload.name}`,
      memberUids: params.memberUids,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return { projectId, boardId };
}

export async function updateProject(
  workspaceId: string,
  projectId: string,
  updates: Partial<Pick<Project, 'name' | 'description' | 'color' | 'status' | 'priority' | 'startDate' | 'deadline'>>
) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestUpdateProject(workspaceId, projectId, updates);
    return;
  }
  const path = `workspaces/${workspaceId}/projects/${projectId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    Object.entries(updates).forEach(([k, v]) => {
      if (v !== undefined) clean[k] = v;
    });
    await updateDoc(doc(db, `workspaces/${workspaceId}/projects`, projectId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProject(workspaceId: string, projectId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestDeleteProject(workspaceId, projectId);
    return;
  }
  const callerUid = await assertWorkspaceAccess(workspaceId, 'delete', 'project');
  const path = `workspaces/${workspaceId}/projects/${projectId}`;
  try {
    // Query with single-field memberUids array-contains (satisfies allow list rules without composite indexes)
    const [boardsSnap, colsSnap, tasksSnap] = await Promise.all([
      getDocs(query(collection(db, `workspaces/${workspaceId}/boards`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/columns`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/tasks`), where('memberUids', 'array-contains', callerUid))),
    ]);

    const projectBoardDocs = boardsSnap.docs.filter((d) => (d.data() as { projectId?: string }).projectId === projectId);
    const projectColDocs = colsSnap.docs.filter((d) => (d.data() as { projectId?: string }).projectId === projectId);
    const projectTaskDocs = tasksSnap.docs.filter((d) => (d.data() as { projectId?: string }).projectId === projectId);

    const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    for (const tDoc of projectTaskDocs) {
      const tPath = `workspaces/${workspaceId}/tasks/${tDoc.id}`;
      const [subS, comS, attS, depS] = await Promise.all([
        getDocs(query(collection(db, `${tPath}/subtasks`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/comments`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/attachments`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/dependencies`), where('memberUids', 'array-contains', callerUid))),
      ]);
      subS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      comS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      attS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      depS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      ops.push((b) => b.delete(tDoc.ref));
    }
    projectColDocs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    projectBoardDocs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    ops.push((b) => b.delete(doc(db, `workspaces/${workspaceId}/projects`, projectId)));

    await commitOperationsInChunks(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createBoard(params: {
  workspaceId: string;
  projectId: string;
  name: string;
  description?: string;
  position: number;
  memberUids: string[];
}): Promise<string> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestCreateBoard(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'create', 'board');
  const boardId = createId('brd');
  const path = `workspaces/${params.workspaceId}/boards/${boardId}`;
  const createdPaths = [path];
  try {
    const batch = writeBatch(db);
    const boardData: Record<string, unknown> = {
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      name: params.name.trim().slice(0, 80),
      isDefault: false,
      position: params.position,
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    };
    if (params.description?.trim()) boardData.description = params.description.trim().slice(0, 300);
    batch.set(doc(db, `workspaces/${params.workspaceId}/boards`, boardId), boardData);

    const cols = [
      { name: 'To Do', color: '#64748B', isDoneState: false },
      { name: 'In Progress', color: '#6366F1', isDoneState: false },
      { name: 'Done', color: '#16A34A', isDoneState: true },
    ];
    cols.forEach((c, i) => {
      const colId = createId('col');
      createdPaths.push(`workspaces/${params.workspaceId}/columns/${colId}`);
      batch.set(doc(db, `workspaces/${params.workspaceId}/columns`, colId), {
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        boardId,
        name: c.name,
        color: c.color,
        position: i,
        isDoneState: c.isDoneState,
        memberUids: params.memberUids,
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();
    await registerManifestPaths(params.workspaceId, params.memberUids, createdPaths);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return boardId;
}

export async function deleteBoard(workspaceId: string, boardId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestDeleteBoard(workspaceId, boardId);
    return;
  }
  const callerUid = await assertWorkspaceAccess(workspaceId, 'delete', 'board');
  const path = `workspaces/${workspaceId}/boards/${boardId}`;
  try {
    // Query with single-field memberUids array-contains (satisfies allow list rules without composite indexes)
    const [colsSnap, tasksSnap] = await Promise.all([
      getDocs(query(collection(db, `workspaces/${workspaceId}/columns`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/tasks`), where('memberUids', 'array-contains', callerUid))),
    ]);
    const boardColDocs = colsSnap.docs.filter((d) => (d.data() as { boardId?: string }).boardId === boardId);
    const boardTaskDocs = tasksSnap.docs.filter((d) => (d.data() as { boardId?: string }).boardId === boardId);

    const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    for (const tDoc of boardTaskDocs) {
      const tPath = `workspaces/${workspaceId}/tasks/${tDoc.id}`;
      const [subS, comS, attS, depS] = await Promise.all([
        getDocs(query(collection(db, `${tPath}/subtasks`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/comments`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/attachments`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/dependencies`), where('memberUids', 'array-contains', callerUid))),
      ]);
      subS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      comS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      attS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      depS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      ops.push((b) => b.delete(tDoc.ref));
    }
    boardColDocs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    ops.push((b) => b.delete(doc(db, `workspaces/${workspaceId}/boards`, boardId)));
    await commitOperationsInChunks(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createColumn(params: {
  workspaceId: string;
  projectId: string;
  boardId: string;
  name: string;
  color: string;
  position: number;
  wipLimit?: number;
  isDoneState?: boolean;
  memberUids: string[];
}): Promise<string> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestCreateColumn(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'manage', 'column');
  const columnId = createId('col');
  const path = `workspaces/${params.workspaceId}/columns/${columnId}`;
  try {
    const data: Record<string, unknown> = {
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      boardId: params.boardId,
      name: params.name.trim().slice(0, 60),
      color: params.color,
      position: params.position,
      isDoneState: Boolean(params.isDoneState),
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    };
    if (params.wipLimit !== undefined && params.wipLimit > 0) {
      data.wipLimit = params.wipLimit;
    }
    await setDoc(doc(db, `workspaces/${params.workspaceId}/columns`, columnId), data);
    await registerManifestPaths(params.workspaceId, params.memberUids, [path]);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return columnId;
}

export async function updateColumn(
  workspaceId: string,
  columnId: string,
  updates: Partial<Pick<Column, 'name' | 'color' | 'position' | 'wipLimit' | 'isDoneState'>>
) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestUpdateColumn(workspaceId, columnId, updates);
    return;
  }
  await assertWorkspaceAccess(workspaceId, 'manage', 'column');
  const path = `workspaces/${workspaceId}/columns/${columnId}`;
  try {
    const clean: Record<string, unknown> = {};
    Object.entries(updates).forEach(([k, v]) => {
      if (v !== undefined) clean[k] = v;
    });
    await updateDoc(doc(db, `workspaces/${workspaceId}/columns`, columnId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteColumn(workspaceId: string, columnId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestDeleteColumn(workspaceId, columnId);
    return;
  }
  await assertWorkspaceAccess(workspaceId, 'delete', 'column');
  const path = `workspaces/${workspaceId}/columns/${columnId}`;
  try {
    await deleteDoc(doc(db, `workspaces/${workspaceId}/columns`, columnId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createTask(params: {
  workspaceId: string;
  projectId: string;
  projectKey: string;
  boardId: string;
  columnId: string;
  sequenceNumber: number;
  title: string;
  description?: string;
  priority: Priority;
  position: number;
  startDate?: string;
  dueDate?: string;
  estimatedHours?: number;
  assigneeId?: string;
  assigneeName?: string;
  creatorId: string;
  creatorName: string;
  labelIds?: string[];
  memberUids: string[];
}): Promise<string> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestCreateTask(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'create', 'task');
  const taskId = createId('tsk');
  const taskKey = `${params.projectKey}-${params.sequenceNumber}`;
  const path = `workspaces/${params.workspaceId}/tasks/${taskId}`;

  try {
    const payload: Record<string, unknown> = {
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      boardId: params.boardId,
      columnId: params.columnId,
      sequenceNumber: params.sequenceNumber,
      taskKey,
      title: params.title.trim().slice(0, 200),
      priority: params.priority,
      position: params.position,
      creatorId: params.creatorId,
      labelIds: (params.labelIds || []).slice(0, 10),
      version: 1,
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.description?.trim()) payload.description = params.description.trim().slice(0, 8000);
    if (params.startDate) payload.startDate = params.startDate;
    if (params.dueDate) payload.dueDate = params.dueDate;
    if (params.estimatedHours !== undefined && params.estimatedHours >= 0) {
      payload.estimatedHours = params.estimatedHours;
    }
    if (params.assigneeId) payload.assigneeId = params.assigneeId;
    if (params.assigneeName) payload.assigneeName = params.assigneeName.slice(0, 100);

    await setDoc(doc(db, `workspaces/${params.workspaceId}/tasks`, taskId), payload);
    await registerManifestPaths(params.workspaceId, params.memberUids, [path]);

    await logActivity({
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      taskId,
      actorId: params.creatorId,
      actorName: params.creatorName,
      action: 'TASK_CREATED',
      entityType: 'task',
      entityId: taskId,
      summary: `Created ${taskKey}: ${params.title.trim()}`,
      memberUids: params.memberUids,
    });

    if (params.assigneeId && params.assigneeId !== params.creatorId) {
      await sendNotification({
        recipientId: params.assigneeId,
        actorId: params.creatorId,
        actorName: params.creatorName,
        workspaceId: params.workspaceId,
        type: 'TASK_ASSIGNED',
        title: `Assigned to ${taskKey}`,
        message: `${params.creatorName} assigned "${params.title.trim()}" to you.`,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return taskId;
}

export async function updateTaskWithVersionCheck(params: {
  workspaceId: string;
  taskId: string;
  expectedVersion?: number;
  updates: Partial<
    Pick<
      Task,
      | 'boardId'
      | 'columnId'
      | 'title'
      | 'description'
      | 'priority'
      | 'position'
      | 'startDate'
      | 'dueDate'
      | 'completedAt'
      | 'estimatedHours'
      | 'assigneeId'
      | 'assigneeName'
      | 'labelIds'
    >
  >;
}): Promise<{ conflict: boolean; noChanges?: boolean; latestVersion?: number }> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestUpdateTaskWithVersionCheck(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'update', 'task');
  const path = `workspaces/${params.workspaceId}/tasks/${params.taskId}`;
  const ref = doc(db, `workspaces/${params.workspaceId}/tasks`, params.taskId);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return { conflict: false };
    const current = snap.data() as Task;
    if (params.expectedVersion !== undefined && current.version > params.expectedVersion) {
      return { conflict: true, latestVersion: current.version };
    }

    const { changedFields, hasChanges } = extractChangedTaskFields(current, params.updates);
    if (!hasChanges) {
      return { conflict: false, noChanges: true, latestVersion: current.version || 1 };
    }

    const sanitizedChanges: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(changedFields)) {
      sanitizedChanges[k] = v === undefined ? deleteField() : v;
    }

    const nextVersion = (current.version || 1) + 1;
    const clean: Record<string, unknown> = {
      ...sanitizedChanges,
      version: nextVersion,
      updatedAt: serverTimestamp(),
    };

    await updateDoc(ref, clean);
    return { conflict: false, noChanges: false, latestVersion: nextVersion };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTask(workspaceId: string, taskId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestDeleteTask(workspaceId, taskId);
    return;
  }
  const callerUid = await assertWorkspaceAccess(workspaceId, 'delete', 'task');
  const path = `workspaces/${workspaceId}/tasks/${taskId}`;
  try {
    const [subS, comS, attS, depS] = await Promise.all([
      getDocs(query(collection(db, `${path}/subtasks`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `${path}/comments`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `${path}/attachments`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `${path}/dependencies`), where('memberUids', 'array-contains', callerUid))),
    ]);
    const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    subS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    comS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    attS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    depS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    ops.push((b) => b.delete(doc(db, `workspaces/${workspaceId}/tasks`, taskId)));
    await commitOperationsInChunks(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function addSubtask(params: {
  workspaceId: string;
  taskId: string;
  title: string;
  position: number;
  memberUids: string[];
}) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestAddSubtask(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'update', 'task');
  const id = createId('sub');
  const path = `workspaces/${params.workspaceId}/tasks/${params.taskId}/subtasks/${id}`;
  try {
    await setDoc(doc(db, `workspaces/${params.workspaceId}/tasks/${params.taskId}/subtasks`, id), {
      workspaceId: params.workspaceId,
      taskId: params.taskId,
      title: params.title.trim().slice(0, 200),
      isCompleted: false,
      position: params.position,
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    });
    await registerManifestPaths(params.workspaceId, params.memberUids, [path]);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return id;
}

export async function toggleSubtask(
  workspaceId: string,
  taskId: string,
  subtaskId: string,
  isCompleted: boolean
) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestToggleSubtask(workspaceId, taskId, subtaskId, isCompleted);
    return;
  }
  await assertWorkspaceAccess(workspaceId, 'update', 'task');
  const path = `workspaces/${workspaceId}/tasks/${taskId}/subtasks/${subtaskId}`;
  try {
    await updateDoc(doc(db, `workspaces/${workspaceId}/tasks/${taskId}/subtasks`, subtaskId), {
      isCompleted,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSubtask(workspaceId: string, taskId: string, subtaskId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestDeleteSubtask(workspaceId, taskId, subtaskId);
    return;
  }
  await assertWorkspaceAccess(workspaceId, 'delete', 'task');
  const path = `workspaces/${workspaceId}/tasks/${taskId}/subtasks/${subtaskId}`;
  try {
    await deleteDoc(doc(db, `workspaces/${workspaceId}/tasks/${taskId}/subtasks`, subtaskId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function addTaskComment(params: {
  workspaceId: string;
  taskId: string;
  taskKey: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  body: string;
  memberUids: string[];
  notifyRecipientId?: string;
}) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestAddTaskComment(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'create', 'comment');
  const id = createId('cmt');
  const path = `workspaces/${params.workspaceId}/tasks/${params.taskId}/comments/${id}`;
  try {
    const payload: Record<string, unknown> = {
      workspaceId: params.workspaceId,
      taskId: params.taskId,
      authorId: params.authorId,
      authorName: params.authorName.slice(0, 100),
      body: params.body.trim().slice(0, 4000),
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    };
    if (params.authorAvatar) payload.authorAvatar = params.authorAvatar.slice(0, 2000);
    await setDoc(doc(db, `workspaces/${params.workspaceId}/tasks/${params.taskId}/comments`, id), payload);
    await registerManifestPaths(params.workspaceId, params.memberUids, [path]);

    await logActivity({
      workspaceId: params.workspaceId,
      taskId: params.taskId,
      actorId: params.authorId,
      actorName: params.authorName,
      action: 'COMMENT_ADDED',
      entityType: 'comment',
      entityId: id,
      summary: `Commented on ${params.taskKey}`,
      memberUids: params.memberUids,
    });

    if (params.notifyRecipientId && params.notifyRecipientId !== params.authorId) {
      await sendNotification({
        recipientId: params.notifyRecipientId,
        actorId: params.authorId,
        actorName: params.authorName,
        workspaceId: params.workspaceId,
        type: 'TASK_COMMENT',
        title: `New comment on ${params.taskKey}`,
        message: `${params.authorName}: "${params.body.trim().slice(0, 140)}"`,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return id;
}

export async function recordTaskAttachment(params: {
  workspaceId: string;
  taskId: string;
  uploaderId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  memberUids: string[];
}): Promise<Attachment> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestRecordTaskAttachment(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'upload', 'attachment');
  const id = createId('att');
  const path = `workspaces/${params.workspaceId}/tasks/${params.taskId}/attachments/${id}`;
  try {
    const payload = {
      workspaceId: params.workspaceId,
      taskId: params.taskId,
      uploaderId: params.uploaderId,
      fileName: params.fileName.slice(0, 255),
      mimeType: params.mimeType.slice(0, 120),
      sizeBytes: params.sizeBytes,
      url: params.url.slice(0, 500),
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, `workspaces/${params.workspaceId}/tasks/${params.taskId}/attachments`, id), payload);
    await registerManifestPaths(params.workspaceId, params.memberUids, [path]);
    return { id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteTaskAttachment(workspaceId: string, taskId: string, attachmentId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestDeleteTaskAttachment(workspaceId, taskId, attachmentId);
    return;
  }
  await assertWorkspaceAccess(workspaceId, 'delete', 'attachment');
  const path = `workspaces/${workspaceId}/tasks/${taskId}/attachments/${attachmentId}`;
  try {
    await deleteDoc(doc(db, `workspaces/${workspaceId}/tasks/${taskId}/attachments`, attachmentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function addTaskDependency(params: {
  workspaceId: string;
  sourceTaskId: string;
  targetTaskId: string;
  targetKey: string;
  targetTitle: string;
  type: DependencyType;
  memberUids: string[];
}) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestAddTaskDependency(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'update', 'task');
  const id = createId('dep');
  const path = `workspaces/${params.workspaceId}/tasks/${params.sourceTaskId}/dependencies/${id}`;
  try {
    await setDoc(doc(db, `workspaces/${params.workspaceId}/tasks/${params.sourceTaskId}/dependencies`, id), {
      workspaceId: params.workspaceId,
      sourceTaskId: params.sourceTaskId,
      targetTaskId: params.targetTaskId,
      targetKey: params.targetKey.slice(0, 20),
      targetTitle: params.targetTitle.slice(0, 200),
      type: params.type,
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    });
    await registerManifestPaths(params.workspaceId, params.memberUids, [path]);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return id;
}

export async function removeTaskDependency(workspaceId: string, sourceTaskId: string, depId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestRemoveTaskDependency(workspaceId, sourceTaskId, depId);
    return;
  }
  await assertWorkspaceAccess(workspaceId, 'delete', 'task');
  const path = `workspaces/${workspaceId}/tasks/${sourceTaskId}/dependencies/${depId}`;
  try {
    await deleteDoc(doc(db, `workspaces/${workspaceId}/tasks/${sourceTaskId}/dependencies`, depId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createLabel(params: {
  workspaceId: string;
  name: string;
  color: string;
  memberUids: string[];
}): Promise<Label> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestCreateLabel(params);
  }
  await assertWorkspaceAccess(params.workspaceId, 'manage', 'label');
  const id = createId('lbl');
  const path = `workspaces/${params.workspaceId}/labels/${id}`;
  try {
    const payload = {
      workspaceId: params.workspaceId,
      name: params.name.trim().slice(0, 40),
      color: params.color,
      memberUids: params.memberUids,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, `workspaces/${params.workspaceId}/labels`, id), payload);
    await registerManifestPaths(params.workspaceId, params.memberUids, [path]);
    return {
      id,
      workspaceId: params.workspaceId,
      name: payload.name,
      color: payload.color,
      memberUids: params.memberUids,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

/**
 * Synchronizes `memberUids` across ALL existing documents and subcollections inside a workspace
 * so newly added/accepted members immediately see existing projects, boards, columns, tasks,
 * subtasks, comments, attachments, dependencies, labels, and activity — and removed members
 * immediately lose visibility everywhere.
 */
export async function syncWorkspaceMemberAccess(
  workspaceId: string,
  authoritativeMemberUids: string[],
  callerUid?: string
): Promise<number> {
  const targetMemberUids = Array.from(new Set(authoritativeMemberUids)).slice(0, 50);
  const discoveredRefs = new Map<string, { ref: DocumentReference; hasUpdatedAt: boolean }>();

  // 1. Read workspace manifest (works for any workspace member via allow get)
  try {
    const manifestSnap = await getDoc(doc(db, `workspaces/${workspaceId}/meta`, 'manifest'));
    if (manifestSnap.exists()) {
      const data = manifestSnap.data() as WorkspaceManifest;
      for (const relPath of data.childPaths || []) {
        const segments = relPath.split('/').filter(Boolean);
        if (segments.length >= 4 && segments[0] === 'workspaces' && segments[1] === workspaceId) {
          const isTaskOrProject =
            segments.length === 4 && (segments[2] === 'projects' || segments[2] === 'tasks');
          discoveredRefs.set(relPath, {
            ref: doc(db, relPath),
            hasUpdatedAt: isTaskOrProject,
          });
        }
      }
    }
  } catch {
    // Continue to collection discovery fallback
  }

  // 2. Discover any collections the caller can list (covers legacy workspaces created before manifest)
  if (callerUid) {
    const topCols: Array<{ col: string; hasUpdatedAt: boolean }> = [
      { col: 'members', hasUpdatedAt: false },
      { col: 'invitations', hasUpdatedAt: false },
      { col: 'labels', hasUpdatedAt: false },
      { col: 'projects', hasUpdatedAt: true },
      { col: 'boards', hasUpdatedAt: false },
      { col: 'columns', hasUpdatedAt: false },
      { col: 'tasks', hasUpdatedAt: true },
      { col: 'activity', hasUpdatedAt: false },
    ];

    for (const entry of topCols) {
      try {
        const snap = await getDocs(
          query(
            collection(db, `workspaces/${workspaceId}/${entry.col}`),
            where('memberUids', 'array-contains', callerUid)
          )
        );
        for (const d of snap.docs) {
          const docPath = `workspaces/${workspaceId}/${entry.col}/${d.id}`;
          discoveredRefs.set(docPath, { ref: d.ref, hasUpdatedAt: entry.hasUpdatedAt });
          if (entry.col === 'tasks') {
            for (const sub of ['subtasks', 'comments', 'attachments', 'dependencies']) {
              try {
                const subSnap = await getDocs(
                  query(
                    collection(db, `${docPath}/${sub}`),
                    where('memberUids', 'array-contains', callerUid)
                  )
                );
                for (const sd of subSnap.docs) {
                  discoveredRefs.set(`${docPath}/${sub}/${sd.id}`, {
                    ref: sd.ref,
                    hasUpdatedAt: false,
                  });
                }
              } catch {
                // Skip subcollection if inaccessible
              }
            }
          }
        }
      } catch {
        // Skip collection if caller cannot list yet
      }
    }
  }

  const allPaths = Array.from(discoveredRefs.keys());
  const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

  for (const item of discoveredRefs.values()) {
    ops.push((batch) => {
      if (item.hasUpdatedAt) {
        batch.update(item.ref, {
          memberUids: targetMemberUids,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(item.ref, {
          memberUids: targetMemberUids,
        });
      }
    });
  }

  // Also keep manifest updated with every discovered child path + targetMemberUids
  ops.push((batch) => {
    batch.set(
      doc(db, `workspaces/${workspaceId}/meta`, 'manifest'),
      {
        workspaceId,
        memberUids: targetMemberUids,
        childPaths: allPaths.slice(0, 2000),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  });

  // Update each member doc individually safely (some paths might have been deleted concurrently)
  try {
    await commitOperationsInChunks(ops);
  } catch {
    // Fallback per-doc resilient update so a deleted child doc never blocks syncing the rest
    for (const item of discoveredRefs.values()) {
      try {
        await updateDoc(
          item.ref,
          item.hasUpdatedAt
            ? { memberUids: targetMemberUids, updatedAt: serverTimestamp() }
            : { memberUids: targetMemberUids }
        );
      } catch {
        // Ignore stale paths
      }
    }
    try {
      await setDoc(
        doc(db, `workspaces/${workspaceId}/meta`, 'manifest'),
        {
          workspaceId,
          memberUids: targetMemberUids,
          childPaths: allPaths.slice(0, 2000),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Ignore manifest update failure on fallback
    }
  }

  return allPaths.length;
}

export async function addWorkspaceMemberDirectly(params: {
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  actorRole: WorkspaceRole;
  role: InvitableRole;
  invitedByUid: string;
  invitedByName: string;
  currentMemberUids: string[];
  targetUser: UserPublic;
}): Promise<void> {
  if (!canInviteWithRole(params.actorRole, params.role)) {
    throw new Error(`Role ${params.actorRole} cannot assign ${params.role} access.`);
  }
  if (params.currentMemberUids.includes(params.targetUser.uid)) {
    throw new Error(`${params.targetUser.displayName} is already a member of this workspace.`);
  }

  const nextMemberUids = Array.from(new Set([...params.currentMemberUids, params.targetUser.uid])).slice(0, 50);
  const path = `workspaces/${params.workspaceId}/members/${params.targetUser.uid}`;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', params.workspaceId), {
      memberUids: nextMemberUids,
      updatedAt: serverTimestamp(),
    });

    const memberPayload: Record<string, unknown> = {
      uid: params.targetUser.uid,
      workspaceId: params.workspaceId,
      displayName: params.targetUser.displayName.slice(0, 100),
      role: params.role,
      memberUids: nextMemberUids,
      joinedAt: serverTimestamp(),
    };
    if (params.targetUser.avatarUrl) memberPayload.avatarUrl = params.targetUser.avatarUrl;
    batch.set(doc(db, `workspaces/${params.workspaceId}/members`, params.targetUser.uid), memberPayload);

    batch.set(doc(db, 'user_workspaces', `${params.targetUser.uid}_${params.workspaceId}`), {
      uid: params.targetUser.uid,
      workspaceId: params.workspaceId,
      workspaceName: params.workspaceName,
      workspaceSlug: params.workspaceSlug,
      role: params.role,
      joinedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  await syncWorkspaceMemberAccess(params.workspaceId, nextMemberUids, params.invitedByUid);
  await registerManifestPaths(params.workspaceId, nextMemberUids, [path]);

  await sendNotification({
    recipientId: params.targetUser.uid,
    actorId: params.invitedByUid,
    actorName: params.invitedByName,
    workspaceId: params.workspaceId,
    type: 'WORKSPACE_INVITE',
    title: `Added to ${params.workspaceName}`,
    message: `${params.invitedByName} added you to ${params.workspaceName} as ${params.role}.`,
  });

  await logActivity({
    workspaceId: params.workspaceId,
    actorId: params.invitedByUid,
    actorName: params.invitedByName,
    action: 'MEMBER_ADDED',
    entityType: 'member',
    entityId: params.targetUser.uid,
    summary: `Added ${params.targetUser.displayName} (${params.role}) to workspace`,
    memberUids: nextMemberUids,
  });
}

export async function sendWorkspaceInvitation(params: {
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  email: string;
  actorRole: WorkspaceRole;
  role: InvitableRole;
  invitedByUid: string;
  invitedByName: string;
  currentMemberUids: string[];
  currentMembers: WorkspaceMember[];
  existingInvitations: Invitation[];
  ttlMs?: number;
}): Promise<{ inviteId: string; token: string; registeredAccountFound: boolean }> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestSendWorkspaceInvitation(params);
  }
  if (!canInviteWithRole(params.actorRole, params.role)) {
    throw new Error(`Role ${params.actorRole} is not permitted to invite as ${params.role}.`);
  }

  const normalizedEmail = params.email.trim().toLowerCase().slice(0, 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  // Prevent inviting existing workspace members (by email or hashed directory uid)
  if (params.currentMembers.some((m) => (m.email || '').trim().toLowerCase() === normalizedEmail)) {
    throw new Error('This user is already an active member of this workspace.');
  }

  let registeredUser: UserDirectoryEntry | null = null;
  try {
    const emailHash = await hashEmail(normalizedEmail);
    const dirSnap = await getDoc(doc(db, 'user_directory', emailHash));
    if (dirSnap.exists()) {
      registeredUser = dirSnap.data() as UserDirectoryEntry;
      if (params.currentMemberUids.includes(registeredUser.uid)) {
        throw new Error(`${registeredUser.displayName} is already an active member of this workspace.`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('already an active member')) {
      throw err;
    }
  }

  // Check for duplicate active pending invitations; expire overdue ones automatically
  const now = Date.now();
  for (const inv of params.existingInvitations) {
    if (inv.email.trim().toLowerCase() === normalizedEmail && inv.status === 'PENDING') {
      const expMs = Date.parse(inv.expiresAtIso || '');
      if (!Number.isNaN(expMs) && expMs <= now) {
        await expireInvitation(params.workspaceId, inv.id).catch(() => undefined);
      } else {
        throw new Error(`A pending invitation already exists for ${normalizedEmail}.`);
      }
    }
  }

  const inviteId = createId('inv');
  const token = `${createId('tok')}${crypto.getRandomValues(new Uint32Array(2)).join('')}`.slice(0, 48);
  const expiresAtIso = new Date(now + (params.ttlMs || DEFAULT_INVITE_TTL_MS)).toISOString();
  const path = `workspaces/${params.workspaceId}/invitations/${inviteId}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, `workspaces/${params.workspaceId}/invitations`, inviteId), {
      workspaceId: params.workspaceId,
      workspaceName: params.workspaceName,
      workspaceSlug: params.workspaceSlug,
      email: normalizedEmail,
      role: params.role,
      invitedByUid: params.invitedByUid,
      invitedByName: params.invitedByName.slice(0, 100),
      status: 'PENDING',
      token,
      expiresAtIso,
      memberUids: params.currentMemberUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'user_invitations', inviteId), {
      workspaceId: params.workspaceId,
      workspaceName: params.workspaceName,
      workspaceSlug: params.workspaceSlug,
      email: normalizedEmail,
      role: params.role,
      invitedByUid: params.invitedByUid,
      invitedByName: params.invitedByName.slice(0, 100),
      status: 'PENDING',
      token,
      expiresAtIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    await registerManifestPaths(params.workspaceId, params.currentMemberUids, [path]);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  if (registeredUser) {
    await sendNotification({
      recipientId: registeredUser.uid,
      actorId: params.invitedByUid,
      actorName: params.invitedByName,
      workspaceId: params.workspaceId,
      type: 'WORKSPACE_INVITE',
      title: `Invitation to ${params.workspaceName}`,
      message: `${params.invitedByName} invited you to join ${params.workspaceName} as ${params.role}.`,
      actionUrl: `?invite=${encodeURIComponent(token)}`,
    }).catch(() => undefined);
  }

  return {
    inviteId,
    token,
    registeredAccountFound: Boolean(registeredUser),
  };
}

export interface BatchInviteEntryResult {
  email: string;
  inviteId: string;
  token: string;
  registeredAccountFound: boolean;
}

export interface BatchInviteResult {
  sent: BatchInviteEntryResult[];
  skipped: Array<{ email: string; reason: string }>;
}

export async function sendWorkspaceInvitationsBatch(params: {
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  emails: string[];
  actorRole: WorkspaceRole;
  role: InvitableRole;
  invitedByUid: string;
  invitedByName: string;
  currentMemberUids: string[];
  currentMembers: WorkspaceMember[];
  existingInvitations: Invitation[];
  ttlMs?: number;
}): Promise<BatchInviteResult> {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    return guestSendWorkspaceInvitationsBatch(params);
  }
  if (!canInviteWithRole(params.actorRole, params.role)) {
    throw new Error(`Role ${params.actorRole} is not permitted to invite as ${params.role}.`);
  }

  const now = Date.now();
  const activeMemberEmails = new Set(
    params.currentMembers.map((m) => (m.email || '').trim().toLowerCase()).filter(Boolean)
  );
  const pendingByEmail = new Map<string, Invitation[]>();
  for (const inv of params.existingInvitations) {
    if (inv.status !== 'PENDING') continue;
    const key = inv.email.trim().toLowerCase();
    const list = pendingByEmail.get(key) || [];
    list.push(inv);
    pendingByEmail.set(key, list);
  }

  const seenInBatch = new Set<string>();
  const candidateEmails: string[] = [];
  const skipped: Array<{ email: string; reason: string }> = [];

  for (const rawEmail of params.emails) {
    const normalizedEmail = rawEmail.trim().toLowerCase().slice(0, 254);
    if (!normalizedEmail) continue;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      skipped.push({ email: normalizedEmail, reason: 'Invalid email address' });
      continue;
    }
    if (seenInBatch.has(normalizedEmail)) continue;
    seenInBatch.add(normalizedEmail);

    if (activeMemberEmails.has(normalizedEmail)) {
      skipped.push({ email: normalizedEmail, reason: 'Already an active member' });
      continue;
    }

    const pendingMatches = pendingByEmail.get(normalizedEmail) || [];
    let hasActivePending = false;
    for (const inv of pendingMatches) {
      const expMs = Date.parse(inv.expiresAtIso || '');
      if (!Number.isNaN(expMs) && expMs <= now) {
        await expireInvitation(params.workspaceId, inv.id).catch(() => undefined);
      } else {
        hasActivePending = true;
      }
    }
    if (hasActivePending) {
      skipped.push({ email: normalizedEmail, reason: 'Pending invitation already exists' });
      continue;
    }

    candidateEmails.push(normalizedEmail);
  }

  if (candidateEmails.length === 0) {
    return { sent: [], skipped };
  }

  // Look up hashed directory entries in controlled parallel chunks
  const directoryByEmail = new Map<string, UserDirectoryEntry | null>();
  const LOOKUP_CONCURRENCY = 15;
  for (let i = 0; i < candidateEmails.length; i += LOOKUP_CONCURRENCY) {
    const slice = candidateEmails.slice(i, i + LOOKUP_CONCURRENCY);
    await Promise.all(
      slice.map(async (email) => {
        try {
          const emailHash = await hashEmail(email);
          const dirSnap = await getDoc(doc(db, 'user_directory', emailHash));
          directoryByEmail.set(email, dirSnap.exists() ? (dirSnap.data() as UserDirectoryEntry) : null);
        } catch {
          directoryByEmail.set(email, null);
        }
      })
    );
  }

  const readyTargets: Array<{ email: string; registeredUser: UserDirectoryEntry | null }> = [];
  for (const email of candidateEmails) {
    const registeredUser = directoryByEmail.get(email) || null;
    if (registeredUser && params.currentMemberUids.includes(registeredUser.uid)) {
      skipped.push({
        email,
        reason: `${registeredUser.displayName} is already an active member`,
      });
      continue;
    }
    readyTargets.push({ email, registeredUser });
  }

  if (readyTargets.length === 0) {
    return { sent: [], skipped };
  }

  const expiresAtIso = new Date(now + (params.ttlMs || DEFAULT_INVITE_TTL_MS)).toISOString();
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const createdPaths: string[] = [];
  const sent: BatchInviteEntryResult[] = [];
  const notificationPayloads: Array<{
    recipientId: string;
    token: string;
  }> = [];

  for (const target of readyTargets) {
    const inviteId = createId('inv');
    const token = `${createId('tok')}${crypto.getRandomValues(new Uint32Array(2)).join('')}`.slice(0, 48);
    const path = `workspaces/${params.workspaceId}/invitations/${inviteId}`;
    createdPaths.push(path);

    ops.push((batch) => {
      batch.set(doc(db, `workspaces/${params.workspaceId}/invitations`, inviteId), {
        workspaceId: params.workspaceId,
        workspaceName: params.workspaceName,
        workspaceSlug: params.workspaceSlug,
        email: target.email,
        role: params.role,
        invitedByUid: params.invitedByUid,
        invitedByName: params.invitedByName.slice(0, 100),
        status: 'PENDING',
        token,
        expiresAtIso,
        memberUids: params.currentMemberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    ops.push((batch) => {
      batch.set(doc(db, 'user_invitations', inviteId), {
        workspaceId: params.workspaceId,
        workspaceName: params.workspaceName,
        workspaceSlug: params.workspaceSlug,
        email: target.email,
        role: params.role,
        invitedByUid: params.invitedByUid,
        invitedByName: params.invitedByName.slice(0, 100),
        status: 'PENDING',
        token,
        expiresAtIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    sent.push({
      email: target.email,
      inviteId,
      token,
      registeredAccountFound: Boolean(target.registeredUser),
    });

    if (target.registeredUser) {
      notificationPayloads.push({ recipientId: target.registeredUser.uid, token });
    }
  }

  try {
    await commitOperationsInChunks(ops);
    const MANIFEST_CHUNK = 250;
    for (let i = 0; i < createdPaths.length; i += MANIFEST_CHUNK) {
      await registerManifestPaths(
        params.workspaceId,
        params.currentMemberUids,
        createdPaths.slice(i, i + MANIFEST_CHUNK)
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, createdPaths[0] || `workspaces/${params.workspaceId}/invitations`);
  }

  const NOTIF_CONCURRENCY = 10;
  for (let i = 0; i < notificationPayloads.length; i += NOTIF_CONCURRENCY) {
    const slice = notificationPayloads.slice(i, i + NOTIF_CONCURRENCY);
    await Promise.all(
      slice.map((n) =>
        sendNotification({
          recipientId: n.recipientId,
          actorId: params.invitedByUid,
          actorName: params.invitedByName,
          workspaceId: params.workspaceId,
          type: 'WORKSPACE_INVITE',
          title: `Invitation to ${params.workspaceName}`,
          message: `${params.invitedByName} invited you to join ${params.workspaceName} as ${params.role}.`,
          actionUrl: `?invite=${encodeURIComponent(n.token)}`,
        }).catch(() => undefined)
      )
    );
  }

  return { sent, skipped };
}

export async function expireInvitation(workspaceId: string, inviteId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestExpireInvitation(workspaceId, inviteId);
    return;
  }
  const path = `workspaces/${workspaceId}/invitations/${inviteId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, `workspaces/${workspaceId}/invitations`, inviteId), {
      status: 'EXPIRED',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'user_invitations', inviteId), {
      status: 'EXPIRED',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function revokeInvitation(workspaceId: string, inviteId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestRevokeInvitation(workspaceId, inviteId);
    return;
  }
  const path = `workspaces/${workspaceId}/invitations/${inviteId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, `workspaces/${workspaceId}/invitations`, inviteId), {
      status: 'REVOKED',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'user_invitations', inviteId), {
      status: 'REVOKED',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function validateInvitationForUser(
  invite: UserInvitationRecord,
  userEmail: string | null | undefined,
  tokenCheck?: string
): Promise<{ valid: boolean; reason?: string }> {
  const normalizedUserEmail = (userEmail || '').trim().toLowerCase();
  if (!normalizedUserEmail || invite.email.trim().toLowerCase() !== normalizedUserEmail) {
    return { valid: false, reason: 'This invitation was issued to a different email address.' };
  }
  if (tokenCheck && invite.token !== tokenCheck) {
    return { valid: false, reason: 'Invalid invitation verification token.' };
  }
  if (invite.status === 'REVOKED') {
    return { valid: false, reason: 'This invitation has been revoked by a workspace administrator.' };
  }
  if (invite.status === 'REJECTED') {
    return { valid: false, reason: 'This invitation has already been declined.' };
  }
  if (invite.status === 'ACCEPTED') {
    return { valid: false, reason: 'This invitation has already been accepted.' };
  }
  if (invite.status === 'EXPIRED' || Date.parse(invite.expiresAtIso) <= Date.now()) {
    return { valid: false, reason: 'This invitation has expired.' };
  }
  return { valid: true };
}

export async function acceptWorkspaceInvitation(params: {
  invite: UserInvitationRecord;
  user: User;
  displayName: string;
  tokenCheck?: string;
}): Promise<string> {
  const validation = await validateInvitationForUser(params.invite, params.user.email, params.tokenCheck);
  if (!validation.valid) {
    throw new Error(validation.reason || 'Invitation cannot be accepted.');
  }

  const wsId = params.invite.workspaceId;
  const inviteId = params.invite.id;
  const assignedRole = normalizeInvitableRole(params.invite.role);
  const path = `workspaces/${wsId}/invitations/${inviteId}`;

  // Fetch authoritative workspace + invitation from Firestore to prevent stale client races
  const [wsSnap, wsInvSnap] = await Promise.all([
    getDoc(doc(db, 'workspaces', wsId)),
    getDoc(doc(db, `workspaces/${wsId}/invitations`, inviteId)),
  ]);

  if (!wsSnap.exists()) {
    throw new Error('This workspace no longer exists.');
  }
  if (!wsInvSnap.exists()) {
    throw new Error('Invitation record could not be found.');
  }

  const wsData = wsSnap.data() as Workspace;
  const invData = wsInvSnap.data() as Invitation;
  if (invData.status !== 'PENDING') {
    throw new Error(`Invitation is no longer active (status: ${invData.status}).`);
  }
  if (Date.parse(invData.expiresAtIso) <= Date.now()) {
    throw new Error('This invitation has expired.');
  }

  const existingMemberUids = Array.isArray(wsData.memberUids) ? wsData.memberUids : [];
  if (existingMemberUids.includes(params.user.uid)) {
    // Already a member — ensure user_workspaces link exists and mark invite accepted
    const repairBatch = writeBatch(db);
    repairBatch.update(doc(db, `workspaces/${wsId}/invitations`, inviteId), {
      status: 'ACCEPTED',
      acceptedByUid: params.user.uid,
      acceptedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
    repairBatch.update(doc(db, 'user_invitations', inviteId), {
      status: 'ACCEPTED',
      acceptedByUid: params.user.uid,
      updatedAt: serverTimestamp(),
    });
    await repairBatch.commit();
    await syncWorkspaceMemberAccess(wsId, existingMemberUids, params.user.uid);
    return wsId;
  }

  const nextMemberUids = Array.from(new Set([...existingMemberUids, params.user.uid])).slice(0, 50);
  const acceptedAtIso = new Date().toISOString();

  try {
    const batch1 = writeBatch(db);
    batch1.update(doc(db, `workspaces/${wsId}/invitations`, inviteId), {
      status: 'ACCEPTED',
      acceptedByUid: params.user.uid,
      acceptedAtIso,
      memberUids: nextMemberUids,
      updatedAt: serverTimestamp(),
    });
    batch1.update(doc(db, 'user_invitations', inviteId), {
      status: 'ACCEPTED',
      acceptedByUid: params.user.uid,
      updatedAt: serverTimestamp(),
    });
    batch1.update(doc(db, 'workspaces', wsId), {
      memberUids: nextMemberUids,
      lastAcceptedInviteId: inviteId,
      updatedAt: serverTimestamp(),
    });

    const memberPayload: Record<string, unknown> = {
      uid: params.user.uid,
      workspaceId: wsId,
      email: (params.user.email || params.invite.email).toLowerCase(),
      displayName: params.displayName.slice(0, 100),
      role: assignedRole,
      memberUids: nextMemberUids,
      joinedAt: serverTimestamp(),
    };
    if (params.user.photoURL) memberPayload.avatarUrl = params.user.photoURL.slice(0, 2000);
    batch1.set(doc(db, `workspaces/${wsId}/members`, params.user.uid), memberPayload);

    batch1.set(doc(db, 'user_workspaces', `${params.user.uid}_${wsId}`), {
      uid: params.user.uid,
      workspaceId: wsId,
      workspaceName: wsData.name,
      workspaceSlug: wsData.slug,
      role: assignedRole,
      joinedAt: serverTimestamp(),
    });

    await batch1.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  // Immediately synchronize memberUids on ALL existing workspace documents (projects, boards, columns, tasks, etc.)
  await syncWorkspaceMemberAccess(wsId, nextMemberUids, params.user.uid);
  await registerManifestPaths(wsId, nextMemberUids, [`workspaces/${wsId}/members/${params.user.uid}`]);
  await provisionDefaultWidgetsForMember(wsId, params.user.uid, nextMemberUids).catch(() => undefined);

  await logActivity({
    workspaceId: wsId,
    actorId: params.user.uid,
    actorName: params.displayName,
    action: 'MEMBER_JOINED',
    entityType: 'member',
    entityId: params.user.uid,
    summary: `Joined workspace as ${assignedRole} via invitation`,
    memberUids: nextMemberUids,
  }).catch(() => undefined);

  await sendNotification({
    recipientId: params.invite.invitedByUid,
    actorId: params.user.uid,
    actorName: params.displayName,
    workspaceId: wsId,
    type: 'WORKSPACE_INVITE',
    title: 'Invitation accepted',
    message: `${params.displayName} joined ${wsData.name} as ${assignedRole}.`,
  }).catch(() => undefined);

  return wsId;
}

export async function rejectWorkspaceInvitation(params: {
  invite: UserInvitationRecord;
  user: User;
}) {
  const validation = await validateInvitationForUser(params.invite, params.user.email);
  if (!validation.valid) {
    throw new Error(validation.reason || 'Invitation cannot be declined.');
  }
  const path = `workspaces/${params.invite.workspaceId}/invitations/${params.invite.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, `workspaces/${params.invite.workspaceId}/invitations`, params.invite.id), {
      status: 'REJECTED',
      acceptedByUid: params.user.uid,
      rejectedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'user_invitations', params.invite.id), {
      status: 'REJECTED',
      acceptedByUid: params.user.uid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateWorkspaceMemberRole(params: {
  workspaceId: string;
  actorUid: string;
  actorRole: WorkspaceRole;
  members: WorkspaceMember[];
  targetUid: string;
  nextRole: WorkspaceRole;
}) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    guestUpdateWorkspaceMemberRole(params);
    return;
  }
  const target = params.members.find((m) => m.uid === params.targetUid);
  if (!target) throw new Error('Member not found in workspace.');
  const ownerCount = params.members.filter((m) => normalizeWorkspaceRole(m.role) === 'OWNER').length;
  const check = canChangeMemberRole({
    actorRole: params.actorRole,
    targetCurrentRole: target.role,
    nextRole: params.nextRole,
    isSelf: params.actorUid === params.targetUid,
    ownerCount,
  });
  if (!check.allowed) {
    throw new Error(check.reason || 'Permission denied for role change.');
  }

  const path = `workspaces/${params.workspaceId}/members/${params.targetUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, `workspaces/${params.workspaceId}/members`, params.targetUid), {
      role: params.nextRole,
    });
    batch.update(doc(db, 'user_workspaces', `${params.targetUid}_${params.workspaceId}`), {
      role: params.nextRole,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function transferWorkspaceOwnership(params: {
  workspaceId: string;
  currentOwnerUid: string;
  newOwnerUid: string;
  members: WorkspaceMember[];
}) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    guestTransferWorkspaceOwnership(params);
    return;
  }
  if (params.currentOwnerUid === params.newOwnerUid) {
    throw new Error('You already own this workspace.');
  }
  const target = params.members.find((m) => m.uid === params.newOwnerUid);
  if (!target) {
    throw new Error('Selected recipient is not an active workspace member.');
  }
  const path = `workspaces/${params.workspaceId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', params.workspaceId), {
      ownerId: params.newOwnerUid,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, `workspaces/${params.workspaceId}/members`, params.newOwnerUid), {
      role: 'OWNER',
    });
    batch.update(doc(db, 'user_workspaces', `${params.newOwnerUid}_${params.workspaceId}`), {
      role: 'OWNER',
    });
    batch.update(doc(db, `workspaces/${params.workspaceId}/members`, params.currentOwnerUid), {
      role: 'ADMIN',
    });
    batch.update(doc(db, 'user_workspaces', `${params.currentOwnerUid}_${params.workspaceId}`), {
      role: 'ADMIN',
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeWorkspaceMember(params: {
  workspaceId: string;
  actorUid: string;
  actorRole: WorkspaceRole;
  members: WorkspaceMember[];
  targetUid: string;
  currentMemberUids: string[];
}) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(params.workspaceId)) {
    guestRemoveWorkspaceMember(params);
    return;
  }
  const target = params.members.find((m) => m.uid === params.targetUid);
  const ownerCount = params.members.filter((m) => normalizeWorkspaceRole(m.role) === 'OWNER').length;
  const check = canRemoveWorkspaceMember({
    actorRole: params.actorRole,
    targetRole: target?.role || 'MEMBER',
    isSelf: params.actorUid === params.targetUid,
    ownerCount,
  });
  if (!check.allowed) {
    throw new Error(check.reason || 'Cannot remove this member.');
  }

  const nextMemberUids = params.currentMemberUids.filter((id) => id !== params.targetUid);
  const path = `workspaces/${params.workspaceId}/members/${params.targetUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', params.workspaceId), {
      memberUids: nextMemberUids,
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, `workspaces/${params.workspaceId}/members`, params.targetUid));
    batch.delete(doc(db, 'user_workspaces', `${params.targetUid}_${params.workspaceId}`));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }

  // Strip removed member UID from all child workspace documents immediately
  if (params.actorUid !== params.targetUid) {
    await syncWorkspaceMemberAccess(params.workspaceId, nextMemberUids, params.actorUid).catch(() => undefined);
  }
}

export async function leaveWorkspace(params: {
  workspaceId: string;
  userUid: string;
  ownerId: string;
  currentMemberUids: string[];
}) {
  if (params.userUid === params.ownerId) {
    throw new Error('Transfer workspace ownership or delete the workspace before leaving.');
  }
  const nextMemberUids = params.currentMemberUids.filter((id) => id !== params.userUid);
  const path = `workspaces/${params.workspaceId}/members/${params.userUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', params.workspaceId), {
      memberUids: nextMemberUids,
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, `workspaces/${params.workspaceId}/members`, params.userUid));
    batch.delete(doc(db, 'user_workspaces', `${params.userUid}_${params.workspaceId}`));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteWorkspace(workspaceId: string, ownerId: string) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestDeleteWorkspace(workspaceId);
    return;
  }
  const callerUid = await assertWorkspaceAccess(workspaceId, 'delete', 'workspace');
  const path = `workspaces/${workspaceId}`;
  try {
    const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

    const tasksSnap = await getDocs(
      query(collection(db, `workspaces/${workspaceId}/tasks`), where('memberUids', 'array-contains', callerUid))
    );
    for (const tDoc of tasksSnap.docs) {
      const tPath = `workspaces/${workspaceId}/tasks/${tDoc.id}`;
      const [subS, comS, attS, depS] = await Promise.all([
        getDocs(query(collection(db, `${tPath}/subtasks`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/comments`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/attachments`), where('memberUids', 'array-contains', callerUid))),
        getDocs(query(collection(db, `${tPath}/dependencies`), where('memberUids', 'array-contains', callerUid))),
      ]);
      subS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      comS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      attS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      depS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
      ops.push((b) => b.delete(tDoc.ref));
    }

    const [colS, brdS, prjS, lblS, actS, wgtS, invS, memS] = await Promise.all([
      getDocs(query(collection(db, `workspaces/${workspaceId}/columns`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/boards`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/projects`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/labels`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/activity`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/widgets`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/invitations`), where('memberUids', 'array-contains', callerUid))),
      getDocs(query(collection(db, `workspaces/${workspaceId}/members`), where('memberUids', 'array-contains', callerUid))),
    ]);

    colS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    brdS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    prjS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    lblS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    actS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    wgtS.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
    invS.docs.forEach((d) => {
      ops.push((b) => b.delete(d.ref));
      ops.push((b) => b.delete(doc(db, 'user_invitations', d.id)));
    });

    // Delete member docs after non-owner user_workspaces links, keeping owner member till last batch with workspace doc
    for (const mDoc of memS.docs) {
      ops.push((b) => b.delete(doc(db, 'user_workspaces', `${mDoc.id}_${workspaceId}`)));
      if (mDoc.id !== ownerId) {
        ops.push((b) => b.delete(mDoc.ref));
      }
    }

    ops.push((b) => b.delete(doc(db, `workspaces/${workspaceId}/meta`, 'manifest')));

    await commitOperationsInChunks(ops);

    // Final atomic batch removes owner member + workspace doc together
    const finalBatch = writeBatch(db);
    finalBatch.delete(doc(db, `workspaces/${workspaceId}/members`, ownerId));
    finalBatch.delete(doc(db, 'workspaces', workspaceId));
    await finalBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteUserAccount(user: User) {
  const path = `users_private/${user.uid}`;
  try {
    const linksSnap = await getDocs(
      query(collection(db, 'user_workspaces'), where('uid', '==', user.uid))
    );
    for (const linkDoc of linksSnap.docs) {
      const link = linkDoc.data() as { workspaceId: string; role: string };
      if (normalizeWorkspaceRole(link.role) === 'OWNER') {
        throw new Error(
          'You still own one or more workspaces. Transfer ownership or delete your owned workspaces first.'
        );
      }
    }

    for (const linkDoc of linksSnap.docs) {
      const link = linkDoc.data() as { workspaceId: string };
      const wsSnap = await getDoc(doc(db, 'workspaces', link.workspaceId));
      if (wsSnap.exists()) {
        const ws = wsSnap.data() as Workspace;
        await leaveWorkspace({
          workspaceId: link.workspaceId,
          userUid: user.uid,
          ownerId: ws.ownerId,
          currentMemberUids: ws.memberUids || [],
        });
      }
    }

    const notifSnap = await getDocs(
      query(collection(db, 'notifications'), where('recipientId', '==', user.uid))
    );
    const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = notifSnap.docs.map(
      (d) => (b) => b.delete(d.ref)
    );
    if (user.email) {
      const emailHash = await hashEmail(user.email);
      ops.push((b) => b.delete(doc(db, 'user_directory', emailHash)));
    }
    ops.push((b) => b.delete(doc(db, 'users_public', user.uid)));
    ops.push((b) => b.delete(doc(db, 'users_private', user.uid)));
    await commitOperationsInChunks(ops);

    await deleteUser(user);
  } catch (err) {
    if (err instanceof Error && err.message.includes('Transfer ownership')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateWorkspaceDetails(
  workspaceId: string,
  updates: { name: string; description?: string },
  memberUids?: string[]
) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestUpdateWorkspaceDetails(workspaceId, updates);
    return;
  }
  const path = `workspaces/${workspaceId}`;
  try {
    const cleanName = updates.name.trim().slice(0, 120);
    const payload: Record<string, unknown> = {
      name: cleanName,
      updatedAt: serverTimestamp(),
    };
    if (updates.description !== undefined) {
      payload.description = updates.description.trim().slice(0, 500);
    }
    await updateDoc(doc(db, 'workspaces', workspaceId), payload);

    // Keep user_workspaces workspaceName synchronized for members
    if (memberUids && memberUids.length > 0) {
      const batch = writeBatch(db);
      memberUids.slice(0, 50).forEach((uid) => {
        batch.update(doc(db, 'user_workspaces', `${uid}_${workspaceId}`), {
          workspaceName: cleanName,
        });
      });
      await batch.commit().catch(() => undefined);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleDashboardWidget(
  workspaceId: string,
  widgetId: string,
  isVisible: boolean
) {
  if (isGuestSandboxActive() && isGuestSandboxWorkspace(workspaceId)) {
    guestToggleDashboardWidget(workspaceId, widgetId, isVisible);
    return;
  }
  const path = `workspaces/${workspaceId}/widgets/${widgetId}`;
  try {
    await updateDoc(doc(db, `workspaces/${workspaceId}/widgets`, widgetId), { isVisible });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markNotificationRead(notificationId: string, isRead: boolean) {
  if (isGuestSandboxActive() && isGuestSandboxNotification(notificationId)) {
    guestMarkNotificationRead(notificationId, isRead);
    return;
  }
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(notificationIds: string[]) {
  if (isGuestSandboxActive() && notificationIds.some((id) => isGuestSandboxNotification(id))) {
    guestMarkAllNotificationsRead(notificationIds);
    return;
  }
  try {
    const batch = writeBatch(db);
    notificationIds.forEach((id) => {
      batch.update(doc(db, 'notifications', id), { isRead: true });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

export async function fetchAdminOverview(): Promise<{
  users: UserPrivate[];
  workspaces: Array<{ id: string; name: string; slug: string; ownerId: string; memberCount: number }>;
  admins: Array<{ uid: string; email: string; role: string }>;
  recentTasks: Task[];
  recentBoards: Board[];
}> {
  try {
    const [usersSnap, wsSnap, adminsSnap] = await Promise.all([
      getDocs(query(collection(db, 'users_private'), limit(100))),
      getDocs(query(collection(db, 'workspaces'), limit(50))),
      getDocs(query(collection(db, 'admins'), limit(50))),
    ]);

    const users = usersSnap.docs.map((d) => d.data() as UserPrivate);
    const workspaces = wsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        slug: String(data.slug || ''),
        ownerId: String(data.ownerId || ''),
        memberCount: Array.isArray(data.memberUids) ? data.memberUids.length : 1,
      };
    });
    const admins = adminsSnap.docs.map((d) => d.data() as { uid: string; email: string; role: string });

    const recentTasks: Task[] = [];
    const recentBoards: Board[] = [];
    for (const ws of workspaces.slice(0, 5)) {
      const tSnap = await getDocs(query(collection(db, `workspaces/${ws.id}/tasks`), orderBy('createdAt', 'desc'), limit(10)));
      tSnap.docs.forEach((td) => recentTasks.push({ id: td.id, ...(td.data() as Omit<Task, 'id'>) }));
      const bSnap = await getDocs(query(collection(db, `workspaces/${ws.id}/boards`), limit(10)));
      bSnap.docs.forEach((bd) => recentBoards.push({ id: bd.id, ...(bd.data() as Omit<Board, 'id'>) }));
    }

    return { users, workspaces, admins, recentTasks, recentBoards };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_overview');
  }
}

export async function grantPlatformAdmin(uid: string, email: string) {
  const path = `admins/${uid}`;
  try {
    await setDoc(doc(db, 'admins', uid), {
      uid,
      email,
      role: 'SUPER_ADMIN',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function revokePlatformAdmin(uid: string) {
  const path = `admins/${uid}`;
  try {
    await deleteDoc(doc(db, 'admins', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
