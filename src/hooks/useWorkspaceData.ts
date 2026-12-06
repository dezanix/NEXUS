import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { logHydrationPhase } from '../lib/hydrationLogger';
import { normalizeWorkspaceRole } from '../lib/rbac';
import { classifyWorkspaceError } from '../lib/workspaceErrors';
import { buildWorkspaceRelationalJoin } from '../lib/workspaceJoin';
import type {
  ActivityLog,
  Board,
  Column,
  DashboardWidget,
  Invitation,
  JoinedProject,
  JoinedTask,
  Label,
  Project,
  Task,
  UserWorkspaceLink,
  Workspace,
  WorkspaceDataError,
  WorkspaceHydrationTrace,
  WorkspaceMember,
} from '../types/nexus';

const REQUIRED_STREAMS = [
  'workspaces',
  'members',
  'invitations',
  'labels',
  'projects',
  'boards',
  'columns',
  'tasks',
  'activity',
  'widgets',
] as const;

type StreamName = (typeof REQUIRED_STREAMS)[number];

export interface UseWorkspaceDataParams {
  authReady: boolean;
  user: User | null;
  activeWorkspaceId: string | null;
  workspacesIndexLoaded: boolean;
  workspaces: UserWorkspaceLink[];
  syncRevision?: number;
}

export interface UseWorkspaceDataResult {
  activeWorkspace: Workspace | null;
  members: WorkspaceMember[];
  invitations: Invitation[];
  labels: Label[];
  projects: Project[];
  boards: Board[];
  columns: Column[];
  tasks: Task[];
  activityLogs: ActivityLog[];
  widgets: DashboardWidget[];
  membersByUid: Record<string, WorkspaceMember>;
  projectsById: Record<string, Project>;
  joinedProjects: JoinedProject[];
  joinedTasks: JoinedTask[];
  hydratedWorkspaceId: string | null;
  loading: boolean;
  error: WorkspaceDataError | null;
  hydrationTrace: WorkspaceHydrationTrace;
}

interface BackendHydrateResponse {
  workspaceId: string;
  workspace: Workspace | null;
  members: WorkspaceMember[];
  invitations: Invitation[];
  labels: Label[];
  projects: Project[];
  boards: Board[];
  columns: Column[];
  tasks: Task[];
  activityLogs: ActivityLog[];
  widgets: DashboardWidget[];
  meta?: {
    durationMs?: number;
  };
}

