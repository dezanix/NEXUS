import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  Download,
  GitBranch,
  MessageSquare,
  Paperclip,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  addSubtask,
  addTaskComment,
  addTaskDependency,
  createLabel,
  deleteSubtask,
  deleteTask,
  deleteTaskAttachment,
  logActivity,
  recordTaskAttachment,
  removeTaskDependency,
  sendNotification,
  toggleSubtask,
  updateTaskWithVersionCheck,
} from '../../lib/nexusService';
import { cn, formatBytes, formatRelativeTime, getTimestampMs, PRIORITY_META } from '../../lib/utils';
import {
  buildTaskFormSnapshot,
  hasTaskFormChanges,
  hasTaskSnapshotChanges,
  type TaskFormComparable,
} from '../../lib/taskDiff';
import { ROLE_META } from '../../lib/rbac';
import { getGuestSandboxSnapshot, subscribeGuestSandbox } from '../../lib/guestSandbox';
import { classifyWorkspaceError, extractActionErrorMessage } from '../../lib/workspaceErrors';
import { useNexus } from '../../context/NexusContext';
import { useActorProfiles } from '../../hooks/useActorProfiles';
import type {
  Attachment,
  Comment,
  DependencyType,
  Priority,
  Subtask,
  Task,
  TaskDependency,
  WorkspaceDataError,
} from '../../types/nexus';
import { Avatar } from '../ui/Primitives';

