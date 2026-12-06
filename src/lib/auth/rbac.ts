import type { InvitableRole, LegacyWorkspaceRole, WorkspaceRole } from '../../types/nexus';

export const WORKSPACE_ROLES: readonly WorkspaceRole[] = [
  'OWNER',
  'ADMIN',
  'MANAGER',
  'MEMBER',
  'VIEWER',
] as const;

export const INVITABLE_ROLES: readonly InvitableRole[] = [
  'ADMIN',
  'MANAGER',
  'MEMBER',
  'VIEWER',
] as const;

/**
 * Canonical workspace-level capabilities mapped to roles.
 */
export type WorkspaceCapability =
  | 'VIEW_WORKSPACE'
  | 'EDIT_WORKSPACE'
  | 'DELETE_WORKSPACE'
  | 'TRANSFER_OWNERSHIP'
  | 'LEAVE_WORKSPACE'
  | 'VIEW_MEMBERS'
  | 'INVITE_MEMBER'
  | 'MANAGE_MEMBER_ROLES'
  | 'REMOVE_MEMBER'
  | 'CREATE_PROJECT'
  | 'EDIT_PROJECT'
  | 'DELETE_PROJECT'
  | 'CREATE_BOARD'
  | 'EDIT_BOARD'
  | 'DELETE_BOARD'
  | 'MANAGE_COLUMNS'
  | 'DELETE_COLUMN'
  | 'ADD_TASK'
  | 'CREATE_TASK'
  | 'EDIT_TASK'
  | 'DELETE_TASK'
  | 'CREATE_COMMENT'
  | 'DELETE_COMMENT'
  | 'UPLOAD_ATTACHMENT'
  | 'DELETE_ATTACHMENT'
  | 'MANAGE_LABELS'
  | 'DELETE_LABEL'
  | 'VIEW_ACTIVITY'
  | 'VIEW_ANALYTICS'
  | 'PLATFORM_ADMIN';

/**
 * Legacy permission-string aliases kept compatible with Firestore rules & UI checks.
 */
export type WorkspacePermission =
  | 'workspace:read'
  | 'workspace:update'
  | 'workspace:delete'
  | 'workspace:transfer_ownership'
  | 'workspace:leave'
  | 'member:invite'
  | 'member:manage_roles'
  | 'member:remove'
  | 'project:create'
  | 'project:update'
  | 'project:delete'
  | 'board:create'
  | 'board:update'
  | 'board:delete'
  | 'column:manage'
  | 'column:delete'
  | 'task:create'
  | 'task:update'
  | 'task:delete'
  | 'comment:create'
  | 'comment:delete'
  | 'attachment:upload'
  | 'attachment:delete'
  | 'label:manage'
  | 'label:delete'
  | 'activity:read';

export type AccessAction =
  | 'read'
  | 'add'
  | 'create'
  | 'update'
  | 'delete'
  | 'manage'
  | 'invite'
  | 'upload'
  | 'transfer'
  | 'leave'
  | WorkspaceCapability
  | WorkspacePermission;

export type AccessScope =
  | 'workspace'
  | 'member'
  | 'project'
  | 'board'
  | 'column'
  | 'task'
  | 'comment'
  | 'attachment'
  | 'label'
  | 'activity'
  | 'analytics'
  | 'admin';

export interface AccessContext {
  workspaceId?: string | null;
  resourceWorkspaceId?: string | null;
  isMember?: boolean;
  isPlatformAdmin?: boolean;
  targetRole?: LegacyWorkspaceRole | string | null;
  nextRole?: WorkspaceRole;
  isSelf?: boolean;
  ownerCount?: number;
}

export type AccessScopeInput =
  | AccessScope
  | (AccessContext & {
      scope: AccessScope;
    });

export interface AccessDecision {
  allowed: boolean;
  role: WorkspaceRole;
  action: AccessAction;
  scope: AccessScope;
  capability?: WorkspaceCapability;
  permission?: WorkspacePermission;
  reason?: string;
}

const ROLE_RANK: Record<WorkspaceRole, number> = {
  OWNER: 5,
  ADMIN: 4,
  MANAGER: 3,
  MEMBER: 2,
  VIEWER: 1,
};

