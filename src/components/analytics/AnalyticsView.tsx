import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Download,
  FilterX,
  Layers,
  TrendingUp,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { useActorProfiles } from '../../hooks/useActorProfiles';
import {
  computeWorkspaceAnalytics,
  isTaskCompleted,
  type AnalyticsRangeDays,
  type AnalyticsTaskScope,
} from '../../lib/analytics';
import { cn, PRIORITY_META } from '../../lib/utils';
import type { Priority } from '../../types/nexus';
import { AnalyticsChartLoader, WorkspaceErrorState } from '../motion/MotionSystem';
import { Avatar } from '../ui/Primitives';
import {
  ChartTooltip,
  getAreaHoverCursor,
  getBarHoverCursor,
} from './ChartTooltip';

const RANGE_OPTIONS: ReadonlyArray<{ label: string; val: AnalyticsRangeDays }> = [
  { label: '7D', val: 7 },
  { label: '30D', val: 30 },
  { label: '90D', val: 90 },
  { label: 'All', val: 0 },
];

const SCOPE_OPTIONS: ReadonlyArray<{ label: string; val: AnalyticsTaskScope }> = [
  { label: 'All', val: 'ALL' },
  { label: 'Active', val: 'ACTIVE' },
  { label: 'Overdue', val: 'OVERDUE' },
  { label: 'Done', val: 'COMPLETED' },
];

