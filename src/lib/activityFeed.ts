import type { ActivityLog, Project, Task, UserPublic, WorkspaceMember } from '../types/nexus';
import { getTimestampMs } from './utils';

export type ActivityCategory = 'ALL' | 'TASK' | 'COMMENT' | 'PROJECT' | 'TEAM';
export type ActivityTimeframe = '24H' | '7D' | '30D' | 'ALL';

export interface ClassifiedActivity {
  log: ActivityLog;
  category: Exclude<ActivityCategory, 'ALL'>;
  actionLabel: string;
  timestampMs: number;
  dayKey: string;
  actorDisplayName: string;
  actorAvatarUrl?: string;
  task?: Task;
  project?: Project;
}

export interface DailyActivityPoint {
  dayKey: string;
  label: string;
  shortLabel: string;
  total: number;
  TASK: number;
  COMMENT: number;
  PROJECT: number;
  TEAM: number;
}

export interface ContributorStat {
  actorId: string;
  actorName: string;
  avatarUrl?: string;
  count: number;
  sharePct: number;
  latestMs: number;
}

export interface ActivityGroupBucket {
  key: string;
  label: string;
  items: ClassifiedActivity[];
}

export function classifyActivityCategory(log: Pick<ActivityLog, 'action' | 'entityType'>): Exclude<ActivityCategory, 'ALL'> {
  const action = (log.action || '').toUpperCase();
  const entityType = (log.entityType || '').toLowerCase();

  if (action.includes('COMMENT') || entityType === 'comment') {
    return 'COMMENT';
  }
  if (action.includes('PROJECT') || entityType === 'project') {
    return 'PROJECT';
  }
  if (
    action.includes('MEMBER') ||
    action.includes('INVIT') ||
    action.includes('WORKSPACE') ||
    action.includes('ROLE') ||
    entityType === 'member' ||
    entityType === 'workspace' ||
    entityType === 'invitation'
  ) {
    return 'TEAM';
  }
  return 'TASK';
}

export function formatActivityActionLabel(action: string): string {
  const normalized = (action || '').toUpperCase();
  switch (normalized) {
    case 'TASK_CREATED':
      return 'Task Created';
    case 'TASK_UPDATED':
      return 'Task Updated';
    case 'TASK_MOVED':
      return 'Status Moved';
    case 'TASK_DELETED':
      return 'Task Removed';
    case 'COMMENT_ADDED':
      return 'Comment Added';
    case 'PROJECT_CREATED':
      return 'Project Created';
    case 'PROJECT_UPDATED':
      return 'Project Updated';
    case 'WORKSPACE_CREATED':
      return 'Workspace Created';
    case 'MEMBER_ADDED':
      return 'Member Added';
    case 'MEMBER_JOINED':
      return 'Member Joined';
    case 'MEMBER_REMOVED':
      return 'Member Removed';
    case 'ROLE_UPDATED':
      return 'Role Updated';
    default:
      return normalized
        .split('_')
        .filter(Boolean)
        .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
        .join(' ') || 'Activity';
  }
}