export const ROLE_CAPABILITIES: Record<WorkspaceRole, ReadonlySet<WorkspaceCapability>> = {
  OWNER: new Set<WorkspaceCapability>([
    'VIEW_WORKSPACE',
    'EDIT_WORKSPACE',
    'DELETE_WORKSPACE',
    'TRANSFER_OWNERSHIP',
    'LEAVE_WORKSPACE',
    'VIEW_MEMBERS',
    'INVITE_MEMBER',
    'MANAGE_MEMBER_ROLES',
    'REMOVE_MEMBER',
    'CREATE_PROJECT',
    'EDIT_PROJECT',
    'DELETE_PROJECT',
    'CREATE_BOARD',
    'EDIT_BOARD',
    'DELETE_BOARD',
    'MANAGE_COLUMNS',
    'DELETE_COLUMN',
    'ADD_TASK',
    'CREATE_TASK',
    'EDIT_TASK',
    'DELETE_TASK',
    'CREATE_COMMENT',
    'DELETE_COMMENT',
    'UPLOAD_ATTACHMENT',
    'DELETE_ATTACHMENT',
    'MANAGE_LABELS',
    'DELETE_LABEL',
    'VIEW_ACTIVITY',
    'VIEW_ANALYTICS',
  ]),
  ADMIN: new Set<WorkspaceCapability>([
    'VIEW_WORKSPACE',
    'EDIT_WORKSPACE',
    'LEAVE_WORKSPACE',
    'VIEW_MEMBERS',
    'INVITE_MEMBER',
    'MANAGE_MEMBER_ROLES',
    'REMOVE_MEMBER',
    'CREATE_PROJECT',
    'EDIT_PROJECT',
    'DELETE_PROJECT',
    'CREATE_BOARD',
    'EDIT_BOARD',
    'DELETE_BOARD',
    'MANAGE_COLUMNS',
    'DELETE_COLUMN',
    'ADD_TASK',
    'CREATE_TASK',
    'EDIT_TASK',
    'DELETE_TASK',
    'CREATE_COMMENT',
    'DELETE_COMMENT',
    'UPLOAD_ATTACHMENT',
    'DELETE_ATTACHMENT',
    'MANAGE_LABELS',
    'DELETE_LABEL',
    'VIEW_ACTIVITY',
    'VIEW_ANALYTICS',
  ]),
  MANAGER: new Set<WorkspaceCapability>([
    'VIEW_WORKSPACE',
    'LEAVE_WORKSPACE',
    'VIEW_MEMBERS',
    'INVITE_MEMBER',
    'CREATE_PROJECT',
    'EDIT_PROJECT',
    'CREATE_BOARD',
    'EDIT_BOARD',
    'MANAGE_COLUMNS',
    'ADD_TASK',
    'CREATE_TASK',
    'EDIT_TASK',
    'CREATE_COMMENT',
    'UPLOAD_ATTACHMENT',
    'MANAGE_LABELS',
    'VIEW_ACTIVITY',
    'VIEW_ANALYTICS',
  ]),
  MEMBER: new Set<WorkspaceCapability>([
    'VIEW_WORKSPACE',
    'LEAVE_WORKSPACE',
    'VIEW_MEMBERS',
    'CREATE_COMMENT',
    'UPLOAD_ATTACHMENT',
    'VIEW_ACTIVITY',
    'VIEW_ANALYTICS',
  ]),
  VIEWER: new Set<WorkspaceCapability>([
    'VIEW_WORKSPACE',
    'LEAVE_WORKSPACE',
    'VIEW_MEMBERS',
    'VIEW_ACTIVITY',
    'VIEW_ANALYTICS',
  ]),
};