export function AnalyticsView() {
  const {
    projects,
    boards,
    columns,
    tasks,
    members,
    membersByUid,
    activityLogs,
    effectiveTheme,
    workspaceDataLoading,
    workspaceDataError,
    retryWorkspaceSync,
    setActiveView,
    setSelectedProjectId,
    setSelectedBoardId,
    setInspectedTaskId,
    pushToast,
  } = useNexus();

  const [rangeDays, setRangeDays] = useState<AnalyticsRangeDays>(30);
  const [projectId, setProjectId] = useState<string>('ALL');
  const [statusScope, setStatusScope] = useState<AnalyticsTaskScope>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'ALL'>('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [chartReady, setChartReady] = useState(false);

  const isDark = effectiveTheme === 'dark';

  const memberIds = useMemo(
    () => members.map((m) => m.uid).filter(Boolean),
    [members]
  );
  const { profilesByUid } = useActorProfiles(memberIds);

  useEffect(() => {
    setChartReady(false);
    const t = window.setTimeout(() => setChartReady(true), 180);
    return () => window.clearTimeout(t);
  }, [rangeDays, projectId]);

  const analytics = useMemo(
    () =>
      computeWorkspaceAnalytics({
        projects,
        columns,
        tasks,
        members,
        membersByUid,
        publicProfilesByUid: profilesByUid,
        activityLogs,
        filters: {
          projectId,
          rangeDays,
          priorityFilter,
          statusScope,
          assigneeFilter,
        },
      }),
    [
      projects,
      columns,
      tasks,
      members,
      membersByUid,
      profilesByUid,
      activityLogs,
      projectId,
      rangeDays,
      priorityFilter,
      statusScope,
      assigneeFilter,
    ]
  );

  const {
    todayIso,
    metrics,
    velocitySeries,
    priorityData,
    columnData,
    productivityData,
    projectRates,
    focusTasks,
    filteredTasks,
  } = analytics;

  const doneColumnIds = useMemo(
    () => new Set(columns.filter((c) => c.isDoneState).map((c) => c.id)),
    [columns]
  );

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects]
  );

  const hasSubFilters =
    projectId !== 'ALL' ||
    statusScope !== 'ALL' ||
    priorityFilter !== 'ALL' ||
    assigneeFilter !== 'ALL';

  const resetFilters = () => {
    setProjectId('ALL');
    setStatusScope('ALL');
    setPriorityFilter('ALL');
    setAssigneeFilter('ALL');
  };

  const handleOpenTaskOnBoard = (taskId: string, taskProjectId: string, taskBoardId: string) => {
    setSelectedProjectId(taskProjectId);
    if (taskBoardId) {
      setSelectedBoardId(taskBoardId);
    } else {
      const firstBoard = boards.find((b) => b.projectId === taskProjectId);
      if (firstBoard) setSelectedBoardId(firstBoard.id);
    }
    setInspectedTaskId(taskId);
    setActiveView('board');
  };

  const handleOpenProjectBoard = (targetProjectId: string) => {
    setSelectedProjectId(targetProjectId);
    const firstBoard = boards.find((b) => b.projectId === targetProjectId);
    if (firstBoard) setSelectedBoardId(firstBoard.id);
    setActiveView('board');
  };

  const exportCsv = () => {
    const rows = [
      ['Key', 'Title', 'Project', 'Status', 'Priority', 'Assignee', 'EstHours', 'DueDate'].join(','),
      ...filteredTasks.map((t) => {
        const isDone = isTaskCompleted(t, doneColumnIds);
        const proj = projectMap.get(t.projectId);
        return [
          t.taskKey,
          `"${t.title.replace(/"/g, '""')}"`,
          `"${(proj ? `${proj.key} - ${proj.name}` : 'Project').replace(/"/g, '""')}"`,
          isDone ? 'Completed' : t.dueDate && t.dueDate < todayIso ? 'Overdue' : 'Active',
          t.priority,
          `"${(t.assigneeName || 'Unassigned').replace(/"/g, '""')}"`,
          typeof t.estimatedHours === 'number' ? String(t.estimatedHours) : '0',
          t.dueDate || '',
        ].join(',');
      }),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-analytics-${todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({
      tone: 'success',
      title: 'Analytics CSV exported',
      description: `Exported ${filteredTasks.length} ${filteredTasks.length === 1 ? 'task' : 'tasks'} from current view.`,
    });
  };

  const axisTickColor = isDark ? '#94A3B8' : '#64748B';
  const gridStrokeColor = isDark ? '#1E2433' : '#E2E8F0';
  const barCursor = getBarHoverCursor(isDark);
  const areaCursor = getAreaHoverCursor(isDark);

  const selectedAssigneeLabel = useMemo(() => {
    if (assigneeFilter === 'ALL') return null;
    if (assigneeFilter === '__UNASSIGNED__') return 'Unassigned';
    const match = productivityData.find((p) => p.uid === assigneeFilter);
    return match?.fullName || 'Assignee';
  }, [assigneeFilter, productivityData]);

  if (workspaceDataError) {
    return <WorkspaceErrorState error={workspaceDataError} onRetry={retryWorkspaceSync} />;
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Analytics
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {metrics.totalTasks} {metrics.totalTasks === 1 ? 'task' : 'tasks'} ·{' '}
            {metrics.totalProjects} {metrics.totalProjects === 1 ? 'project' : 'projects'} ·{' '}
            {metrics.completionRate}% completion rate
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            <option value="ALL">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.key} — {p.name}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Task status filter"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-[#11141C] border border-slate-200 dark:border-[#232838]"
          >
            {SCOPE_OPTIONS.map((s) => (
              <button
                key={s.val}
                type="button"
                onClick={() => setStatusScope(s.val)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-md transition-colors',
                  statusScope === s.val
                    ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                )}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Timeframe filter"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-[#11141C] border border-slate-200 dark:border-[#232838]"
          >
            {RANGE_OPTIONS.map((r) => (
              <button
                key={r.label}
                type="button"
                onClick={() => setRangeDays(r.val)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-md transition-colors',
                  rangeDays === r.val
                    ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                )}
              >
                {r.label}
              </button>
            ))}
          </div>

          {hasSubFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/80 dark:hover:bg-indigo-500/20 transition-colors"
            >
              <FilterX className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171B26] transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Active cross-filter breadcrumb */}
      {(priorityFilter !== 'ALL' || selectedAssigneeLabel) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50/70 dark:bg-[#11141C] px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-slate-500 dark:text-slate-400">Cross-filtered by</span>
            {priorityFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setPriorityFilter('ALL')}
                className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: PRIORITY_META[priorityFilter].color }}
                />
                <span>Priority: {PRIORITY_META[priorityFilter].label}</span>
                <span className="text-slate-400">×</span>
              </button>
            )}
            {selectedAssigneeLabel && (
              <button
                type="button"
                onClick={() => setAssigneeFilter('ALL')}
                className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400"
              >
                <span>Assignee: {selectedAssigneeLabel}</span>
                <span className="text-slate-400">×</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            Clear active filters
          </button>
        </div>
      )}

      {/* Single-elevation Hairline KPI Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-[#232838]">
          <div className="p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Completion Rate</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {metrics.completionRate}%
              </p>
              <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#1B2030] overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${metrics.completionRate}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {metrics.completed} / {metrics.totalTasks} tasks done
              </p>
            </div>
          </div>

          <div className="p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Active Workload</span>
              <Layers className="w-3.5 h-3.5 text-indigo-500" />
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {metrics.active}
              </p>
              <p className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {metrics.dueSoon} due within 3d · {metrics.unassigned} unassigned
              </p>
            </div>
          </div>

          <div className="p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Overdue Tasks</span>
              <AlertTriangle
                className={cn(
                  'w-3.5 h-3.5',
                  metrics.overdue > 0 ? 'text-rose-500' : 'text-slate-400'
                )}
              />
            </div>
            <div>
              <p
                className={cn(
                  'font-mono text-2xl font-semibold tabular-nums',
                  metrics.overdue > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-white'
                )}
              >
                {metrics.overdue}
              </p>
              <p className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {metrics.overdue > 0
                  ? `${metrics.overdueRate}% of filtered tasks`
                  : 'All schedules on track'}
              </p>
            </div>
          </div>

          <div className="p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Estimated Effort</span>
              <Clock3 className="w-3.5 h-3.5 text-sky-500" />
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {metrics.totalEstHours}h
              </p>
              <p className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {metrics.completedEstHours}h done · {metrics.remainingEstHours}h left
              </p>
            </div>
          </div>

          <div className="p-4 col-span-2 lg:col-span-1 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Activity Momentum</span>
              <TrendingUp className="w-3.5 h-3.5 text-amber-500" />
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {metrics.activityCount}
              </p>
              <p className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {metrics.activeProjects}/{metrics.totalProjects} active projects
              </p>
            </div>
          </div>
        </div>
      </div>

      {!chartReady || workspaceDataLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <AnalyticsChartLoader />
          <AnalyticsChartLoader />
          <AnalyticsChartLoader />
          <AnalyticsChartLoader />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Row 1: Delivery Velocity (7 cols) + Workflow Stage Donut (5 cols) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Delivery Velocity Trend
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tasks created vs completed across the selected window
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-indigo-500" />
                    <span>Created</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span>Completed</span>
                  </span>
                </div>
              </div>

              <div className="h-64 min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                  <AreaChart data={velocitySeries} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="analyticsCreatedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366F1" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="analyticsCompletedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke={gridStrokeColor}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={areaCursor}
                      wrapperStyle={{ outline: 'none', zIndex: 30 }}
                      content={
                        <ChartTooltip
                          isDark={isDark}
                          labelFormatter={(_, payload) =>
                            typeof payload?.[0]?.payload?.rangeLabel === 'string'
                              ? payload[0].payload.rangeLabel
                              : ''
                          }
                        />
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="created"
                      name="Created"
                      stroke="#6366F1"
                      strokeWidth={2}
                      fill="url(#analyticsCreatedGrad)"
                      activeDot={{ r: 4, strokeWidth: 0, fill: '#6366F1' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="completed"
                      name="Completed"
                      stroke="#10B981"
                      strokeWidth={2}
                      fill="url(#analyticsCompletedGrad)"
                      activeDot={{ r: 4, strokeWidth: 0, fill: '#10B981' }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Workflow Stage Breakdown */}
            <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 flex flex-col justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Workflow Stage Breakdown
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Distribution across board columns
                </p>
              </div>

              {columnData.length === 0 ? (
                <div className="h-64 flex items-center justify-center">
                  <p className="text-xs text-slate-500">No tasks match the active filter.</p>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
                  <div className="relative h-52 min-w-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                      <PieChart>
                        <Pie
                          data={columnData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={78}
                          paddingAngle={2.5}
                          stroke={isDark ? '#11141C' : '#FFFFFF'}
                          strokeWidth={2}
                        >
                          {columnData.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          cursor={false}
                          wrapperStyle={{ outline: 'none', zIndex: 30 }}
                          content={<ChartTooltip isDark={isDark} valueSuffix=" tasks" />}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                        {metrics.totalTasks}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Total
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                    {columnData.map((stage) => (
                      <div key={stage.name} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: stage.color }}
                            />
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                              {stage.name}
                            </span>
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                            {stage.value} · {stage.sharePct}%
                          </span>
                        </div>
                        <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-[#1B2030] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${stage.sharePct}%`, backgroundColor: stage.color }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Priority Distribution (6 cols) + Team Productivity (6 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Priority Distribution (Interactive Cross-Filter) */}
            <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Task Distribution by Priority
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click a priority bar to cross-filter metrics & risk queue
                  </p>
                </div>
                {priorityFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setPriorityFilter('ALL')}
                    className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                  >
                    All priorities
                  </button>
                )}
              </div>

              <div className="h-56 min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                  <BarChart data={priorityData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid
                      stroke={gridStrokeColor}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={barCursor}
                      wrapperStyle={{ outline: 'none', zIndex: 30 }}
                      content={<ChartTooltip isDark={isDark} valueSuffix=" tasks" />}
                    />
                    <Bar
                      dataKey="count"
                      name="Tasks"
                      radius={[6, 6, 0, 0]}
                      activeBar={false}
                      className="cursor-pointer"
                      onClick={(data) => {
                        const clicked = data?.payload?.priority as Priority | undefined;
                        if (!clicked) return;
                        setPriorityFilter((prev) => (prev === clicked ? 'ALL' : clicked));
                      }}
                    >
                      {priorityData.map((entry) => {
                        const dimmed =
                          priorityFilter !== 'ALL' && priorityFilter !== entry.priority;
                        return (
                          <Cell
                            key={entry.priority}
                            fill={entry.color}
                            fillOpacity={dimmed ? 0.25 : 0.92}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-[#1E2433] grid grid-cols-5 gap-2">
                {priorityData.map((p) => {
                  const selected = priorityFilter === p.priority;
                  return (
                    <button
                      key={p.priority}
                      type="button"
                      onClick={() =>
                        setPriorityFilter((prev) => (prev === p.priority ? 'ALL' : p.priority))
                      }
                      className={cn(
                        'rounded-lg px-2 py-1.5 text-left transition-colors border',
                        selected
                          ? 'border-indigo-500/50 bg-indigo-500/10'
                          : 'border-transparent hover:bg-slate-50 dark:hover:bg-[#171B26]'
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: p.color }}
                        />
                        <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate">
                          {p.name}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                        {p.count}{' '}
                        <span className="text-[10px] font-normal text-slate-400">
                          ({p.sharePct}%)
                        </span>
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Team Productivity */}
            <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Team Productivity & Load
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Completed vs active tasks per team member
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span>Done</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-indigo-500" />
                    <span>Active</span>
                  </span>
                </div>
              </div>

              {productivityData.length === 0 ? (
                <div className="h-56 flex items-center justify-center">
                  <p className="text-xs text-slate-500">No workspace members to display.</p>
                </div>
              ) : (
                <>
                  <div className="h-56 min-w-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                      <BarChart
                        data={productivityData.slice(0, 8)}
                        margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                      >
                        <CartesianGrid
                          stroke={gridStrokeColor}
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 11, fill: axisTickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: axisTickColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={barCursor}
                          wrapperStyle={{ outline: 'none', zIndex: 30 }}
                          content={
                            <ChartTooltip
                              isDark={isDark}
                              showTotal
                              labelFormatter={(_, payload) =>
                                typeof payload?.[0]?.payload?.fullName === 'string'
                                  ? payload[0].payload.fullName
                                  : ''
                              }
                            />
                          }
                        />
                        <Bar
                          dataKey="completed"
                          name="Completed"
                          stackId="a"
                          fill="#10B981"
                          activeBar={false}
                          radius={[0, 0, 0, 0]}
                        />
                        <Bar
                          dataKey="active"
                          name="Active"
                          stackId="a"
                          fill="#6366F1"
                          activeBar={false}
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-[#1E2433] grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
                    {productivityData.map((member) => {
                      const activeSelected = assigneeFilter === member.uid;
                      return (
                        <button
                          key={member.uid}
                          type="button"
                          onClick={() =>
                            setAssigneeFilter((prev) => (prev === member.uid ? 'ALL' : member.uid))
                          }
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors border',
                            activeSelected
                              ? 'border-indigo-500/50 bg-indigo-500/10'
                              : 'border-transparent hover:bg-slate-50 dark:hover:bg-[#171B26]'
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Avatar name={member.fullName} src={member.avatarUrl} size="xs" />
                            <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                              {member.fullName}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                            {member.completed}/{member.total} · {member.estHours}h
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Row 3: Project Health Matrix (6 cols) + Focus / Risk Queue (6 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Project Health Matrix */}
            <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Project Health & Completion
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Select a project to scope charts or open its board
                  </p>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {projectRates.length} total
                </span>
              </div>

              {projectRates.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  No projects available yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1E2433]">
                  {projectRates.map((proj) => {
                    const isSelected = projectId === proj.id;
                    return (
                      <div
                        key={proj.id}
                        className={cn(
                          'py-3 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 transition-colors',
                          isSelected
                            ? 'bg-indigo-50/70 dark:bg-indigo-500/10'
                            : 'hover:bg-slate-50 dark:hover:bg-[#171B26]'
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setProjectId((prev) => (prev === proj.id ? 'ALL' : proj.id))
                          }
                          className="flex-1 min-w-0 text-left"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: proj.color }}
                              />
                              <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                                {proj.key}
                              </span>
                              <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                {proj.name}
                              </span>
                            </span>
                            <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white shrink-0">
                              {proj.rate}%
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#1B2030] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{ width: `${proj.rate}%`, backgroundColor: proj.color }}
                            />
                          </div>
                          <div className="mt-1.5 flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>
                              {proj.completed}/{proj.total} done
                            </span>
                            <span>·</span>
                            <span>{proj.estHours}h est</span>
                            {proj.overdue > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-rose-600 dark:text-rose-400 font-medium">
                                  {proj.overdue} overdue
                                </span>
                              </>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenProjectBoard(proj.id)}
                          title={`Open ${proj.name} board`}
                          aria-label={`Open ${proj.name} board`}
                          className="shrink-0 p-2 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-white dark:hover:bg-[#11141C] border border-transparent hover:border-slate-200 dark:hover:border-[#232838] transition-colors"
                        >
                          <ArrowUpRight className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Focus / Risk Queue */}
            <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Attention & Risk Queue
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Open tasks prioritized by overdue status, priority, and due date
                  </p>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  Top {focusTasks.length}
                </span>
              </div>

              {focusTasks.length === 0 ? (
                <div className="py-10 text-center space-y-1">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Queue is clear
                  </p>
                  <p className="text-xs text-slate-500">
                    No active or overdue tasks match the current filters.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1E2433] max-h-80 overflow-y-auto pr-1">
                  {focusTasks.map((item) => {
                    const pMeta = PRIORITY_META[item.task.priority];
                    return (
                      <button
                        key={item.task.id}
                        type="button"
                        onClick={() =>
                          handleOpenTaskOnBoard(
                            item.task.id,
                            item.task.projectId,
                            item.task.boardId
                          )
                        }
                        className="w-full py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#171B26] transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            name={item.assigneeDisplayName}
                            src={item.assigneeAvatarUrl}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: item.projectColor }}
                              />
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                {item.task.taskKey}
                              </span>
                              <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                {item.task.title}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              <span className={pMeta.textClass}>{pMeta.label}</span>
                              {' · '}
                              <span>{item.columnName}</span>
                              {' · '}
                              <span>{item.assigneeDisplayName}</span>
                              {typeof item.task.estimatedHours === 'number' &&
                              item.task.estimatedHours > 0
                                ? ` · ${item.task.estimatedHours}h`
                                : ''}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          {item.isOverdue ? (
                            <span className="font-mono text-[11px] font-medium tabular-nums text-rose-600 dark:text-rose-400">
                              -{item.daysOverdue}d overdue
                            </span>
                          ) : item.isDueSoon ? (
                            <span className="font-mono text-[11px] font-medium tabular-nums text-amber-600 dark:text-amber-400">
                              Due {item.task.dueDate}
                            </span>
                          ) : item.task.dueDate ? (
                            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {item.task.dueDate}
                            </span>
                          ) : (
                            <span className="font-mono text-[11px] text-slate-400">
                              No due date
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
