import React, { useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { motion } from 'motion/react';
import {
  Calendar,
  Check,
  Columns3,
  Lock,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import {
  createBoard,
  createColumn,
  createTask,
  deleteBoard,
  deleteColumn,
  deleteTask,
  logActivity,
  updateTaskWithVersionCheck,
} from '../../lib/nexusService';
import { ROLE_META } from '../../lib/rbac';
import { cn, PRIORITY_META } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import type { Column, Priority, Task } from '../../types/nexus';
import { BoardCascadeLoader, EmptyStateIllustration, MagneticButton, WorkspaceErrorState } from '../motion/MotionSystem';
import { Avatar, Modal } from '../ui/Primitives';
import { useActorProfiles } from '../../hooks/useActorProfiles';
import { TaskDrawer } from './TaskDrawer';

function SortableTaskCard({
  task,
  selected,
  onToggleSelect,
  onOpen,
  onContextMenu,
  canEdit,
}: {
  task: Task;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onContextMenu: (e: React.MouseEvent, task: Task) => void;
  canEdit: boolean;
}) {
  const { labels, members } = useNexus();
  const { resolveActor } = useActorProfiles();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: !canEdit,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const taskLabels = labels.filter((l) => task.labelIds?.includes(l.id));
  const assignee = members.find((m) => m.uid === task.assigneeId);
  const resolvedAssignee = task.assigneeId
    ? resolveActor(task.assigneeId, assignee?.displayName || task.assigneeName)
    : null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(task.id)}
      onContextMenu={(e) => onContextMenu(e, task)}
      className={cn(
        'group rounded-lg border bg-white dark:bg-[#171B26] p-3.5 cursor-pointer select-none transition-all',
        isDragging
          ? 'opacity-40 border-indigo-500'
          : selected
          ? 'border-indigo-500 ring-1 ring-indigo-500/40'
          : 'border-slate-200 dark:border-[#232838] hover:border-slate-300 dark:hover:border-slate-600'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          {canEdit && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleSelect(task.id);
              }}
              aria-label={`Select ${task.taskKey}`}
              className={cn(
                'w-3.5 h-3.5 rounded border flex items-center justify-center transition-opacity',
                selected
                  ? 'bg-indigo-600 border-indigo-600 text-white opacity-100'
                  : 'border-slate-300 dark:border-slate-600 opacity-0 group-hover:opacity-100'
              )}
            >
              {selected && <Check className="w-2.5 h-2.5" />}
            </button>
          )}
          <span>{task.taskKey}</span>
          <span aria-hidden="true">·</span>
          <span className={PRIORITY_META[task.priority].textClass}>
            {PRIORITY_META[task.priority].label}
          </span>
        </div>

        {resolvedAssignee && (
          <Avatar name={resolvedAssignee.displayName} src={resolvedAssignee.avatarUrl} size="xs" />
        )}
      </div>

      <h4 className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
        {task.title}
      </h4>

      {(taskLabels.length > 0 || task.dueDate) && (
        <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2 truncate">
            {taskLabels.slice(0, 2).map((l, idx) => (
              <span key={l.id} className="inline-flex items-center gap-1 truncate">
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: l.color }} />
                <span>{l.name}</span>
              </span>
            ))}
          </div>

          {task.dueDate && (
            <span className="inline-flex items-center gap-1 font-mono tabular-nums shrink-0">
              <Calendar className="w-3 h-3" />
              <span>{task.dueDate.slice(5)}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function KanbanColumnContainer({
  column,
  tasks,
  selectedIds,
  onToggleSelect,
  onOpenTask,
  onContextMenu,
  onQuickAdd,
  onDeleteColumn,
  canDrag,
  canCreateTask,
  canDeleteColumn,
}: {
  column: Column;
  tasks: Task[];
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onOpenTask: (id: string) => void;
  onContextMenu: (e: React.MouseEvent, task: Task) => void;
  onQuickAdd: (columnId: string) => void;
  onDeleteColumn: (col: Column) => void;
  canDrag: boolean;
  canCreateTask: boolean;
  canDeleteColumn: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${column.id}` });
  const overWip = Boolean(column.wipLimit && tasks.length > column.wipLimit);

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex flex-col rounded-xl border bg-slate-100/75 dark:bg-[#11141C] transition-colors min-h-[420px] w-full md:w-[310px] shrink-0',
        isOver
          ? 'border-indigo-500 bg-indigo-500/5'
          : 'border-slate-200 dark:border-[#232838]'
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-3 border-b border-slate-200/80 dark:border-[#232838]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: column.color }} />
          <h3 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {column.name}
          </h3>
          <span
            className={cn(
              'font-mono text-[11px] tabular-nums',
              overWip ? 'text-red-500 font-semibold' : 'text-slate-400'
            )}
          >
            {tasks.length}
            {column.wipLimit ? `/${column.wipLimit}` : ''}
          </span>
        </div>

        {(canCreateTask || canDeleteColumn) && (
          <div className="flex items-center gap-1 shrink-0">
            {canCreateTask && (
              <button
                type="button"
                onClick={() => onQuickAdd(column.id)}
                aria-label={`Add task to ${column.name}`}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
            {canDeleteColumn && (
              <button
                type="button"
                onClick={() => onDeleteColumn(column)}
                aria-label={`Delete ${column.name} column`}
                className="p-1 rounded text-slate-400 hover:text-red-500"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 p-2.5 space-y-2.5 overflow-y-auto">
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((task) => (
            <SortableTaskCard
              key={task.id}
              task={task}
              selected={selectedIds.has(task.id)}
              onToggleSelect={onToggleSelect}
              onOpen={onOpenTask}
              onContextMenu={onContextMenu}
              canEdit={canDrag}
            />
          ))}
        </SortableContext>
      </div>
    </div>
  );
}

export function KanbanView() {
  const {
    actorUid,
    actorDisplayName,
    activeWorkspaceId,
    activeWorkspace,
    projects,
    boards,
    columns,
    tasks,
    members,
    labels,
    selectedProjectId,
    setSelectedProjectId,
    selectedBoardId,
    setSelectedBoardId,
    inspectedTaskId,
    setInspectedTaskId,
    myWorkspaceRole,
    canAccess,
    guardAccess,
    workspaceDataLoading,
    workspaceDataError,
    retryWorkspaceSync,
    cursors,
    emitCursorMove,
    broadcastWorkspaceEvent,
    requestConfirm,
    pushToast,
    setActiveView,
  } = useNexus();

  const canCreateTask = canAccess('create', 'task');
  const { resolveActor } = useActorProfiles();
  const canUpdateTask = canAccess('update', 'task');
  const canDeleteTask = canAccess('delete', 'task');
  const canCreateBoard = canAccess('create', 'board');
  const canDeleteBoard = canAccess('delete', 'board');
  const canManageColumns = canAccess('manage', 'column');
  const canDeleteColumn = canAccess('delete', 'column');
  const boardRef = useRef<HTMLDivElement | null>(null);

  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | Priority>('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState('ALL');
  const [labelFilter, setLabelFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<'POSITION' | 'PRIORITY' | 'DUE_DATE'>('POSITION');

  const [activeDragTaskId, setActiveDragTaskId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [mobileColumnId, setMobileColumnId] = useState<string | null>(null);

  // Modals
  const [newTaskModalColId, setNewTaskModalColId] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<Priority>('MEDIUM');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  const [newColOpen, setNewColOpen] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColColor, setNewColColor] = useState('#6366F1');
  const [newColWip, setNewColWip] = useState('');
  const [newColIsDone, setNewColIsDone] = useState(false);

  const [newBoardOpen, setNewBoardOpen] = useState(false);
  const [newBoardName, setNewBoardName] = useState('');

  // Context menu
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; task: Task } | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const activeProject = projects.find((p) => p.id === selectedProjectId);
  const projectBoards = boards.filter((b) => b.projectId === selectedProjectId);
  const activeBoard = projectBoards.find((b) => b.id === selectedBoardId) || null;
  const boardColumns = useMemo(
    () => columns.filter((c) => c.boardId === selectedBoardId).sort((a, b) => a.position - b.position),
    [columns, selectedBoardId]
  );

  const boardTasks = useMemo(() => {
    const filtered = tasks.filter((t) => {
      if (t.boardId !== selectedBoardId) return false;
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'ALL' && t.assigneeId !== assigneeFilter) return false;
      if (labelFilter !== 'ALL' && !t.labelIds?.includes(labelFilter)) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return t.title.toLowerCase().includes(q) || t.taskKey.toLowerCase().includes(q);
      }
      return true;
    });

    return filtered.sort((a, b) => {
      if (sortBy === 'PRIORITY') return PRIORITY_META[b.priority].rank - PRIORITY_META[a.priority].rank;
      if (sortBy === 'DUE_DATE') return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
      return a.position - b.position;
    });
  }, [tasks, selectedBoardId, priorityFilter, assigneeFilter, labelFilter, search, sortBy]);

  const inspectedTask = tasks.find((t) => t.id === inspectedTaskId) || null;
  const activeDragTask = tasks.find((t) => t.id === activeDragTaskId) || null;
  const memberUids = activeWorkspace?.memberUids || (actorUid ? [actorUid] : []);

  const handleBoardMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!selectedBoardId || !boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    emitCursorMove(selectedBoardId, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragTaskId(String(event.active.id));
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveDragTaskId(null);
    if (!activeWorkspaceId || !actorUid) return;
    const { active, over } = event;
    if (!over) return;

    const draggedTask = tasks.find((t) => t.id === String(active.id));
    if (!draggedTask) return;
    if (!guardAccess('update', 'task', { resourceWorkspaceId: draggedTask.workspaceId })) return;

    const overId = String(over.id);
    let targetColumnId = draggedTask.columnId;
    let targetPosition = draggedTask.position;

    if (overId.startsWith('col:')) {
      targetColumnId = overId.replace('col:', '');
      const colTasks = boardTasks.filter((t) => t.columnId === targetColumnId);
      targetPosition = (colTasks[colTasks.length - 1]?.position ?? 0) + 1000;
    } else {
      const overTask = tasks.find((t) => t.id === overId);
      if (!overTask) return;
      targetColumnId = overTask.columnId;
      targetPosition = overTask.position - 1;
    }

    if (targetColumnId === draggedTask.columnId && targetPosition === draggedTask.position) return;

    const targetCol = boardColumns.find((c) => c.id === targetColumnId);
    try {
      const res = await updateTaskWithVersionCheck({
        workspaceId: activeWorkspaceId,
        taskId: draggedTask.id,
        expectedVersion: draggedTask.version,
        updates: {
          columnId: targetColumnId,
          position: targetPosition,
          completedAt: targetCol?.isDoneState ? new Date().toISOString() : draggedTask.completedAt,
        },
      });
      if (res.conflict) {
        pushToast({
          title: 'Board sync conflict',
          description: `${draggedTask.taskKey} was modified elsewhere. Reverted to latest state.`,
          tone: 'warning',
        });
        return;
      }
      if (res.noChanges) {
        return;
      }

      await logActivity({
        workspaceId: activeWorkspaceId,
        projectId: draggedTask.projectId,
        taskId: draggedTask.id,
        actorId: actorUid,
        actorName: actorDisplayName,
        action: 'TASK_MOVED',
        entityType: 'task',
        entityId: draggedTask.id,
        summary: `Moved ${draggedTask.taskKey} to ${targetCol?.name || 'column'}`,
        memberUids,
      });

      broadcastWorkspaceEvent({
        type: 'task:moved',
        boardId: draggedTask.boardId,
        taskId: draggedTask.id,
        summary: `moved ${draggedTask.taskKey} to ${targetCol?.name || 'another column'}`,
      });
    } catch (err) {
      pushToast({
        title: 'Unable to move task',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !activeProject || !selectedBoardId || !newTaskModalColId || !actorUid || !newTaskTitle.trim()) return;
    if (!guardAccess('create', 'task', { resourceWorkspaceId: activeProject.workspaceId })) return;
    setCreatingTask(true);
    try {
      const projectTasks = tasks.filter((t) => t.projectId === activeProject.id);
      const maxSeq = projectTasks.reduce((acc, t) => Math.max(acc, t.sequenceNumber || 0), 0);
      const assigneeMember = members.find((m) => m.uid === newTaskAssignee);
      const resolvedAssigneeName = assigneeMember
        ? resolveActor(assigneeMember.uid, assigneeMember.displayName).displayName
        : undefined;

      const id = await createTask({
        workspaceId: activeWorkspaceId,
        projectId: activeProject.id,
        projectKey: activeProject.key,
        boardId: selectedBoardId,
        columnId: newTaskModalColId,
        sequenceNumber: maxSeq + 1,
        title: newTaskTitle.trim(),
        priority: newTaskPriority,
        position: (boardTasks.filter((t) => t.columnId === newTaskModalColId).length + 1) * 1000,
        dueDate: newTaskDueDate || undefined,
        assigneeId: assigneeMember?.uid,
        assigneeName: resolvedAssigneeName,
        creatorId: actorUid,
        creatorName: actorDisplayName,
        memberUids,
      });

      broadcastWorkspaceEvent({
        type: 'task:created',
        boardId: selectedBoardId,
        taskId: id,
        summary: `created task "${newTaskTitle.trim()}"`,
      });

      setNewTaskTitle('');
      setNewTaskDueDate('');
      setNewTaskModalColId(null);
      pushToast({ title: 'Task created', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Task creation failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setCreatingTask(false);
    }
  };

  const handleCreateColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !activeProject || !selectedBoardId || !newColName.trim()) return;
    if (!guardAccess('manage', 'column', { resourceWorkspaceId: activeProject.workspaceId })) return;
    try {
      await createColumn({
        workspaceId: activeWorkspaceId,
        projectId: activeProject.id,
        boardId: selectedBoardId,
        name: newColName.trim(),
        color: newColColor,
        position: boardColumns.length,
        wipLimit: newColWip ? Number(newColWip) : undefined,
        isDoneState: newColIsDone,
        memberUids,
      });
      setNewColName('');
      setNewColWip('');
      setNewColIsDone(false);
      setNewColOpen(false);
      pushToast({ title: 'Column added', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to add column',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleDeleteColumn = (col: Column) => {
    if (!activeWorkspaceId) return;
    if (!guardAccess('delete', 'column', { resourceWorkspaceId: col.workspaceId })) return;
    requestConfirm({
      title: `Remove "${col.name}" column?`,
      description: 'Ensure tasks in this column are moved first. Removing the column cannot be undone.',
      confirmLabel: 'Delete Column',
      busyLabel: 'Removing...',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteColumn(activeWorkspaceId, col.id);
          pushToast({ title: 'Column removed', tone: 'info' });
        } catch (err) {
          const msg = extractActionErrorMessage(err);
          pushToast({ title: 'Failed to remove column', description: msg, tone: 'error' });
          throw new Error(msg);
        }
      },
    });
  };

  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !activeProject || !newBoardName.trim()) return;
    if (!guardAccess('create', 'board', { resourceWorkspaceId: activeProject.workspaceId })) return;
    try {
      const id = await createBoard({
        workspaceId: activeWorkspaceId,
        projectId: activeProject.id,
        name: newBoardName.trim(),
        position: projectBoards.length,
        memberUids,
      });
      setSelectedBoardId(id);
      setNewBoardName('');
      setNewBoardOpen(false);
      pushToast({ title: 'Board created', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to create board',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleDeleteBoard = () => {
    if (!activeWorkspaceId || !activeBoard) return;
    if (!guardAccess('delete', 'board', { resourceWorkspaceId: activeBoard.workspaceId })) return;
    requestConfirm({
      title: `Delete "${activeBoard.name}" board?`,
      description: 'This permanently deletes the board along with all of its columns and tasks.',
      confirmLabel: 'Delete Board',
      busyLabel: 'Deleting...',
      destructive: true,
      onConfirm: async () => {
        try {
          const nextBoard = projectBoards.find((b) => b.id !== activeBoard.id) || null;
          await deleteBoard(activeWorkspaceId, activeBoard.id);
          setSelectedBoardId(nextBoard ? nextBoard.id : null);
          pushToast({ title: 'Board deleted', tone: 'warning' });
        } catch (err) {
          const msg = extractActionErrorMessage(err);
          pushToast({ title: 'Board deletion failed', description: msg, tone: 'error' });
          throw new Error(msg);
        }
      },
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkMove = async (targetColumnId: string) => {
    if (!activeWorkspaceId || !guardAccess('update', 'task')) return;
    const tasksToMove = Array.from(selectedIds)
      .map((id) => tasks.find((t) => t.id === id))
      .filter((t): t is Task => Boolean(t && t.columnId !== targetColumnId));
    if (tasksToMove.length === 0) {
      pushToast({ title: 'No changes detected', description: 'Selected tasks are already in that column.', tone: 'info' });
      return;
    }
    try {
      await Promise.all(
        tasksToMove.map((t) =>
          updateTaskWithVersionCheck({
            workspaceId: activeWorkspaceId,
            taskId: t.id,
            updates: { columnId: targetColumnId },
          })
        )
      );
      setSelectedIds(new Set());
      pushToast({ title: 'Tasks moved', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Bulk move failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleBulkPriority = async (priority: Priority) => {
    if (!activeWorkspaceId || !guardAccess('update', 'task')) return;
    const tasksToUpdate = Array.from(selectedIds)
      .map((id) => tasks.find((t) => t.id === id))
      .filter((t): t is Task => Boolean(t && t.priority !== priority));
    if (tasksToUpdate.length === 0) {
      pushToast({ title: 'No changes detected', description: 'Selected tasks already have that priority.', tone: 'info' });
      return;
    }
    try {
      await Promise.all(
        tasksToUpdate.map((t) =>
          updateTaskWithVersionCheck({
            workspaceId: activeWorkspaceId,
            taskId: t.id,
            updates: { priority },
          })
        )
      );
      setSelectedIds(new Set());
      pushToast({ title: 'Priorities updated', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Bulk priority update failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleBulkDelete = () => {
    if (!activeWorkspaceId || !guardAccess('delete', 'task')) return;
    const count = selectedIds.size;
    requestConfirm({
      title: `Delete ${count} selected tasks?`,
      description: 'Selected tasks will be permanently removed from this board.',
      confirmLabel: 'Delete All',
      busyLabel: 'Deleting...',
      destructive: true,
      onConfirm: async () => {
        try {
          await Promise.all(Array.from(selectedIds).map((id) => deleteTask(activeWorkspaceId, id)));
          setSelectedIds(new Set());
          pushToast({ title: `Deleted ${count} tasks`, tone: 'info' });
        } catch (err) {
          const msg = extractActionErrorMessage(err);
          pushToast({ title: 'Bulk delete failed', description: msg, tone: 'error' });
          throw new Error(msg);
        }
      },
    });
  };

  if (workspaceDataError) {
    return <WorkspaceErrorState error={workspaceDataError} onRetry={retryWorkspaceSync} />;
  }

  if (workspaceDataLoading && projects.length === 0) {
    return <BoardCascadeLoader />;
  }

  if (projects.length === 0) {
    return (
      <EmptyStateIllustration
        title="No project selected"
        description="Create a project first to organize tasks on a Kanban board."
        action={
          <button
            type="button"
            onClick={() => setActiveView('projects')}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            Go to Projects
          </button>
        }
      />
    );
  }

  const boardCursors = Object.values(cursors).filter((c) => c.boardId === selectedBoardId);
  const activeMobileCol = mobileColumnId || boardColumns[0]?.id || null;

  return (
    <div className="space-y-4" onClick={() => ctxMenu && setCtxMenu(null)}>
      {/* Top Board Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedProjectId || ''}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.key} — {p.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#11141C] border border-slate-200 dark:border-[#232838]">
            {projectBoards.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBoardId(b.id)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
                  b.id === selectedBoardId
                    ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                )}
              >
                {b.name}
              </button>
            ))}
            {canCreateBoard && (
              <button
                type="button"
                onClick={() => setNewBoardOpen(true)}
                title="Create new board"
                className="px-2 py-1 text-xs text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 rounded-md"
              >
                + Board
              </button>
            )}
          </div>

          {canDeleteBoard && activeBoard && projectBoards.length > 1 && (
            <button
              type="button"
              onClick={handleDeleteBoard}
              title={`Delete ${activeBoard.name} board`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-500 hover:text-red-500 hover:border-red-500/30 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Delete Board</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageColumns && (
            <button
              type="button"
              onClick={() => setNewColOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] hover:bg-slate-50 dark:hover:bg-[#171B26] whitespace-nowrap shrink-0"
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>Add Column</span>
            </button>
          )}
          {canCreateTask && boardColumns[0] && (
            <MagneticButton
              onClick={() => setNewTaskModalColId(boardColumns[0].id)}
              className="px-3.5 py-2 text-xs bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Task</span>
            </MagneticButton>
          )}
          {!canCreateTask && !canManageColumns && (
            <button
              type="button"
              onClick={() => guardAccess('create', 'task')}
              title={`${ROLE_META[myWorkspaceRole].label} role has read-only board access; only Managers, Admins, and Owners can add or edit tasks`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-400 dark:text-slate-500 cursor-not-allowed"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{`Read-only (${ROLE_META[myWorkspaceRole].label})`}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter & Sort Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-2.5">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks by key or title..."
            className="w-full rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-[#232838] pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | Priority)}
          className="rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-[#232838] px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">All Priorities</option>
          <option value="URGENT">Urgent</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>

        <select
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          className="rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-[#232838] px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">All Assignees</option>
          {members.map((m) => (
            <option key={m.uid} value={m.uid}>
              {resolveActor(m.uid, m.displayName).displayName}
            </option>
          ))}
        </select>

        <select
          value={labelFilter}
          onChange={(e) => setLabelFilter(e.target.value)}
          className="rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-[#232838] px-2.5 py-1.5 text-xs"
        >
          <option value="ALL">All Labels</option>
          {labels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'POSITION' | 'PRIORITY' | 'DUE_DATE')}
          className="rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-[#232838] px-2.5 py-1.5 text-xs"
        >
          <option value="POSITION">Sort: Manual Order</option>
          <option value="PRIORITY">Sort: Priority</option>
          <option value="DUE_DATE">Sort: Due Date</option>
        </select>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-2.5 text-xs">
          <span className="font-medium text-indigo-700 dark:text-indigo-300 tabular-nums">
            {selectedIds.size} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              defaultValue=""
              onChange={(e) => e.target.value && handleBulkMove(e.target.value)}
              className="rounded-lg border border-indigo-500/30 bg-white dark:bg-[#11141C] px-2.5 py-1 text-xs"
            >
              <option value="">Move to column...</option>
              {boardColumns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              defaultValue=""
              onChange={(e) => e.target.value && handleBulkPriority(e.target.value as Priority)}
              className="rounded-lg border border-indigo-500/30 bg-white dark:bg-[#11141C] px-2.5 py-1 text-xs"
            >
              <option value="">Set priority...</option>
              <option value="URGENT">Urgent</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
            {canDeleteTask && (
              <button
                type="button"
                onClick={handleBulkDelete}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 text-white"
              >
                <Trash2 className="w-3 h-3" />
                <span>Delete</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2 py-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Mobile Column Switcher */}
      <div className="flex md:hidden items-center gap-1.5 overflow-x-auto pb-1">
        {boardColumns.map((col) => (
          <button
            key={col.id}
            type="button"
            onClick={() => setMobileColumnId(col.id)}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border',
              activeMobileCol === col.id
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-white dark:bg-[#11141C] border-slate-200 dark:border-[#232838] text-slate-600 dark:text-slate-300'
            )}
          >
            {col.name} ({boardTasks.filter((t) => t.columnId === col.id).length})
          </button>
        ))}
      </div>

      {/* Kanban Board Canvas with Live Peer Cursors */}
      <div
        ref={boardRef}
        onMouseMove={handleBoardMouseMove}
        className="relative overflow-x-auto pb-4"
      >
        {/* Live Peer Cursors */}
        {boardCursors.map((cur) => (
          <motion.div
            key={cur.uid}
            animate={{ left: `${cur.x * 100}%`, top: `${cur.y * 100}%` }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="pointer-events-none absolute z-30 hidden md:flex items-start gap-1"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill={cur.color}>
              <path d="M2 1L14 7L8.5 9L6.5 14.5L2 1Z" />
            </svg>
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-medium text-white shadow whitespace-nowrap"
              style={{ backgroundColor: cur.color }}
            >
              {cur.displayName}
            </span>
          </motion.div>
        ))}

        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <div className="flex flex-col md:flex-row gap-4 items-stretch min-h-[450px]">
            {boardColumns.map((col) => {
              const colTasks = boardTasks.filter((t) => t.columnId === col.id);
              const showOnMobile = activeMobileCol === col.id;
              return (
                <div key={col.id} className={cn(showOnMobile ? 'block' : 'hidden md:block')}>
                  <KanbanColumnContainer
                    column={col}
                    tasks={colTasks}
                    selectedIds={selectedIds}
                    onToggleSelect={toggleSelect}
                    onOpenTask={(id) => setInspectedTaskId(id)}
                    onContextMenu={(e, t) => {
                      e.preventDefault();
                      setCtxMenu({ x: e.clientX, y: e.clientY, task: t });
                    }}
                    onQuickAdd={(cId) => setNewTaskModalColId(cId)}
                    onDeleteColumn={handleDeleteColumn}
                    canDrag={canUpdateTask}
                    canCreateTask={canCreateTask}
                    canDeleteColumn={canDeleteColumn}
                  />
                </div>
              );
            })}
          </div>

          <DragOverlay>
            {activeDragTask ? (
              <div className="w-[295px] rounded-lg border border-indigo-500 bg-white dark:bg-[#171B26] p-3.5 shadow-2xl">
                <span className="font-mono text-[11px] text-indigo-500">
                  {activeDragTask.taskKey}
                </span>
                <p className="mt-1 text-sm font-medium text-slate-900 dark:text-white">
                  {activeDragTask.title}
                </p>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>

      {/* Right-Click Context Menu */}
      {ctxMenu && (
        <div
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-48 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#171B26] shadow-xl py-1 text-xs"
        >
          <button
            type="button"
            onClick={() => {
              setInspectedTaskId(ctxMenu.task.id);
              setCtxMenu(null);
            }}
            className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#1F2433]"
          >
            Open task details
          </button>
          {canUpdateTask && (
            <button
              type="button"
              onClick={async () => {
                if (!activeWorkspaceId) return;
                const target = ctxMenu.task;
                setCtxMenu(null);
                if (!guardAccess('update', 'task', { resourceWorkspaceId: target.workspaceId })) return;
                if (target.priority === 'URGENT') {
                  pushToast({
                    title: 'No changes detected',
                    description: `${target.taskKey} is already marked Urgent.`,
                    tone: 'info',
                  });
                  return;
                }
                try {
                  const res = await updateTaskWithVersionCheck({
                    workspaceId: activeWorkspaceId,
                    taskId: target.id,
                    updates: { priority: 'URGENT' },
                  });
                  if (res.noChanges) {
                    pushToast({ title: 'No changes detected', tone: 'info' });
                  }
                } catch (err) {
                  pushToast({
                    title: 'Failed to update priority',
                    description: extractActionErrorMessage(err),
                    tone: 'error',
                  });
                }
              }}
              className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#1F2433]"
            >
              Mark Urgent priority
            </button>
          )}
          {canDeleteTask && (
            <button
              type="button"
              onClick={() => {
                const t = ctxMenu.task;
                setCtxMenu(null);
                if (!activeWorkspaceId) return;
                requestConfirm({
                  title: `Delete ${t.taskKey}?`,
                  description: 'This task will be permanently deleted.',
                  confirmLabel: 'Delete',
                  busyLabel: 'Deleting...',
                  destructive: true,
                  onConfirm: async () => {
                    try {
                      await deleteTask(activeWorkspaceId, t.id);
                    } catch (err) {
                      const msg = extractActionErrorMessage(err);
                      pushToast({ title: 'Delete failed', description: msg, tone: 'error' });
                      throw new Error(msg);
                    }
                  },
                });
              }}
              className="w-full px-3 py-2 text-left text-red-500 hover:bg-red-500/10"
            >
              Delete task
            </button>
          )}
        </div>
      )}

      {/* Task Inspector Drawer */}
      <TaskDrawer task={inspectedTask} onClose={() => setInspectedTaskId(null)} />

      {/* Create Task Modal */}
      <Modal
        open={Boolean(newTaskModalColId)}
        onClose={() => setNewTaskModalColId(null)}
        title="Create Task"
        description={`Add a new task to ${activeProject?.key || 'Project'}.`}
      >
        <form onSubmit={handleCreateTask} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Title
            </label>
            <input
              type="text"
              required
              autoFocus
              maxLength={200}
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="e.g. Implement OAuth session audit"
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Priority
              </label>
              <select
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as Priority)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
              >
                <option value="URGENT">Urgent</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
                <option value="NONE">None</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Due Date
              </label>
              <input
                type="date"
                value={newTaskDueDate}
                onChange={(e) => setNewTaskDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Assignee
            </label>
            <select
              value={newTaskAssignee}
              onChange={(e) => setNewTaskAssignee(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.uid} value={m.uid}>
                  {resolveActor(m.uid, m.displayName).displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewTaskModalColId(null)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingTask || !newTaskTitle.trim()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
            >
              {creatingTask ? 'Creating...' : 'Create Task'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Column Modal */}
      <Modal open={newColOpen} onClose={() => setNewColOpen(false)} title="Add Board Column">
        <form onSubmit={handleCreateColumn} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5">Column Name</label>
            <input
              type="text"
              required
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              placeholder="e.g. QA Verification"
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">WIP Limit (optional)</label>
              <input
                type="number"
                min={1}
                value={newColWip}
                onChange={(e) => setNewColWip(e.target.value)}
                placeholder="No limit"
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Indicator Color</label>
              <input
                type="color"
                value={newColColor}
                onChange={(e) => setNewColColor(e.target.value)}
                className="w-full h-9 rounded cursor-pointer bg-transparent"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={newColIsDone}
              onChange={(e) => setNewColIsDone(e.target.checked)}
            />
            <span>Mark tasks moved here as completed</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewColOpen(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#232838]"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white">
              Add Column
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Board Modal */}
      <Modal open={newBoardOpen} onClose={() => setNewBoardOpen(false)} title="Create Project Board">
        <form onSubmit={handleCreateBoard} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5">Board Name</label>
            <input
              type="text"
              required
              value={newBoardName}
              onChange={(e) => setNewBoardName(e.target.value)}
              placeholder="e.g. Mobile App Sprint 12"
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewBoardOpen(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#232838]"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white">
              Create Board
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