const CAPABILITY_TO_PERMISSION: Partial<Record<WorkspaceCapability, WorkspacePermission>> = {
  VIEW_WORKSPACE: 'workspace:read',
  EDIT_WORKSPACE: 'workspace:update',
  DELETE_WORKSPACE: 'workspace:delete',
  TRANSFER_OWNERSHIP: 'workspace:transfer_ownership',
  LEAVE_WORKSPACE: 'workspace:leave',
  VIEW_MEMBERS: 'workspace:read',
  INVITE_MEMBER: 'member:invite',
  MANAGE_MEMBER_ROLES: 'member:manage_roles',
  REMOVE_MEMBER: 'member:remove',
  CREATE_PROJECT: 'project:create',
  EDIT_PROJECT: 'project:update',
  DELETE_PROJECT: 'project:delete',
  CREATE_BOARD: 'board:create',
  EDIT_BOARD: 'board:update',
  DELETE_BOARD: 'board:delete',
  MANAGE_COLUMNS: 'column:manage',
  DELETE_COLUMN: 'column:delete',
  ADD_TASK: 'task:create',
  CREATE_TASK: 'task:create',
  EDIT_TASK: 'task:update',
  DELETE_TASK: 'task:delete',
  CREATE_COMMENT: 'comment:create',
  DELETE_COMMENT: 'comment:delete',
  UPLOAD_ATTACHMENT: 'attachment:upload',
  DELETE_ATTACHMENT: 'attachment:delete',
  MANAGE_LABELS: 'label:manage',
  DELETE_LABEL: 'label:delete',
  VIEW_ACTIVITY: 'activity:read',
  VIEW_ANALYTICS: 'workspace:read',
};

const PERMISSION_TO_CAPABILITY: Record<WorkspacePermission, WorkspaceCapability> = {
  'workspace:read': 'VIEW_WORKSPACE',
  'workspace:update': 'EDIT_WORKSPACE',
  'workspace:delete': 'DELETE_WORKSPACE',
  'workspace:transfer_ownership': 'TRANSFER_OWNERSHIP',
  'workspace:leave': 'LEAVE_WORKSPACE',
  'member:invite': 'INVITE_MEMBER',
  'member:manage_roles': 'MANAGE_MEMBER_ROLES',
  'member:remove': 'REMOVE_MEMBER',
  'project:create': 'CREATE_PROJECT',
  'project:update': 'EDIT_PROJECT',
  'project:delete': 'DELETE_PROJECT',
  'board:create': 'CREATE_BOARD',
  'board:update': 'EDIT_BOARD',
  'board:delete': 'DELETE_BOARD',
  'column:manage': 'MANAGE_COLUMNS',
  'column:delete': 'DELETE_COLUMN',
  'task:create': 'CREATE_TASK',
  'task:update': 'EDIT_TASK',
  'task:delete': 'DELETE_TASK',
  'comment:create': 'CREATE_COMMENT',
  'comment:delete': 'DELETE_COMMENT',
  'attachment:upload': 'UPLOAD_ATTACHMENT',
  'attachment:delete': 'DELETE_ATTACHMENT',
  'label:manage': 'MANAGE_LABELS',
  'label:delete': 'DELETE_LABEL',
  'activity:read': 'VIEW_ACTIVITY',
};

const CAPABILITY_DEFAULT_SCOPE: Record<WorkspaceCapability, AccessScope> = {
  VIEW_WORKSPACE: 'workspace',
  EDIT_WORKSPACE: 'workspace',
  DELETE_WORKSPACE: 'workspace',
  TRANSFER_OWNERSHIP: 'workspace',
  LEAVE_WORKSPACE: 'workspace',
  VIEW_MEMBERS: 'member',
  INVITE_MEMBER: 'member',
  MANAGE_MEMBER_ROLES: 'member',
  REMOVE_MEMBER: 'member',
  CREATE_PROJECT: 'project',
  EDIT_PROJECT: 'project',
  DELETE_PROJECT: 'project',
  CREATE_BOARD: 'board',
  EDIT_BOARD: 'board',
  DELETE_BOARD: 'board',
  MANAGE_COLUMNS: 'column',
  DELETE_COLUMN: 'column',
  ADD_TASK: 'task',
  CREATE_TASK: 'task',
  EDIT_TASK: 'task',
  DELETE_TASK: 'task',
  CREATE_COMMENT: 'comment',
  DELETE_COMMENT: 'comment',
  UPLOAD_ATTACHMENT: 'attachment',
  DELETE_ATTACHMENT: 'attachment',
  MANAGE_LABELS: 'label',
  DELETE_LABEL: 'label',
  VIEW_ACTIVITY: 'activity',
  VIEW_ANALYTICS: 'analytics',
  PLATFORM_ADMIN: 'admin',
};

type VerbAction = 'read' | 'add' | 'create' | 'update' | 'delete' | 'manage' | 'invite' | 'upload' | 'transfer' | 'leave';

