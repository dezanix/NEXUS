import React, { useMemo, useState } from 'react';
import { Archive, ArrowRight, Edit3, Lock, Plus, Search, Trash2 } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { createProject, deleteProject, updateProject } from '../../lib/nexusService';
import { ROLE_META } from '../../lib/rbac';
import { cn, PRIORITY_META } from '../../lib/utils';
import { hasProjectFormChanges } from '../../lib/taskDiff';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import type { Priority, Project, ProjectStatus } from '../../types/nexus';
import {
  AnimatedProgressRing,
  EmptyStateIllustration,
  MagneticButton,
  ProjectStaggerReveal,
  WorkspaceErrorState,
} from '../motion/MotionSystem';
import { Modal } from '../ui/Primitives';

const PROJECT_COLORS = ['#6366F1', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6'];

export function ProjectsView() {
  const {
    actorUid,
    actorDisplayName,
    activeWorkspaceId,
    activeWorkspace,
    projects,
    tasks,
    columns,
    myWorkspaceRole,
    canAccess,
    guardAccess,
    workspaceDataLoading,
    workspaceDataError,
    retryWorkspaceSync,
    setSelectedProjectId,
    setActiveView,
    requestConfirm,
    pushToast,
  } = useNexus();

  const [filterStatus, setFilterStatus] = useState<'ALL' | ProjectStatus>('ALL');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);

  const [keyInput, setKeyInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [colorInput, setColorInput] = useState(PROJECT_COLORS[0]);
  const [priorityInput, setPriorityInput] = useState<Priority>('MEDIUM');
  const [statusInput, setStatusInput] = useState<ProjectStatus>('ACTIVE');
  const [startDateInput, setStartDateInput] = useState('');
  const [deadlineInput, setDeadlineInput] = useState('');
  const [saving, setSaving] = useState(false);

  const canCreate = canAccess('create', 'project');
  const canUpdate = canAccess('update', 'project');
  const canDelete = canAccess('delete', 'project');

  const hasProjectChanges = useMemo(
    () =>
      !editingProject ||
      hasProjectFormChanges(editingProject, {
        name: nameInput,
        description: descInput,
        color: colorInput,
        priority: priorityInput,
        status: statusInput,
        startDate: startDateInput,
        deadline: deadlineInput,
      }),
    [
      editingProject,
      nameInput,
      descInput,
      colorInput,
      priorityInput,
      statusInput,
      startDateInput,
      deadlineInput,
    ]
  );

  const doneColumnIds = useMemo(
    () => new Set(columns.filter((c) => c.isDoneState).map((c) => c.id)),
    [columns]
  );

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      if (filterStatus !== 'ALL' && p.status !== filterStatus) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.key.toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [projects, filterStatus, search]);

  const openCreateModal = () => {
    if (!guardAccess('create', 'project')) return;
    setEditingProject(null);
    setKeyInput('');
    setNameInput('');
    setDescInput('');
    setColorInput(PROJECT_COLORS[0]);
    setPriorityInput('MEDIUM');
    setStatusInput('ACTIVE');
    setStartDateInput(new Date().toISOString().slice(0, 10));
    setDeadlineInput('');
    setModalOpen(true);
  };

  const openEditModal = (project: Project) => {
    if (!guardAccess('update', 'project', { resourceWorkspaceId: project.workspaceId })) return;
    setEditingProject(project);
    setKeyInput(project.key);
    setNameInput(project.name);
    setDescInput(project.description || '');
    setColorInput(project.color);
    setPriorityInput(project.priority);
    setStatusInput(project.status);
    setStartDateInput(project.startDate || '');
    setDeadlineInput(project.deadline || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !actorUid || !nameInput.trim()) return;
    if (
      editingProject
        ? !guardAccess('update', 'project', { resourceWorkspaceId: editingProject.workspaceId })
        : !guardAccess('create', 'project')
    ) {
      return;
    }
    if (editingProject && !hasProjectChanges) {
      setModalOpen(false);
      return;
    }
    setSaving(true);
    try {
      if (editingProject) {
        await updateProject(activeWorkspaceId, editingProject.id, {
          name: nameInput.trim(),
          description: descInput.trim(),
          color: colorInput,
          priority: priorityInput,
          status: statusInput,
          startDate: startDateInput || undefined,
          deadline: deadlineInput || undefined,
        });
        pushToast({ title: 'Project updated', tone: 'success' });
      } else {
        const derivedKey =
          keyInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) ||
          nameInput
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, 3) ||
          'PRJ';

        const { projectId } = await createProject({
          workspaceId: activeWorkspaceId,
          ownerId: actorUid,
          ownerName: actorDisplayName,
          memberUids: activeWorkspace?.memberUids || [actorUid],
          key: derivedKey,
          name: nameInput.trim(),
          description: descInput.trim(),
          color: colorInput,
          priority: priorityInput,
          startDate: startDateInput || undefined,
          deadline: deadlineInput || undefined,
        });
        setSelectedProjectId(projectId);
        pushToast({ title: 'Project created', description: `${derivedKey} is ready.`, tone: 'success' });
      }
      setModalOpen(false);
    } catch (err) {
      pushToast({
        title: 'Project save failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (p: Project) => {
    if (!activeWorkspaceId) return;
    if (!guardAccess('update', 'project', { resourceWorkspaceId: p.workspaceId })) return;
    const next: ProjectStatus = p.status === 'ARCHIVED' ? 'ACTIVE' : 'ARCHIVED';
    try {
      await updateProject(activeWorkspaceId, p.id, { status: next });
      pushToast({
        title: next === 'ARCHIVED' ? 'Project archived' : 'Project restored',
        tone: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Failed to update project status',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    }
  };

  const handleDelete = (p: Project) => {
    if (!activeWorkspaceId) return;
    if (!guardAccess('delete', 'project', { resourceWorkspaceId: p.workspaceId })) return;
    requestConfirm({
      title: `Delete "${p.name}"?`,
      description: 'This permanently removes the project and its boards, columns, and tasks from this workspace.',
      confirmLabel: 'Delete Project',
      busyLabel: 'Deleting...',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteProject(activeWorkspaceId, p.id);
          pushToast({ title: 'Project deleted', tone: 'warning' });
        } catch (err) {
          const msg = extractActionErrorMessage(err);
          pushToast({ title: 'Project deletion failed', description: msg, tone: 'error' });
          throw new Error(msg);
        }
      },
    });
  };

  if (workspaceDataError) {
    return <WorkspaceErrorState error={workspaceDataError} onRetry={retryWorkspaceSync} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Projects
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Organize multi-board workflows, deadlines, and priority initiatives.
          </p>
        </div>

        {canCreate ? (
          <MagneticButton
            onClick={openCreateModal}
            className="px-4 py-2 text-xs bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Project</span>
          </MagneticButton>
        ) : (
          <button
            type="button"
            onClick={openCreateModal}
            title={`${ROLE_META[myWorkspaceRole].label} role cannot create projects`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-400 dark:text-slate-500 cursor-not-allowed"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{ROLE_META[myWorkspaceRole].label} Access</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#11141C] border border-slate-200 dark:border-[#232838] overflow-x-auto">
          {(['ALL', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilterStatus(status)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
                filterStatus === status
                  ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              {status === 'ALL' ? 'All' : status === 'ON_HOLD' ? 'On Hold' : status[0] + status.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter projects..."
            className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] pl-8 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Grid */}
      {workspaceDataLoading && projects.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 animate-pulse">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyStateIllustration
          title="No matching projects"
          description="Create a project or adjust your status filter to view initiatives."
          action={
            canCreate ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                Create Project
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((project, idx) => {
            const pTasks = tasks.filter((t) => t.projectId === project.id);
            const pDone = pTasks.filter((t) => doneColumnIds.has(t.columnId) || Boolean(t.completedAt)).length;
            const pct = pTasks.length > 0 ? (pDone / pTasks.length) * 100 : 0;

            return (
              <ProjectStaggerReveal key={project.id} index={idx}>
                <div className="h-full flex flex-col justify-between rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 hover:border-indigo-500/40 transition-colors">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-semibold" style={{ color: project.color }}>
                            {project.key}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{project.status}</span>
                          <span aria-hidden="true">·</span>
                          <span className={PRIORITY_META[project.priority].textClass}>
                            {PRIORITY_META[project.priority].label}
                          </span>
                        </div>
                        <h3 className="mt-1.5 font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                          {project.name}
                        </h3>
                      </div>
                      <AnimatedProgressRing percent={pct} size={42} strokeWidth={3} color={project.color} />
                    </div>

                    <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2 min-h-[2rem]">
                      {project.description || 'No description provided.'}
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-slate-100 dark:border-[#1B202D] flex items-center justify-between gap-2">
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {pDone}/{pTasks.length} tasks
                      {project.deadline ? ` · Due ${project.deadline}` : ''}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canUpdate && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(project)}
                            aria-label="Edit project"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#171B26]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveToggle(project)}
                            aria-label="Archive project"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-[#171B26]"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(project)}
                          aria-label="Delete project"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-[#171B26]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProjectId(project.id);
                          setActiveView('board');
                        }}
                        className="ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-600/20 text-xs font-medium whitespace-nowrap"
                      >
                        <span>Board</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </ProjectStaggerReveal>
            );
          })}
        </div>
      )}

      {/* Create / Edit Project Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingProject ? `Edit ${editingProject.key}` : 'Create Project'}
        description="Configure project metadata, timeline dates, and priority."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Key
              </label>
              <input
                type="text"
                maxLength={6}
                disabled={Boolean(editingProject)}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value.toUpperCase())}
                placeholder="ENG"
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm font-mono uppercase disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Project Name
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. API Gateway v2"
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Description
            </label>
            <textarea
              rows={3}
              maxLength={2000}
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Priority
              </label>
              <select
                value={priorityInput}
                onChange={(e) => setPriorityInput(e.target.value as Priority)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="URGENT">Urgent</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
                <option value="NONE">None</option>
              </select>
            </div>
            {editingProject && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Status
                </label>
                <select
                  value={statusInput}
                  onChange={(e) => setStatusInput(e.target.value as ProjectStatus)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="ON_HOLD">On Hold</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Start Date
              </label>
              <input
                type="date"
                value={startDateInput}
                onChange={(e) => setStartDateInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Deadline
              </label>
              <input
                type="date"
                value={deadlineInput}
                onChange={(e) => setDeadlineInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Accent Color
            </label>
            <div className="flex items-center gap-2">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColorInput(c)}
                  className={cn(
                    'w-6 h-6 rounded-full transition-transform',
                    colorInput === c ? 'ring-2 ring-offset-2 ring-indigo-500 scale-110 dark:ring-offset-[#11141C]' : ''
                  )}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !nameInput.trim() || (Boolean(editingProject) && !hasProjectChanges)}
              title={editingProject && !hasProjectChanges ? 'No changes to save' : undefined}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving...' : editingProject ? 'Save Changes' : 'Create Project'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