export function useWorkspaceData(params: UseWorkspaceDataParams): UseWorkspaceDataResult {
  const { authReady, user, activeWorkspaceId, workspacesIndexLoaded, workspaces, syncRevision = 0 } = params;

  const [rawWorkspace, setRawWorkspace] = useState<Workspace | null>(null);
  const [rawMembers, setRawMembers] = useState<WorkspaceMember[]>([]);
  const [rawInvitations, setRawInvitations] = useState<Invitation[]>([]);
  const [rawLabels, setRawLabels] = useState<Label[]>([]);
  const [rawProjects, setRawProjects] = useState<Project[]>([]);
  const [rawBoards, setRawBoards] = useState<Board[]>([]);
  const [rawColumns, setRawColumns] = useState<Column[]>([]);
  const [rawTasks, setRawTasks] = useState<Task[]>([]);
  const [rawActivity, setRawActivity] = useState<ActivityLog[]>([]);
  const [rawWidgets, setRawWidgets] = useState<DashboardWidget[]>([]);

  const [hydratedWorkspaceId, setHydratedWorkspaceId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<WorkspaceDataError | null>(null);
  const [trace, setTrace] = useState<WorkspaceHydrationTrace>({
    workspaceId: null,
    source: 'none',
    settledStreams: [],
    counts: { members: 0, projects: 0, boards: 0, columns: 0, tasks: 0 },
  });

  const requestSeqRef = useRef(0);

  useEffect(() => {
    const resetEntities = () => {
      setRawWorkspace(null);
      setRawMembers([]);
      setRawInvitations([]);
      setRawLabels([]);
      setRawProjects([]);
      setRawBoards([]);
      setRawColumns([]);
      setRawTasks([]);
      setRawActivity([]);
      setRawWidgets([]);
    };

    if (!authReady || !user || !activeWorkspaceId) {
      resetEntities();
      setHydratedWorkspaceId(null);
      setLoading(false);
      setError(null);
      setTrace({
        workspaceId: null,
        source: 'none',
        settledStreams: [],
        counts: { members: 0, projects: 0, boards: 0, columns: 0, tasks: 0 },
      });
      return;
    }

    if (workspacesIndexLoaded && !workspaces.some((w) => w.workspaceId === activeWorkspaceId)) {
      logHydrationPhase('workspace:membership_missing', {
        level: 'warn',
        workspaceId: activeWorkspaceId,
        uid: user.uid,
        details: {
          indexedWorkspacesCount: workspaces.length,
        },
      });
      resetEntities();
      setHydratedWorkspaceId(null);
      setLoading(false);
      setError({
        code: 'NOT_MEMBER',
        message: 'You are not an active member of the selected workspace.',
        path: `workspaces/${activeWorkspaceId}`,
        retryable: false,
      });
      return;
    }

    const seq = ++requestSeqRef.current;
    const startedAt = performance.now();
    const uid = user.uid;
    const wsId = activeWorkspaceId;
    const abortController = new AbortController();

    // Clear previous workspace data immediately so stale workspace entities never leak across context switches
    resetEntities();
    setHydratedWorkspaceId(null);
    setLoading(true);
    setError(null);

    const settledStreams = new Set<StreamName>();
    let backendHydrated = false;
    let backendDurationMs: number | undefined;

    logHydrationPhase('workspace:hydration_start', {
      workspaceId: wsId,
      uid,
      details: {
        syncRevision,
        workspacesIndexLoaded,
      },
    });

    const isStale = () => seq !== requestSeqRef.current || abortController.signal.aborted;

    const updateTraceState = (sourceOverride?: WorkspaceHydrationTrace['source']) => {
      if (isStale()) return;
      const settledList = Array.from(settledStreams);
      const source: WorkspaceHydrationTrace['source'] =
        sourceOverride ||
        (backendHydrated && settledList.length === REQUIRED_STREAMS.length
          ? 'hybrid'
          : backendHydrated
            ? 'backend_join'
            : settledList.length > 0
              ? 'firestore_streams'
              : 'none');

      setTrace((prev) => ({
        workspaceId: wsId,
        source,
        backendDurationMs: backendDurationMs ?? prev.backendDurationMs,
        streamsDurationMs:
          settledList.length === REQUIRED_STREAMS.length
            ? Math.round(performance.now() - startedAt)
            : prev.streamsDurationMs,
        settledStreams: settledList,
        counts: prev.counts,
      }));
    };

    const markStreamSettled = (streamName: StreamName, docCount: number) => {
      if (isStale()) return;
      settledStreams.add(streamName);
      const elapsedMs = performance.now() - startedAt;

      logHydrationPhase(`workspace:stream_settled:${streamName}`, {
        level: 'debug',
        workspaceId: wsId,
        uid,
        elapsedMs,
        details: {
          docCount,
          settledCount: settledStreams.size,
          totalStreams: REQUIRED_STREAMS.length,
        },
      });

      if (REQUIRED_STREAMS.every((s) => settledStreams.has(s))) {
        setHydratedWorkspaceId(wsId);
        setLoading(false);
        logHydrationPhase('workspace:streams_complete', {
          workspaceId: wsId,
          uid,
          elapsedMs,
          details: {
            backendHydrated,
          },
        });
      }
      updateTraceState();
    };

    const handleStreamError = (streamName: StreamName, err: unknown, path: string) => {
      if (isStale()) return;
      const classified = classifyWorkspaceError(err, path);
      logHydrationPhase(`workspace:stream_error:${streamName}`, {
        level: 'error',
        workspaceId: wsId,
        uid,
        elapsedMs: performance.now() - startedAt,
        details: {
          code: classified.code,
          message: classified.message,
          path,
        },
      });
      setError((prev) => prev || classified);
      setLoading(false);
      settledStreams.add(streamName);
      updateTraceState();
    };

    // Layer A: Unified backend relational join query (/api/workspaces/:workspaceId/hydrate)
    void (async () => {
      const joinStart = performance.now();
      try {
        logHydrationPhase('workspace:backend_join_start', { workspaceId: wsId, uid });
        const token = await user.getIdToken();
        if (isStale()) return;

        const resp = await fetch(`/api/workspaces/${encodeURIComponent(wsId)}/hydrate`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: abortController.signal,
        });

        if (isStale()) return;
        backendDurationMs = Math.round(performance.now() - joinStart);

        if (!resp.ok) {
          const payload = (await resp.json().catch(() => null)) as { error?: string } | null;
          const errMsg = payload?.error || `Backend hydration returned HTTP ${resp.status}`;
          logHydrationPhase('workspace:backend_join_failed', {
            level: resp.status === 403 || resp.status === 404 ? 'warn' : 'debug',
            workspaceId: wsId,
            uid,
            elapsedMs: backendDurationMs,
            details: { status: resp.status, error: errMsg },
          });
          if (resp.status === 403 || resp.status === 404) {
            setError((prev) => prev || classifyWorkspaceError(new Error(errMsg), `workspaces/${wsId}`));
            setLoading(false);
          }
          return;
        }

        const data = (await resp.json()) as BackendHydrateResponse;
        if (isStale() || data.workspaceId !== wsId) return;

        backendHydrated = true;
        // Hydrate any collection whose real-time Firestore stream has not yet emitted
        if (!settledStreams.has('workspaces') && data.workspace) {
          setRawWorkspace(data.workspace);
        }
        if (!settledStreams.has('members')) {
          setRawMembers(
            (data.members || [])
              .filter((m) => m.workspaceId === wsId)
              .map((m) => ({ ...m, role: normalizeWorkspaceRole(m.role) }))
          );
        }
        if (!settledStreams.has('invitations')) {
          setRawInvitations((data.invitations || []).filter((i) => i.workspaceId === wsId));
        }
        if (!settledStreams.has('labels')) {
          setRawLabels((data.labels || []).filter((l) => l.workspaceId === wsId));
        }
        if (!settledStreams.has('projects')) {
          setRawProjects((data.projects || []).filter((p) => p.workspaceId === wsId));
        }
        if (!settledStreams.has('boards')) {
          setRawBoards((data.boards || []).filter((b) => b.workspaceId === wsId));
        }
        if (!settledStreams.has('columns')) {
          setRawColumns((data.columns || []).filter((c) => c.workspaceId === wsId));
        }
        if (!settledStreams.has('tasks')) {
          setRawTasks((data.tasks || []).filter((t) => t.workspaceId === wsId));
        }
        if (!settledStreams.has('activity')) {
          setRawActivity((data.activityLogs || []).filter((a) => a.workspaceId === wsId));
        }
        if (!settledStreams.has('widgets')) {
          setRawWidgets((data.widgets || []).filter((w) => w.workspaceId === wsId));
        }

        setHydratedWorkspaceId(wsId);
        setLoading(false);

        logHydrationPhase('workspace:backend_join_complete', {
          workspaceId: wsId,
          uid,
          elapsedMs: backendDurationMs,
          details: {
            members: data.members?.length ?? 0,
            projects: data.projects?.length ?? 0,
            boards: data.boards?.length ?? 0,
            columns: data.columns?.length ?? 0,
            tasks: data.tasks?.length ?? 0,
            serverDurationMs: data.meta?.durationMs,
          },
        });
        updateTraceState('backend_join');
      } catch (err) {
        if (abortController.signal.aborted || isStale()) return;
        logHydrationPhase('workspace:backend_join_error_fallback_to_streams', {
          level: 'warn',
          workspaceId: wsId,
          uid,
          elapsedMs: performance.now() - joinStart,
          details: {
            error: err instanceof Error ? err.message : String(err),
          },
        });
      }
    })();

    // Layer B: Real-time Firestore onSnapshot listeners strictly isolated to workspaceId & memberUids
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'workspaces'), where('memberUids', 'array-contains', uid)),
        (snap) => {
          if (isStale()) return;
          const found = snap.docs.find((d) => d.id === wsId);
          setRawWorkspace(found ? ({ id: found.id, ...(found.data() as Omit<Workspace, 'id'>) }) : null);
          markStreamSettled('workspaces', found ? 1 : 0);
        },
        (err) => handleStreamError('workspaces', err, `workspaces/${wsId}`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `workspaces/${wsId}/members`), where('memberUids', 'array-contains', uid)),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => {
              const data = d.data() as Omit<WorkspaceMember, 'id'>;
              return { id: d.id, ...data, role: normalizeWorkspaceRole(data.role) };
            })
            .filter((m) => m.workspaceId === wsId);
          setRawMembers(list);
          markStreamSettled('members', list.length);
        },
        (err) => handleStreamError('members', err, `workspaces/${wsId}/members`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `workspaces/${wsId}/invitations`), where('memberUids', 'array-contains', uid)),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Invitation, 'id'>) }))
            .filter((i) => i.workspaceId === wsId);
          setRawInvitations(list);
          markStreamSettled('invitations', list.length);
        },
        (err) => handleStreamError('invitations', err, `workspaces/${wsId}/invitations`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `workspaces/${wsId}/labels`), where('memberUids', 'array-contains', uid)),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Label, 'id'>) }))
            .filter((l) => l.workspaceId === wsId);
          setRawLabels(list);
          markStreamSettled('labels', list.length);
        },
        (err) => handleStreamError('labels', err, `workspaces/${wsId}/labels`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `workspaces/${wsId}/projects`), where('memberUids', 'array-contains', uid)),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Project, 'id'>) }))
            .filter((p) => p.workspaceId === wsId);
          setRawProjects(list);
          markStreamSettled('projects', list.length);
        },
        (err) => handleStreamError('projects', err, `workspaces/${wsId}/projects`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `workspaces/${wsId}/boards`), where('memberUids', 'array-contains', uid)),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Board, 'id'>) }))
            .filter((b) => b.workspaceId === wsId)
            .sort((a, b) => a.position - b.position);
          setRawBoards(list);
          markStreamSettled('boards', list.length);
        },
        (err) => handleStreamError('boards', err, `workspaces/${wsId}/boards`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `workspaces/${wsId}/columns`), where('memberUids', 'array-contains', uid)),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Column, 'id'>) }))
            .filter((c) => c.workspaceId === wsId)
            .sort((a, b) => a.position - b.position);
          setRawColumns(list);
          markStreamSettled('columns', list.length);
        },
        (err) => handleStreamError('columns', err, `workspaces/${wsId}/columns`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `workspaces/${wsId}/tasks`), where('memberUids', 'array-contains', uid)),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Task, 'id'>) }))
            .filter((t) => t.workspaceId === wsId)
            .sort((a, b) => a.position - b.position);
          setRawTasks(list);
          markStreamSettled('tasks', list.length);
        },
        (err) => handleStreamError('tasks', err, `workspaces/${wsId}/tasks`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, `workspaces/${wsId}/activity`),
          where('memberUids', 'array-contains', uid),
          orderBy('createdAt', 'desc'),
          limit(60)
        ),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) }))
            .filter((a) => a.workspaceId === wsId);
          setRawActivity(list);
          markStreamSettled('activity', list.length);
        },
        (err) => handleStreamError('activity', err, `workspaces/${wsId}/activity`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `workspaces/${wsId}/widgets`), where('userId', '==', uid)),
        (snap) => {
          if (isStale()) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<DashboardWidget, 'id'>) }))
            .filter((w) => w.workspaceId === wsId)
            .sort((a, b) => a.position - b.position);
          setRawWidgets(list);
          markStreamSettled('widgets', list.length);
        },
        (err) => handleStreamError('widgets', err, `workspaces/${wsId}/widgets`)
      )
    );

    return () => {
      abortController.abort();
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user, activeWorkspaceId, workspacesIndexLoaded, workspaces, syncRevision]);

  // Relational join & workspaceId data isolation barrier
  const joined = useMemo(() => {
    return buildWorkspaceRelationalJoin({
      workspaceId: activeWorkspaceId || '',
      workspace: rawWorkspace,
      members: rawMembers,
      invitations: rawInvitations,
      labels: rawLabels,
      projects: rawProjects,
      boards: rawBoards,
      columns: rawColumns,
      tasks: rawTasks,
      activityLogs: rawActivity,
      widgets: rawWidgets,
    });
  }, [
    activeWorkspaceId,
    rawWorkspace,
    rawMembers,
    rawInvitations,
    rawLabels,
    rawProjects,
    rawBoards,
    rawColumns,
    rawTasks,
    rawActivity,
    rawWidgets,
  ]);

  const hydrationTrace: WorkspaceHydrationTrace = useMemo(
    () => ({
      ...trace,
      counts: {
        members: joined.members.length,
        projects: joined.projects.length,
        boards: joined.boards.length,
        columns: joined.columns.length,
        tasks: joined.tasks.length,
      },
    }),
    [trace, joined.members.length, joined.projects.length, joined.boards.length, joined.columns.length, joined.tasks.length]
  );

  return {
    activeWorkspace: joined.workspace,
    members: joined.members,
    invitations: joined.invitations,
    labels: joined.labels,
    projects: joined.projects,
    boards: joined.boards,
    columns: joined.columns,
    tasks: joined.tasks,
    activityLogs: joined.activityLogs,
    widgets: joined.widgets,
    membersByUid: joined.membersByUid,
    projectsById: joined.projectsById,
    joinedProjects: joined.joinedProjects,
    joinedTasks: joined.joinedTasks,
    hydratedWorkspaceId,
    loading,
    error,
    hydrationTrace,
  };
}