const SCOPE_ACTION_CAPABILITIES: Record<
  AccessScope,
  Partial<Record<VerbAction, WorkspaceCapability>>
> = {
  workspace: {
    read: 'VIEW_WORKSPACE',
    update: 'EDIT_WORKSPACE',
    manage: 'EDIT_WORKSPACE',
    delete: 'DELETE_WORKSPACE',
    transfer: 'TRANSFER_OWNERSHIP',
    leave: 'LEAVE_WORKSPACE',
  },
  member: {
    read: 'VIEW_MEMBERS',
    add: 'INVITE_MEMBER',
    create: 'INVITE_MEMBER',
    invite: 'INVITE_MEMBER',
    update: 'MANAGE_MEMBER_ROLES',
    manage: 'MANAGE_MEMBER_ROLES',
    delete: 'REMOVE_MEMBER',
  },
  project: {
    read: 'VIEW_WORKSPACE',
    add: 'CREATE_PROJECT',
    create: 'CREATE_PROJECT',
    update: 'EDIT_PROJECT',
    manage: 'EDIT_PROJECT',
    delete: 'DELETE_PROJECT',
  },
  board: {
    read: 'VIEW_WORKSPACE',
    add: 'CREATE_BOARD',
    create: 'CREATE_BOARD',
    update: 'EDIT_BOARD',
    manage: 'EDIT_BOARD',
    delete: 'DELETE_BOARD',
  },
  column: {
    read: 'VIEW_WORKSPACE',
    add: 'MANAGE_COLUMNS',
    create: 'MANAGE_COLUMNS',
    update: 'MANAGE_COLUMNS',
    delete: 'DELETE_COLUMN',
    manage: 'MANAGE_COLUMNS',
  },
  task: {
    read: 'VIEW_WORKSPACE',
    add: 'ADD_TASK',
    create: 'CREATE_TASK',
    update: 'EDIT_TASK',
    manage: 'EDIT_TASK',
    delete: 'DELETE_TASK',
  },
  comment: {
    read: 'VIEW_WORKSPACE',
    add: 'CREATE_COMMENT',
    create: 'CREATE_COMMENT',
    update: 'CREATE_COMMENT',
    delete: 'DELETE_COMMENT',
    manage: 'DELETE_COMMENT',
  },
  attachment: {
    read: 'VIEW_WORKSPACE',
    add: 'UPLOAD_ATTACHMENT',
    create: 'UPLOAD_ATTACHMENT',
    upload: 'UPLOAD_ATTACHMENT',
    delete: 'DELETE_ATTACHMENT',
    manage: 'DELETE_ATTACHMENT',
  },
  label: {
    read: 'VIEW_WORKSPACE',
    add: 'MANAGE_LABELS',
    create: 'MANAGE_LABELS',
    update: 'MANAGE_LABELS',
    delete: 'DELETE_LABEL',
    manage: 'MANAGE_LABELS',
  },
  activity: {
    read: 'VIEW_ACTIVITY',
  },
  analytics: {
    read: 'VIEW_ANALYTICS',
  },
  admin: {
    read: 'PLATFORM_ADMIN',
    manage: 'PLATFORM_ADMIN',
  },
};

export const VALID_ACCESS_SCOPES = Object.keys(SCOPE_ACTION_CAPABILITIES) as AccessScope[];

export const VALID_ACCESS_ACTIONS = [
  'read',
  'add',
  'create',
  'update',
  'delete',
  'manage',
  'invite',
  'upload',
  'transfer',
  'leave',
  ...(Object.keys(CAPABILITY_DEFAULT_SCOPE) as WorkspaceCapability[]),
  ...(Object.keys(PERMISSION_TO_CAPABILITY) as WorkspacePermission[]),
] as readonly AccessAction[];

export const ROLE_META: Record<
  WorkspaceRole,
  { label: string; summary: string; textClass: string }
