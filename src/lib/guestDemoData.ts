import type {
  ActivityLog,
  Board,
  Column,
  Comment,
  DashboardWidget,
  Label,
  NotificationItem,
  Project,
  Subtask,
  Task,
  TaskDependency,
  UserWorkspaceLink,
  Workspace,
  WorkspaceMember,
} from '../types/nexus';

export const GUEST_WS_ID = 'ws_guest_preview';
const GUEST_ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function generateGuestId(): string {
  const chars: string[] = [];
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      chars.push(GUEST_ID_ALPHABET[bytes[i] % GUEST_ID_ALPHABET.length]);
    }
  } else {
    for (let i = 0; i < 8; i++) {
      chars.push(GUEST_ID_ALPHABET[Math.floor(Math.random() * GUEST_ID_ALPHABET.length)]);
    }
  }
  return `guest_${chars.join('')}`;
}

function isoDaysOffset(daysOffset: number): string {
  const d = new Date(Date.now() + daysOffset * 86400000);
  return d.toISOString().slice(0, 10);
}

function isoHoursAgo(hoursAgo: number): string {
  return new Date(Date.now() - hoursAgo * 3600000).toISOString();
}

export interface GuestDemoBundle {
  guestUid: string;
  workspace: Workspace;
  workspaceLinks: UserWorkspaceLink[];
  members: WorkspaceMember[];
  labels: Label[];
  projects: Project[];
  boards: Board[];
  columns: Column[];
  tasks: Task[];
  activityLogs: ActivityLog[];
  widgets: DashboardWidget[];
  notifications: NotificationItem[];
  subtasksByTaskId: Record<string, Subtask[]>;
  commentsByTaskId: Record<string, Comment[]>;
  dependenciesByTaskId: Record<string, TaskDependency[]>;
}

