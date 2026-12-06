import { createGuestDemoData, generateGuestId } from './guestDemoData';
import { canChangeMemberRole, canInviteWithRole, canRemoveWorkspaceMember, normalizeWorkspaceRole } from './rbac';
import { extractChangedTaskFields } from './taskDiff';
import { createId, slugify } from './utils';
import type {
  ActivityLog,
  Attachment,
  Board,
  Column,
  Comment,
  DashboardWidget,
  DependencyType,
  InvitableRole,
  Invitation,
  Label,
  NotificationItem,
  NotificationType,
  Priority,
  Project,
  ProjectStatus,
  Subtask,
  Task,
  TaskDependency,
  UserPrivate,
  UserPublic,
  UserWorkspaceLink,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../types/nexus';

const GUEST_STORAGE_KEY = 'nexus_guest_sandbox_v1';

export interface GuestSandboxState {
  active: boolean;
  guestId: string;
  publicProfile: UserPublic;
  privateProfile: UserPrivate;
  workspaces: Workspace[];
  workspaceLinks: UserWorkspaceLink[];
  members: WorkspaceMember[];
  invitations: Invitation[];
  labels: Label[];
  projects: Project[];
  boards: Board[];
  columns: Column[];
  tasks: Task[];
  activityLogs: ActivityLog[];
  widgets: DashboardWidget[];
  notifications: NotificationItem[];
  subtasks: Subtask[];
  comments: Comment[];
  attachments: Attachment[];
  dependencies: TaskDependency[];
}

type SandboxListener = (state: GuestSandboxState | null) => void;

const listeners = new Set<SandboxListener>();
let currentState: GuestSandboxState | null = null;

function persistToStorage(state: GuestSandboxState | null): void {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') return;
  try {
    if (!state || !state.active) {
      window.sessionStorage.removeItem(GUEST_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function notifyListeners(): void {
  persistToStorage(currentState);
  listeners.forEach((fn) => fn(currentState));
}

function flattenRecordLists<T>(map: Record<string, T[]>): T[] {
  const out: T[] = [];
  Object.values(map).forEach((arr) => {
    out.push(...arr);
  });
  return out;
}

function buildInitialState(guestId = generateGuestId()): GuestSandboxState {
  const displayName = 'Guest Builder';
  const bundle = createGuestDemoData(guestId, displayName);
  const nowIso = new Date().toISOString();

  const publicProfile: UserPublic = {
    uid: guestId,
    displayName,
    jobTitle: 'Guest Sandbox Explorer',
    bio: `Interactive temporary test session (${guestId})`,
    avatarUrl: '',
    isDiscoverable: false,
    lastActiveAt: nowIso,
  };

  const privateProfile: UserPrivate = {
    uid: guestId,
    email: `${guestId}@guest.nexus`,
    themePreference: 'DARK',
    reducedMotion: false,
    highContrast: false,
    keyboardShortcuts: true,
    notificationPrefs: {
      inAppAssigned: true,
      inAppComments: true,
      inAppDeadlines: true,
      emailDigest: 'INSTANT',
    },
  };

  return {
    active: true,
    guestId,
    publicProfile,
    privateProfile,
    workspaces: [bundle.workspace],
    workspaceLinks: bundle.workspaceLinks,
    members: bundle.members,
    invitations: [],
    labels: bundle.labels,
    projects: bundle.projects,
    boards: bundle.boards,
    columns: bundle.columns,
    tasks: bundle.tasks,
    activityLogs: bundle.activityLogs,
    widgets: bundle.widgets,
    notifications: bundle.notifications,
    subtasks: flattenRecordLists(bundle.subtasksByTaskId),
    comments: flattenRecordLists(bundle.commentsByTaskId),
    attachments: [],
    dependencies: flattenRecordLists(bundle.dependenciesByTaskId),
  };
}

export function initGuestSandbox(explicitGuestId?: string): GuestSandboxState {
  currentState = buildInitialState(explicitGuestId || generateGuestId());
  notifyListeners();
  return currentState;
}

export function restoreGuestSandbox(): GuestSandboxState | null {
  if (currentState?.active) return currentState;
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GuestSandboxState;
    if (parsed && parsed.active && typeof parsed.guestId === 'string' && parsed.guestId.startsWith('guest_')) {
      currentState = parsed;
      return currentState;
    }
  } catch {
    // Ignore malformed stored state
  }
  return null;
}

export function clearGuestSandbox(): void {
  currentState = null;
  notifyListeners();
}

export function getGuestSandboxSnapshot(): GuestSandboxState | null {
  return currentState;
}

export function subscribeGuestSandbox(listener: SandboxListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isGuestSandboxActive(): boolean {
  return Boolean(currentState?.active);
}

export function isGuestSandboxUid(uid?: string | null): boolean {
  return Boolean(currentState?.active && uid && uid === currentState.guestId);
}

export function isGuestSandboxWorkspace(workspaceId?: string | null): boolean {
  if (!currentState?.active || !workspaceId) return false;
  return currentState.workspaces.some((w) => w.id === workspaceId);
}

export function isGuestSandboxNotification(notificationId?: string | null): boolean {
  if (!currentState?.active || !notificationId) return false;
  return currentState.notifications.some((n) => n.id === notificationId);
}

function requireState(): GuestSandboxState {
  if (!currentState?.active) {
    throw new Error('Guest sandbox session is not active.');
  }
  return currentState;
}

function updateState(updater: (prev: GuestSandboxState) => GuestSandboxState): GuestSandboxState {
  const prev = requireState();
  currentState = updater(prev);
  notifyListeners();
  return currentState;
}

export function guestCreateWorkspaceWithStarterData(params: {
  uid: string;
  email?: string | null;
  avatarUrl?: string | null;
  displayName: string;
  name: string;
  description?: string;
  withStarterProject?: boolean;
}): string {
  const workspaceId = createId('ws');
  const slug = `${slugify(params.name)}-${workspaceId.slice(-4)}`;
  const memberUids = [params.uid];
  const cleanName = params.name.trim().slice(0, 120);
  const nowIso = new Date().toISOString();

  const workspace: Workspace = {
    id: workspaceId,
    name: cleanName,
    slug,
    description: params.description?.trim().slice(0, 500) || undefined,
    ownerId: params.uid,
    memberUids,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const member: WorkspaceMember = {
    id: params.uid,
    uid: params.uid,
    workspaceId,
    email: (params.email || `${params.uid}@guest.nexus`).toLowerCase(),
    displayName: params.displayName.slice(0, 100),
    avatarUrl: params.avatarUrl || undefined,
    role: 'OWNER',
    memberUids,
    joinedAt: nowIso,
  };

  const link: UserWorkspaceLink = {
    id: `${params.uid}_${workspaceId}`,
    uid: params.uid,
    workspaceId,
    workspaceName: cleanName,
    workspaceSlug: slug,
    role: 'OWNER',
  };

  const widgetDefs: Array<{ type: DashboardWidget['widgetType']; title: string; colSpan: number }> = [
    { type: 'TASK_SUMMARY', title: 'Workspace Velocity', colSpan: 2 },
    { type: 'VELOCITY_CHART', title: 'Throughput Trend', colSpan: 2 },
    { type: 'UPCOMING_DEADLINES', title: 'Upcoming Deadlines', colSpan: 1 },
    { type: 'TEAM_WORKLOAD', title: 'Team Workload', colSpan: 1 },
    { type: 'RECENT_ACTIVITY', title: 'Live Activity Stream', colSpan: 1 },
  ];
  const newWidgets: DashboardWidget[] = widgetDefs.map((w, idx) => ({
    id: createId('wgt'),
    workspaceId,
    userId: params.uid,
    widgetType: w.type,
    title: w.title,
    position: idx,
    colSpan: w.colSpan,
    isVisible: true,
    memberUids,
  }));

  const newLabels: Label[] = [
    { id: createId('lbl'), workspaceId, name: 'Architecture', color: '#6366F1', memberUids },
    { id: createId('lbl'), workspaceId, name: 'Security', color: '#DC2626', memberUids },
    { id: createId('lbl'), workspaceId, name: 'Design', color: '#0EA5E9', memberUids },
    { id: createId('lbl'), workspaceId, name: 'Performance', color: '#16A34A', memberUids },
  ];

  const newProjects: Project[] = [];
  const newBoards: Board[] = [];
  const newColumns: Column[] = [];
  const newTasks: Task[] = [];
  const newSubtasks: Subtask[] = [];
  const newActivity: ActivityLog[] = [];

  if (params.withStarterProject !== false) {
    const projectId = createId('prj');
    const boardId = createId('brd');
    const isoPlusDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

    newProjects.push({
      id: projectId,
      workspaceId,
      key: 'NX',
      name: 'Core Platform Launch',
      description: 'Primary release roadmap covering architecture, sprints, and design craft.',
      color: '#6366F1',
      status: 'ACTIVE',
      priority: 'HIGH',
      startDate: isoPlusDays(-5),
      deadline: isoPlusDays(24),
      ownerId: params.uid,
      memberUids,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    newBoards.push({
      id: boardId,
      workspaceId,
      projectId,
      name: 'Execution Board',
      description: 'Sprint delivery workflow across engineering and product.',
      isDefault: true,
      position: 0,
      memberUids,
    });

    const cols = [
      { id: createId('col'), name: 'Backlog', color: '#64748B', isDoneState: false },
      { id: createId('col'), name: 'In Progress', color: '#6366F1', isDoneState: false },
      { id: createId('col'), name: 'In Review', color: '#D97706', isDoneState: false },
      { id: createId('col'), name: 'Done', color: '#16A34A', isDoneState: true },
    ];
    cols.forEach((c, idx) => {
      newColumns.push({
        id: c.id,
        workspaceId,
        projectId,
        boardId,
        name: c.name,
        color: c.color,
        position: idx,
        isDoneState: c.isDoneState,
        memberUids,
      });
    });

    const task1Id = createId('tsk');
    newTasks.push({
      id: task1Id,
      workspaceId,
      projectId,
      boardId,
      columnId: cols[1].id,
      sequenceNumber: 1,
      taskKey: 'NX-1',
      title: 'Plan initial sprint milestones & board workflow',
      description: 'Created automatically in your guest sandbox workspace.',
      priority: 'HIGH',
      position: 1000,
      startDate: isoPlusDays(-1),
      dueDate: isoPlusDays(5),
      estimatedHours: 4,
      assigneeId: params.uid,
      assigneeName: params.displayName,
      creatorId: params.uid,
      labelIds: [newLabels[0].id],
      version: 1,
      memberUids,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    newSubtasks.push({
      id: createId('sub'),
      workspaceId,
      taskId: task1Id,
      title: 'Review column WIP limits and due dates',
      isCompleted: false,
      position: 0,
      memberUids,
    });

    newActivity.push({
      id: createId('act'),
      workspaceId,
      projectId,
      actorId: params.uid,
      actorName: params.displayName,
      action: 'WORKSPACE_CREATED',
      entityType: 'workspace',
      entityId: workspaceId,
      summary: `Created workspace "${cleanName}" with starter project NX`,
      memberUids,
      createdAt: nowIso,
    });
  }

  updateState((prev) => ({
    ...prev,
    workspaces: [...prev.workspaces, workspace],
    workspaceLinks: [...prev.workspaceLinks, link],
    members: [...prev.members, member],
    widgets: [...prev.widgets, ...newWidgets],
    labels: [...prev.labels, ...newLabels],
    projects: [...prev.projects, ...newProjects],
    boards: [...prev.boards, ...newBoards],
    columns: [...prev.columns, ...newColumns],
    tasks: [...prev.tasks, ...newTasks],
    subtasks: [...prev.subtasks, ...newSubtasks],
    activityLogs: [...newActivity, ...prev.activityLogs],
  }));

  return workspaceId;
}

export function guestUpdateWorkspaceDetails(
  workspaceId: string,
  updates: { name: string; description?: string }
): void {
  const cleanName = updates.name.trim().slice(0, 120);
  const cleanDesc = updates.description !== undefined ? updates.description.trim().slice(0, 500) : undefined;
  const nowIso = new Date().toISOString();
  updateState((prev) => ({
    ...prev,
    workspaces: prev.workspaces.map((w) =>
      w.id === workspaceId
        ? {
            ...w,
            name: cleanName,
            description: cleanDesc !== undefined ? cleanDesc : w.description,
            updatedAt: nowIso,
          }
        : w
    ),
    workspaceLinks: prev.workspaceLinks.map((l) =>
      l.workspaceId === workspaceId ? { ...l, workspaceName: cleanName } : l
    ),
  }));
}

export function guestDeleteWorkspace(workspaceId: string): void {
  updateState((prev) => ({
    ...prev,
    workspaces: prev.workspaces.filter((w) => w.id !== workspaceId),
    workspaceLinks: prev.workspaceLinks.filter((l) => l.workspaceId !== workspaceId),
    members: prev.members.filter((m) => m.workspaceId !== workspaceId),
    invitations: prev.invitations.filter((i) => i.workspaceId !== workspaceId),
    labels: prev.labels.filter((l) => l.workspaceId !== workspaceId),
    projects: prev.projects.filter((p) => p.workspaceId !== workspaceId),
    boards: prev.boards.filter((b) => b.workspaceId !== workspaceId),
    columns: prev.columns.filter((c) => c.workspaceId !== workspaceId),
    tasks: prev.tasks.filter((t) => t.workspaceId !== workspaceId),
    activityLogs: prev.activityLogs.filter((a) => a.workspaceId !== workspaceId),
    widgets: prev.widgets.filter((w) => w.workspaceId !== workspaceId),
    subtasks: prev.subtasks.filter((s) => s.workspaceId !== workspaceId),
    comments: prev.comments.filter((c) => c.workspaceId !== workspaceId),
    attachments: prev.attachments.filter((a) => a.workspaceId !== workspaceId),
    dependencies: prev.dependencies.filter((d) => d.workspaceId !== workspaceId),
  }));
}

export function guestLogActivity(params: {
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
}): void {
  const entry: ActivityLog = {
    id: createId('act'),
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    taskId: params.taskId,
    actorId: params.actorId,
    actorName: params.actorName.slice(0, 100),
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    summary: params.summary.slice(0, 300),
    memberUids: params.memberUids,
    createdAt: new Date().toISOString(),
  };
  updateState((prev) => ({
    ...prev,
    activityLogs: [entry, ...prev.activityLogs],
  }));
}

export function guestSendNotification(params: {
  recipientId: string;
  actorId: string;
  actorName: string;
  workspaceId?: string;
  type: NotificationType;
  title: string;
  message: string;
  actionUrl?: string;
}): void {
  const state = requireState();
  if (params.recipientId !== state.guestId) {
    return;
  }
  const item: NotificationItem = {
    id: createId('ntf'),
    recipientId: params.recipientId,
    actorId: params.actorId,
    actorName: params.actorName.slice(0, 100),
    workspaceId: params.workspaceId,
    type: params.type,
    title: params.title.slice(0, 120),
    message: params.message.slice(0, 400),
    isRead: false,
    actionUrl: params.actionUrl,
    createdAt: new Date().toISOString(),
  };
  updateState((prev) => ({
    ...prev,
    notifications: [item, ...prev.notifications],
  }));
}

export function guestCreateProject(params: {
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
}): { projectId: string; boardId: string } {
  const projectId = createId('prj');
  const boardId = createId('brd');
  const cleanKey = params.key.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'PRJ';
  const cleanName = params.name.trim().slice(0, 120);
  const nowIso = new Date().toISOString();

  const project: Project = {
    id: projectId,
    workspaceId: params.workspaceId,
    key: cleanKey,
    name: cleanName,
    description: params.description?.trim().slice(0, 2000) || undefined,
    color: params.color,
    status: 'ACTIVE',
    priority: params.priority,
    startDate: params.startDate,
    deadline: params.deadline,
    ownerId: params.ownerId,
    memberUids: params.memberUids,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const board: Board = {
    id: boardId,
    workspaceId: params.workspaceId,
    projectId,
    name: 'Main Board',
    description: 'Default execution board',
    isDefault: true,
    position: 0,
    memberUids: params.memberUids,
  };

  const defaultCols: Column[] = [
    { name: 'Backlog', color: '#64748B', isDoneState: false },
    { name: 'In Progress', color: '#6366F1', isDoneState: false },
    { name: 'Review', color: '#D97706', isDoneState: false },
    { name: 'Done', color: '#16A34A', isDoneState: true },
  ].map((c, i) => ({
    id: createId('col'),
    workspaceId: params.workspaceId,
    projectId,
    boardId,
    name: c.name,
    color: c.color,
    position: i,
    isDoneState: c.isDoneState,
    memberUids: params.memberUids,
  }));

  const act: ActivityLog = {
    id: createId('act'),
    workspaceId: params.workspaceId,
    projectId,
    actorId: params.ownerId,
    actorName: params.ownerName,
    action: 'PROJECT_CREATED',
    entityType: 'project',
    entityId: projectId,
    summary: `Created project ${cleanKey} — ${cleanName}`,
    memberUids: params.memberUids,
    createdAt: nowIso,
  };

  updateState((prev) => ({
    ...prev,
    projects: [...prev.projects, project],
    boards: [...prev.boards, board],
    columns: [...prev.columns, ...defaultCols],
    activityLogs: [act, ...prev.activityLogs],
  }));

  return { projectId, boardId };
}

export function guestUpdateProject(
  workspaceId: string,
  projectId: string,
  updates: Partial<Pick<Project, 'name' | 'description' | 'color' | 'status' | 'priority' | 'startDate' | 'deadline'>>
): void {
  const nowIso = new Date().toISOString();
  updateState((prev) => ({
    ...prev,
    projects: prev.projects.map((p) =>
      p.id === projectId && p.workspaceId === workspaceId
        ? { ...p, ...updates, updatedAt: nowIso }
        : p
    ),
  }));
}

export function guestDeleteProject(workspaceId: string, projectId: string): void {
  updateState((prev) => {
    const taskIds = new Set(
      prev.tasks.filter((t) => t.workspaceId === workspaceId && t.projectId === projectId).map((t) => t.id)
    );
    return {
      ...prev,
      projects: prev.projects.filter((p) => !(p.workspaceId === workspaceId && p.id === projectId)),
      boards: prev.boards.filter((b) => !(b.workspaceId === workspaceId && b.projectId === projectId)),
      columns: prev.columns.filter((c) => !(c.workspaceId === workspaceId && c.projectId === projectId)),
      tasks: prev.tasks.filter((t) => !(t.workspaceId === workspaceId && t.projectId === projectId)),
      subtasks: prev.subtasks.filter((s) => !taskIds.has(s.taskId)),
      comments: prev.comments.filter((c) => !taskIds.has(c.taskId)),
      attachments: prev.attachments.filter((a) => !taskIds.has(a.taskId)),
      dependencies: prev.dependencies.filter((d) => !taskIds.has(d.sourceTaskId)),
    };
  });
}

export function guestCreateBoard(params: {
  workspaceId: string;
  projectId: string;
  name: string;
  description?: string;
  position: number;
  memberUids: string[];
}): string {
  const boardId = createId('brd');
  const board: Board = {
    id: boardId,
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    name: params.name.trim().slice(0, 80),
    description: params.description?.trim().slice(0, 300) || undefined,
    isDefault: false,
    position: params.position,
    memberUids: params.memberUids,
  };

  const cols: Column[] = [
    { name: 'To Do', color: '#64748B', isDoneState: false },
    { name: 'In Progress', color: '#6366F1', isDoneState: false },
    { name: 'Done', color: '#16A34A', isDoneState: true },
  ].map((c, i) => ({
    id: createId('col'),
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    boardId,
    name: c.name,
    color: c.color,
    position: i,
    isDoneState: c.isDoneState,
    memberUids: params.memberUids,
  }));

  updateState((prev) => ({
    ...prev,
    boards: [...prev.boards, board],
    columns: [...prev.columns, ...cols],
  }));

  return boardId;
}

export function guestDeleteBoard(workspaceId: string, boardId: string): void {
  updateState((prev) => {
    const taskIds = new Set(
      prev.tasks.filter((t) => t.workspaceId === workspaceId && t.boardId === boardId).map((t) => t.id)
    );
    return {
      ...prev,
      boards: prev.boards.filter((b) => !(b.workspaceId === workspaceId && b.id === boardId)),
      columns: prev.columns.filter((c) => !(c.workspaceId === workspaceId && c.boardId === boardId)),
      tasks: prev.tasks.filter((t) => !(t.workspaceId === workspaceId && t.boardId === boardId)),
      subtasks: prev.subtasks.filter((s) => !taskIds.has(s.taskId)),
      comments: prev.comments.filter((c) => !taskIds.has(c.taskId)),
      attachments: prev.attachments.filter((a) => !taskIds.has(a.taskId)),
      dependencies: prev.dependencies.filter((d) => !taskIds.has(d.sourceTaskId)),
    };
  });
}

export function guestCreateColumn(params: {
  workspaceId: string;
  projectId: string;
  boardId: string;
  name: string;
  color: string;
  position: number;
  wipLimit?: number;
  isDoneState?: boolean;
  memberUids: string[];
}): string {
  const columnId = createId('col');
  const col: Column = {
    id: columnId,
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    boardId: params.boardId,
    name: params.name.trim().slice(0, 60),
    color: params.color,
    position: params.position,
    wipLimit: params.wipLimit !== undefined && params.wipLimit > 0 ? params.wipLimit : undefined,
    isDoneState: Boolean(params.isDoneState),
    memberUids: params.memberUids,
  };
  updateState((prev) => ({
    ...prev,
    columns: [...prev.columns, col],
  }));
  return columnId;
}

export function guestUpdateColumn(
  workspaceId: string,
  columnId: string,
  updates: Partial<Pick<Column, 'name' | 'color' | 'position' | 'wipLimit' | 'isDoneState'>>
): void {
  updateState((prev) => ({
    ...prev,
    columns: prev.columns.map((c) =>
      c.workspaceId === workspaceId && c.id === columnId ? { ...c, ...updates } : c
    ),
  }));
}

export function guestDeleteColumn(workspaceId: string, columnId: string): void {
  updateState((prev) => ({
    ...prev,
    columns: prev.columns.filter((c) => !(c.workspaceId === workspaceId && c.id === columnId)),
  }));
}

export function guestCreateTask(params: {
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
}): string {
  const taskId = createId('tsk');
  const taskKey = `${params.projectKey}-${params.sequenceNumber}`;
  const nowIso = new Date().toISOString();

  const task: Task = {
    id: taskId,
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    boardId: params.boardId,
    columnId: params.columnId,
    sequenceNumber: params.sequenceNumber,
    taskKey,
    title: params.title.trim().slice(0, 200),
    description: params.description?.trim().slice(0, 8000) || undefined,
    priority: params.priority,
    position: params.position,
    startDate: params.startDate,
    dueDate: params.dueDate,
    estimatedHours: params.estimatedHours !== undefined && params.estimatedHours >= 0 ? params.estimatedHours : undefined,
    assigneeId: params.assigneeId,
    assigneeName: params.assigneeName?.slice(0, 100),
    creatorId: params.creatorId,
    labelIds: (params.labelIds || []).slice(0, 10),
    version: 1,
    memberUids: params.memberUids,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const act: ActivityLog = {
    id: createId('act'),
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    taskId,
    actorId: params.creatorId,
    actorName: params.creatorName.slice(0, 100),
    action: 'TASK_CREATED',
    entityType: 'task',
    entityId: taskId,
    summary: `Created ${taskKey}: ${params.title.trim()}`,
    memberUids: params.memberUids,
    createdAt: nowIso,
  };

  updateState((prev) => ({
    ...prev,
    tasks: [...prev.tasks, task],
    activityLogs: [act, ...prev.activityLogs],
  }));

  return taskId;
}

export function guestUpdateTaskWithVersionCheck(params: {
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
}): { conflict: boolean; noChanges?: boolean; latestVersion?: number } {
  const state = requireState();
  const current = state.tasks.find((t) => t.workspaceId === params.workspaceId && t.id === params.taskId);
  if (!current) return { conflict: false };

  if (params.expectedVersion !== undefined && current.version > params.expectedVersion) {
    return { conflict: true, latestVersion: current.version };
  }

  const { changedFields, hasChanges } = extractChangedTaskFields(current, params.updates);
  if (!hasChanges) {
    return { conflict: false, noChanges: true, latestVersion: current.version || 1 };
  }

  const nextVersion = (current.version || 1) + 1;
  const nowIso = new Date().toISOString();

  updateState((prev) => ({
    ...prev,
    tasks: prev.tasks.map((t) => {
      if (!(t.workspaceId === params.workspaceId && t.id === params.taskId)) return t;
      const merged: Task = { ...t, ...changedFields, version: nextVersion, updatedAt: nowIso };
      for (const [k, v] of Object.entries(changedFields)) {
        if (v === undefined) {
          delete (merged as unknown as Record<string, unknown>)[k];
        }
      }
      return merged;
    }),
  }));

  return { conflict: false, noChanges: false, latestVersion: nextVersion };
}

export function guestDeleteTask(workspaceId: string, taskId: string): void {
  updateState((prev) => ({
    ...prev,
    tasks: prev.tasks.filter((t) => !(t.workspaceId === workspaceId && t.id === taskId)),
    subtasks: prev.subtasks.filter((s) => !(s.workspaceId === workspaceId && s.taskId === taskId)),
    comments: prev.comments.filter((c) => !(c.workspaceId === workspaceId && c.taskId === taskId)),
    attachments: prev.attachments.filter((a) => !(a.workspaceId === workspaceId && a.taskId === taskId)),
    dependencies: prev.dependencies.filter((d) => !(d.workspaceId === workspaceId && d.sourceTaskId === taskId)),
  }));
}

export function guestAddSubtask(params: {
  workspaceId: string;
  taskId: string;
  title: string;
  position: number;
  memberUids: string[];
}): string {
  const id = createId('sub');
  const subtask: Subtask = {
    id,
    workspaceId: params.workspaceId,
    taskId: params.taskId,
    title: params.title.trim().slice(0, 200),
    isCompleted: false,
    position: params.position,
    memberUids: params.memberUids,
  };
  updateState((prev) => ({
    ...prev,
    subtasks: [...prev.subtasks, subtask],
  }));
  return id;
}

export function guestToggleSubtask(
  workspaceId: string,
  taskId: string,
  subtaskId: string,
  isCompleted: boolean
): void {
  updateState((prev) => ({
    ...prev,
    subtasks: prev.subtasks.map((s) =>
      s.workspaceId === workspaceId && s.taskId === taskId && s.id === subtaskId
        ? { ...s, isCompleted }
        : s
    ),
  }));
}

export function guestDeleteSubtask(workspaceId: string, taskId: string, subtaskId: string): void {
  updateState((prev) => ({
    ...prev,
    subtasks: prev.subtasks.filter(
      (s) => !(s.workspaceId === workspaceId && s.taskId === taskId && s.id === subtaskId)
    ),
  }));
}

export function guestAddTaskComment(params: {
  workspaceId: string;
  taskId: string;
  taskKey: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  body: string;
  memberUids: string[];
}): string {
  const id = createId('cmt');
  const nowIso = new Date().toISOString();
  const comment: Comment = {
    id,
    workspaceId: params.workspaceId,
    taskId: params.taskId,
    authorId: params.authorId,
    authorName: params.authorName.slice(0, 100),
    authorAvatar: params.authorAvatar,
    body: params.body.trim().slice(0, 4000),
    memberUids: params.memberUids,
    createdAt: nowIso,
  };
  const act: ActivityLog = {
    id: createId('act'),
    workspaceId: params.workspaceId,
    taskId: params.taskId,
    actorId: params.authorId,
    actorName: params.authorName.slice(0, 100),
    action: 'COMMENT_ADDED',
    entityType: 'comment',
    entityId: id,
    summary: `Commented on ${params.taskKey}`,
    memberUids: params.memberUids,
    createdAt: nowIso,
  };
  updateState((prev) => ({
    ...prev,
    comments: [...prev.comments, comment],
    activityLogs: [act, ...prev.activityLogs],
  }));
  return id;
}

export function guestRecordTaskAttachment(params: {
  workspaceId: string;
  taskId: string;
  uploaderId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  memberUids: string[];
}): Attachment {
  const id = createId('att');
  const attachment: Attachment = {
    id,
    workspaceId: params.workspaceId,
    taskId: params.taskId,
    uploaderId: params.uploaderId,
    fileName: params.fileName.slice(0, 255),
    mimeType: params.mimeType.slice(0, 120),
    sizeBytes: params.sizeBytes,
    url: params.url,
    memberUids: params.memberUids,
    createdAt: new Date().toISOString(),
  };
  updateState((prev) => ({
    ...prev,
    attachments: [attachment, ...prev.attachments],
  }));
  return attachment;
}

export function guestDeleteTaskAttachment(workspaceId: string, taskId: string, attachmentId: string): void {
  updateState((prev) => ({
    ...prev,
    attachments: prev.attachments.filter(
      (a) => !(a.workspaceId === workspaceId && a.taskId === taskId && a.id === attachmentId)
    ),
  }));
}

export function guestAddTaskDependency(params: {
  workspaceId: string;
  sourceTaskId: string;
  targetTaskId: string;
  targetKey: string;
  targetTitle: string;
  type: DependencyType;
  memberUids: string[];
}): string {
  const id = createId('dep');
  const dep: TaskDependency = {
    id,
    workspaceId: params.workspaceId,
    sourceTaskId: params.sourceTaskId,
    targetTaskId: params.targetTaskId,
    targetKey: params.targetKey.slice(0, 20),
    targetTitle: params.targetTitle.slice(0, 200),
    type: params.type,
    memberUids: params.memberUids,
    createdAt: new Date().toISOString(),
  };
  updateState((prev) => ({
    ...prev,
    dependencies: [...prev.dependencies, dep],
  }));
  return id;
}

export function guestRemoveTaskDependency(workspaceId: string, sourceTaskId: string, depId: string): void {
  updateState((prev) => ({
    ...prev,
    dependencies: prev.dependencies.filter(
      (d) => !(d.workspaceId === workspaceId && d.sourceTaskId === sourceTaskId && d.id === depId)
    ),
  }));
}

export function guestCreateLabel(params: {
  workspaceId: string;
  name: string;
  color: string;
  memberUids: string[];
}): Label {
  const id = createId('lbl');
  const label: Label = {
    id,
    workspaceId: params.workspaceId,
    name: params.name.trim().slice(0, 40),
    color: params.color,
    memberUids: params.memberUids,
  };
  updateState((prev) => ({
    ...prev,
    labels: [...prev.labels, label],
  }));
  return label;
}

export function guestToggleDashboardWidget(workspaceId: string, widgetId: string, isVisible: boolean): void {
  updateState((prev) => ({
    ...prev,
    widgets: prev.widgets.map((w) =>
      w.workspaceId === workspaceId && w.id === widgetId ? { ...w, isVisible } : w
    ),
  }));
}

export function guestMarkNotificationRead(notificationId: string, isRead: boolean): void {
  updateState((prev) => ({
    ...prev,
    notifications: prev.notifications.map((n) => (n.id === notificationId ? { ...n, isRead } : n)),
  }));
}

export function guestMarkAllNotificationsRead(notificationIds?: string[]): void {
  const idSet = notificationIds ? new Set(notificationIds) : null;
  updateState((prev) => ({
    ...prev,
    notifications: prev.notifications.map((n) =>
      !idSet || idSet.has(n.id) ? { ...n, isRead: true } : n
    ),
  }));
}

export function guestSendWorkspaceInvitation(params: {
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
}): { inviteId: string; token: string; registeredAccountFound: boolean } {
  if (!canInviteWithRole(params.actorRole, params.role)) {
    throw new Error(`Role ${params.actorRole} is not permitted to invite as ${params.role}.`);
  }
  const normalizedEmail = params.email.trim().toLowerCase().slice(0, 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (params.currentMembers.some((m) => (m.email || '').trim().toLowerCase() === normalizedEmail)) {
    throw new Error('This user is already an active member of this workspace.');
  }
  const now = Date.now();
  if (
    params.existingInvitations.some(
      (inv) =>
        inv.email.trim().toLowerCase() === normalizedEmail &&
        inv.status === 'PENDING' &&
        Date.parse(inv.expiresAtIso || '') > now
    )
  ) {
    throw new Error(`A pending invitation already exists for ${normalizedEmail}.`);
  }

  const inviteId = createId('inv');
  const token = `${createId('tok')}${Math.random().toString(36).slice(2, 10)}`.slice(0, 48);
  const expiresAtIso = new Date(now + (params.ttlMs || 7 * 24 * 60 * 60 * 1000)).toISOString();

  const inv: Invitation = {
    id: inviteId,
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
    createdAt: new Date(now).toISOString(),
  };

  updateState((prev) => ({
    ...prev,
    invitations: [inv, ...prev.invitations],
  }));

  return { inviteId, token, registeredAccountFound: false };
}

export function guestSendWorkspaceInvitationsBatch(params: {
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
}): {
  sent: Array<{
    email: string;
    inviteId: string;
    token: string;
    registeredAccountFound: boolean;
  }>;
  skipped: Array<{ email: string; reason: string }>;
} {
  if (!canInviteWithRole(params.actorRole, params.role)) {
    throw new Error(`Role ${params.actorRole} is not permitted to invite as ${params.role}.`);
  }

  const now = Date.now();
  const activeMemberEmails = new Set(
    params.currentMembers.map((m) => (m.email || '').trim().toLowerCase()).filter(Boolean)
  );
  const activePendingEmails = new Set(
    params.existingInvitations
      .filter(
        (inv) =>
          inv.status === 'PENDING' &&
          (Number.isNaN(Date.parse(inv.expiresAtIso || '')) ||
            Date.parse(inv.expiresAtIso || '') > now)
      )
      .map((inv) => inv.email.trim().toLowerCase())
  );

  const seenInBatch = new Set<string>();
  const createdInvitations: Invitation[] = [];
  const sent: Array<{
    email: string;
    inviteId: string;
    token: string;
    registeredAccountFound: boolean;
  }> = [];
  const skipped: Array<{ email: string; reason: string }> = [];

  for (const rawEmail of params.emails) {
    const normalizedEmail = rawEmail.trim().toLowerCase().slice(0, 254);
    if (!normalizedEmail) continue;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      skipped.push({ email: normalizedEmail, reason: 'Invalid email address' });
      continue;
    }
    if (seenInBatch.has(normalizedEmail)) {
      continue;
    }
    seenInBatch.add(normalizedEmail);

    if (activeMemberEmails.has(normalizedEmail)) {
      skipped.push({ email: normalizedEmail, reason: 'Already an active member' });
      continue;
    }
    if (activePendingEmails.has(normalizedEmail)) {
      skipped.push({ email: normalizedEmail, reason: 'Pending invitation already exists' });
      continue;
    }

    const inviteId = createId('inv');
    const token = `${createId('tok')}${Math.random().toString(36).slice(2, 10)}`.slice(0, 48);
    const expiresAtIso = new Date(now + (params.ttlMs || 7 * 24 * 60 * 60 * 1000)).toISOString();

    createdInvitations.push({
      id: inviteId,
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
      createdAt: new Date(now).toISOString(),
    });

    sent.push({
      email: normalizedEmail,
      inviteId,
      token,
      registeredAccountFound: false,
    });
  }

  if (createdInvitations.length > 0) {
    updateState((prev) => ({
      ...prev,
      invitations: [...createdInvitations, ...prev.invitations],
    }));
  }

  return { sent, skipped };
}

export function guestExpireInvitation(workspaceId: string, inviteId: string): void {
  updateState((prev) => ({
    ...prev,
    invitations: prev.invitations.map((inv) =>
      inv.workspaceId === workspaceId && inv.id === inviteId ? { ...inv, status: 'EXPIRED' } : inv
    ),
  }));
}

export function guestRevokeInvitation(workspaceId: string, inviteId: string): void {
  updateState((prev) => ({
    ...prev,
    invitations: prev.invitations.map((inv) =>
      inv.workspaceId === workspaceId && inv.id === inviteId ? { ...inv, status: 'REVOKED' } : inv
    ),
  }));
}

export function guestUpdateWorkspaceMemberRole(params: {
  workspaceId: string;
  actorUid: string;
  actorRole: WorkspaceRole;
  members: WorkspaceMember[];
  targetUid: string;
  nextRole: WorkspaceRole;
}): void {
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

  updateState((prev) => ({
    ...prev,
    members: prev.members.map((m) =>
      m.workspaceId === params.workspaceId && m.uid === params.targetUid ? { ...m, role: params.nextRole } : m
    ),
    workspaceLinks: prev.workspaceLinks.map((l) =>
      l.workspaceId === params.workspaceId && l.uid === params.targetUid ? { ...l, role: params.nextRole } : l
    ),
  }));
}

export function guestTransferWorkspaceOwnership(params: {
  workspaceId: string;
  currentOwnerUid: string;
  newOwnerUid: string;
  members: WorkspaceMember[];
}): void {
  if (params.currentOwnerUid === params.newOwnerUid) {
    throw new Error('You already own this workspace.');
  }
  const target = params.members.find((m) => m.uid === params.newOwnerUid);
  if (!target) throw new Error('Selected recipient is not an active workspace member.');

  updateState((prev) => ({
    ...prev,
    workspaces: prev.workspaces.map((w) =>
      w.id === params.workspaceId ? { ...w, ownerId: params.newOwnerUid } : w
    ),
    members: prev.members.map((m) => {
      if (m.workspaceId !== params.workspaceId) return m;
      if (m.uid === params.newOwnerUid) return { ...m, role: 'OWNER' };
      if (m.uid === params.currentOwnerUid) return { ...m, role: 'ADMIN' };
      return m;
    }),
    workspaceLinks: prev.workspaceLinks.map((l) => {
      if (l.workspaceId !== params.workspaceId) return l;
      if (l.uid === params.newOwnerUid) return { ...l, role: 'OWNER' };
      if (l.uid === params.currentOwnerUid) return { ...l, role: 'ADMIN' };
      return l;
    }),
  }));
}

export function guestRemoveWorkspaceMember(params: {
  workspaceId: string;
  actorUid: string;
  actorRole: WorkspaceRole;
  members: WorkspaceMember[];
  targetUid: string;
}): void {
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

  updateState((prev) => ({
    ...prev,
    workspaces: prev.workspaces.map((w) =>
      w.id === params.workspaceId
        ? { ...w, memberUids: w.memberUids.filter((id) => id !== params.targetUid) }
        : w
    ),
    members: prev.members.filter((m) => !(m.workspaceId === params.workspaceId && m.uid === params.targetUid)),
    workspaceLinks: prev.workspaceLinks.filter(
      (l) => !(l.workspaceId === params.workspaceId && l.uid === params.targetUid)
    ),
  }));
}

export function guestUpdateUserPublicProfile(
  uid: string,
  updates: Partial<Pick<UserPublic, 'displayName' | 'jobTitle' | 'bio' | 'avatarUrl' | 'isDiscoverable'>>
): void {
  const nowIso = new Date().toISOString();
  updateState((prev) => {
    const nextName =
      updates.displayName !== undefined ? updates.displayName.slice(0, 100) : prev.publicProfile.displayName;
    const nextAvatar =
      updates.avatarUrl !== undefined ? updates.avatarUrl : prev.publicProfile.avatarUrl;
    return {
      ...prev,
      publicProfile: {
        ...prev.publicProfile,
        displayName: nextName,
        jobTitle: updates.jobTitle !== undefined ? updates.jobTitle.slice(0, 100) : prev.publicProfile.jobTitle,
        bio: updates.bio !== undefined ? updates.bio.slice(0, 500) : prev.publicProfile.bio,
        avatarUrl: nextAvatar,
        isDiscoverable: updates.isDiscoverable ?? prev.publicProfile.isDiscoverable,
        lastActiveAt: nowIso,
      },
      members: prev.members.map((m) =>
        m.uid === uid
          ? {
              ...m,
              displayName: nextName,
              avatarUrl: nextAvatar || undefined,
            }
          : m
      ),
    };
  });
}

export function guestUpdateUserPrivateSettings(
  updates: Partial<
    Pick<UserPrivate, 'themePreference' | 'reducedMotion' | 'highContrast' | 'keyboardShortcuts' | 'notificationPrefs'>
  >
): void {
  updateState((prev) => ({
    ...prev,
    privateProfile: {
      ...prev.privateProfile,
      ...updates,
    },
  }));
}