export function toLocalDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatExactTimestamp(ms: number): string {
  if (!ms) return 'Timestamp pending';
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatShortTime(ms: number): string {
  if (!ms) return 'Now';
  return new Date(ms).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function enrichActivityLogs(params: {
  logs: ActivityLog[];
  membersByUid: Record<string, WorkspaceMember>;
  publicProfilesByUid?: Record<string, Pick<UserPublic, 'uid' | 'displayName' | 'avatarUrl'>>;
  tasks: Task[];
  projects: Project[];
  nowMs?: number;
}): ClassifiedActivity[] {
  const nowMs = params.nowMs ?? Date.now();
  const tasksById = new Map(params.tasks.map((t) => [t.id, t]));
  const projectsById = new Map(params.projects.map((p) => [p.id, p]));

  return params.logs
    .map((log) => {
      const parsedMs = getTimestampMs(log.createdAt);
      const timestampMs = parsedMs > 0 ? parsedMs : nowMs;
      const member = params.membersByUid[log.actorId];
      const profile = params.publicProfilesByUid?.[log.actorId];
      const actorDisplayName =
        profile?.displayName || member?.displayName || log.actorName || 'Workspace Member';
      const actorAvatarUrl =
        profile && profile.avatarUrl !== undefined
          ? profile.avatarUrl || undefined
          : member?.avatarUrl || undefined;
      const task = log.taskId
        ? tasksById.get(log.taskId)
        : log.entityType === 'task'
        ? tasksById.get(log.entityId)
        : undefined;
      const project = log.projectId
        ? projectsById.get(log.projectId)
        : task?.projectId
        ? projectsById.get(task.projectId)
        : log.entityType === 'project'
        ? projectsById.get(log.entityId)
        : undefined;

      return {
        log,
        category: classifyActivityCategory(log),
        actionLabel: formatActivityActionLabel(log.action),
        timestampMs,
        dayKey: toLocalDayKey(timestampMs),
        actorDisplayName,
        actorAvatarUrl,
        task,
        project,
      };
    })
    .sort((a, b) => b.timestampMs - a.timestampMs);
}

export function filterActivities(
  items: ClassifiedActivity[],
  filters: {
    category?: ActivityCategory;
    timeframe?: ActivityTimeframe;
    actorId?: string;
    dayKey?: string | null;
    search?: string;
    nowMs?: number;
  }
): ClassifiedActivity[] {
  const nowMs = filters.nowMs ?? Date.now();
  const category = filters.category ?? 'ALL';
  const timeframe = filters.timeframe ?? 'ALL';
  const actorId = filters.actorId && filters.actorId !== 'ALL' ? filters.actorId : null;
  const dayKey = filters.dayKey || null;
  const query = (filters.search || '').trim().toLowerCase();

  let cutoffMs = 0;
  if (timeframe === '24H') {
    cutoffMs = nowMs - 24 * 60 * 60 * 1000;
  } else if (timeframe === '7D') {
    cutoffMs = nowMs - 7 * 24 * 60 * 60 * 1000;
  } else if (timeframe === '30D') {
    cutoffMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  }

  return items.filter((item) => {
    if (category !== 'ALL' && item.category !== category) return false;
    if (cutoffMs > 0 && item.timestampMs < cutoffMs) return false;
    if (actorId && item.log.actorId !== actorId) return false;
    if (dayKey && item.dayKey !== dayKey) return false;
    if (query) {
      const haystack = [
        item.actorDisplayName,
        item.log.summary,
        item.actionLabel,
        item.log.action,
        item.task?.taskKey,
        item.task?.title,
        item.project?.name,
        item.project?.key,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function buildDailyActivitySeries(
  items: ClassifiedActivity[],
  days = 7,
  nowMs = Date.now()
): DailyActivityPoint[] {
  const buckets = new Map<string, DailyActivityPoint>();
  const anchor = new Date(nowMs);
  anchor.setHours(0, 0, 0, 0);

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(anchor);
    d.setDate(anchor.getDate() - offset);
    const key = toLocalDayKey(d.getTime());
    buckets.set(key, {
      dayKey: key,
      label: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
      shortLabel: offset === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' }),
      total: 0,
      TASK: 0,
      COMMENT: 0,
      PROJECT: 0,
      TEAM: 0,
    });
  }

  for (const item of items) {
    const bucket = buckets.get(item.dayKey);
    if (!bucket) continue;
    bucket.total += 1;
    bucket[item.category] += 1;
  }

  return Array.from(buckets.values());
}

export function buildContributorStats(items: ClassifiedActivity[], limit = 5): ContributorStat[] {
  const byActor = new Map<
    string,
    { actorId: string; actorName: string; avatarUrl?: string; count: number; latestMs: number }
  >();

  for (const item of items) {
    const existing = byActor.get(item.log.actorId);
    if (existing) {
      existing.count += 1;
      if (item.timestampMs > existing.latestMs) {
        existing.latestMs = item.timestampMs;
      }
      if (!existing.avatarUrl && item.actorAvatarUrl) {
        existing.avatarUrl = item.actorAvatarUrl;
      }
    } else {
      byActor.set(item.log.actorId, {
        actorId: item.log.actorId,
        actorName: item.actorDisplayName,
        avatarUrl: item.actorAvatarUrl,
        count: 1,
        latestMs: item.timestampMs,
      });
    }
  }

  const total = items.length || 1;
  return Array.from(byActor.values())
    .sort((a, b) => b.count - a.count || b.latestMs - a.latestMs)
    .slice(0, limit)
    .map((entry) => ({
      ...entry,
      sharePct: Math.round((entry.count / total) * 100),
    }));
}

export function groupActivitiesByDateBucket(
  items: ClassifiedActivity[],
  nowMs = Date.now()
): ActivityGroupBucket[] {
  const todayDate = new Date(nowMs);
  todayDate.setHours(0, 0, 0, 0);
  const todayMs = todayDate.getTime();
  const yesterdayMs = todayMs - 24 * 60 * 60 * 1000;
  const weekAgoMs = todayMs - 7 * 24 * 60 * 60 * 1000;

  const order: Array<{ key: string; label: string }> = [
    { key: 'today', label: 'Today' },
    { key: 'yesterday', label: 'Yesterday' },
    { key: 'this_week', label: 'Earlier This Week' },
    { key: 'older', label: 'Earlier Activity' },
  ];

  const grouped: Record<string, ClassifiedActivity[]> = {
    today: [],
    yesterday: [],
    this_week: [],
    older: [],
  };

  for (const item of items) {
    if (item.timestampMs >= todayMs) {
      grouped.today.push(item);
    } else if (item.timestampMs >= yesterdayMs) {
      grouped.yesterday.push(item);
    } else if (item.timestampMs >= weekAgoMs) {
      grouped.this_week.push(item);
    } else {
      grouped.older.push(item);
    }
  }

  return order
    .filter((bucket) => grouped[bucket.key].length > 0)
    .map((bucket) => ({
      key: bucket.key,
      label: bucket.label,
      items: grouped[bucket.key],
    }));
}

function escapeCsvField(value: string): string {
  const safe = value.replace(/\r?\n/g, ' ');
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeActivityCsv(items: ClassifiedActivity[]): string {
  const header = ['Timestamp', 'Actor', 'Category', 'Action', 'Summary', 'Project', 'Task'];
  const rows = items.map((item) => [
    new Date(item.timestampMs).toISOString(),
    item.actorDisplayName,
    item.category,
    item.actionLabel,
    item.log.summary || '',
    item.project ? `${item.project.key} (${item.project.name})` : item.log.projectId || '',
    item.task ? `${item.task.taskKey} (${item.task.title})` : item.log.taskId || '',
  ]);
  return [header, ...rows].map((row) => row.map(escapeCsvField).join(',')).join('\n');
}
