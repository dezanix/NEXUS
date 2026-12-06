import React, { useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { updateTaskWithVersionCheck } from '../../lib/nexusService';
import { cn, PRIORITY_META } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import type { Task } from '../../types/nexus';
import { TaskDrawer } from '../kanban/TaskDrawer';
import { WorkspaceErrorState } from '../motion/MotionSystem';

type ScheduleMode = 'MONTH' | 'WEEK' | 'DAY' | 'TIMELINE';

export function CalendarTimelineView() {
  const {
    activeWorkspaceId,
    tasks,
    projects,
    inspectedTaskId,
    setInspectedTaskId,
    myWorkspaceRole,
    canAccess,
    guardAccess,
    workspaceDataError,
    retryWorkspaceSync,
    broadcastWorkspaceEvent,
    pushToast,
  } = useNexus();

  const [mode, setMode] = useState<ScheduleMode>('MONTH');
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  const canEdit = canAccess('update', 'task');
  const inspectedTask = tasks.find((t) => t.id === inspectedTaskId) || null;

  const navigate = (dir: -1 | 1) => {
    if (mode === 'MONTH') setCursorDate((d) => (dir === 1 ? addMonths(d, 1) : subMonths(d, 1)));
    else if (mode === 'WEEK' || mode === 'TIMELINE') setCursorDate((d) => (dir === 1 ? addWeeks(d, 1) : subWeeks(d, 1)));
    else setCursorDate((d) => (dir === 1 ? addDays(d, 1) : subDays(d, 1)));
  };

  const handleDropOnDay = async (dayIso: string) => {
    if (!draggedTaskId || !activeWorkspaceId) return;
    const task = tasks.find((t) => t.id === draggedTaskId);
    setDraggedTaskId(null);
    if (!task) return;
    if (!guardAccess('update', 'task', { resourceWorkspaceId: task.workspaceId })) return;
    if (task.dueDate === dayIso) return;

    try {
      const res = await updateTaskWithVersionCheck({
        workspaceId: activeWorkspaceId,
        taskId: task.id,
        expectedVersion: task.version,
        updates: { dueDate: dayIso },
      });
      if (res.conflict) {
        pushToast({
          title: 'Sync conflict detected',
          description: `${task.taskKey} was updated by another teammate. Reloaded latest version.`,
          tone: 'warning',
        });
        return;
      }
      if (res.noChanges) return;
      broadcastWorkspaceEvent({
        type: 'task:rescheduled',
        taskId: task.id,
        summary: `rescheduled ${task.taskKey} to ${dayIso}`,
      });
      pushToast({ title: `Rescheduled ${task.taskKey}`, description: `Due ${dayIso}`, tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to reschedule task',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursorDate));
    const end = endOfWeek(endOfMonth(cursorDate));
    return eachDayOfInterval({ start, end });
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(cursorDate);
    const end = endOfWeek(cursorDate);
    return eachDayOfInterval({ start, end });
  }, [cursorDate]);

  const timelineDays = useMemo(() => {
    const start = subDays(cursorDate, 4);
    return Array.from({ length: 21 }, (_, i) => addDays(start, i));
  }, [cursorDate]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    tasks.forEach((t) => {
      if (t.dueDate) {
        const list = map.get(t.dueDate) || [];
        list.push(t);
        map.set(t.dueDate, list);
      }
    });
    return map;
  }, [tasks]);

  const scheduledTasks = useMemo(
    () => tasks.filter((t) => t.startDate || t.dueDate),
    [tasks]
  );

  const todayIso = format(new Date(), 'yyyy-MM-dd');

  if (workspaceDataError) {
    return <WorkspaceErrorState error={workspaceDataError} onRetry={retryWorkspaceSync} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Calendar &amp; Timeline
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Visualize deadlines and drag tasks across dates to reschedule delivery.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#11141C] border border-slate-200 dark:border-[#232838]">
            {(['MONTH', 'WEEK', 'DAY', 'TIMELINE'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
                  mode === m
                    ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                )}
              >
                {m === 'TIMELINE' ? 'Timeline' : m[0] + m.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-1">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#171B26]"
              aria-label="Previous period"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCursorDate(new Date())}
              className="px-2.5 py-1 text-xs font-medium"
            >
              {format(cursorDate, mode === 'DAY' ? 'MMM d, yyyy' : 'MMMM yyyy')}
            </button>
            <button
              type="button"
              onClick={() => navigate(1)}
              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#171B26]"
              aria-label="Next period"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* MONTH VIEW */}
      {mode === 'MONTH' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-hidden">
          <div className="grid grid-cols-7 border-b border-slate-200 dark:border-[#232838] text-xs font-medium text-slate-500">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="px-3 py-2.5 text-center border-r last:border-r-0 border-slate-200 dark:border-[#232838]">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {monthDays.map((day) => {
              const iso = format(day, 'yyyy-MM-dd');
              const dayTasks = tasksByDate.get(iso) || [];
              const inMonth = isSameMonth(day, cursorDate);
              const isToday = isSameDay(day, new Date());

              return (
                <div
                  key={iso}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropOnDay(iso)}
                  className={cn(
                    'min-h-[112px] p-2 border-b border-r border-slate-200 dark:border-[#232838] transition-colors',
                    !inMonth && 'bg-slate-50/60 dark:bg-[#090B10]/50 text-slate-400',
                    draggedTaskId && 'hover:bg-indigo-500/5'
                  )}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      className={cn(
                        'font-mono text-xs tabular-nums w-6 h-6 flex items-center justify-center rounded-full',
                        isToday ? 'bg-indigo-600 text-white font-semibold' : ''
                      )}
                    >
                      {format(day, 'd')}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {dayTasks.slice(0, 3).map((t) => (
                      <div
                        key={t.id}
                        draggable={canEdit}
                        onDragStart={() => setDraggedTaskId(t.id)}
                        onClick={() => setInspectedTaskId(t.id)}
                        className="px-2 py-1 rounded text-[11px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#171B26] hover:border-indigo-500 cursor-pointer truncate"
                      >
                        <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1">{t.taskKey}</span>
                        <span>{t.title}</span>
                      </div>
                    ))}
                    {dayTasks.length > 3 && (
                      <div className="text-[10px] text-slate-400 pl-1">+{dayTasks.length - 3} more</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* WEEK VIEW */}
      {mode === 'WEEK' && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((day) => {
            const iso = format(day, 'yyyy-MM-dd');
            const dayTasks = tasksByDate.get(iso) || [];
            const isToday = iso === todayIso;
            return (
              <div
                key={iso}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOnDay(iso)}
                className={cn(
                  'min-h-[300px] rounded-xl border bg-white dark:bg-[#11141C] p-3 space-y-2',
                  isToday ? 'border-indigo-500' : 'border-slate-200 dark:border-[#232838]'
                )}
              >
                <div className="pb-2 border-b border-slate-100 dark:border-[#1B202D] flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">{format(day, 'EEE')}</span>
                  <span className="font-mono text-xs font-semibold tabular-nums">{format(day, 'MMM d')}</span>
                </div>
                {dayTasks.map((t) => (
                  <div
                    key={t.id}
                    draggable={canEdit}
                    onDragStart={() => setDraggedTaskId(t.id)}
                    onClick={() => setInspectedTaskId(t.id)}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#171B26] cursor-pointer hover:border-indigo-500"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-indigo-500">{t.taskKey}</span>
                      <span className={PRIORITY_META[t.priority].textClass}>
                        {PRIORITY_META[t.priority].label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-900 dark:text-slate-100">{t.title}</p>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {/* DAY VIEW */}
      {mode === 'DAY' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 space-y-3">
          <h2 className="font-display text-base font-semibold">
            Schedule for {format(cursorDate, 'EEEE, MMMM d, yyyy')}
          </h2>
          {(tasksByDate.get(format(cursorDate, 'yyyy-MM-dd')) || []).length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No tasks scheduled due on this day.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#232838]">
              {(tasksByDate.get(format(cursorDate, 'yyyy-MM-dd')) || []).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setInspectedTaskId(t.id)}
                  className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-[#171B26] px-3 rounded-lg"
                >
                  <div>
                    <span className="font-mono text-xs text-indigo-500 mr-2">{t.taskKey}</span>
                    <span className="text-sm font-medium">{t.title}</span>
                  </div>
                  <span className={cn('text-xs', PRIORITY_META[t.priority].textClass)}>
                    {PRIORITY_META[t.priority].label}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* GANTT / TIMELINE VIEW */}
      {mode === 'TIMELINE' && (
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-x-auto">
          <div className="min-w-[980px]">
            {/* Timeline Day Header */}
            <div className="grid grid-cols-[260px_repeat(21,minmax(36px,1fr))] border-b border-slate-200 dark:border-[#232838] text-[11px] font-mono text-slate-500">
              <div className="px-4 py-2.5 font-display font-semibold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-[#232838]">
                Task / Initiative
              </div>
              {timelineDays.map((d) => {
                const iso = format(d, 'yyyy-MM-dd');
                const isToday = iso === todayIso;
                return (
                  <div
                    key={iso}
                    className={cn(
                      'py-2 text-center border-r last:border-r-0 border-slate-100 dark:border-[#1B202D] tabular-nums',
                      isToday && 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-semibold'
                    )}
                  >
                    <div>{format(d, 'd')}</div>
                    <div className="text-[9px]">{format(d, 'EEE')}</div>
                  </div>
                );
              })}
            </div>

            {scheduledTasks.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Add start or due dates to tasks to visualize them on the Gantt timeline.
              </div>
            ) : (
              scheduledTasks.map((t) => {
                const startIso = t.startDate || t.dueDate || todayIso;
                const endIso = t.dueDate || t.startDate || todayIso;
                const firstIso = format(timelineDays[0], 'yyyy-MM-dd');
                const lastIso = format(timelineDays[timelineDays.length - 1], 'yyyy-MM-dd');

                const proj = projects.find((p) => p.id === t.projectId);
                const startIdx = Math.max(
                  0,
                  timelineDays.findIndex((d) => format(d, 'yyyy-MM-dd') >= startIso)
                );
                const rawEndIdx = timelineDays.findIndex((d) => format(d, 'yyyy-MM-dd') >= endIso);
                const endIdx = rawEndIdx === -1 ? (endIso > lastIso ? 20 : 0) : rawEndIdx;
                const visible = endIso >= firstIso && startIso <= lastIso;
                const span = Math.max(1, endIdx - startIdx + 1);

                return (
                  <div
                    key={t.id}
                    className="grid grid-cols-[260px_repeat(21,minmax(36px,1fr))] items-center border-b last:border-b-0 border-slate-100 dark:border-[#1B202D] hover:bg-slate-50/70 dark:hover:bg-[#171B26]/60"
                  >
                    <button
                      type="button"
                      onClick={() => setInspectedTaskId(t.id)}
                      className="px-4 py-2.5 text-left border-r border-slate-200 dark:border-[#232838] truncate text-xs"
                    >
                      <span className="font-mono text-indigo-500 mr-1.5">{t.taskKey}</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">{t.title}</span>
                    </button>

                    <div className="col-span-21 relative h-9 flex items-center px-1">
                      {visible && (
                        <button
                          type="button"
                          onClick={() => setInspectedTaskId(t.id)}
                          style={{
                            marginLeft: `${(startIdx / 21) * 100}%`,
                            width: `${Math.min(100 - (startIdx / 21) * 100, (span / 21) * 100)}%`,
                            backgroundColor: proj?.color || '#6366F1',
                          }}
                          className="h-5 rounded-md px-2 text-[10px] font-medium text-white truncate text-left shadow-sm hover:opacity-90 transition-opacity"
                        >
                          {t.taskKey}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      <TaskDrawer task={inspectedTask} onClose={() => setInspectedTaskId(null)} />
    </div>
  );
}
