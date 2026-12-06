import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowRightLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FolderPlus,
  Layers,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { useActorProfiles } from '../../hooks/useActorProfiles';
import {
  buildContributorStats,
  buildDailyActivitySeries,
  enrichActivityLogs,
  filterActivities,
  formatExactTimestamp,
  formatShortTime,
  groupActivitiesByDateBucket,
  serializeActivityCsv,
  type ActivityCategory,
  type ActivityTimeframe,
  type ClassifiedActivity,
  type DailyActivityPoint,
} from '../../lib/activityFeed';
import { cn, formatRelativeTime } from '../../lib/utils';
import { Avatar } from '../ui/Primitives';

interface TeamActivityFeedProps {
  variant?: 'full' | 'compact';
  maxItems?: number;
  className?: string;
}

const CATEGORY_TABS: Array<{ id: ActivityCategory; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'TASK', label: 'Tasks' },
  { id: 'COMMENT', label: 'Comments' },
  { id: 'PROJECT', label: 'Projects' },
  { id: 'TEAM', label: 'Team' },
];

const TIMEFRAME_OPTIONS: Array<{ id: ActivityTimeframe; label: string }> = [
  { id: '24H', label: '24h' },
  { id: '7D', label: '7d' },
  { id: '30D', label: '30d' },
  { id: 'ALL', label: 'All' },
];

const CATEGORY_COLORS: Record<Exclude<ActivityCategory, 'ALL'>, { bar: string; dot: string; label: string }> = {
  TASK: {
    bar: '#4F46E5',
    dot: 'bg-indigo-600 dark:bg-indigo-500',
    label: 'Tasks',
  },
  COMMENT: {
    bar: '#0284C7',
    dot: 'bg-sky-600 dark:bg-sky-500',
    label: 'Comments',
  },
  PROJECT: {
    bar: '#16A34A',
    dot: 'bg-emerald-600 dark:bg-emerald-500',
    label: 'Projects',
  },
  TEAM: {
    bar: '#D97706',
    dot: 'bg-amber-600 dark:bg-amber-500',
    label: 'Team',
  },
};

function getActivityVisualMeta(item: ClassifiedActivity): {
  Icon: React.ComponentType<{ className?: string }>;
  tileClass: string;
} {
  const action = (item.log.action || '').toUpperCase();
  if (action === 'COMMENT_ADDED' || item.category === 'COMMENT') {
    return {
      Icon: MessageSquare,
      tileClass: 'bg-sky-500/12 text-sky-600 dark:text-sky-400 border-sky-500/20',
    };
  }
  if (action === 'TASK_MOVED') {
    return {
      Icon: ArrowRightLeft,
      tileClass: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border-indigo-500/20',
    };
  }
  if (action === 'TASK_CREATED') {
    return {
      Icon: Plus,
      tileClass: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    };
  }
  if (action === 'TASK_UPDATED') {
    return {
      Icon: CheckCircle2,
      tileClass: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border-indigo-500/20',
    };
  }
  if (item.category === 'PROJECT') {
    return {
      Icon: FolderPlus,
      tileClass: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    };
  }
  if (action === 'MEMBER_JOINED') {
    return {
      Icon: UserCheck,
      tileClass: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/20',
    };
  }
  if (action === 'MEMBER_ADDED') {
    return {
      Icon: UserPlus,
      tileClass: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/20',
    };
  }
  if (action === 'WORKSPACE_CREATED') {
    return {
      Icon: Layers,
      tileClass: 'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/20',
    };
  }
  return {
    Icon: Activity,
    tileClass: 'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/20',
  };
}