> = {
  OWNER: {
    label: 'Owner',
    summary: 'Full workspace control, ownership transfer, and workspace deletion.',
    textClass: 'text-amber-600 dark:text-amber-400',
  },
  ADMIN: {
    label: 'Admin',
    summary: 'Manage workspace settings, members, roles, all deletions, projects, and tasks.',
    textClass: 'text-indigo-600 dark:text-indigo-400',
  },
  MANAGER: {
    label: 'Manager',
    summary: 'Create projects, boards, columns, and tasks, and invite contributors.',
    textClass: 'text-sky-600 dark:text-sky-400',
  },
  MEMBER: {
    label: 'Member',
    summary: 'View boards and tasks, post comments, and upload attachments.',
    textClass: 'text-emerald-600 dark:text-emerald-400',
  },
  VIEWER: {
    label: 'Viewer',
    summary: 'Read-only access to authorized workspace dashboards, boards, and analytics.',
    textClass: 'text-slate-500 dark:text-slate-400',
  },
};

export function normalizeWorkspaceRole(
  role: LegacyWorkspaceRole | string | null | undefined
): WorkspaceRole {
  if (!role) return 'VIEWER';
  const upper = String(role).toUpperCase();
  if (upper === 'OWNER') return 'OWNER';
  if (upper === 'ADMIN') return 'ADMIN';
  if (upper === 'MANAGER') return 'MANAGER';
  if (upper === 'MEMBER') return 'MEMBER';
  if (upper === 'VIEWER' || upper === 'GUEST') return 'VIEWER';
  return 'VIEWER';
}

export function normalizeInvitableRole(
  role: LegacyWorkspaceRole | string | null | undefined
): InvitableRole {
  const norm = normalizeWorkspaceRole(role);
  if (norm === 'OWNER') return 'ADMIN';
  return norm;
}

export function getRoleRank(role: LegacyWorkspaceRole | string | null | undefined): number {
  return ROLE_RANK[normalizeWorkspaceRole(role)];
}

export function hasCapability(
  role: LegacyWorkspaceRole | string | null | undefined,
  capability: WorkspaceCapability
): boolean {
  const normalized = normalizeWorkspaceRole(role);
  return ROLE_CAPABILITIES[normalized].has(capability);
}

export function hasPermission(
  role: LegacyWorkspaceRole | string | null | undefined,
  permission: WorkspacePermission
): boolean {
  const capability = PERMISSION_TO_CAPABILITY[permission];
  if (!capability) return false;
  return hasCapability(role, capability);
}

function isWorkspaceCapability(action: string): action is WorkspaceCapability {
  return action in CAPABILITY_DEFAULT_SCOPE;
}

function isWorkspacePermission(action: string): action is WorkspacePermission {
  return action in PERMISSION_TO_CAPABILITY;
}

function resolveCapabilityAndScope(
  action: AccessAction,
  scopeInput?: AccessScopeInput
): { scope: AccessScope; capability: WorkspaceCapability | null } {
  const explicitScope =
    typeof scopeInput === 'string'
      ? scopeInput
      : scopeInput?.scope;

  const rawAction = String(action).trim();
  const upperAction = rawAction.toUpperCase();
  if (isWorkspaceCapability(upperAction)) {
    return {
      scope: explicitScope ?? CAPABILITY_DEFAULT_SCOPE[upperAction],
      capability: upperAction,
    };
  }

  const lowerAction = rawAction.toLowerCase();
  if (isWorkspacePermission(lowerAction)) {
    const cap = PERMISSION_TO_CAPABILITY[lowerAction];
    return {
      scope: explicitScope ?? CAPABILITY_DEFAULT_SCOPE[cap],
      capability: cap,
    };
  }

  const scope: AccessScope = explicitScope ?? 'workspace';
  const capability = SCOPE_ACTION_CAPABILITIES[scope]?.[lowerAction as VerbAction] ?? null;
  return { scope, capability };
}

function formatDeniedMessage(
  role: WorkspaceRole,
  action: AccessAction,
  scope: AccessScope
): string {
  const roleLabel = ROLE_META[role].label;
  let cleanAction: string;
  if (action.includes(':')) {
    cleanAction = action.split(':')[1].replace(/_/g, ' ');
  } else if (action.includes('_')) {
    cleanAction = action.toLowerCase().replace(/_/g, ' ');
    return `Permission denied: ${roleLabel} role cannot ${cleanAction}.`;
  } else {
    cleanAction = action;
  }
  return `Permission denied: ${roleLabel} role cannot ${cleanAction} ${scope} resources.`;
}

