import { getTimestampMs, PRIORITY_META } from './utils';
import type {
  ActivityLog,
  Column,
  Priority,
  Project,
  Task,
  UserPublic,
  WorkspaceMember,
} from '../types/nexus';

export type AnalyticsRangeDays = 7 | 30 | 90 | 0;
export type AnalyticsTaskScope = 'ALL' | 'ACTIVE' | 'OVERDUE' | 'COMPLETED';

export interface AnalyticsFilters {
  projectId: string;
  rangeDays: AnalyticsRangeDays;
  priorityFilter: Priority | 'ALL';
  statusScope: AnalyticsTaskScope;
  assigneeFilter?: string | 'ALL';
  nowMs?: number;
}

export interface AnalyticsKpiMetrics {
  totalProjects: number;
  activeProjects: number;
  totalTasks: number;
  completed: number;
  active: number;
  overdue: number;
  dueSoon: number;
  unassigned: number;
  completionRate: number;
  overdueRate: number;
  totalEstHours: number;
  completedEstHours: number;
  remainingEstHours: number;
  activityCount: number;
}

export interface VelocityBucketPoint {
  key: string;
  label: string;
  rangeLabel: string;
  created: number;
  completed: number;
  activeCumulative: number;
}

export interface PriorityBreakdownItem {
  priority: Priority;
  name: string;
  count: number;
  completed: number;
  active: number;
  overdue: number;
  sharePct: number;
  color: string;
}

export interface StageBreakdownItem {
  name: string;
  value: number;
  sharePct: number;
  color: string;
  isDoneState: boolean;
}

export interface TeamWorkloadItem {
  uid: string;
  name: string;
  fullName: string;
  avatarUrl?: string;
  roleLabel: string;
  completed: number;
  active: number;
  overdue: number;
  total: number;
  estHours: number;
  completionRate: number;
}

export interface ProjectHealthItem {
  id: string;
  key: string;
  name: string;
  color: string;
  rate: number;
  total: number;
  completed: number;
  active: number;
  overdue: number;
  estHours: number;
}

export interface FocusQueueTask {
  task: Task;
  projectKey: string;
  projectName: string;
  projectColor: string;
  columnName: string;
  assigneeDisplayName: string;
  assigneeAvatarUrl?: string;
  isOverdue: boolean;
  daysOverdue: number;
  isDueSoon: boolean;
}

export interface WorkspaceAnalyticsResult {
  todayIso: string;
  baseTaskCount: number;
  metrics: AnalyticsKpiMetrics;
  velocitySeries: VelocityBucketPoint[];
  priorityData: PriorityBreakdownItem[];
  columnData: StageBreakdownItem[];
  productivityData: TeamWorkloadItem[];
  projectRates: ProjectHealthItem[];
  focusTasks: FocusQueueTask[];
  filteredTasks: Task[];
}

const PRIORITIES_ORDER: readonly Priority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW', 'NONE'];

