import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';
import { SlidersHorizontal, ArrowRight, Check, Plus } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { toggleDashboardWidget } from '../../lib/nexusService';
import { cn, PRIORITY_META } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import { TeamActivityFeed } from '../activity/TeamActivityFeed';
import { useActorProfiles } from '../../hooks/useActorProfiles';
import {
  AnimatedProgressRing,
  DashboardSkeleton,
  EmptyStateIllustration,
  MagneticButton,
  WorkspaceErrorState,
} from '../motion/MotionSystem';
import { Avatar, Modal } from '../ui/Primitives';
import { ChartTooltip, getAreaHoverCursor } from '../analytics/ChartTooltip';

export function DashboardView() {
  const {
    activeWorkspaceId,
    activeWorkspace,
    projects,
    columns,
    tasks,
    members,
    widgets,
    effectiveTheme,
    workspaceDataLoading,
    workspaceDataError,
    retryWorkspaceSync,
    setActiveView,
    setSelectedProjectId,
    setInspectedTaskId,
    pushToast,
  } = useNexus();

  const { resolveActor } = useActorProfiles();
  const isDark = effectiveTheme === 'dark';
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const doneColumnIds = useMemo(
    () => new Set(columns.filter((c) => c.isDoneState).map((c) => c.id)),
    [columns]
  );

  const todayIso = new Date().toISOString().slice(0, 10);

  const stats = useMemo(() => {
    const completed = tasks.filter((t) => doneColumnIds.has(t.columnId) || Boolean(t.completedAt)).length;
    const overdue = tasks.filter(
      (t) =>
        t.dueDate &&
        t.dueDate < todayIso &&
        !doneColumnIds.has(t.columnId) &&
        !t.completedAt
    ).length;
    const pending = tasks.length - completed;
    const completionRate = tasks.length > 0 ? Math.round((completed / tasks.length) * 100) : 0;

    return {
      totalProjects: projects.filter((p) => p.status !== 'ARCHIVED').length,
      completed,
      pending,
      overdue,
      completionRate,
    };
  }, [tasks, projects, doneColumnIds, todayIso]);

  const upcomingDeadlines = useMemo(() => {
    return tasks
      .filter((t) => t.dueDate && !doneColumnIds.has(t.columnId) && !t.completedAt)
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))
      .slice(0, 6);
  }, [tasks, doneColumnIds]);

  const velocitySeries = useMemo(() => {
    const byColumn = columns.slice(0, 6).map((col) => ({
      name: col.name,
      tasks: tasks.filter((t) => t.columnId === col.id).length,
    }));
    return byColumn.length > 0
      ? byColumn
      : [
          { name: 'Backlog', tasks: 0 },
          { name: 'In Progress', tasks: 0 },
          { name: 'Done', tasks: 0 },
        ];
  }, [columns, tasks]);

  const workloadSeries = useMemo(() => {
    return members.map((m) => {
      const assigned = tasks.filter((t) => t.assigneeId === m.uid);
      const done = assigned.filter((t) => doneColumnIds.has(t.columnId) || Boolean(t.completedAt)).length;
      const actor = resolveActor(m.uid, m.displayName);
      return {
        uid: m.uid,
        name: actor.displayName,
        avatarUrl: actor.avatarUrl,
        total: assigned.length,
        done,
      };
    });
  }, [members, tasks, doneColumnIds, resolveActor]);

  const visibleWidgets = useMemo(() => {
    if (widgets.length === 0) {
      return new Set(['TASK_SUMMARY', 'VELOCITY_CHART', 'UPCOMING_DEADLINES', 'TEAM_WORKLOAD', 'RECENT_ACTIVITY']);
    }
    return new Set(widgets.filter((w) => w.isVisible).map((w) => w.widgetType));
  }, [widgets]);

  if (workspaceDataError) {
    return <WorkspaceErrorState error={workspaceDataError} onRetry={retryWorkspaceSync} />;
  }

  if (workspaceDataLoading && tasks.length === 0) {
    return <DashboardSkeleton />;
  }

  const handleToggleWidget = async (widgetId: string, current: boolean) => {
    if (!activeWorkspaceId) return;
    try {
      await toggleDashboardWidget(activeWorkspaceId, widgetId, !current);
    } catch (err) {
      pushToast({
        title: 'Could not update widget',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {activeWorkspace?.name || 'Workspace Overview'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {activeWorkspace?.description || 'Real-time operational overview across projects, schedules, and team delivery.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171B26] transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Customize Widgets</span>
          </button>
          <MagneticButton
            onClick={() => setActiveView('board')}
            className="px-4 py-2 text-xs bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            <span>Open Board</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </MagneticButton>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Projects</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {stats.totalProjects}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">{projects.length} total</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Completed Tasks</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {stats.completed}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">{stats.completionRate}% rate</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">In Flight</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {stats.pending}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">{members.length} contributors</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Overdue Items</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span
              className={cn(
                'font-mono text-2xl font-semibold tabular-nums',
                stats.overdue > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'
              )}
            >
              {stats.overdue}
            </span>
            <span className="text-xs text-slate-400">Requires attention</span>
          </div>
        </div>
      </div>

      {/* Customizable Widgets Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {visibleWidgets.has('VELOCITY_CHART') && (
          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Workflow Distribution
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Task volume across active board columns
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('analytics')}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Full analytics
              </button>
            </div>
            <div className="h-60 min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <AreaChart data={velocitySeries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="nexusArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366F1" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={getAreaHoverCursor(isDark)}
                    wrapperStyle={{ outline: 'none', zIndex: 30 }}
                    content={<ChartTooltip isDark={isDark} valueSuffix=" tasks" />}
                  />
                  <Area
                    type="monotone"
                    dataKey="tasks"
                    name="Tasks"
                    stroke="#6366F1"
                    strokeWidth={2}
                    fill="url(#nexusArea)"
                    activeDot={{ r: 4, strokeWidth: 0, fill: '#6366F1' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {visibleWidgets.has('TASK_SUMMARY') && (
          <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 flex flex-col justify-between">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Project Progress
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Completion across active initiatives
              </p>
            </div>

            <div className="my-4 space-y-3">
              {projects.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No projects yet.</p>
              ) : (
                projects.slice(0, 4).map((p) => {
                  const pTasks = tasks.filter((t) => t.projectId === p.id);
                  const pDone = pTasks.filter((t) => doneColumnIds.has(t.columnId) || Boolean(t.completedAt)).length;
                  const pct = pTasks.length > 0 ? (pDone / pTasks.length) * 100 : 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedProjectId(p.id);
                        setActiveView('board');
                      }}
                      className="w-full flex items-center justify-between gap-3 py-2 px-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-[#171B26] text-left transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {p.key} · {pDone}/{pTasks.length} tasks
                        </p>
                      </div>
                      <AnimatedProgressRing percent={pct} size={38} strokeWidth={3} color={p.color} />
                    </button>
                  );
                })
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveView('projects')}
              className="inline-flex items-center justify-center gap-1.5 w-full py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#171B26]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Manage Projects</span>
            </button>
          </div>
        )}

        {visibleWidgets.has('UPCOMING_DEADLINES') && (
          <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Upcoming Deadlines
            </h2>
            <div className="mt-4 divide-y divide-slate-200 dark:divide-[#232838]">
              {upcomingDeadlines.length === 0 ? (
                <p className="py-6 text-xs text-slate-500 text-center">No scheduled upcoming deadlines.</p>
              ) : (
                upcomingDeadlines.map((t) => {
                  const overdue = t.dueDate && t.dueDate < todayIso;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedProjectId(t.projectId);
                        setActiveView('board');
                        setInspectedTaskId(t.id);
                      }}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:opacity-80 transition-opacity"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {t.title}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {t.taskKey} · {PRIORITY_META[t.priority].label}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'font-mono text-[11px] tabular-nums shrink-0',
                          overdue ? 'text-red-600 dark:text-red-400 font-medium' : 'text-slate-500'
                        )}
                      >
                        {t.dueDate}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {visibleWidgets.has('TEAM_WORKLOAD') && (
          <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Team Workload
            </h2>
            <div className="mt-4 space-y-3.5">
              {workloadSeries.length === 0 ? (
                <p className="py-6 text-xs text-slate-500 text-center">No workspace members.</p>
              ) : (
                workloadSeries.map((m) => (
                  <div key={m.uid} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar name={m.name} src={m.avatarUrl} size="xs" />
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {m.name}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">
                        {m.done}/{m.total}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-[#1E2433] overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 rounded-full transition-all"
                        style={{ width: `${m.total > 0 ? Math.round((m.done / m.total) * 100) : 0}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {visibleWidgets.has('RECENT_ACTIVITY') && (
          <TeamActivityFeed variant="compact" maxItems={8} />
        )}
      </div>

      {projects.length === 0 && !workspaceDataLoading && (
        <EmptyStateIllustration
          title="No projects in this workspace yet"
          description="Create your first project to unlock Kanban boards, Gantt timelines, and operational analytics."
          action={
            <button
              type="button"
              onClick={() => setActiveView('projects')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              Create First Project
            </button>
          }
        />
      )}

      {/* Customize Widgets Modal */}
      <Modal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        title="Customize Dashboard Widgets"
        description="Choose which analytical modules appear on your workspace overview."
      >
        <div className="space-y-2">
          {widgets.length === 0 ? (
            <p className="text-xs text-slate-500">Default layout widgets are currently active.</p>
          ) : (
            widgets.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => handleToggleWidget(w.id, w.isVisible)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-[#232838] hover:bg-slate-50 dark:hover:bg-[#171B26] text-left transition-colors"
              >
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {w.title}
                </span>
                <div
                  className={cn(
                    'w-4 h-4 rounded flex items-center justify-center border',
                    w.isVisible
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'border-slate-300 dark:border-slate-600'
                  )}
                >
                  {w.isVisible && <Check className="w-3 h-3" />}
                </div>
              </button>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