export function TaskDrawer({
  task,
  onClose,
}: {
  task: Task | null;
  onClose: () => void;
}) {
  const {
    user,
    isGuestMode,
    actorUid,
    actorDisplayName,
    publicProfile,
    activeWorkspaceId,
    activeWorkspace,
    members,
    columns,
    labels,
    tasks,
    activityLogs,
    myWorkspaceRole,
    canAccess,
    guardAccess,
    broadcastWorkspaceEvent,
    requestConfirm,
    pushToast,
  } = useNexus();

  const taskActivityActorIds = useMemo(
    () =>
      activityLogs
        .filter((a) => task && a.taskId === task.id)
        .map((a) => a.actorId)
        .filter(Boolean),
    [activityLogs, task]
  );
  const { resolveActor } = useActorProfiles(taskActivityActorIds);

  const canEdit = canAccess('update', 'task', { resourceWorkspaceId: task?.workspaceId });
  const canDelete = canAccess('delete', 'task', { resourceWorkspaceId: task?.workspaceId });
  const canDeleteSubtask = canAccess('delete', 'task', { resourceWorkspaceId: task?.workspaceId });
  const canDeleteDependency = canAccess('delete', 'task', { resourceWorkspaceId: task?.workspaceId });
  const canComment = canAccess('create', 'comment', { resourceWorkspaceId: task?.workspaceId });
  const canUpload = canAccess('upload', 'attachment', { resourceWorkspaceId: task?.workspaceId });
  const canDeleteAttachment = canAccess('delete', 'attachment', { resourceWorkspaceId: task?.workspaceId });
  const canManageLabels = canAccess('manage', 'label', { resourceWorkspaceId: task?.workspaceId });

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('NONE');
  const [columnId, setColumnId] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [estimatedHours, setEstimatedHours] = useState('');
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [initialSnapshot, setInitialSnapshot] = useState<TaskFormComparable | null>(null);
  const [openedVersion, setOpenedVersion] = useState(1);
  const [conflictDetected, setConflictDetected] = useState(false);
  const [saving, setSaving] = useState(false);

  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [newSubtask, setNewSubtask] = useState('');

  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);

  const [dependencies, setDependencies] = useState<TaskDependency[]>([]);
  const [depTargetId, setDepTargetId] = useState('');
  const [depType, setDepType] = useState<DependencyType>('BLOCKS');

  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#6366F1');
  const [showLabelCreator, setShowLabelCreator] = useState(false);
  const [subcollectionError, setSubcollectionError] = useState<WorkspaceDataError | null>(null);
  const [subSyncRev, setSubSyncRev] = useState(0);

  useEffect(() => {
    if (!task) {
      setInitialSnapshot(null);
      return;
    }
    const snapshot = buildTaskFormSnapshot(task);
    setTitle(snapshot.title);
    setDescription(snapshot.description);
    setPriority(snapshot.priority);
    setColumnId(snapshot.columnId);
    setAssigneeId(snapshot.assigneeId);
    setStartDate(snapshot.startDate);
    setDueDate(snapshot.dueDate);
    setEstimatedHours(snapshot.estimatedHours);
    setSelectedLabels(snapshot.labelIds);
    setInitialSnapshot(snapshot);
    setOpenedVersion(task.version || 1);
    setConflictDetected(false);
  }, [task?.id]);

  // Warn if remote version bumped while drawer is open
  useEffect(() => {
    if (task && task.version > openedVersion) {
      setConflictDetected(true);
    }
  }, [task?.version, openedVersion]);

  // Real-time subcollections for inspected task (or static sample subcollections in Guest Mode)
  useEffect(() => {
    if (!activeWorkspaceId || !task) {
      setSubtasks([]);
      setComments([]);
      setAttachments([]);
      setDependencies([]);
      setSubcollectionError(null);
      return;
    }

    if (isGuestMode && !user) {
      const syncFromSandbox = (snap = getGuestSandboxSnapshot()) => {
        if (!snap) {
          setSubtasks([]);
          setComments([]);
          setAttachments([]);
          setDependencies([]);
          return;
        }
        setSubtasks(
          snap.subtasks
            .filter((s) => s.workspaceId === activeWorkspaceId && s.taskId === task.id)
            .sort((a, b) => a.position - b.position)
        );
        setComments(
          snap.comments
            .filter((c) => c.workspaceId === activeWorkspaceId && c.taskId === task.id)
            .sort((a, b) => getTimestampMs(a.createdAt) - getTimestampMs(b.createdAt))
        );
        setAttachments(
          snap.attachments
            .filter((a) => a.workspaceId === activeWorkspaceId && a.taskId === task.id)
            .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt))
        );
        setDependencies(
          snap.dependencies.filter(
            (d) => d.workspaceId === activeWorkspaceId && d.sourceTaskId === task.id
          )
        );
      };

      syncFromSandbox();
      setSubcollectionError(null);
      return subscribeGuestSandbox((next) => syncFromSandbox(next));
    }

    if (!user) {
      setSubtasks([]);
      setComments([]);
      setAttachments([]);
      setDependencies([]);
      setSubcollectionError(null);
      return;
    }

    setSubcollectionError(null);
    const uid = user.uid;
    const base = `workspaces/${activeWorkspaceId}/tasks/${task.id}`;
    const u1 = onSnapshot(
      query(collection(db, `${base}/subtasks`), where('memberUids', 'array-contains', uid)),
      (s) =>
        setSubtasks(
          s.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Subtask, 'id'>) }))
            .sort((a, b) => a.position - b.position)
        ),
      (e) => setSubcollectionError((prev) => prev || classifyWorkspaceError(e, `${base}/subtasks`))
    );
    const u2 = onSnapshot(
      query(collection(db, `${base}/comments`), where('memberUids', 'array-contains', uid)),
      (s) =>
        setComments(
          s.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Comment, 'id'>) }))
            .sort(
              (a, b) =>
                (getTimestampMs(a.createdAt) || Number.MAX_SAFE_INTEGER) -
                (getTimestampMs(b.createdAt) || Number.MAX_SAFE_INTEGER)
            )
        ),
      (e) => setSubcollectionError((prev) => prev || classifyWorkspaceError(e, `${base}/comments`))
    );
    const u3 = onSnapshot(
      query(collection(db, `${base}/attachments`), where('memberUids', 'array-contains', uid)),
      (s) =>
        setAttachments(
          s.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Attachment, 'id'>) }))
            .sort(
              (a, b) =>
                (getTimestampMs(b.createdAt) || Number.MAX_SAFE_INTEGER) -
                (getTimestampMs(a.createdAt) || Number.MAX_SAFE_INTEGER)
            )
        ),
      (e) => setSubcollectionError((prev) => prev || classifyWorkspaceError(e, `${base}/attachments`))
    );
    const u4 = onSnapshot(
      query(collection(db, `${base}/dependencies`), where('memberUids', 'array-contains', uid)),
      (s) =>
        setDependencies(
          s.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<TaskDependency, 'id'>) }))
            .sort(
              (a, b) =>
                (getTimestampMs(a.createdAt) || Number.MAX_SAFE_INTEGER) -
                (getTimestampMs(b.createdAt) || Number.MAX_SAFE_INTEGER)
            )
        ),
      (e) => setSubcollectionError((prev) => prev || classifyWorkspaceError(e, `${base}/dependencies`))
    );

    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [activeWorkspaceId, task?.id, user?.uid, isGuestMode, subSyncRev]);

  const currentForm: TaskFormComparable = useMemo(
    () => ({
      title,
      description,
      priority,
      columnId,
      assigneeId,
      startDate,
      dueDate,
      estimatedHours,
      labelIds: selectedLabels,
    }),
    [title, description, priority, columnId, assigneeId, startDate, dueDate, estimatedHours, selectedLabels]
  );

  const hasChanges = useMemo(
    () =>
      initialSnapshot
        ? hasTaskSnapshotChanges(initialSnapshot, currentForm)
        : hasTaskFormChanges(task, currentForm),
    [initialSnapshot, task, currentForm]
  );

  if (!task || !activeWorkspaceId || !actorUid) return null;

  const memberUids = activeWorkspace?.memberUids || [actorUid];
  const boardColumns = columns.filter((c) => c.boardId === task.boardId);
  const taskActivities = activityLogs.filter((a) => a.taskId === task.id);
  const completedSubtasks = subtasks.filter((s) => s.isCompleted).length;
  const subtaskPct = subtasks.length > 0 ? Math.round((completedSubtasks / subtasks.length) * 100) : 0;

  const handleSaveTask = async (forceOverwrite = false) => {
    if (!guardAccess('update', 'task', { resourceWorkspaceId: task.workspaceId })) return;
    if (!title.trim()) return;
    if (!forceOverwrite && !hasChanges) {
      pushToast({
        title: 'No changes detected',
        description: 'Modify at least one task field before saving.',
        tone: 'info',
      });
      return;
    }
    setSaving(true);
    try {
      const targetCol = boardColumns.find((c) => c.id === columnId);
      const assigneeMember = members.find((m) => m.uid === assigneeId);

      const updates: Parameters<typeof updateTaskWithVersionCheck>[0]['updates'] = {
        title: title.trim(),
        description: description.trim(),
        priority,
        columnId,
        labelIds: selectedLabels,
      };
      if (startDate || task.startDate) updates.startDate = startDate;
      if (dueDate || task.dueDate) updates.dueDate = dueDate;
      if (estimatedHours.trim() !== '' && !Number.isNaN(Number(estimatedHours))) {
        updates.estimatedHours = Number(estimatedHours);
      } else if (estimatedHours.trim() === '' && task.estimatedHours !== undefined) {
        updates.estimatedHours = undefined;
      }
      if (assigneeMember) {
        updates.assigneeId = assigneeMember.uid;
        updates.assigneeName = resolveActor(assigneeMember.uid, assigneeMember.displayName).displayName;
      } else if (!assigneeId && task.assigneeId) {
        updates.assigneeId = '';
        updates.assigneeName = '';
      }
      if (targetCol?.isDoneState && !task.completedAt) {
        updates.completedAt = new Date().toISOString();
      }

      const res = await updateTaskWithVersionCheck({
        workspaceId: activeWorkspaceId,
        taskId: task.id,
        expectedVersion: forceOverwrite ? undefined : openedVersion,
        updates,
      });

      if (res.conflict) {
        setConflictDetected(true);
        pushToast({
          title: 'Conflict detected',
          description: 'Another teammate updated this task. Review changes before saving.',
          tone: 'warning',
        });
        return;
      }

      if (res.noChanges) {
        setConflictDetected(false);
        setInitialSnapshot({ ...currentForm, labelIds: [...currentForm.labelIds] });
        pushToast({
          title: 'No changes detected',
          description: 'Task is already up to date.',
          tone: 'info',
        });
        return;
      }

      if (res.latestVersion) setOpenedVersion(res.latestVersion);
      setConflictDetected(false);
      setInitialSnapshot({
        title: title.trim(),
        description: description.trim(),
        priority,
        columnId,
        assigneeId: assigneeMember?.uid || '',
        startDate: startDate || '',
        dueDate: dueDate || '',
        estimatedHours: estimatedHours.trim(),
        labelIds: [...selectedLabels],
      });

      await logActivity({
        workspaceId: activeWorkspaceId,
        projectId: task.projectId,
        taskId: task.id,
        actorId: actorUid,
        actorName: actorDisplayName,
        action: 'TASK_UPDATED',
        entityType: 'task',
        entityId: task.id,
        summary: `Updated ${task.taskKey}`,
        memberUids,
      });

      if (assigneeMember && assigneeMember.uid !== task.assigneeId && assigneeMember.uid !== actorUid) {
        await sendNotification({
          recipientId: assigneeMember.uid,
          actorId: actorUid,
          actorName: actorDisplayName,
          workspaceId: activeWorkspaceId,
          type: 'TASK_ASSIGNED',
          title: `Assigned to ${task.taskKey}`,
          message: `You were assigned "${title.trim()}".`,
        });
      }

      broadcastWorkspaceEvent({
        type: 'task:updated',
        boardId: task.boardId,
        taskId: task.id,
        summary: `updated ${task.taskKey}`,
      });

      pushToast({ title: 'Task saved', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to save task',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReloadLatest = () => {
    const snapshot = buildTaskFormSnapshot(task);
    setTitle(snapshot.title);
    setDescription(snapshot.description);
    setPriority(snapshot.priority);
    setColumnId(snapshot.columnId);
    setAssigneeId(snapshot.assigneeId);
    setStartDate(snapshot.startDate);
    setDueDate(snapshot.dueDate);
    setEstimatedHours(snapshot.estimatedHours);
    setSelectedLabels(snapshot.labelIds);
    setInitialSnapshot(snapshot);
    setOpenedVersion(task.version || 1);
    setConflictDetected(false);
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubtask.trim()) return;
    if (!guardAccess('update', 'task', { resourceWorkspaceId: task.workspaceId })) return;
    try {
      await addSubtask({
        workspaceId: activeWorkspaceId,
        taskId: task.id,
        title: newSubtask.trim(),
        position: subtasks.length,
        memberUids,
      });
      setNewSubtask('');
    } catch (err) {
      pushToast({
        title: 'Failed to add subtask',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;
    if (!guardAccess('create', 'comment', { resourceWorkspaceId: task.workspaceId })) return;
    try {
      await addTaskComment({
        workspaceId: activeWorkspaceId,
        taskId: task.id,
        taskKey: task.taskKey,
        authorId: actorUid,
        authorName: actorDisplayName,
        authorAvatar: publicProfile?.avatarUrl || user?.photoURL || undefined,
        body: newComment.trim(),
        memberUids,
        notifyRecipientId: task.assigneeId || task.creatorId,
      });
      broadcastWorkspaceEvent({
        type: 'comment:created',
        boardId: task.boardId,
        taskId: task.id,
        summary: `commented on ${task.taskKey}`,
      });
      setNewComment('');
    } catch (err) {
      pushToast({
        title: 'Failed to post comment',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!guardAccess('upload', 'attachment', { resourceWorkspaceId: task.workspaceId })) {
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      pushToast({ title: 'File too large', description: 'Maximum upload size is 5 MB.', tone: 'error' });
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
      });

      if (isGuestMode && !user) {
        await recordTaskAttachment({
          workspaceId: activeWorkspaceId,
          taskId: task.id,
          uploaderId: actorUid,
          fileName: file.name,
          mimeType: file.type || 'text/plain',
          sizeBytes: file.size,
          url: dataUrl,
          memberUids,
        });
        pushToast({ title: 'Attachment added to sandbox', tone: 'success' });
        return;
      }

      const base64 = dataUrl.split(',')[1] || '';
      const idToken = await user!.getIdToken();
      const resp = await fetch('/api/attachments/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          taskId: task.id,
          fileName: file.name,
          mimeType: file.type || 'text/plain',
          base64Data: base64,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(errBody.error || 'Upload failed');
      }
      const uploaded = await resp.json();
      await recordTaskAttachment({
        workspaceId: activeWorkspaceId,
        taskId: task.id,
        uploaderId: actorUid,
        fileName: uploaded.fileName,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        url: uploaded.url,
        memberUids,
      });
      pushToast({ title: 'Attachment uploaded', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Upload failed',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAddDependency = async () => {
    if (!depTargetId || depTargetId === task.id) return;
    if (!guardAccess('update', 'task', { resourceWorkspaceId: task.workspaceId })) return;
    const target = tasks.find((t) => t.id === depTargetId);
    if (!target) return;
    try {
      await addTaskDependency({
        workspaceId: activeWorkspaceId,
        sourceTaskId: task.id,
        targetTaskId: target.id,
        targetKey: target.taskKey,
        targetTitle: target.title,
        type: depType,
        memberUids,
      });
      setDepTargetId('');
    } catch (err) {
      pushToast({
        title: 'Failed to link dependency',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleCreateLabel = async () => {
    if (!newLabelName.trim()) return;
    if (!guardAccess('manage', 'label', { resourceWorkspaceId: task.workspaceId })) return;
    try {
      const created = await createLabel({
        workspaceId: activeWorkspaceId,
        name: newLabelName.trim(),
        color: newLabelColor,
        memberUids,
      });
      setSelectedLabels((prev) => [...prev, created.id]);
      setNewLabelName('');
      setShowLabelCreator(false);
    } catch (err) {
      pushToast({
        title: 'Failed to create label',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleDeleteTask = () => {
    if (!guardAccess('delete', 'task', { resourceWorkspaceId: task.workspaceId })) return;
    requestConfirm({
      title: `Delete ${task.taskKey}?`,
      description: 'This task, its checklist, and its comment thread will be removed from the board.',
      confirmLabel: 'Delete Task',
      busyLabel: 'Deleting...',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteTask(activeWorkspaceId, task.id);
          broadcastWorkspaceEvent({
            type: 'task:deleted',
            boardId: task.boardId,
            taskId: task.id,
            summary: `deleted ${task.taskKey}`,
          });
          onClose();
          pushToast({ title: 'Task deleted', tone: 'info' });
        } catch (err) {
          const msg = extractActionErrorMessage(err);
          pushToast({ title: 'Failed to delete task', description: msg, tone: 'error' });
          throw new Error(msg);
        }
      },
    });
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex justify-end">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
        />

        <motion.aside
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ type: 'spring', stiffness: 360, damping: 35 }}
          className="relative z-10 w-full max-w-2xl h-full bg-white dark:bg-[#11141C] border-l border-slate-200 dark:border-[#232838] flex flex-col shadow-2xl"
        >
          {/* Drawer Header */}
          <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 dark:border-[#232838]">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                {task.taskKey}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 font-mono tabular-nums">v{task.version}</span>
            </div>

            <div className="flex items-center gap-2">
              {canDelete && (
                <button
                  type="button"
                  onClick={handleDeleteTask}
                  aria-label="Delete task"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-[#171B26]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              {canEdit ? (
                <>
                  <span
                    className={cn(
                      'hidden sm:inline-block text-[11px] font-medium whitespace-nowrap',
                      hasChanges ? 'text-amber-500' : 'text-slate-400'
                    )}
                  >
                    {hasChanges ? 'Unsaved changes' : 'No changes detected'}
                  </span>
                  <button
                    type="button"
                    disabled={saving || !hasChanges || !title.trim()}
                    title={!hasChanges ? 'No changes detected' : undefined}
                    onClick={() => handleSaveTask(false)}
                    className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                  >
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </>
              ) : (
                <span className="text-[11px] font-medium px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#232838] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Read-only ({ROLE_META[myWorkspaceRole].label})
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close task inspector"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Conflict Banner */}
          {conflictDetected && (
            <div className="px-5 py-2.5 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Task updated remotely (v{task.version}). Choose how to resolve.</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleReloadLatest}
                  className="px-2.5 py-1 rounded bg-white dark:bg-[#171B26] border border-amber-500/30 font-medium"
                >
                  Reload Latest
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveTask(true)}
                  className="px-2.5 py-1 rounded bg-amber-600 text-white font-medium"
                >
                  Overwrite
                </button>
              </div>
            </div>
          )}

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-6">
            {!canEdit && (
              <div className="rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3.5 py-2 text-xs text-slate-600 dark:text-slate-400">
                {ROLE_META[myWorkspaceRole].label} role has read-only task fields. Only Managers, Admins, and Owners can edit or add tasks.
              </div>
            )}
            {subcollectionError && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-300">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="truncate">{subcollectionError.message}</span>
                </div>
                {subcollectionError.retryable && (
                  <button
                    type="button"
                    onClick={() => setSubSyncRev((r) => r + 1)}
                    className="px-2.5 py-1 rounded bg-white dark:bg-[#171B26] border border-red-500/30 font-medium shrink-0"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
            {/* Title & Description */}
            <div className="space-y-3">
              <input
                type="text"
                disabled={!canEdit}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full font-display text-lg font-semibold bg-transparent text-slate-900 dark:text-white focus:outline-none border-b border-transparent focus:border-indigo-500 pb-1"
              />
              <textarea
                rows={3}
                disabled={!canEdit}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add technical specification, acceptance criteria, or notes..."
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2.5 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-[#1B202D]">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Status Column</label>
                <select
                  disabled={!canEdit}
                  value={columnId}
                  onChange={(e) => setColumnId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs focus:outline-none"
                >
                  {boardColumns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Priority</label>
                <select
                  disabled={!canEdit}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs focus:outline-none"
                >
                  {Object.entries(PRIORITY_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Assignee</label>
                <select
                  disabled={!canEdit}
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {resolveActor(m.uid, m.displayName).displayName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Start Date</label>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Due Date</label>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Est. Hours</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  disabled={!canEdit}
                  value={estimatedHours}
                  onChange={(e) => setEstimatedHours(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs font-mono focus:outline-none"
                />
              </div>
            </div>

            {/* Labels */}
            <div className="pt-3 border-t border-slate-100 dark:border-[#1B202D]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Labels</span>
                {canManageLabels && (
                  <button
                    type="button"
                    onClick={() => setShowLabelCreator((v) => !v)}
                    className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    + New label
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {labels.map((lbl) => {
                  const active = selectedLabels.includes(lbl.id);
                  return (
                    <button
                      key={lbl.id}
                      type="button"
                      disabled={!canEdit}
                      onClick={() =>
                        setSelectedLabels((prev) =>
                          prev.includes(lbl.id) ? prev.filter((id) => id !== lbl.id) : [...prev, lbl.id].slice(0, 10)
                        )
                      }
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors',
                        active
                          ? 'border-indigo-500 bg-indigo-500/10 text-slate-900 dark:text-white font-medium'
                          : 'border-slate-200 dark:border-[#232838] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      )}
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: lbl.color }} />
                      <span>{lbl.name}</span>
                    </button>
                  );
                })}
              </div>

              {showLabelCreator && (
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    type="text"
                    value={newLabelName}
                    onChange={(e) => setNewLabelName(e.target.value)}
                    placeholder="Label name"
                    className="flex-1 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="color"
                    value={newLabelColor}
                    onChange={(e) => setNewLabelColor(e.target.value)}
                    className="w-8 h-7 rounded cursor-pointer bg-transparent"
                  />
                  <button
                    type="button"
                    onClick={handleCreateLabel}
                    className="px-3 py-1.5 text-xs rounded-lg bg-indigo-600 text-white"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Subtasks / Checklist */}
            <div className="pt-3 border-t border-slate-100 dark:border-[#1B202D] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                  <CheckSquare className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Subtasks</span>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {completedSubtasks}/{subtasks.length} ({subtaskPct}%)
                </span>
              </div>

              {subtasks.length > 0 && (
                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-[#1E2433] overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-300"
                    style={{ width: `${subtaskPct}%` }}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                {subtasks.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 dark:hover:bg-[#171B26]"
                  >
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={async () => {
                        try {
                          await toggleSubtask(activeWorkspaceId, task.id, st.id, !st.isCompleted);
                        } catch (err) {
                          pushToast({
                            title: 'Failed to update subtask',
                            description: extractActionErrorMessage(err),
                            tone: 'error',
                          });
                        }
                      }}
                      className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                    >
                      <div
                        className={cn(
                          'w-4 h-4 rounded flex items-center justify-center border shrink-0',
                          st.isCompleted
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        )}
                      >
                        {st.isCompleted && <Check className="w-3 h-3" />}
                      </div>
                      <span
                        className={cn(
                          'text-xs truncate',
                          st.isCompleted
                            ? 'line-through text-slate-400'
                            : 'text-slate-800 dark:text-slate-200'
                        )}
                      >
                        {st.title}
                      </span>
                    </button>
                    {canDeleteSubtask && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!guardAccess('delete', 'task', { resourceWorkspaceId: task.workspaceId })) return;
                          try {
                            await deleteSubtask(activeWorkspaceId, task.id, st.id);
                          } catch (err) {
                            pushToast({
                              title: 'Failed to delete subtask',
                              description: extractActionErrorMessage(err),
                              tone: 'error',
                            });
                          }
                        }}
                        aria-label={`Delete subtask ${st.title}`}
                        className="p-1 text-slate-400 hover:text-red-500"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {canEdit && (
                <form onSubmit={handleAddSubtask} className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtask}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    placeholder="Add checklist item..."
                    className="flex-1 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] hover:bg-slate-100 dark:hover:bg-[#171B26]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
            </div>

            {/* Dependencies */}
            <div className="pt-3 border-t border-slate-100 dark:border-[#1B202D] space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                <GitBranch className="w-3.5 h-3.5 text-indigo-500" />
                <span>Dependencies</span>
              </div>

              {dependencies.map((dep) => (
                <div
                  key={dep.id}
                  className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-[#232838]"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] text-slate-500 mr-2">
                      {dep.type.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 mr-1.5">
                      {dep.targetKey}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300 truncate">{dep.targetTitle}</span>
                  </div>
                  {canDeleteDependency && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!guardAccess('delete', 'task', { resourceWorkspaceId: task.workspaceId })) return;
                        try {
                          await removeTaskDependency(activeWorkspaceId, task.id, dep.id);
                        } catch (err) {
                          pushToast({
                            title: 'Failed to unlink dependency',
                            description: extractActionErrorMessage(err),
                            tone: 'error',
                          });
                        }
                      }}
                      aria-label={`Remove dependency ${dep.targetKey}`}
                      className="text-slate-400 hover:text-red-500 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}

              {canEdit && tasks.length > 1 && (
                <div className="flex gap-2">
                  <select
                    value={depType}
                    onChange={(e) => setDepType(e.target.value as DependencyType)}
                    className="rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs"
                  >
                    <option value="BLOCKS">Blocks</option>
                    <option value="IS_BLOCKED_BY">Blocked by</option>
                    <option value="RELATES_TO">Relates to</option>
                  </select>
                  <select
                    value={depTargetId}
                    onChange={(e) => setDepTargetId(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Link task...</option>
                    {tasks
                      .filter((t) => t.id !== task.id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.taskKey} — {t.title}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddDependency}
                    disabled={!depTargetId}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] disabled:opacity-40"
                  >
                    Link
                  </button>
                </div>
              )}
            </div>

            {/* Attachments */}
            <div className="pt-3 border-t border-slate-100 dark:border-[#1B202D] space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                  <Paperclip className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Attachments</span>
                </div>
                {canUpload && (
                  <label className="cursor-pointer text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline">
                    {uploading ? 'Uploading...' : '+ Upload file'}
                    <input
                      type="file"
                      className="hidden"
                      accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.csv,.json,.md"
                      onChange={handleFileUpload}
                      disabled={uploading}
                    />
                  </label>
                )}
              </div>

              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-[#232838] text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 dark:text-slate-200 truncate">{att.fileName}</p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {formatBytes(att.sizeBytes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          if (att.url.startsWith('data:') || (isGuestMode && !user)) {
                            const a = document.createElement('a');
                            a.href = att.url;
                            a.download = att.fileName;
                            a.click();
                            return;
                          }
                          if (!user) return;
                          const token = await user.getIdToken();
                          const resp = await fetch(att.url, {
                            headers: { Authorization: `Bearer ${token}` },
                          });
                          if (!resp.ok) {
                            const errBody = await resp.json().catch(() => ({}));
                            throw new Error(errBody.error || `Download failed (${resp.status})`);
                          }
                          const blob = await resp.blob();
                          const href = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = href;
                          a.download = att.fileName;
                          a.click();
                          URL.revokeObjectURL(href);
                        } catch (err) {
                          pushToast({
                            title: 'Download failed',
                            description: extractActionErrorMessage(err),
                            tone: 'error',
                          });
                        }
                      }}
                      className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#171B26] text-indigo-600 dark:text-indigo-400"
                      title="Download"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    {canDeleteAttachment && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!guardAccess('delete', 'attachment', { resourceWorkspaceId: task.workspaceId })) return;
                          try {
                            await deleteTaskAttachment(activeWorkspaceId, task.id, att.id);
                          } catch (err) {
                            pushToast({
                              title: 'Failed to remove attachment',
                              description: extractActionErrorMessage(err),
                              tone: 'error',
                            });
                          }
                        }}
                        aria-label={`Remove attachment ${att.fileName}`}
                        className="p-1.5 rounded text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Comments */}
            <div className="pt-3 border-t border-slate-100 dark:border-[#1B202D] space-y-3">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                <MessageSquare className="w-3.5 h-3.5 text-indigo-500" />
                <span>Comments ({comments.length})</span>
              </div>

              <div className="space-y-3">
                {comments.map((c) => (
                  <div key={c.id} className="flex gap-2.5 text-xs">
                    <Avatar name={c.authorName} src={c.authorAvatar} size="xs" />
                    <div className="flex-1 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50/70 dark:bg-[#090B10] px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {c.authorName}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {formatRelativeTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                        {c.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {canComment ? (
                <form onSubmit={handlePostComment} className="flex gap-2">
                  <input
                    type="text"
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Write a real-time comment..."
                    className="flex-1 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={!newComment.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Viewer role has read-only access and cannot post comments.
                </p>
              )}
            </div>

            {/* Activity History */}
            {taskActivities.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-[#1B202D] space-y-2.5">
                <h4 className="text-xs font-medium text-slate-500">Task History</h4>
                <div className="space-y-2">
                  {taskActivities.slice(0, 8).map((act) => {
                    const actor = resolveActor(act.actorId, act.actorName);
                    return (
                      <div key={act.id} className="text-[11px] text-slate-500 flex items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar name={actor.displayName} src={actor.avatarUrl} size="xs" />
                          <span className="truncate">
                            <strong className="font-medium text-slate-700 dark:text-slate-300">
                              {actor.displayName}
                            </strong>{' '}
                            {act.summary}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono tabular-nums">{formatRelativeTime(act.createdAt)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </motion.aside>
      </div>
    </AnimatePresence>
  );
}