export function TeamActivityFeed({
  variant = 'full',
  maxItems,
  className,
}: TeamActivityFeedProps) {
  const {
    activeWorkspace,
    activityLogs,
    members,
    membersByUid,
    projects,
    boards,
    tasks,
    workspaceDataLoading,
    reducedMotion,
    setActiveView,
    setSelectedProjectId,
    setSelectedBoardId,
    setInspectedTaskId,
    pushToast,
  } = useNexus();

  const [category, setCategory] = useState<ActivityCategory>('ALL');
  const [timeframe, setTimeframe] = useState<ActivityTimeframe>('ALL');
  const [actorId, setActorId] = useState<string>('ALL');
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [visibleLimit, setVisibleLimit] = useState<number>(maxItems || 15);
  const [hoveredDay, setHoveredDay] = useState<DailyActivityPoint | null>(null);

  const activityActorIds = useMemo(
    () => activityLogs.map((log) => log.actorId).filter(Boolean),
    [activityLogs]
  );
  const { profilesByUid: effectiveProfilesByUid } = useActorProfiles(activityActorIds);

  const enriched = useMemo(
    () =>
      enrichActivityLogs({
        logs: activityLogs,
        membersByUid,
        publicProfilesByUid: effectiveProfilesByUid,
        tasks,
        projects,
      }),
    [activityLogs, membersByUid, effectiveProfilesByUid, tasks, projects]
  );

  // Timeframe + actor + search filtered (used for category tab counters so tabs stay accurate)
  const baseScoped = useMemo(
    () =>
      filterActivities(enriched, {
        category: 'ALL',
        timeframe,
        actorId,
        dayKey: selectedDayKey,
        search: searchQuery,
      }),
    [enriched, timeframe, actorId, selectedDayKey, searchQuery]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<ActivityCategory, number> = {
      ALL: baseScoped.length,
      TASK: 0,
      COMMENT: 0,
      PROJECT: 0,
      TEAM: 0,
    };
    for (const item of baseScoped) {
      counts[item.category] += 1;
    }
    return counts;
  }, [baseScoped]);

  const filtered = useMemo(() => {
    if (category === 'ALL') return baseScoped;
    return baseScoped.filter((item) => item.category === category);
  }, [baseScoped, category]);

  // 7-day stacked series over enriched workspace logs (or filtered by actor/category)
  const dailySeries = useMemo(() => {
    const seriesSource = filterActivities(enriched, {
      category,
      timeframe: 'ALL',
      actorId,
      search: searchQuery,
    });
    return buildDailyActivitySeries(seriesSource, 7);
  }, [enriched, category, actorId, searchQuery]);

  const maxDailyTotal = useMemo(
    () => Math.max(1, ...dailySeries.map((d) => d.total)),
    [dailySeries]
  );

  const contributors = useMemo(
    () => buildContributorStats(baseScoped, 5),
    [baseScoped]
  );

  const actorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.uid, m.displayName);
    }
    for (const item of enriched) {
      if (!map.has(item.log.actorId)) {
        map.set(item.log.actorId, item.actorDisplayName);
      }
    }
    return Array.from(map.entries())
      .map(([uid, name]) => ({ uid, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [members, enriched]);

  const displayedItems = useMemo(
    () => filtered.slice(0, maxItems ?? visibleLimit),
    [filtered, maxItems, visibleLimit]
  );

  const groupedBuckets = useMemo(
    () => groupActivitiesByDateBucket(displayedItems),
    [displayedItems]
  );

  const hasActiveFilters =
    category !== 'ALL' ||
    timeframe !== 'ALL' ||
    actorId !== 'ALL' ||
    Boolean(selectedDayKey) ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setCategory('ALL');
    setTimeframe('ALL');
    setActorId('ALL');
    setSelectedDayKey(null);
    setSearchQuery('');
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const navigateToTask = (item: ClassifiedActivity) => {
    if (!item.task) return;
    setSelectedProjectId(item.task.projectId);
    setSelectedBoardId(item.task.boardId);
    setInspectedTaskId(item.task.id);
    setActiveView('board');
  };

  const navigateToProject = (item: ClassifiedActivity) => {
    if (!item.project) return;
    setSelectedProjectId(item.project.id);
    const defaultBoard =
      boards.find((b) => b.projectId === item.project!.id && b.isDefault) ||
      boards.find((b) => b.projectId === item.project!.id);
    if (defaultBoard) {
      setSelectedBoardId(defaultBoard.id);
      setActiveView('board');
    } else {
      setActiveView('projects');
    }
  };

  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const csv = serializeActivityCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const slug = activeWorkspace?.slug || 'workspace';
    const dateStamp = new Date().toISOString().slice(0, 10);
    anchor.href = url;
    anchor.download = `nexus-activity-${slug}-${dateStamp}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    pushToast({
      title: 'Activity log exported',
      description: `${filtered.length} ${filtered.length === 1 ? 'event' : 'events'} saved to CSV.`,
      tone: 'success',
    });
  };

  const renderEventRow = (item: ClassifiedActivity, isLastInGroup: boolean) => {
    const { Icon, tileClass } = getActivityVisualMeta(item);
    const expanded = Boolean(expandedIds[item.log.id]);
    const isTaskLinkable = Boolean(item.task);
    const isProjectLinkable = Boolean(item.project);

    return (
      <motion.div
        key={item.log.id}
        layout={!reducedMotion}
        initial={reducedMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className="relative pl-11 pb-4 last:pb-0 group"
      >
        {/* Vertical timeline track */}
        {!isLastInGroup && (
          <span
            aria-hidden="true"
            className="absolute left-[15px] top-9 bottom-0 w-px bg-slate-200 dark:bg-[#232838]"
          />
        )}

        {/* Primary Actor Avatar on timeline rail + corner semantic action indicator */}
        <div
          className={cn(
            'absolute left-0 top-0.5 transition-transform',
            !reducedMotion && 'group-hover:scale-105'
          )}
        >
          <Avatar
            name={item.actorDisplayName}
            src={item.actorAvatarUrl}
            size="sm"
            className="w-8 h-8 text-[11px] ring-2 ring-white dark:ring-[#11141C]"
          />
          <span
            aria-hidden="true"
            className={cn(
              'absolute -bottom-1 -right-1 w-4 h-4 rounded-md border flex items-center justify-center bg-white dark:bg-[#11141C]',
              tileClass
            )}
          >
            <Icon className="w-2.5 h-2.5" />
          </span>
        </div>

        <div className="rounded-lg px-2.5 py-1.5 -mx-2.5 transition-colors hover:bg-slate-50/90 dark:hover:bg-[#171B26]/80">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 leading-snug">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {item.actorDisplayName}
                </span>{' '}
                <span>{item.log.summary}</span>
              </p>

              {/* Unboxed typographic metadata line + interactive deep-links */}
              <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  {item.actionLabel}
                </span>

                {isTaskLinkable && item.task && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => navigateToTask(item)}
                      className="inline-flex items-center gap-1 font-mono tabular-nums text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                      title={`Open ${item.task.taskKey}: ${item.task.title}`}
                    >
                      <span>{item.task.taskKey}</span>
                      <span className="font-sans max-w-[180px] truncate">{item.task.title}</span>
                      <ArrowUpRight className="w-3 h-3 shrink-0" />
                    </button>
                  </>
                )}

                {!isTaskLinkable && isProjectLinkable && item.project && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => navigateToProject(item)}
                      className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                      title={`Open project ${item.project.name}`}
                    >
                      <span className="font-mono">{item.project.key}</span>
                      <span className="max-w-[180px] truncate">{item.project.name}</span>
                      <ArrowUpRight className="w-3 h-3 shrink-0" />
                    </button>
                  </>
                )}

                <span aria-hidden="true">·</span>
                <time
                  dateTime={new Date(item.timestampMs).toISOString()}
                  title={formatExactTimestamp(item.timestampMs)}
                  className="font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap"
                >
                  {formatRelativeTime(item.log.createdAt)} ({formatShortTime(item.timestampMs)})
                </time>
              </div>
            </div>

            {variant === 'full' && (
              <button
                type="button"
                onClick={() => toggleExpand(item.log.id)}
                aria-expanded={expanded}
                aria-label={expanded ? 'Hide event details' : 'Show event details'}
                className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2433] transition-colors whitespace-nowrap"
              >
                <span>{expanded ? 'Hide' : 'Details'}</span>
                {expanded ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
            )}
          </div>

          <AnimatePresence initial={false}>
            {variant === 'full' && expanded && (
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                transition={{ duration: 0.16 }}
                className="overflow-hidden"
              >
                <dl className="mt-2.5 pt-2.5 border-t border-slate-200/80 dark:border-[#232838] grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
                  <div>
                    <dt className="text-slate-400 uppercase tracking-wider text-[10px]">Event Code</dt>
                    <dd className="mt-0.5 font-mono text-slate-700 dark:text-slate-300 truncate">
                      {item.log.action}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 uppercase tracking-wider text-[10px]">Entity</dt>
                    <dd className="mt-0.5 font-mono text-slate-700 dark:text-slate-300 truncate">
                      {item.log.entityType} / {item.log.entityId.slice(0, 12)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 uppercase tracking-wider text-[10px]">Project</dt>
                    <dd className="mt-0.5 text-slate-700 dark:text-slate-300 truncate">
                      {item.project ? `${item.project.key} — ${item.project.name}` : 'Workspace-level'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400 uppercase tracking-wider text-[10px]">Recorded At</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-slate-700 dark:text-slate-300 truncate">
                      {formatExactTimestamp(item.timestampMs)}
                    </dd>
                  </div>
                </dl>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    );
  };

  if (variant === 'compact') {
    return (
      <div className={cn('rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 flex flex-col', className)}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Activity
            </h2>
            <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {enriched.length} {enriched.length === 1 ? 'event' : 'events'} recorded
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {/* Compact 7-day SVG bar sparkline */}
            {enriched.length > 0 && (
              <div
                className="hidden sm:flex items-end gap-1 h-6 px-1.5"
                aria-label="7-day activity trend"
                title={dailySeries.map((d) => `${d.shortLabel}: ${d.total}`).join(' · ')}
              >
                {dailySeries.map((d) => {
                  const pct = Math.max(14, Math.round((d.total / maxDailyTotal) * 100));
                  return (
                    <span
                      key={d.dayKey}
                      className={cn(
                        'w-1.5 rounded-sm transition-all',
                        d.total > 0
                          ? 'bg-indigo-600/80 dark:bg-indigo-400/80'
                          : 'bg-slate-200 dark:bg-[#232838]'
                      )}
                      style={{ height: d.total > 0 ? `${pct}%` : '20%' }}
                    />
                  );
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => setActiveView('workspace')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Full feed</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Compact category segmented strip */}
        {enriched.length > 0 && (
          <div className="mt-3 flex items-center gap-1 overflow-x-auto pb-1">
            {CATEGORY_TABS.filter((t) => t.id !== 'PROJECT').map((tab) => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategory(tab.id)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0',
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171B26]'
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-3 max-h-72 overflow-y-auto pr-1">
          {workspaceDataLoading && enriched.length === 0 ? (
            <div className="space-y-3 py-2">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="flex items-center gap-3 animate-pulse">
                  <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-[#1E2433] shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-3/4 rounded bg-slate-200 dark:bg-[#1E2433]" />
                    <div className="h-2.5 w-1/3 rounded bg-slate-100 dark:bg-[#171B26]" />
                  </div>
                </div>
              ))}
            </div>
          ) : displayedItems.length === 0 ? (
            <p className="py-8 text-xs text-slate-500 text-center">
              {enriched.length === 0
                ? 'No recent activity logged.'
                : 'No activity matches the selected category.'}
            </p>
          ) : (
            <div className="pt-1">
              {displayedItems.map((item, idx) =>
                renderEventRow(item, idx === displayedItems.length - 1)
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // FULL VISUAL & ADVANCED TEAM ACTIVITY FEED
  return (
    <section
      aria-label="Team Activity Feed"
      className={cn(
        'rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-hidden',
        className
      )}
    >
      {/* Header Bar */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232838] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Team Activity Feed
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {filtered.length === enriched.length
                ? `${enriched.length} events`
                : `${filtered.length} of ${enriched.length} events`}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Interactive workspace audit timeline with 7-day velocity, contributor distribution, and deep-links.
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          {/* Timeframe segmented selector */}
          <div
            role="group"
            aria-label="Activity timeframe"
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] p-0.5"
          >
            {TIMEFRAME_OPTIONS.map((opt) => {
              const active = timeframe === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimeframe(opt.id)}
                  className={cn(
                    'px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
                    active
                      ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171B26] transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Summary Metrics Strip (Single-elevation, 1px hairline dividers, tabular figures) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-[#232838] border-b border-slate-200 dark:border-[#232838] bg-slate-50/60 dark:bg-[#0D1017]">
        <div className="px-5 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Events in Scope</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
            {filtered.length}
          </p>
        </div>
        <div className="px-5 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Active Contributors</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
            {contributors.length}
          </p>
        </div>
        <div className="px-5 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Task Transitions</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
            {categoryCounts.TASK}
          </p>
        </div>
        <div className="px-5 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Discussions &amp; Team</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {categoryCounts.COMMENT + categoryCounts.TEAM}
          </p>
        </div>
      </div>

      {/* Visual Analytics Strip: 7-Day Interactive Stacked Chart + Top Contributors */}
      {enriched.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-[#232838] border-b border-slate-200 dark:border-[#232838]">
          {/* Left 7 cols: 7-Day Activity Momentum Stacked Bar Chart */}
          <div className="lg:col-span-7 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  7-Day Activity Momentum
                </h3>
                {selectedDayKey && (
                  <button
                    type="button"
                    onClick={() => setSelectedDayKey(null)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                  >
                    <span>Day: {selectedDayKey}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Unboxed legend */}
              <div className="flex items-center flex-wrap gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                {(['TASK', 'COMMENT', 'PROJECT', 'TEAM'] as const).map((cat) => (
                  <span key={cat} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className={cn('w-2 h-2 rounded-xs', CATEGORY_COLORS[cat].dot)} />
                    <span>{CATEGORY_COLORS[cat].label}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-4 relative">
              <div className="grid grid-cols-7 gap-2 items-end h-28 pt-3">
                {dailySeries.map((day) => {
                  const isSelected = selectedDayKey === day.dayKey;
                  const totalHeightPct = day.total > 0 ? Math.max(12, Math.round((day.total / maxDailyTotal) * 100)) : 0;

                  const segments: Array<{ key: Exclude<ActivityCategory, 'ALL'>; count: number }> = [
                    { key: 'TASK', count: day.TASK },
                    { key: 'COMMENT', count: day.COMMENT },
                    { key: 'PROJECT', count: day.PROJECT },
                    { key: 'TEAM', count: day.TEAM },
                  ];

                  return (
                    <button
                      key={day.dayKey}
                      type="button"
                      onClick={() => setSelectedDayKey(isSelected ? null : day.dayKey)}
                      onMouseEnter={() => setHoveredDay(day)}
                      onMouseLeave={() => setHoveredDay((prev) => (prev?.dayKey === day.dayKey ? null : prev))}
                      aria-label={`${day.label}: ${day.total} events${isSelected ? ' (selected)' : ''}`}
                      className={cn(
                        'group/bar flex flex-col items-center justify-end h-full rounded-md px-1 pb-1 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500',
                        isSelected
                          ? 'bg-indigo-500/10 ring-1 ring-indigo-500/40'
                          : 'hover:bg-slate-100/70 dark:hover:bg-[#171B26]'
                      )}
                    >
                      <span className="mb-1 text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 group-hover/bar:text-slate-700 dark:group-hover/bar:text-slate-200">
                        {day.total > 0 ? day.total : '0'}
                      </span>
                      <div className="w-full max-w-[28px] h-16 flex flex-col justify-end overflow-hidden rounded-sm bg-slate-100 dark:bg-[#1A1F2E]">
                        {day.total > 0 && (
                          <div
                            className="w-full flex flex-col-reverse transition-all duration-300"
                            style={{ height: `${totalHeightPct}%` }}
                          >
                            {segments.map((seg) => {
                              if (seg.count === 0) return null;
                              const segPct = (seg.count / day.total) * 100;
                              return (
                                <span
                                  key={seg.key}
                                  style={{
                                    height: `${segPct}%`,
                                    backgroundColor: CATEGORY_COLORS[seg.key].bar,
                                  }}
                                  className="w-full block border-t border-white/20 dark:border-black/20 first:border-t-0"
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <span
                        className={cn(
                          'mt-1.5 text-[10px] font-medium whitespace-nowrap',
                          isSelected
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-slate-500 dark:text-slate-400'
                        )}
                      >
                        {day.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Hover Telemetry Line (fixed height so zero layout shift) */}
              <div className="mt-2 h-4 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {hoveredDay ? (
                  <span>
                    {hoveredDay.label}: {hoveredDay.total} total · Tasks {hoveredDay.TASK} · Comments{' '}
                    {hoveredDay.COMMENT} · Projects {hoveredDay.PROJECT} · Team {hoveredDay.TEAM}
                  </span>
                ) : (
                  <span className="font-sans text-slate-400">
                    Click any day bar to isolate events for that date.
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right 5 cols: Top Contributors Breakdown */}
          <div className="lg:col-span-5 p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Contributor Breakdown
              </h3>
              {actorId !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setActorId('ALL')}
                  className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                >
                  Show all actors
                </button>
              )}
            </div>

            {contributors.length === 0 ? (
              <p className="mt-6 text-xs text-slate-500 text-center">
                No contributor activity in this view.
              </p>
            ) : (
              <div className="mt-3.5 space-y-2.5">
                {contributors.map((c) => {
                  const active = actorId === c.actorId;
                  return (
                    <button
                      key={c.actorId}
                      type="button"
                      onClick={() => setActorId(active ? 'ALL' : c.actorId)}
                      className={cn(
                        'w-full text-left rounded-lg px-2 py-1.5 -mx-2 transition-colors',
                        active
                          ? 'bg-indigo-500/10 ring-1 ring-indigo-500/30'
                          : 'hover:bg-slate-50 dark:hover:bg-[#171B26]'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar name={c.actorName} src={c.avatarUrl} size="xs" />
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {c.actorName}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                          {c.count} ({c.sharePct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 dark:bg-[#1E2433] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500 transition-all duration-300"
                          style={{ width: `${Math.max(4, c.sharePct)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-[#232838] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 md:pb-0">
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171B26]'
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'font-mono text-[11px] tabular-nums',
                    active ? 'text-indigo-100' : 'text-slate-400 dark:text-slate-500'
                  )}
                >
                  {categoryCounts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search actor, task key, event..."
              aria-label="Search activity feed"
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear activity search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
            aria-label="Filter by team member"
            className="rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">All members</option>
            {actorOptions.map((a) => (
              <option key={a.uid} value={a.uid}>
                {a.name}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171B26] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Grouped Chronological Visual Timeline */}
      <div className="p-5">
        {workspaceDataLoading && enriched.length === 0 ? (
          <div className="space-y-4">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="flex items-start gap-3 animate-pulse">
                <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-[#1E2433] shrink-0" />
                <div className="flex-1 space-y-2 pt-0.5">
                  <div className="h-3.5 w-2/3 rounded bg-slate-200 dark:bg-[#1E2433]" />
                  <div className="h-2.5 w-1/3 rounded bg-slate-100 dark:bg-[#171B26]" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center max-w-md mx-auto">
            <div className="w-10 h-10 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#171B26] flex items-center justify-center mx-auto text-slate-400">
              <Activity className="w-4 h-4" />
            </div>
            <p className="mt-3 text-sm font-medium text-slate-900 dark:text-white">
              {enriched.length === 0
                ? 'No workspace activity recorded yet'
                : 'No events match your current filters'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {enriched.length === 0
                ? 'Create projects, move board tasks, invite teammates, or post comments to populate the live timeline.'
                : 'Try broadening the timeframe, clearing the search query, or resetting selected category filters.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset filters</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {groupedBuckets.map((bucket) => (
              <div key={bucket.key}>
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {bucket.label}
                  </h4>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                    {bucket.items.length}
                  </span>
                </div>
                <div>
                  {bucket.items.map((item, idx) =>
                    renderEventRow(item, idx === bucket.items.length - 1)
                  )}
                </div>
              </div>
            ))}

            {!maxItems && filtered.length > visibleLimit && (
              <div className="pt-2 flex items-center justify-center border-t border-slate-200 dark:border-[#232838]">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 20)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171B26] transition-colors"
                >
                  Load more events ({filtered.length - visibleLimit} remaining)
                </button>
              </div>
            )}

            {!maxItems && visibleLimit > 15 && filtered.length > 15 && (
              <div className="pt-1 flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit(15)}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Collapse timeline
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