/**
 * Evaluates RBAC capabilities and workspace-level isolation for `(role, action, scope, context)`.
 * Returns an AccessDecision containing `allowed`, normalized `role`, resolved `capability`, and `reason`.
 */
export function evaluateAccess(
  role: LegacyWorkspaceRole | string | null | undefined,
  action: AccessAction,
  scopeInput?: AccessScopeInput,
  contextArg?: AccessContext
): AccessDecision {
  const { scope, capability } = resolveCapabilityAndScope(action, scopeInput);
  const context: AccessContext | undefined =
    typeof scopeInput === 'object' && scopeInput !== null
      ? { ...scopeInput, ...contextArg }
      : contextArg;

  const normalized = normalizeWorkspaceRole(role);

  if (scope === 'admin' || capability === 'PLATFORM_ADMIN') {
    if (context?.isPlatformAdmin === true) {
      return {
        allowed: true,
        role: normalized,
        action,
        scope: 'admin',
        capability: 'PLATFORM_ADMIN',
      };
    }
    return {
      allowed: false,
      role: normalized,
      action,
      scope: 'admin',
      capability: 'PLATFORM_ADMIN',
      reason: 'Permission denied: platform administrator privileges are required.',
    };
  }

  const permission = capability ? CAPABILITY_TO_PERMISSION[capability] : undefined;

  if (context?.isMember === false) {
    return {
      allowed: false,
      role: normalized,
      action,
      scope,
      capability: capability ?? undefined,
      permission,
      reason: 'Access denied: you are not an active member of this workspace.',
    };
  }

  if (
    context?.workspaceId &&
    context?.resourceWorkspaceId &&
    context.workspaceId !== context.resourceWorkspaceId
  ) {
    return {
      allowed: false,
      role: normalized,
      action,
      scope,
      capability: capability ?? undefined,
      permission,
      reason: 'Cross-workspace access denied: resource belongs to a different workspace.',
    };
  }

  if (!capability) {
    return {
      allowed: false,
      role: normalized,
      action,
      scope,
      reason: formatDeniedMessage(normalized, action, scope),
    };
  }

  if (
    capability === 'MANAGE_MEMBER_ROLES' &&
    context?.targetRole !== undefined &&
    context?.ownerCount !== undefined
  ) {
    const check = canChangeMemberRole({
      actorRole: normalized,
      targetCurrentRole: context.targetRole,
      nextRole: context.nextRole ?? 'MEMBER',
      isSelf: Boolean(context.isSelf),
      ownerCount: context.ownerCount,
    });
    return {
      allowed: check.allowed,
      role: normalized,
      action,
      scope,
      capability,
      permission,
      reason: check.reason,
    };
  }

  if (
    capability === 'REMOVE_MEMBER' &&
    context?.targetRole !== undefined &&
    context?.ownerCount !== undefined
  ) {
    const check = canRemoveWorkspaceMember({
      actorRole: normalized,
      targetRole: context.targetRole,
      isSelf: Boolean(context.isSelf),
      ownerCount: context.ownerCount,
    });
    return {
      allowed: check.allowed,
      role: normalized,
      action,
      scope,
      capability,
      permission,
      reason: check.reason,
    };
  }

  if (!hasCapability(normalized, capability)) {
    return {
      allowed: false,
      role: normalized,
      action,
      scope,
      capability,
      permission,
      reason: formatDeniedMessage(normalized, action, scope),
    };
  }

  return {
    allowed: true,
    role: normalized,
    action,
    scope,
    capability,
    permission,
  };
}

/**
 * Centralized capability and workspace-isolation check:
 * `canAccess(role, action, scope, context?)`
 *
 * Supports both semantic action/scope pairs (e.g. `canAccess('MEMBER', 'update', 'task')`)
 * and explicit capability constants (e.g. `canAccess('OWNER', 'DELETE_WORKSPACE', 'workspace')`).
 */
export function canAccess(
  role: LegacyWorkspaceRole | string | null | undefined,
  action: AccessAction,
  scope?: AccessScopeInput,
  context?: AccessContext
): boolean {
  return evaluateAccess(role, action, scope, context).allowed;
}