function toLocalIsoDate(ms: number): string {
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatShortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function roundHours(value: number): number {
  return Math.round(value * 10) / 10;
}

function resolveTaskCreatedMs(task: Task): number {
  return getTimestampMs(task.createdAt) || getTimestampMs(task.updatedAt) || 0;
}

function resolveTaskCompletedMs(task: Task, isDone: boolean): number {
  const completed = getTimestampMs(task.completedAt);
  if (completed > 0) return completed;
  if (!isDone) return 0;
  return getTimestampMs(task.updatedAt) || getTimestampMs(task.createdAt) || 0;
}

export function isTaskCompleted(task: Task, doneColumnIds: Set<string>): boolean {
  return doneColumnIds.has(task.columnId) || Boolean(task.completedAt);
}

export function isTaskOverdue(
  task: Task,
  doneColumnIds: Set<string>,
  todayIso: string
): boolean {
  if (isTaskCompleted(task, doneColumnIds)) return false;
  return Boolean(task.dueDate && task.dueDate < todayIso);
}

function computeDayDelta(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

export function buildVelocitySeries(params: {
  tasks: Task[];
  doneColumnIds: Set<string>;
  rangeDays: AnalyticsRangeDays;
  nowMs: number;
}): VelocityBucketPoint[] {
  const { tasks, doneColumnIds, rangeDays, nowMs } = params;
  const DAY_MS = 86400000;

  // End at the end of today in local time so tasks created today are included cleanly
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const endMs = todayStart.getTime() + DAY_MS - 1;

  let totalDays: number;
  let bucketCount: number;

  if (rangeDays === 7) {
    totalDays = 7;
    bucketCount = 7;
  } else if (rangeDays === 30) {
    totalDays = 30;
    bucketCount = 10;
  } else if (rangeDays === 90) {
    totalDays = 90;
    bucketCount = 12;
  } else {
    // All-time: find earliest meaningful task timestamp or default to 30 days
    let earliest = todayStart.getTime() - 29 * DAY_MS;
    for (const t of tasks) {
      const ms = resolveTaskCreatedMs(t);
      if (ms > 0 && ms < earliest) earliest = ms;
    }
    const earliestDay = new Date(earliest);
    earliestDay.setHours(0, 0, 0, 0);
    const spanDays = Math.max(7, Math.min(365, Math.ceil((endMs - earliestDay.getTime()) / DAY_MS)));
    totalDays = spanDays;
    bucketCount = spanDays <= 10 ? spanDays : 10;
  }

  const startMs = endMs + 1 - totalDays * DAY_MS;
  const bucketSpanMs = (endMs + 1 - startMs) / bucketCount;

  const buckets: VelocityBucketPoint[] = [];
  for (let i = 0; i < bucketCount; i += 1) {
    const bStart = startMs + i * bucketSpanMs;
    const bEnd = i === bucketCount - 1 ? endMs : startMs + (i + 1) * bucketSpanMs - 1;
    const label = formatShortDate(bStart);
    const endLabel = formatShortDate(bEnd);
    const rangeLabel = label === endLabel ? label : `${label} – ${endLabel}`;
    buckets.push({
      key: `${Math.round(bStart)}`,
      label: bucketCount === 7 ? new Date(bStart).toLocaleDateString('en-US', { weekday: 'short' }) : label,
      rangeLabel,
      created: 0,
      completed: 0,
      activeCumulative: 0,
    });
  }

  for (const t of tasks) {
    const createdMs = resolveTaskCreatedMs(t);
    if (createdMs >= startMs && createdMs <= endMs) {
      const idx = Math.min(
        bucketCount - 1,
        Math.max(0, Math.floor((createdMs - startMs) / bucketSpanMs))
      );
      buckets[idx].created += 1;
    }

    const done = isTaskCompleted(t, doneColumnIds);
    const completedMs = resolveTaskCompletedMs(t, done);
    if (done && completedMs >= startMs && completedMs <= endMs) {
      const idx = Math.min(
        bucketCount - 1,
        Math.max(0, Math.floor((completedMs - startMs) / bucketSpanMs))
      );
      buckets[idx].completed += 1;
    }
  }

  // Track cumulative open backlog delta across the window (starting from tasks open prior to window)
  let runningOpen = tasks.filter((t) => {
    const createdMs = resolveTaskCreatedMs(t);
    if (createdMs === 0 || createdMs >= startMs) return false;
    const done = isTaskCompleted(t, doneColumnIds);
    const completedMs = resolveTaskCompletedMs(t, done);
    return !done || completedMs >= startMs;
  }).length;

  for (const b of buckets) {
    runningOpen = Math.max(0, runningOpen + b.created - b.completed);
    b.activeCumulative = runningOpen;
  }

  return buckets;
}

export function computeWorkspaceAnalytics(params: {
  projects: Project[];
  columns: Column[];
  tasks: Task[];
  members: WorkspaceMember[];
  membersByUid?: Record<string, WorkspaceMember>;
  publicProfilesByUid?: Record<string, Pick<UserPublic, 'uid' | 'displayName' | 'avatarUrl'>>;
  activityLogs?: ActivityLog[];
  filters: AnalyticsFilters;
}): WorkspaceAnalyticsResult {
  const {
    projects,
    columns,
    tasks,
    members,
    membersByUid = {},
    publicProfilesByUid = {},
    activityLogs = [],
    filters,
  } = params;

  const nowMs = filters.nowMs ?? Date.now();
  const todayIso = toLocalIsoDate(nowMs);
  const soonIso = toLocalIsoDate(nowMs + 3 * 86400000);
  const cutoff = filters.rangeDays > 0 ? nowMs - filters.rangeDays * 86400000 : 0;

  const doneColumnIds = new Set(columns.filter((c) => c.isDoneState).map((c) => c.id));
  const columnById = new Map(columns.map((c) => [c.id, c]));
  const projectById = new Map(projects.map((p) => [p.id, p]));

  // Step 1: Base project + timeframe filter (used to preserve priority counts & allow interactive cross-filtering)
  const baseTasks = tasks.filter((t) => {
    if (filters.projectId !== 'ALL' && t.projectId !== filters.projectId) return false;
    if (cutoff > 0) {
      const ms = getTimestampMs(t.createdAt);
      if (ms > 0 && ms < cutoff) return false;
    }
    return true;
  });

  // Step 2: Interactive drill-down filters (priority, status scope, optional assignee)
  const filteredTasks = baseTasks.filter((t) => {
    if (filters.priorityFilter !== 'ALL' && t.priority !== filters.priorityFilter) return false;
    if (filters.assigneeFilter && filters.assigneeFilter !== 'ALL') {
      if (filters.assigneeFilter === '__UNASSIGNED__') {
        if (t.assigneeId) return false;
      } else if (t.assigneeId !== filters.assigneeFilter) {
        return false;
      }
    }
    const done = isTaskCompleted(t, doneColumnIds);
    const overdue = isTaskOverdue(t, doneColumnIds, todayIso);
    if (filters.statusScope === 'ACTIVE' && done) return false;
    if (filters.statusScope === 'COMPLETED' && !done) return false;
    if (filters.statusScope === 'OVERDUE' && !overdue) return false;
    return true;
  });

  const filteredActivities = activityLogs.filter((log) => {
    if (filters.projectId !== 'ALL' && log.projectId && log.projectId !== filters.projectId) {
      return false;
    }
    if (cutoff > 0) {
      const ms = getTimestampMs(log.createdAt);
      if (ms > 0 && ms < cutoff) return false;
    }
    return true;
  });

  // KPIs
  let completed = 0;
  let overdue = 0;
  let dueSoon = 0;
  let unassigned = 0;
  let totalEstHours = 0;
  let completedEstHours = 0;

  for (const t of filteredTasks) {
    const done = isTaskCompleted(t, doneColumnIds);
    const est = typeof t.estimatedHours === 'number' && Number.isFinite(t.estimatedHours) ? t.estimatedHours : 0;
    totalEstHours += est;
    if (done) {
      completed += 1;
      completedEstHours += est;
    } else {
      if (t.dueDate && t.dueDate < todayIso) overdue += 1;
      else if (t.dueDate && t.dueDate >= todayIso && t.dueDate <= soonIso) dueSoon += 1;
    }
    if (!t.assigneeId) unassigned += 1;
  }

  const totalTasks = filteredTasks.length;
  const active = totalTasks - completed;
  const completionRate = totalTasks > 0 ? Math.round((completed / totalTasks) * 100) : 0;
  const overdueRate = totalTasks > 0 ? Math.round((overdue / totalTasks) * 100) : 0;

  const scopedProjects =
    filters.projectId === 'ALL' ? projects : projects.filter((p) => p.id === filters.projectId);

  const metrics: AnalyticsKpiMetrics = {
    totalProjects: scopedProjects.length,
    activeProjects: scopedProjects.filter((p) => p.status === 'ACTIVE').length,
    totalTasks,
    completed,
    active,
    overdue,
    dueSoon,
    unassigned,
    completionRate,
    overdueRate,
    totalEstHours: roundHours(totalEstHours),
    completedEstHours: roundHours(completedEstHours),
    remainingEstHours: roundHours(Math.max(0, totalEstHours - completedEstHours)),
    activityCount: filteredActivities.length,
  };

  // Velocity series reflects the currently scoped tasks across the selected timeframe
  const velocitySeries = buildVelocitySeries({
    tasks: filteredTasks,
    doneColumnIds,
    rangeDays: filters.rangeDays,
    nowMs,
  });

  // Priority distribution (computed over tasks matching project/timeframe/assignee/status so bars remain clickable)
  const prioritySource = baseTasks.filter((t) => {
    if (filters.assigneeFilter && filters.assigneeFilter !== 'ALL') {
      if (filters.assigneeFilter === '__UNASSIGNED__') {
        if (t.assigneeId) return false;
      } else if (t.assigneeId !== filters.assigneeFilter) {
        return false;
      }
    }
    const done = isTaskCompleted(t, doneColumnIds);
    const overdueTask = isTaskOverdue(t, doneColumnIds, todayIso);
    if (filters.statusScope === 'ACTIVE' && done) return false;
    if (filters.statusScope === 'COMPLETED' && !done) return false;
    if (filters.statusScope === 'OVERDUE' && !overdueTask) return false;
    return true;
  });

  const priorityData: PriorityBreakdownItem[] = PRIORITIES_ORDER.map((priority) => {
    const matching = prioritySource.filter((t) => t.priority === priority);
    const pCompleted = matching.filter((t) => isTaskCompleted(t, doneColumnIds)).length;
    const pOverdue = matching.filter((t) => isTaskOverdue(t, doneColumnIds, todayIso)).length;
    return {
      priority,
      name: PRIORITY_META[priority].label,
      count: matching.length,
      completed: pCompleted,
      active: matching.length - pCompleted,
      overdue: pOverdue,
      sharePct: prioritySource.length > 0 ? Math.round((matching.length / prioritySource.length) * 100) : 0,
      color: PRIORITY_META[priority].color,
    };
  });

  // Workflow Stage breakdown
  const groupedStages = new Map<string, { name: string; value: number; color: string; isDoneState: boolean }>();
  for (const col of columns) {
    const count = filteredTasks.filter((t) => t.columnId === col.id).length;
    if (count > 0) {
      const existing = groupedStages.get(col.name);
      if (existing) {
        existing.value += count;
        existing.isDoneState = existing.isDoneState || col.isDoneState;
      } else {
        groupedStages.set(col.name, {
          name: col.name,
          value: count,
          color: col.color,
          isDoneState: col.isDoneState,
        });
      }
    }
  }
  const stageTotal = Array.from(groupedStages.values()).reduce((sum, s) => sum + s.value, 0);
  const columnData: StageBreakdownItem[] = Array.from(groupedStages.values()).map((s) => ({
    ...s,
    sharePct: stageTotal > 0 ? Math.round((s.value / stageTotal) * 100) : 0,
  }));

  // Team productivity & workload
  const productivityData: TeamWorkloadItem[] = members.map((m) => {
    const mine = filteredTasks.filter((t) => t.assigneeId === m.uid);
    const doneCount = mine.filter((t) => isTaskCompleted(t, doneColumnIds)).length;
    const overdueCount = mine.filter((t) => isTaskOverdue(t, doneColumnIds, todayIso)).length;
    const hours = mine.reduce(
      (sum, t) => sum + (typeof t.estimatedHours === 'number' ? t.estimatedHours : 0),
      0
    );
    const profile = publicProfilesByUid[m.uid];
    const displayName = profile?.displayName?.trim() || m.displayName;
    const avatarUrl =
      profile && 'avatarUrl' in profile
        ? profile.avatarUrl?.trim() || undefined
        : m.avatarUrl?.trim() || undefined;

    return {
      uid: m.uid,
      name: displayName.split(' ')[0] || displayName,
      fullName: displayName,
      avatarUrl,
      roleLabel: m.role,
      completed: doneCount,
      active: mine.length - doneCount,
      overdue: overdueCount,
      total: mine.length,
      estHours: roundHours(hours),
      completionRate: mine.length > 0 ? Math.round((doneCount / mine.length) * 100) : 0,
    };
  });

  // Include explicit Unassigned bucket if any unassigned tasks exist in scope
  const unassignedTasks = filteredTasks.filter((t) => !t.assigneeId);
  if (unassignedTasks.length > 0) {
    const uDone = unassignedTasks.filter((t) => isTaskCompleted(t, doneColumnIds)).length;
    const uOverdue = unassignedTasks.filter((t) => isTaskOverdue(t, doneColumnIds, todayIso)).length;
    const uHours = unassignedTasks.reduce(
      (sum, t) => sum + (typeof t.estimatedHours === 'number' ? t.estimatedHours : 0),
      0
    );
    productivityData.push({
      uid: '__UNASSIGNED__',
      name: 'Unassigned',
      fullName: 'Unassigned',
      roleLabel: 'OPEN',
      completed: uDone,
      active: unassignedTasks.length - uDone,
      overdue: uOverdue,
      total: unassignedTasks.length,
      estHours: roundHours(uHours),
      completionRate: Math.round((uDone / unassignedTasks.length) * 100),
    });
  }

  productivityData.sort((a, b) => b.total - a.total || b.overdue - a.overdue);

  // Project health breakdown
  const projectRates: ProjectHealthItem[] = projects
    .map((p) => {
      const pt = filteredTasks.filter((t) => t.projectId === p.id);
      const pd = pt.filter((t) => isTaskCompleted(t, doneColumnIds)).length;
      const po = pt.filter((t) => isTaskOverdue(t, doneColumnIds, todayIso)).length;
      const hours = pt.reduce(
        (sum, t) => sum + (typeof t.estimatedHours === 'number' ? t.estimatedHours : 0),
        0
      );
      return {
        id: p.id,
        key: p.key,
        name: p.name,
        color: p.color,
        rate: pt.length > 0 ? Math.round((pd / pt.length) * 100) : 0,
        total: pt.length,
        completed: pd,
        active: pt.length - pd,
        overdue: po,
        estHours: roundHours(hours),
      };
    })
    .sort((a, b) => b.overdue - a.overdue || b.total - a.total);

  // Focus / Risk Queue: non-completed tasks sorted by overdue -> priority rank -> due date
  const focusTasks: FocusQueueTask[] = filteredTasks
    .filter((t) => !isTaskCompleted(t, doneColumnIds))
    .map((task) => {
      const proj = projectById.get(task.projectId);
      const col = columnById.get(task.columnId);
      const overdueFlag = Boolean(task.dueDate && task.dueDate < todayIso);
      const dueSoonFlag = Boolean(task.dueDate && task.dueDate >= todayIso && task.dueDate <= soonIso);
      const daysOverdue = overdueFlag && task.dueDate ? computeDayDelta(task.dueDate, todayIso) : 0;

      const member = task.assigneeId ? membersByUid[task.assigneeId] : undefined;
      const profile = task.assigneeId ? publicProfilesByUid[task.assigneeId] : undefined;
      const assigneeDisplayName =
        profile?.displayName?.trim() || member?.displayName || task.assigneeName || 'Unassigned';
      const assigneeAvatarUrl =
        profile && 'avatarUrl' in profile
          ? profile.avatarUrl?.trim() || undefined
          : member?.avatarUrl?.trim() || undefined;

      return {
        task,
        projectKey: proj?.key || task.taskKey.split('-')[0] || 'PRJ',
        projectName: proj?.name || 'Project',
        projectColor: proj?.color || '#6366F1',
        columnName: col?.name || 'Active',
        assigneeDisplayName,
        assigneeAvatarUrl,
        isOverdue: overdueFlag,
        daysOverdue,
        isDueSoon: dueSoonFlag,
      };
    })
    .sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (a.daysOverdue !== b.daysOverdue) return b.daysOverdue - a.daysOverdue;
      const rankDiff = PRIORITY_META[b.task.priority].rank - PRIORITY_META[a.task.priority].rank;
      if (rankDiff !== 0) return rankDiff;
      if (a.task.dueDate && b.task.dueDate) return a.task.dueDate.localeCompare(b.task.dueDate);
      if (a.task.dueDate) return -1;
      if (b.task.dueDate) return 1;
      return b.task.sequenceNumber - a.task.sequenceNumber;
    })
    .slice(0, 12);

  return {
    todayIso,
    baseTaskCount: baseTasks.length,
    metrics,
    velocitySeries,
    priorityData,
    columnData,
    productivityData,
    projectRates,
    focusTasks,
    filteredTasks,
  };
}