export function createGuestDemoData(
  guestUid = generateGuestId(),
  displayName = 'Guest Builder'
): GuestDemoBundle {
  const memberUids = [guestUid, 'u_aria', 'u_kenji', 'u_nadia', 'u_devon'];

  const workspace: Workspace = {
    id: GUEST_WS_ID,
    name: 'Horizon Product Studio',
    slug: 'horizon-studio-sandbox',
    description:
      'Interactive guest sandbox workspace with full access to boards, projects, timelines, analytics, and team settings.',
    ownerId: guestUid,
    memberUids,
  };

  const workspaceLinks: UserWorkspaceLink[] = [
    {
      id: `${guestUid}_${GUEST_WS_ID}`,
      uid: guestUid,
      workspaceId: GUEST_WS_ID,
      workspaceName: workspace.name,
      workspaceSlug: workspace.slug,
      role: 'OWNER',
    },
  ];

  const members: WorkspaceMember[] = [
    {
      id: guestUid,
      uid: guestUid,
      workspaceId: GUEST_WS_ID,
      displayName,
      email: `${guestUid}@guest.nexus`,
      role: 'OWNER',
      memberUids,
    },
    {
      id: 'u_aria',
      uid: 'u_aria',
      workspaceId: GUEST_WS_ID,
      displayName: 'Aria Vance',
      role: 'ADMIN',
      memberUids,
    },
    {
      id: 'u_kenji',
      uid: 'u_kenji',
      workspaceId: GUEST_WS_ID,
      displayName: 'Kenji Sato',
      role: 'ADMIN',
      memberUids,
    },
    {
      id: 'u_nadia',
      uid: 'u_nadia',
      workspaceId: GUEST_WS_ID,
      displayName: 'Nadia Karim',
      role: 'MANAGER',
      memberUids,
    },
    {
      id: 'u_devon',
      uid: 'u_devon',
      workspaceId: GUEST_WS_ID,
      displayName: 'Devon Brooks',
      role: 'MEMBER',
      memberUids,
    },
  ];

  const labels: Label[] = [
    { id: 'lbl_arch', workspaceId: GUEST_WS_ID, name: 'Architecture', color: '#6366F1', memberUids },
    { id: 'lbl_perf', workspaceId: GUEST_WS_ID, name: 'Performance', color: '#10B981', memberUids },
    { id: 'lbl_sec', workspaceId: GUEST_WS_ID, name: 'Security', color: '#F59E0B', memberUids },
    { id: 'lbl_ux', workspaceId: GUEST_WS_ID, name: 'Motion & UX', color: '#0EA5E9', memberUids },
  ];

  const projects: Project[] = [
    {
      id: 'prj_nx',
      workspaceId: GUEST_WS_ID,
      key: 'NX',
      name: 'Nexus Core Platform',
      description: 'Unified workflow orchestration, RBAC enforcement, and real-time board synchronization.',
      color: '#6366F1',
      status: 'ACTIVE',
      priority: 'URGENT',
      startDate: isoDaysOffset(-14),
      deadline: isoDaysOffset(18),
      ownerId: guestUid,
      memberUids,
    },
    {
      id: 'prj_atlas',
      workspaceId: GUEST_WS_ID,
      key: 'ATL',
      name: 'Atlas Analytics Engine',
      description: 'Delivery velocity charts, risk queues, and cross-filtered operational reporting.',
      color: '#10B981',
      status: 'ACTIVE',
      priority: 'HIGH',
      startDate: isoDaysOffset(-10),
      deadline: isoDaysOffset(24),
      ownerId: 'u_kenji',
      memberUids,
    },
    {
      id: 'prj_pulse',
      workspaceId: GUEST_WS_ID,
      key: 'PLS',
      name: 'Pulse Mobile Client',
      description: 'Low-latency offline-capable companion views for sprint check-ins.',
      color: '#0EA5E9',
      status: 'ACTIVE',
      priority: 'MEDIUM',
      startDate: isoDaysOffset(-6),
      deadline: isoDaysOffset(30),
      ownerId: 'u_nadia',
      memberUids,
    },
  ];

  const boards: Board[] = [
    {
      id: 'brd_nx_main',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      name: 'Core Release Sprint',
      description: 'Active sprint board for Q4 launch milestones.',
      isDefault: true,
      position: 0,
      memberUids,
    },
    {
      id: 'brd_atlas_main',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_atlas',
      name: 'Telemetry Pipeline',
      isDefault: true,
      position: 0,
      memberUids,
    },
    {
      id: 'brd_pulse_main',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_pulse',
      name: 'Mobile Delivery',
      isDefault: true,
      position: 0,
      memberUids,
    },
  ];

  const columns: Column[] = [
    // NX board columns
    { id: 'col_nx_backlog', workspaceId: GUEST_WS_ID, projectId: 'prj_nx', boardId: 'brd_nx_main', name: 'Backlog', color: '#64748B', position: 0, isDoneState: false, memberUids },
    { id: 'col_nx_prog', workspaceId: GUEST_WS_ID, projectId: 'prj_nx', boardId: 'brd_nx_main', name: 'In Progress', color: '#6366F1', position: 1, wipLimit: 4, isDoneState: false, memberUids },
    { id: 'col_nx_rev', workspaceId: GUEST_WS_ID, projectId: 'prj_nx', boardId: 'brd_nx_main', name: 'In Review', color: '#D97706', position: 2, isDoneState: false, memberUids },
    { id: 'col_nx_done', workspaceId: GUEST_WS_ID, projectId: 'prj_nx', boardId: 'brd_nx_main', name: 'Done', color: '#16A34A', position: 3, isDoneState: true, memberUids },
    // Atlas columns
    { id: 'col_atl_todo', workspaceId: GUEST_WS_ID, projectId: 'prj_atlas', boardId: 'brd_atlas_main', name: 'Backlog', color: '#64748B', position: 0, isDoneState: false, memberUids },
    { id: 'col_atl_prog', workspaceId: GUEST_WS_ID, projectId: 'prj_atlas', boardId: 'brd_atlas_main', name: 'In Progress', color: '#6366F1', position: 1, isDoneState: false, memberUids },
    { id: 'col_atl_done', workspaceId: GUEST_WS_ID, projectId: 'prj_atlas', boardId: 'brd_atlas_main', name: 'Done', color: '#16A34A', position: 2, isDoneState: true, memberUids },
    // Pulse columns
    { id: 'col_pls_todo', workspaceId: GUEST_WS_ID, projectId: 'prj_pulse', boardId: 'brd_pulse_main', name: 'Backlog', color: '#64748B', position: 0, isDoneState: false, memberUids },
    { id: 'col_pls_done', workspaceId: GUEST_WS_ID, projectId: 'prj_pulse', boardId: 'brd_pulse_main', name: 'Done', color: '#16A34A', position: 1, isDoneState: true, memberUids },
  ];

  const tasks: Task[] = [
    {
      id: 'tsk_g1',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      boardId: 'brd_nx_main',
      columnId: 'col_nx_prog',
      sequenceNumber: 1,
      taskKey: 'NX-1',
      title: 'WebGL 3D authentication canvas & parallax lighting',
      description: 'Render interactive procedural core sculpture with software-WebGL frame pacing and graceful motion-reduced fallback.',
      priority: 'URGENT',
      position: 1000,
      startDate: isoDaysOffset(-4),
      dueDate: isoDaysOffset(1),
      estimatedHours: 8,
      assigneeId: guestUid,
      assigneeName: displayName,
      creatorId: guestUid,
      labelIds: ['lbl_ux', 'lbl_perf'],
      version: 3,
      memberUids,
      createdAt: isoHoursAgo(96),
      updatedAt: isoHoursAgo(4),
    },
    {
      id: 'tsk_g2',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      boardId: 'brd_nx_main',
      columnId: 'col_nx_rev',
      sequenceNumber: 2,
      taskKey: 'NX-2',
      title: 'Zero-trust Firestore tenant isolation audit',
      description: 'Verify single-field memberUids list filters across nested workspace boards, columns, and task attachments.',
      priority: 'URGENT',
      position: 1000,
      startDate: isoDaysOffset(-8),
      dueDate: isoDaysOffset(-2),
      estimatedHours: 6,
      assigneeId: 'u_kenji',
      assigneeName: 'Kenji Sato',
      creatorId: 'u_aria',
      labelIds: ['lbl_sec', 'lbl_arch'],
      version: 2,
      memberUids,
      createdAt: isoHoursAgo(160),
      updatedAt: isoHoursAgo(10),
    },
    {
      id: 'tsk_g3',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      boardId: 'brd_nx_main',
      columnId: 'col_nx_backlog',
      sequenceNumber: 3,
      taskKey: 'NX-3',
      title: 'Optimistic conflict banner for concurrent card moves',
      description: 'Highlight stale version mismatches clearly inside the inspector drawer without overwriting peer edits.',
      priority: 'HIGH',
      position: 1000,
      startDate: isoDaysOffset(1),
      dueDate: isoDaysOffset(5),
      estimatedHours: 5,
      assigneeId: 'u_nadia',
      assigneeName: 'Nadia Karim',
      creatorId: 'u_nadia',
      labelIds: ['lbl_arch'],
      version: 1,
      memberUids,
      createdAt: isoHoursAgo(72),
      updatedAt: isoHoursAgo(24),
    },
    {
      id: 'tsk_g4',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      boardId: 'brd_nx_main',
      columnId: 'col_nx_done',
      sequenceNumber: 4,
      taskKey: 'NX-4',
      title: '5-tier RBAC guardrails across board & workspace views',
      description: 'Enforce Owner, Admin, Manager, Member, and Viewer permissions cleanly in both UI state and backend endpoints.',
      priority: 'HIGH',
      position: 1000,
      startDate: isoDaysOffset(-12),
      dueDate: isoDaysOffset(-3),
      completedAt: isoHoursAgo(36),
      estimatedHours: 10,
      assigneeId: 'u_aria',
      assigneeName: 'Aria Vance',
      creatorId: 'u_aria',
      labelIds: ['lbl_sec'],
      version: 4,
      memberUids,
      createdAt: isoHoursAgo(260),
      updatedAt: isoHoursAgo(36),
    },
    {
      id: 'tsk_g5',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      boardId: 'brd_nx_main',
      columnId: 'col_nx_done',
      sequenceNumber: 5,
      taskKey: 'NX-5',
      title: 'Team activity momentum chart & actor avatars',
      description: 'Add 7-day stacked activity volume visualization, contributor filters, and CSV audit export.',
      priority: 'MEDIUM',
      position: 2000,
      startDate: isoDaysOffset(-9),
      dueDate: isoDaysOffset(-1),
      completedAt: isoHoursAgo(18),
      estimatedHours: 6,
      assigneeId: 'u_devon',
      assigneeName: 'Devon Brooks',
      creatorId: 'u_nadia',
      labelIds: ['lbl_ux'],
      version: 2,
      memberUids,
      createdAt: isoHoursAgo(200),
      updatedAt: isoHoursAgo(18),
    },
    {
      id: 'tsk_g6',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      boardId: 'brd_nx_main',
      columnId: 'col_nx_prog',
      sequenceNumber: 6,
      taskKey: 'NX-6',
      title: 'Interactive guest test sandbox with generated Guest ID',
      description: 'Allow visitors to create tasks, drag cards, add comments, configure boards, and switch themes before signing in.',
      priority: 'MEDIUM',
      position: 2000,
      startDate: isoDaysOffset(-2),
      dueDate: isoDaysOffset(4),
      estimatedHours: 4,
      assigneeId: guestUid,
      assigneeName: displayName,
      creatorId: guestUid,
      labelIds: ['lbl_ux'],
      version: 1,
      memberUids,
      createdAt: isoHoursAgo(48),
      updatedAt: isoHoursAgo(6),
    },
    {
      id: 'tsk_g7',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_atlas',
      boardId: 'brd_atlas_main',
      columnId: 'col_atl_prog',
      sequenceNumber: 1,
      taskKey: 'ATL-1',
      title: 'Theme-matched analytics hover cursors & tooltips',
      description: 'Eliminate harsh default hover overlays and expose interactive priority & assignee cross-filtering.',
      priority: 'HIGH',
      position: 1000,
      startDate: isoDaysOffset(-3),
      dueDate: isoDaysOffset(2),
      estimatedHours: 5,
      assigneeId: 'u_kenji',
      assigneeName: 'Kenji Sato',
      creatorId: 'u_kenji',
      labelIds: ['lbl_ux', 'lbl_perf'],
      version: 2,
      memberUids,
      createdAt: isoHoursAgo(80),
      updatedAt: isoHoursAgo(5),
    },
    {
      id: 'tsk_g8',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_atlas',
      boardId: 'brd_atlas_main',
      columnId: 'col_atl_done',
      sequenceNumber: 2,
      taskKey: 'ATL-2',
      title: 'Velocity bucket aggregation across 7D / 30D / 90D windows',
      description: 'Compute created vs completed throughput series directly from workspace timestamps.',
      priority: 'MEDIUM',
      position: 1000,
      startDate: isoDaysOffset(-11),
      dueDate: isoDaysOffset(-4),
      completedAt: isoHoursAgo(60),
      estimatedHours: 7,
      assigneeId: 'u_nadia',
      assigneeName: 'Nadia Karim',
      creatorId: 'u_kenji',
      labelIds: ['lbl_arch'],
      version: 2,
      memberUids,
      createdAt: isoHoursAgo(240),
      updatedAt: isoHoursAgo(60),
    },
    {
      id: 'tsk_g9',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_pulse',
      boardId: 'brd_pulse_main',
      columnId: 'col_pls_todo',
      sequenceNumber: 1,
      taskKey: 'PLS-1',
      title: 'Touch-friendly Kanban column swipe & quick inspect',
      description: 'Optimize column drag targets and drawer sheets for 390px viewports.',
      priority: 'LOW',
      position: 1000,
      startDate: isoDaysOffset(2),
      dueDate: isoDaysOffset(9),
      estimatedHours: 6,
      creatorId: 'u_nadia',
      labelIds: ['lbl_ux'],
      version: 1,
      memberUids,
      createdAt: isoHoursAgo(30),
      updatedAt: isoHoursAgo(30),
    },
    {
      id: 'tsk_g10',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_pulse',
      boardId: 'brd_pulse_main',
      columnId: 'col_pls_done',
      sequenceNumber: 2,
      taskKey: 'PLS-2',
      title: 'Click-to-mark-read notification interaction',
      description: 'Persist notification read status instantaneously on click with rollback protection.',
      priority: 'MEDIUM',
      position: 1000,
      startDate: isoDaysOffset(-7),
      dueDate: isoDaysOffset(-2),
      completedAt: isoHoursAgo(12),
      estimatedHours: 3,
      assigneeId: 'u_devon',
      assigneeName: 'Devon Brooks',
      creatorId: 'u_aria',
      labelIds: ['lbl_ux'],
      version: 1,
      memberUids,
      createdAt: isoHoursAgo(120),
      updatedAt: isoHoursAgo(12),
    },
  ];

  const activityLogs: ActivityLog[] = [
    {
      id: 'act_g1',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      taskId: 'tsk_g1',
      actorId: guestUid,
      actorName: displayName,
      action: 'TASK_UPDATED',
      entityType: 'task',
      entityId: 'tsk_g1',
      summary: 'updated NX-1 progress with Three.js lighting rig',
      memberUids,
      createdAt: isoHoursAgo(2),
    },
    {
      id: 'act_g2',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_atlas',
      taskId: 'tsk_g7',
      actorId: 'u_kenji',
      actorName: 'Kenji Sato',
      action: 'TASK_MOVED',
      entityType: 'task',
      entityId: 'tsk_g7',
      summary: 'moved ATL-1 to In Progress',
      memberUids,
      createdAt: isoHoursAgo(5),
    },
    {
      id: 'act_g3',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_pulse',
      taskId: 'tsk_g10',
      actorId: 'u_devon',
      actorName: 'Devon Brooks',
      action: 'TASK_MOVED',
      entityType: 'task',
      entityId: 'tsk_g10',
      summary: 'completed PLS-2 and marked Done',
      memberUids,
      createdAt: isoHoursAgo(12),
    },
    {
      id: 'act_g4',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      taskId: 'tsk_g2',
      actorId: 'u_nadia',
      actorName: 'Nadia Karim',
      action: 'COMMENT_ADDED',
      entityType: 'comment',
      entityId: 'tsk_g2',
      summary: 'commented on NX-2 security checklist',
      memberUids,
      createdAt: isoHoursAgo(20),
    },
    {
      id: 'act_g5',
      workspaceId: GUEST_WS_ID,
      projectId: 'prj_nx',
      taskId: 'tsk_g4',
      actorId: 'u_aria',
      actorName: 'Aria Vance',
      action: 'TASK_MOVED',
      entityType: 'task',
      entityId: 'tsk_g4',
      summary: 'completed NX-4 5-tier RBAC implementation',
      memberUids,
      createdAt: isoHoursAgo(36),
    },
  ];

  const widgets: DashboardWidget[] = [
    { id: 'w_vel', workspaceId: GUEST_WS_ID, userId: guestUid, widgetType: 'VELOCITY_CHART', title: 'Workflow Distribution', position: 0, colSpan: 2, isVisible: true, memberUids },
    { id: 'w_sum', workspaceId: GUEST_WS_ID, userId: guestUid, widgetType: 'TASK_SUMMARY', title: 'Project Progress', position: 1, colSpan: 1, isVisible: true, memberUids },
    { id: 'w_due', workspaceId: GUEST_WS_ID, userId: guestUid, widgetType: 'UPCOMING_DEADLINES', title: 'Upcoming Deadlines', position: 2, colSpan: 1, isVisible: true, memberUids },
    { id: 'w_load', workspaceId: GUEST_WS_ID, userId: guestUid, widgetType: 'TEAM_WORKLOAD', title: 'Team Workload', position: 3, colSpan: 1, isVisible: true, memberUids },
    { id: 'w_act', workspaceId: GUEST_WS_ID, userId: guestUid, widgetType: 'RECENT_ACTIVITY', title: 'Recent Activity', position: 4, colSpan: 1, isVisible: true, memberUids },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'ntf_g1',
      recipientId: guestUid,
      actorId: 'u_aria',
      actorName: 'Aria Vance',
      workspaceId: GUEST_WS_ID,
      type: 'SYSTEM_ALERT',
      title: `Welcome to Horizon Product Studio (${guestUid})`,
      message: 'Your full-access guest sandbox is ready — create tasks, drag Kanban cards, post comments, customize boards, or test analytics before signing in.',
      isRead: false,
      createdAt: isoHoursAgo(1),
    },
    {
      id: 'ntf_g2',
      recipientId: guestUid,
      actorId: 'u_kenji',
      actorName: 'Kenji Sato',
      workspaceId: GUEST_WS_ID,
      type: 'DEADLINE_REMINDER',
      title: 'NX-2 Security Audit needs review',
      message: 'Zero-trust Firestore tenant isolation audit is currently in review.',
      isRead: false,
      createdAt: isoHoursAgo(6),
    },
    {
      id: 'ntf_g3',
      recipientId: guestUid,
      actorId: 'u_devon',
      actorName: 'Devon Brooks',
      workspaceId: GUEST_WS_ID,
      type: 'TASK_UPDATED',
      title: 'PLS-2 shipped to Done',
      message: 'Click-to-mark-read notification interaction has been completed.',
      isRead: true,
      createdAt: isoHoursAgo(12),
    },
  ];

  const subtasksByTaskId: Record<string, Subtask[]> = {
    tsk_g1: [
      { id: 'sub_g1', workspaceId: GUEST_WS_ID, taskId: 'tsk_g1', title: 'Setup Three.js studio lighting & RoomEnvironment', isCompleted: true, position: 0, memberUids },
      { id: 'sub_g2', workspaceId: GUEST_WS_ID, taskId: 'tsk_g1', title: 'Add Software-WebGL frame pacing & disposal', isCompleted: true, position: 1, memberUids },
      { id: 'sub_g3', workspaceId: GUEST_WS_ID, taskId: 'tsk_g1', title: 'Implement reduced-motion SVG backdrop fallback', isCompleted: false, position: 2, memberUids },
    ],
    tsk_g2: [
      { id: 'sub_g4', workspaceId: GUEST_WS_ID, taskId: 'tsk_g2', title: 'Verify single-field memberUids list filters', isCompleted: true, position: 0, memberUids },
      { id: 'sub_g5', workspaceId: GUEST_WS_ID, taskId: 'tsk_g2', title: 'Deploy rules & run regression matrix', isCompleted: true, position: 1, memberUids },
    ],
  };

  const commentsByTaskId: Record<string, Comment[]> = {
    tsk_g1: [
      {
        id: 'cmt_g1',
        workspaceId: GUEST_WS_ID,
        taskId: 'tsk_g1',
        authorId: 'u_aria',
        authorName: 'Aria Vance',
        body: 'Keeping backdrop blur off the WebGL layer keeps frame times under 4ms on laptops.',
        memberUids,
        createdAt: isoHoursAgo(5),
      },
    ],
    tsk_g2: [
      {
        id: 'cmt_g2',
        workspaceId: GUEST_WS_ID,
        taskId: 'tsk_g2',
        authorId: 'u_nadia',
        authorName: 'Nadia Karim',
        body: 'Confirmed all regression checks pass cleanly against the updated rules.',
        memberUids,
        createdAt: isoHoursAgo(20),
      },
    ],
  };

  const dependenciesByTaskId: Record<string, TaskDependency[]> = {
    tsk_g1: [
      {
        id: 'dep_g1',
        workspaceId: GUEST_WS_ID,
        sourceTaskId: 'tsk_g1',
        targetTaskId: 'tsk_g4',
        targetKey: 'NX-4',
        targetTitle: '5-tier RBAC guardrails across board & workspace views',
        type: 'RELATES_TO',
        memberUids,
      },
    ],
  };

  return {
    guestUid,
    workspace,
    workspaceLinks,
    members,
    labels,
    projects,
    boards,
    columns,
    tasks,
    activityLogs,
    widgets,
    notifications,
    subtasksByTaskId,
    commentsByTaskId,
    dependenciesByTaskId,
  };
}
