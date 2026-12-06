export type SystemRole = 'USER' | 'SUPER_ADMIN';
export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
export type LegacyWorkspaceRole = WorkspaceRole | 'GUEST';
export type ProjectStatus = 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
export type Priority = 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';
export type DependencyType = 'BLOCKS' | 'IS_BLOCKED_BY' | 'RELATES_TO';
export type ThemePreference = 'DARK' | 'LIGHT' | 'SYSTEM';
export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'REVOKED';
export type InvitableRole = 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_UPDATED'
  | 'TASK_COMMENT'
  | 'DEADLINE_REMINDER'
  | 'WORKSPACE_INVITE'
  | 'SYSTEM_ALERT';

export type AppView =
  | 'dashboard'
  | 'board'
  | 'projects'
  | 'calendar'
  | 'analytics'
  | 'workspace'
  | 'notifications'
  | 'admin'
  | 'settings';

export type WorkspaceDataErrorCode =
  | 'PERMISSION_DENIED'
  | 'NOT_MEMBER'
  | 'INVALID_WORKSPACE'
  | 'NETWORK'
  | 'SERVER';

export interface WorkspaceDataError {
  code: WorkspaceDataErrorCode;
  message: string;
  path?: string;
  retryable: boolean;
}

export interface UserPublic {
  uid: string;
  displayName: string;
  jobTitle?: string;
  bio?: string;
  avatarUrl?: string;
  isDiscoverable: boolean;
  lastActiveAt?: unknown;
}

export interface UserDirectoryEntry {
  emailHash: string;
  uid: string;
  displayName: string;
  avatarUrl?: string;
  isDiscoverable: boolean;
  updatedAt?: unknown;
}

export interface NotificationPrefs {
  inAppAssigned: boolean;
  inAppComments: boolean;
  inAppDeadlines: boolean;
  emailDigest: 'INSTANT' | 'DAILY' | 'NONE';
}

export interface UserPrivate {
  uid: string;
  email: string;
  themePreference: ThemePreference;
  reducedMotion: boolean;
  highContrast: boolean;
  keyboardShortcuts: boolean;
  notificationPrefs?: NotificationPrefs;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserWorkspaceLink {
  id: string;
  uid: string;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  role: WorkspaceRole;
  joinedAt?: unknown;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  description?: string;
  ownerId: string;
  memberUids: string[];
  lastAcceptedInviteId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkspaceManifest {
  workspaceId: string;
  memberUids: string[];
  childPaths: string[];
  updatedAt?: unknown;
}

export interface WorkspaceMember {
  id: string;
  uid: string;
  workspaceId: string;
  email?: string;
  displayName: string;
  avatarUrl?: string;
  role: WorkspaceRole;
  memberUids: string[];
  joinedAt?: unknown;
}

export interface Invitation {
  id: string;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  email: string;
  role: InvitableRole;
  invitedByUid: string;
  invitedByName: string;
  status: InvitationStatus;
  token: string;
  expiresAtIso: string;
  acceptedByUid?: string;
  acceptedAtIso?: string;
  rejectedAtIso?: string;
  memberUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserInvitationRecord {
  id: string;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  email: string;
  role: InvitableRole;
  invitedByUid: string;
  invitedByName: string;
  status: InvitationStatus;
  token: string;
  expiresAtIso: string;
  acceptedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Label {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  memberUids: string[];
}

export interface Project {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  description?: string;
  color: string;
  status: ProjectStatus;
  priority: Priority;
  startDate?: string;
  deadline?: string;
  ownerId: string;
  memberUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Board {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  description?: string;
  isDefault: boolean;
  position: number;
  memberUids: string[];
}

export interface Column {
  id: string;
  workspaceId: string;
  projectId: string;
  boardId: string;
  name: string;
  color: string;
  position: number;
  wipLimit?: number;
  isDoneState: boolean;
  memberUids: string[];
}

export interface Task {
  id: string;
  workspaceId: string;
  projectId: string;
  boardId: string;
  columnId: string;
  sequenceNumber: number;
  taskKey: string;
  title: string;
  description?: string;
  priority: Priority;
  position: number;
  startDate?: string;
  dueDate?: string;
  completedAt?: string;
  estimatedHours?: number;
  assigneeId?: string;
  assigneeName?: string;
  creatorId: string;
  labelIds: string[];
  version: number;
  memberUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Subtask {
  id: string;
  workspaceId: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  position: number;
  memberUids: string[];
}

export interface Comment {
  id: string;
  workspaceId: string;
  taskId: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  body: string;
  memberUids: string[];
  createdAt?: unknown;
}

export interface Attachment {
  id: string;
  workspaceId: string;
  taskId: string;
  uploaderId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  memberUids: string[];
  createdAt?: unknown;
}

export interface TaskDependency {
  id: string;
  workspaceId: string;
  sourceTaskId: string;
  targetTaskId: string;
  targetKey: string;
  targetTitle: string;
  type: DependencyType;
  memberUids: string[];
  createdAt?: unknown;
}

export interface ActivityLog {
  id: string;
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
  createdAt?: unknown;
}

export type WidgetType =
  | 'TASK_SUMMARY'
  | 'VELOCITY_CHART'
  | 'UPCOMING_DEADLINES'
  | 'TEAM_WORKLOAD'
  | 'RECENT_ACTIVITY';

export interface DashboardWidget {
  id: string;
  workspaceId: string;
  userId: string;
  widgetType: WidgetType;
  title: string;
  position: number;
  colSpan: number;
  isVisible: boolean;
  memberUids: string[];
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  workspaceId?: string;
  type: NotificationType;
  title: string;
  message: string;
  actionUrl?: string;
  isRead: boolean;
  createdAt?: unknown;
}

export interface PeerPresence {
  socketId: string;
  uid: string;
  displayName: string;
  avatarUrl?: string;
  color: string;
  workspaceId: string;
  boardId?: string;
  activeView: string;
  updatedAt: number;
}

export interface LiveCursor {
  uid: string;
  displayName: string;
  color: string;
  boardId: string;
  x: number;
  y: number;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export interface JoinedProject extends Project {
  ownerMember?: WorkspaceMember;
  boardCount: number;
  taskCount: number;
  completedTaskCount: number;
}

export interface JoinedTask extends Task {
  projectKey?: string;
  projectName?: string;
  boardName?: string;
  columnName?: string;
  columnIsDone: boolean;
  assigneeMember?: WorkspaceMember;
  creatorMember?: WorkspaceMember;
  taskLabels: Label[];
}

export interface WorkspaceHydrationTrace {
  workspaceId: string | null;
  source: 'none' | 'backend_join' | 'firestore_streams' | 'hybrid';
  backendDurationMs?: number;
  streamsDurationMs?: number;
  settledStreams: string[];
  counts: {
    members: number;
    projects: number;
    boards: number;
    columns: number;
    tasks: number;
  };
}