export function getWorkspaceCapabilityList(
  role: LegacyWorkspaceRole | string | null | undefined,
  context?: AccessContext
): WorkspaceCapability[] {
  const normalized = normalizeWorkspaceRole(role);
  return Array.from(ROLE_CAPABILITIES[normalized]).filter((cap) =>
    canAccess(normalized, cap, CAPABILITY_DEFAULT_SCOPE[cap], context)
  );
}

export function getWorkspaceCapabilities(
  role: LegacyWorkspaceRole | string | null | undefined,
  context?: AccessContext
): Record<WorkspacePermission, boolean> {
  const normalized = normalizeWorkspaceRole(role);
  const allPermissions = Object.keys(PERMISSION_TO_CAPABILITY) as WorkspacePermission[];

  const capabilities = {} as Record<WorkspacePermission, boolean>;
  for (const perm of allPermissions) {
    const scope = perm.split(':')[0] as AccessScope;
    capabilities[perm] = canAccess(normalized, perm, scope, context);
  }
  return capabilities;
}

export function getAssignableInviteRoles(
  actorRole: LegacyWorkspaceRole | string | null | undefined
): InvitableRole[] {
  const norm = normalizeWorkspaceRole(actorRole);
  if (norm === 'OWNER' || norm === 'ADMIN') {
    return ['ADMIN', 'MANAGER', 'MEMBER', 'VIEWER'];
  }
  if (norm === 'MANAGER') {
    return ['MEMBER', 'VIEWER'];
  }
  return [];
}

export function canInviteWithRole(
  actorRole: LegacyWorkspaceRole | string | null | undefined,
  inviteRole: InvitableRole
): boolean {
  return getAssignableInviteRoles(actorRole).includes(inviteRole);
}

export function canChangeMemberRole(params: {
  actorRole: LegacyWorkspaceRole | string | null | undefined;
  targetCurrentRole: LegacyWorkspaceRole | string | null | undefined;
  nextRole: WorkspaceRole;
  isSelf: boolean;
  ownerCount: number;
}): { allowed: boolean; reason?: string } {
  const actor = normalizeWorkspaceRole(params.actorRole);
  const current = normalizeWorkspaceRole(params.targetCurrentRole);

  if (!hasCapability(actor, 'MANAGE_MEMBER_ROLES')) {
    return { allowed: false, reason: 'Only workspace owners and admins can change member roles.' };
  }
  if (params.isSelf) {
    return { allowed: false, reason: 'Use ownership transfer or leave workspace to change your own membership.' };
  }
  if (current === 'OWNER' && params.nextRole !== 'OWNER' && params.ownerCount <= 1) {
    return { allowed: false, reason: 'Cannot downgrade the last workspace owner. Transfer ownership first.' };
  }
  if (params.nextRole === 'OWNER' && actor !== 'OWNER') {
    return { allowed: false, reason: 'Only the workspace owner can transfer or grant Owner role.' };
  }
  if (current === 'OWNER' && actor !== 'OWNER') {
    return { allowed: false, reason: 'Admins cannot modify the workspace owner.' };
  }
  if (actor === 'ADMIN' && current === 'ADMIN') {
    return { allowed: false, reason: 'Only the workspace owner can modify another admin role.' };
  }
  return { allowed: true };
}

export function canRemoveWorkspaceMember(params: {
  actorRole: LegacyWorkspaceRole | string | null | undefined;
  targetRole: LegacyWorkspaceRole | string | null | undefined;
  isSelf: boolean;
  ownerCount: number;
}): { allowed: boolean; reason?: string } {
  const actor = normalizeWorkspaceRole(params.actorRole);
  const target = normalizeWorkspaceRole(params.targetRole);

  if (params.isSelf) {
    if (target === 'OWNER' && params.ownerCount <= 1) {
      return { allowed: false, reason: 'Transfer workspace ownership or delete the workspace before leaving.' };
    }
    return { allowed: true };
  }

  if (!hasCapability(actor, 'REMOVE_MEMBER')) {
    return { allowed: false, reason: 'Only workspace owners and admins can remove members.' };
  }
  if (target === 'OWNER') {
    return { allowed: false, reason: 'The workspace owner cannot be removed. Transfer ownership first.' };
  }
  if (actor === 'ADMIN' && target === 'ADMIN') {
    return { allowed: false, reason: 'Only the workspace owner can remove an admin.' };
  }
  return { allowed: true };
}
