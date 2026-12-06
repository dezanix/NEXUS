import type {
  ActivityLog,
  Board,
  Column,
  DashboardWidget,
  Invitation,
  JoinedProject,
  JoinedTask,
  Label,
  Project,
  Task,
  Workspace,
  WorkspaceMember,
} from '../types/nexus';
import { normalizeWorkspaceRole } from './rbac';

export function filterByWorkspaceIsolation<T extends { workspaceId?: string }>(
  workspaceId: string,
  items: readonly T[]
): T[] {
  if (!workspaceId) return [];
  return items.filter((item) => item.workspaceId === workspaceId);
}

export interface WorkspaceRelationalJoinResult {
  workspace: Workspace | null;
  members: WorkspaceMember[];
  invitations: Invitation[];
  labels: Label[];
  projects: Project[];
  boards: Board[];
  columns: Column[];
  tasks: Task[];
  activityLogs: ActivityLog[];
  widgets: DashboardWidget[];
  membersByUid: Record<string, WorkspaceMember>;
  projectsById: Record<string, Project>;
  boardsById: Record<string, Board>;
  columnsById: Record<string, Column>;
  joinedProjects: JoinedProject[];
  joinedTasks: JoinedTask[];
}

export function buildWorkspaceRelationalJoin(params: {
  workspaceId: string;
  workspace: Workspace | null;
  members: WorkspaceMember[];
  invitations: Invitation[];
  labels: Label[];
  projects: Project[];
  boards: Board[];
  columns: Column[];
  tasks: Task[];
  activityLogs: ActivityLog[];
  widgets: DashboardWidget[];
}): WorkspaceRelationalJoinResult {
  const wsId = params.workspaceId;
  const scopedWorkspace = params.workspace && params.workspace.id === wsId ? params.workspace : null;

  const scopedMembers = filterByWorkspaceIsolation(wsId, params.members).map((m) => ({
    ...m,
    role: normalizeWorkspaceRole(m.role),
  }));
  const scopedInvitations = filterByWorkspaceIsolation(wsId, params.invitations);
  const scopedLabels = filterByWorkspaceIsolation(wsId, params.labels);
  const scopedProjects = filterByWorkspaceIsolation(wsId, params.projects);
  const scopedBoards = filterByWorkspaceIsolation(wsId, params.boards)
    .filter((b) => scopedProjects.length === 0 || scopedProjects.some((p) => p.id === b.projectId))
    .sort((a, b) => a.position - b.position);
  const scopedColumns = filterByWorkspaceIsolation(wsId, params.columns).sort(
    (a, b) => a.position - b.position
  );
  const scopedTasks = filterByWorkspaceIsolation(wsId, params.tasks).sort(
    (a, b) => a.position - b.position
  );
  const scopedActivity = filterByWorkspaceIsolation(wsId, params.activityLogs);
  const scopedWidgets = filterByWorkspaceIsolation(wsId, params.widgets).sort(
    (a, b) => a.position - b.position
  );

  const membersByUid: Record<string, WorkspaceMember> = {};
  for (const m of scopedMembers) {
    membersByUid[m.uid] = m;
  }

  const projectsById: Record<string, Project> = {};
  for (const p of scopedProjects) {
    projectsById[p.id] = p;
  }

  const boardsById: Record<string, Board> = {};
  for (const b of scopedBoards) {
    boardsById[b.id] = b;
  }

  const columnsById: Record<string, Column> = {};
  for (const c of scopedColumns) {
    columnsById[c.id] = c;
  }

  const labelsById: Record<string, Label> = {};
  for (const l of scopedLabels) {
    labelsById[l.id] = l;
  }

  const joinedProjects: JoinedProject[] = scopedProjects.map((project) => {
    const projectBoards = scopedBoards.filter((b) => b.projectId === project.id);
    const projectTasks = scopedTasks.filter((t) => t.projectId === project.id);
    const completedTaskCount = projectTasks.filter((t) => {
      const col = columnsById[t.columnId];
      return Boolean(t.completedAt || col?.isDoneState);
    }).length;

    return {
      ...project,
      ownerMember: membersByUid[project.ownerId],
      boardCount: projectBoards.length,
      taskCount: projectTasks.length,
      completedTaskCount,
    };
  });

  const joinedTasks: JoinedTask[] = scopedTasks.map((task) => {
    const project = projectsById[task.projectId];
    const board = boardsById[task.boardId];
    const column = columnsById[task.columnId];
    const assigneeMember = task.assigneeId ? membersByUid[task.assigneeId] : undefined;
    const creatorMember = membersByUid[task.creatorId];
    const taskLabels = (task.labelIds || [])
      .map((id) => labelsById[id])
      .filter((lbl): lbl is Label => Boolean(lbl));

    return {
      ...task,
      projectKey: project?.key,
      projectName: project?.name,
      boardName: board?.name,
      columnName: column?.name,
      columnIsDone: Boolean(column?.isDoneState),
      assigneeMember,
      creatorMember,
      taskLabels,
    };
  });

  return {
    workspace: scopedWorkspace,
    members: scopedMembers,
    invitations: scopedInvitations,
    labels: scopedLabels,
    projects: scopedProjects,
    boards: scopedBoards,
    columns: scopedColumns,
    tasks: scopedTasks,
    activityLogs: scopedActivity,
    widgets: scopedWidgets,
    membersByUid,
    projectsById,
    boardsById,
    columnsById,
    joinedProjects,
    joinedTasks,
  };
}
