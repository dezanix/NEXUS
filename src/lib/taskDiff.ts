import type { Priority, Project, ProjectStatus, Task } from '../types/nexus';

export interface TaskFormComparable {
  title: string;
  description: string;
  priority: Priority;
  columnId: string;
  assigneeId: string;
  startDate: string;
  dueDate: string;
  estimatedHours: string;
  labelIds: string[];
}

export interface ProjectFormComparable {
  name: string;
  description: string;
  color: string;
  priority: Priority;
  status: ProjectStatus;
  startDate: string;
  deadline: string;
}

const OPTIONAL_STRING_TASK_FIELDS = new Set([
  'description',
  'startDate',
  'dueDate',
  'completedAt',
  'assigneeId',
  'assigneeName',
]);

export function normalizeLabelIds(ids?: readonly string[] | null): string[] {
  if (!ids || ids.length === 0) return [];
  return Array.from(new Set(ids)).sort();
}

export function areStringSetsEqual(a?: readonly string[] | null, b?: readonly string[] | null): boolean {
  const normA = normalizeLabelIds(a);
  const normB = normalizeLabelIds(b);
  if (normA.length !== normB.length) return false;
  for (let i = 0; i < normA.length; i += 1) {
    if (normA[i] !== normB[i]) return false;
  }
  return true;
}

export function normalizeEstimatedHoursInput(value: string): number | undefined {
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  const parsed = Number(trimmed);
  if (Number.isNaN(parsed)) return undefined;
  return parsed;
}

export function buildTaskFormSnapshot(task: Task | null | undefined): TaskFormComparable {
  if (!task) {
    return {
      title: '',
      description: '',
      priority: 'NONE',
      columnId: '',
      assigneeId: '',
      startDate: '',
      dueDate: '',
      estimatedHours: '',
      labelIds: [],
    };
  }
  return {
    title: task.title || '',
    description: task.description || '',
    priority: task.priority,
    columnId: task.columnId,
    assigneeId: task.assigneeId || '',
    startDate: task.startDate || '',
    dueDate: task.dueDate || '',
    estimatedHours:
      task.estimatedHours !== undefined && task.estimatedHours !== null && !Number.isNaN(Number(task.estimatedHours))
        ? String(task.estimatedHours)
        : '',
    labelIds: [...(task.labelIds || [])],
  };
}

/**
 * Compares two task form states (e.g., initial opened snapshot vs current form state).
 * Returns true only if at least one tracked field differs.
 */
export function hasTaskSnapshotChanges(
  initial: TaskFormComparable | null | undefined,
  current: TaskFormComparable
): boolean {
  if (!initial) return false;

  if (current.title.trim() !== initial.title.trim()) return true;
  if (current.description.trim() !== initial.description.trim()) return true;
  if (current.priority !== initial.priority) return true;
  if (current.columnId !== initial.columnId) return true;
  if ((current.assigneeId || '') !== (initial.assigneeId || '')) return true;
  if ((current.startDate || '') !== (initial.startDate || '')) return true;
  if ((current.dueDate || '') !== (initial.dueDate || '')) return true;

  if (
    normalizeEstimatedHoursInput(current.estimatedHours) !==
    normalizeEstimatedHoursInput(initial.estimatedHours)
  ) {
    return true;
  }

  if (!areStringSetsEqual(current.labelIds, initial.labelIds)) return true;

  return false;
}

/**
 * Compares the TaskDrawer form state against the persisted Task record.
 * Returns true only if at least one editable field actually changed.
 */
export function hasTaskFormChanges(task: Task | null | undefined, form: TaskFormComparable): boolean {
  if (!task) return false;
  return hasTaskSnapshotChanges(buildTaskFormSnapshot(task), form);
}

/**
 * Extracts only the fields in `updates` whose values differ from `current`.
 * Used by updateTaskWithVersionCheck to guarantee no-op saves never bump `version` or `updatedAt`.
 */
export function extractChangedTaskFields(
  current: Task,
  updates: Partial<
    Pick<
      Task,
      | 'boardId'
      | 'columnId'
      | 'title'
      | 'description'
      | 'priority'
      | 'position'
      | 'startDate'
      | 'dueDate'
      | 'completedAt'
      | 'estimatedHours'
      | 'assigneeId'
      | 'assigneeName'
      | 'labelIds'
    >
  >
): { changedFields: Record<string, unknown>; hasChanges: boolean } {
  const changedFields: Record<string, unknown> = {};

  for (const [key, nextVal] of Object.entries(updates)) {
    const currentVal = (current as unknown as Record<string, unknown>)[key];

    if (key === 'estimatedHours') {
      const curNum =
        currentVal !== undefined && currentVal !== null && !Number.isNaN(Number(currentVal))
          ? Number(currentVal)
          : undefined;
      if (nextVal === undefined) {
        if (curNum !== undefined) {
          changedFields[key] = undefined;
        }
        continue;
      }
      const nextNum = Number(nextVal);
      if (!Number.isNaN(nextNum) && nextNum !== curNum) {
        changedFields[key] = nextNum;
      }
      continue;
    }

    if (nextVal === undefined) continue;

    if (key === 'labelIds') {
      const nextList = Array.isArray(nextVal) ? (nextVal as string[]) : [];
      const curList = Array.isArray(currentVal) ? (currentVal as string[]) : [];
      if (!areStringSetsEqual(nextList, curList)) {
        changedFields[key] = nextList;
      }
      continue;
    }

    if (OPTIONAL_STRING_TASK_FIELDS.has(key)) {
      const normNext = typeof nextVal === 'string' ? nextVal : '';
      const normCur = typeof currentVal === 'string' ? currentVal : '';
      if (normNext !== normCur) {
        changedFields[key] = nextVal;
      }
      continue;
    }

    if (nextVal !== currentVal) {
      changedFields[key] = nextVal;
    }
  }

  return {
    changedFields,
    hasChanges: Object.keys(changedFields).length > 0,
  };
}

/**
 * Compares the Project edit modal form state against the persisted Project record.
 */
export function hasProjectFormChanges(
  project: Project | null | undefined,
  form: ProjectFormComparable
): boolean {
  if (!project) return false;
  if (form.name.trim() !== (project.name || '').trim()) return true;
  if (form.description.trim() !== (project.description || '').trim()) return true;
  if (form.color !== project.color) return true;
  if (form.priority !== project.priority) return true;
  if (form.status !== project.status) return true;
  if ((form.startDate || '') !== (project.startDate || '')) return true;
  if ((form.deadline || '') !== (project.deadline || '')) return true;
  return false;
}
