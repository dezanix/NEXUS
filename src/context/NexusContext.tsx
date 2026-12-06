import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { collection, onSnapshot, orderBy, query, where, limit } from 'firebase/firestore';
import { useWorkspaceData } from '../hooks/useWorkspaceData';
import { auth, db } from '../lib/firebase';
import {
  sendPasswordResetAuth,
  signInWithEmailAuth,
  signInWithGoogleAuth,
  signUpWithEmailAuth,
  type AuthActionResult,
} from '../lib/auth/authClient';
import {
  clearGuestSandbox,
  getGuestSandboxSnapshot,
  guestMarkAllNotificationsRead,
  guestMarkNotificationRead,
  initGuestSandbox,
  restoreGuestSandbox,
  subscribeGuestSandbox,
  type GuestSandboxState,
} from '../lib/guestSandbox';
import { buildWorkspaceRelationalJoin } from '../lib/workspaceJoin';
import { logHydrationPhase } from '../lib/hydrationLogger';
import {
  createWorkspaceWithStarterData,
  syncUserProfileOnLogin,
  syncWorkspaceMemberAccess,
  updateUserPrivateSettings,
} from '../lib/nexusService';
import {
  canAccess as evaluateRoleAccess,
  evaluateAccess,
  getWorkspaceCapabilityList,
  hasCapability as roleHasCapability,
  normalizeWorkspaceRole,
  type AccessAction,
  type AccessContext,
  type AccessScope,
  type WorkspaceCapability,
} from '../lib/auth/rbac';
import { disconnectSocket, getSocket } from '../lib/socket';
import { createId } from '../lib/utils';
import { classifyWorkspaceError, extractActionErrorMessage } from '../lib/workspaceErrors';
import type {
  ActivityLog,
  AppView,
  Board,
  Column,
  DashboardWidget,
  Invitation,
  JoinedProject,
  JoinedTask,
  Label,
  LiveCursor,
  NotificationItem,
  PeerPresence,
  Project,
  Task,
  ThemePreference,
  ToastMessage,
  UserInvitationRecord,
  UserPrivate,
  UserPublic,
  UserWorkspaceLink,
  Workspace,
  WorkspaceDataError,
  WorkspaceHydrationTrace,
  WorkspaceMember,
  WorkspaceRole,
} from '../types/nexus';

interface ConfirmState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

export interface AccessDeniedNotice {
  id: string;
  action: AccessAction;
  scope: AccessScope;
  role: WorkspaceRole;
  reason: string;
  timestamp: number;
}

interface NexusContextValue {
  authReady: boolean;
  user: User | null;
  isGuestMode: boolean;
  guestId: string | null;
  actorUid: string | null;
  actorDisplayName: string;
  actorEmail: string | null;
  enterGuestMode: () => void;
  exitGuestMode: () => void;
  publicProfile: UserPublic | null;
  privateProfile: UserPrivate | null;
  isAdmin: boolean;
  authError: string | null;
  signInWithGoogle: (rememberMe?: boolean) => Promise<void>;
  signInWithEmail: (params: {
    email: string;
    password: string;
    rememberMe?: boolean;
  }) => Promise<AuthActionResult<User>>;
  signUpWithEmail: (params: {
    displayName: string;
    email: string;
    password: string;
    rememberMe?: boolean;
  }) => Promise<AuthActionResult<User>>;
  sendPasswordReset: (email: string) => Promise<AuthActionResult<void>>;
  logout: () => Promise<void>;
  requestLogout: () => void;
  refreshProfile: () => Promise<void>;
  markGuestNotificationRead: (id: string, nextRead: boolean) => void;
  markAllGuestNotificationsRead: () => void;

  workspaces: UserWorkspaceLink[];
  workspacesLoaded: boolean;
  activeWorkspaceId: string | null;
  activeWorkspace: Workspace | null;
  setActiveWorkspaceId: (id: string) => void;
  myWorkspaceRole: WorkspaceRole;
  isWorkspaceMember: boolean;
  capabilities: WorkspaceCapability[];
  hasCapability: (capability: WorkspaceCapability, ctx?: AccessContext) => boolean;
  canAccess: (action: AccessAction, scope?: AccessScope, ctx?: AccessContext) => boolean;
  guardAccess: (
    action: AccessAction,
    scope?: AccessScope,
    ctx?: AccessContext & { customDeniedMessage?: string }
  ) => boolean;
  accessDeniedNotice: AccessDeniedNotice | null;
  dismissAccessDeniedNotice: () => void;

  members: WorkspaceMember[];
  membersByUid: Record<string, WorkspaceMember>;
  invitations: Invitation[];
  pendingInvitations: UserInvitationRecord[];
  inviteTokenParam: string | null;
  clearInviteTokenParam: () => void;
  labels: Label[];
  projects: Project[];
  joinedProjects: JoinedProject[];
  boards: Board[];
  columns: Column[];
  tasks: Task[];
  joinedTasks: JoinedTask[];
  activityLogs: ActivityLog[];
  widgets: DashboardWidget[];
  notifications: NotificationItem[];
  workspaceDataLoading: boolean;
  workspaceDataError: WorkspaceDataError | null;
  hydrationTrace: WorkspaceHydrationTrace;
  retryWorkspaceSync: () => void;

  activeView: AppView;
  setActiveView: (view: AppView) => void;
  selectedProjectId: string | null;
  setSelectedProjectId: (id: string | null) => void;
  selectedBoardId: string | null;
  setSelectedBoardId: (id: string | null) => void;
  inspectedTaskId: string | null;
  setInspectedTaskId: (id: string | null) => void;

  // Theme & Accessibility
  effectiveTheme: 'dark' | 'light';
  setTheme: (theme: ThemePreference) => Promise<void>;
  reducedMotion: boolean;
  setReducedMotion: (v: boolean) => Promise<void>;
  highContrast: boolean;
  setHighContrast: (v: boolean) => Promise<void>;
  keyboardShortcutsEnabled: boolean;
  setKeyboardShortcutsEnabled: (v: boolean) => Promise<void>;

  // Real-time Socket.IO
  socketConnected: boolean;
  peers: PeerPresence[];
  cursors: Record<string, LiveCursor>;
  emitCursorMove: (boardId: string, x: number, y: number) => void;
  broadcastWorkspaceEvent: (event: {
    type: string;
    summary?: string;
    boardId?: string;
    taskId?: string;
    payload?: Record<string, unknown>;
  }) => void;

  // Global UX controls
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  confirmDialog: ConfirmState | null;
  requestConfirm: (config: Omit<ConfirmState, 'open'>) => void;
  closeConfirm: () => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  shortcutsModalOpen: boolean;
  setShortcutsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  createWorkspace: (name: string, description?: string, withStarterProject?: boolean) => Promise<string>;
}

const NexusContext = createContext<NexusContextValue | null>(null);
const AUTH_SYNC_CHANNEL = 'nexus_auth_sync';
const AUTH_LOGOUT_KEY = 'nexus_logout_ts';

export function NexusProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isGuestMode, setIsGuestMode] = useState(false);
  const [guestSnapshot, setGuestSnapshot] = useState<GuestSandboxState | null>(null);
  const [publicProfile, setPublicProfile] = useState<UserPublic | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivate | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [workspaces, setWorkspaces] = useState<UserWorkspaceLink[]>([]);
  const [workspacesIndexLoaded, setWorkspacesIndexLoaded] = useState(false);
  const [workspacesIndexError, setWorkspacesIndexError] = useState<WorkspaceDataError | null>(null);
  const [hasCompletedInitialHydration, setHasCompletedInitialHydration] = useState(false);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string | null>(null);

  const [pendingInvitations, setPendingInvitations] = useState<UserInvitationRecord[]>([]);
  const [inviteTokenParam, setInviteTokenParam] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('invite');
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [syncRevision, setSyncRevision] = useState(0);

  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);

  const [socketConnected, setSocketConnected] = useState(false);
  const [peers, setPeers] = useState<PeerPresence[]>([]);
  const [cursors, setCursors] = useState<Record<string, LiveCursor>>({});

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [accessDeniedNotice, setAccessDeniedNotice] = useState<AccessDeniedNotice | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : true
  );

  const lastCursorSentRef = useRef(0);
  const prevUidRef = useRef<string | null>(null);
  const reconciledSyncKeyRef = useRef<string | null>(null);
  const activeWorkspaceIdRef = useRef<string | null>(null);
  const authStartedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    activeWorkspaceIdRef.current = activeWorkspaceId;
  }, [activeWorkspaceId]);

  const clearSessionState = useCallback(() => {
    setPublicProfile(null);
    setPrivateProfile(null);
    setIsAdmin(false);
    setWorkspaces([]);
    setWorkspacesIndexLoaded(false);
    setWorkspacesIndexError(null);
    setHasCompletedInitialHydration(false);
    setActiveWorkspaceIdState(null);
    setPendingInvitations([]);
    setNotifications([]);
    setSelectedProjectId(null);
    setSelectedBoardId(null);
    setInspectedTaskId(null);
    setPeers([]);
    setCursors({});
    setToasts([]);
    setAccessDeniedNotice(null);
    setCommandPaletteOpen(false);
    setShortcutsModalOpen(false);
    reconciledSyncKeyRef.current = null;
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = createId('tst');
    setToasts((prev) => [...prev.slice(-4), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismissAccessDeniedNotice = useCallback(() => {
    setAccessDeniedNotice(null);
  }, []);

  const requestConfirm = useCallback((config: Omit<ConfirmState, 'open'>) => {
    setConfirmDialog({ ...config, open: true });
  }, []);

  const closeConfirm = useCallback(() => {
    setConfirmDialog(null);
  }, []);

  const clearInviteTokenParam = useCallback(() => {
    setInviteTokenParam(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('invite')) {
        url.searchParams.delete('invite');
        window.history.replaceState({}, '', url.toString());
      }
    }
  }, []);

  const retryWorkspaceSync = useCallback(() => {
    setWorkspacesIndexError(null);
    setSyncRevision((r) => r + 1);
  }, []);

  // System color-scheme watcher
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Subscribe to reactive Guest Sandbox updates
  useEffect(() => {
    const unsub = subscribeGuestSandbox((next) => {
      setGuestSnapshot(next ? { ...next } : null);
    });
    return () => unsub();
  }, []);

  const guestActive = isGuestMode && !user && guestSnapshot !== null;
  const effectivePublicProfile = guestActive ? guestSnapshot.publicProfile : publicProfile;
  const effectivePrivateProfile = guestActive ? guestSnapshot.privateProfile : privateProfile;
  const themePref: ThemePreference = effectivePrivateProfile?.themePreference || 'DARK';
  const effectiveTheme: 'dark' | 'light' =
    themePref === 'SYSTEM' ? (systemPrefersDark ? 'dark' : 'light') : themePref === 'DARK' ? 'dark' : 'light';
  const reducedMotion = Boolean(effectivePrivateProfile?.reducedMotion);
  const highContrast = Boolean(effectivePrivateProfile?.highContrast);
  const keyboardShortcutsEnabled = effectivePrivateProfile?.keyboardShortcuts !== false;

  // Apply root theme & accessibility classes cleanly
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', effectiveTheme === 'dark');
    root.classList.toggle('reduce-motion', reducedMotion);
    root.classList.toggle('high-contrast', highContrast);
  }, [effectiveTheme, reducedMotion, highContrast]);

  // Multi-tab logout synchronization
  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      channel.onmessage = (event) => {
        if (event.data?.type === 'SIGNED_OUT' && auth.currentUser) {
          disconnectSocket();
          void signOut(auth);
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === AUTH_LOGOUT_KEY && auth.currentUser) {
        disconnectSocket();
        void signOut(auth);
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      channel?.close();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Auth listener with full stale-state clearing on user/account switch
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      const nextUid = nextUser?.uid || null;
      if (prevUidRef.current !== nextUid) {
        logHydrationPhase('auth:user_changed', {
          uid: nextUid,
          details: { previousUid: prevUidRef.current },
        });
        clearSessionState();
        prevUidRef.current = nextUid;
      }

      setUser(nextUser);
      if (!nextUser) {
        disconnectSocket();
        if (prevUidRef.current === null) {
          const restored = restoreGuestSandbox();
          if (restored) {
            setGuestSnapshot({ ...restored });
            setIsGuestMode(true);
            setActiveWorkspaceIdState((prev) =>
              prev && restored.workspaces.some((w) => w.id === prev)
                ? prev
                : restored.workspaces[0]?.id || null
            );
          }
        }
        setAuthReady(true);
        return;
      }

      clearGuestSandbox();
      setIsGuestMode(false);
      setGuestSnapshot(null);

      authStartedAtRef.current = Date.now();
      logHydrationPhase('auth:sync_profile_start', { uid: nextUser.uid });

      try {
        const synced = await syncUserProfileOnLogin(nextUser);
        if (prevUidRef.current !== nextUser.uid) return;
        setPublicProfile(synced.publicProfile);
        setPrivateProfile(synced.privateProfile);
        setIsAdmin(synced.isAdmin);
        setAuthError(null);
        logHydrationPhase('auth:sync_profile_complete', {
          uid: nextUser.uid,
          elapsedMs: Date.now() - authStartedAtRef.current,
          details: { isAdmin: synced.isAdmin },
        });
      } catch (err) {
        logHydrationPhase('auth:sync_profile_error', {
          level: 'error',
          uid: nextUser.uid,
          elapsedMs: Date.now() - authStartedAtRef.current,
          details: { message: extractActionErrorMessage(err) },
        });
        setAuthError(extractActionErrorMessage(err, 'Failed to initialize user profile.'));
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [clearSessionState]);

  const refreshProfile = useCallback(async () => {
    if (guestActive) {
      const snap = getGuestSandboxSnapshot();
      setGuestSnapshot(snap ? { ...snap } : null);
      return;
    }
    if (!user) return;
    const synced = await syncUserProfileOnLogin(user);
    setPublicProfile(synced.publicProfile);
    setPrivateProfile(synced.privateProfile);
    setIsAdmin(synced.isAdmin);
  }, [guestActive, user]);

  const signInWithGoogle = useCallback(
    async (rememberMe = true) => {
      setAuthError(null);
      const res = await signInWithGoogleAuth(rememberMe);
      if (!res.ok) {
        const msg = res.error || 'Sign-in cancelled or blocked.';
        setAuthError(msg);
        pushToast({ title: 'Authentication failed', description: msg, tone: 'error' });
      }
    },
    [pushToast]
  );

  const signInWithEmail = useCallback(
    async (params: { email: string; password: string; rememberMe?: boolean }) => {
      setAuthError(null);
      const res = await signInWithEmailAuth(params);
      if (!res.ok && res.error) {
        setAuthError(res.error);
      } else if (res.ok && res.needsEmailVerification) {
        pushToast({
          title: 'Email verification pending',
          description: 'Please verify your inbox link so workspace writes are authorized.',
          tone: 'warning',
        });
      }
      return res;
    },
    [pushToast]
  );

  const signUpWithEmail = useCallback(
    async (params: {
      displayName: string;
      email: string;
      password: string;
      rememberMe?: boolean;
    }) => {
      setAuthError(null);
      const res = await signUpWithEmailAuth(params);
      if (!res.ok && res.error) {
        setAuthError(res.error);
      } else if (res.ok) {
        pushToast({
          title: 'Account created',
          description: res.needsEmailVerification
            ? 'Check your email for a verification link to unlock full workspace writes.'
            : 'Welcome to NEXUS.',
          tone: 'success',
        });
      }
      return res;
    },
    [pushToast]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);
    return sendPasswordResetAuth(email);
  }, []);

  const enterGuestMode = useCallback(() => {
    const snap = initGuestSandbox();
    setAuthError(null);
    setGuestSnapshot({ ...snap });
    setIsGuestMode(true);
    setActiveWorkspaceIdState(snap.workspaces[0]?.id || null);
    setSelectedProjectId(snap.projects[0]?.id || null);
    setSelectedBoardId(snap.boards[0]?.id || null);
    setInspectedTaskId(null);
    setActiveView('dashboard');
    pushToast({
      title: `Guest Session Active (${snap.guestId})`,
      description:
        'Full interactive test mode enabled — create tasks, drag boards, invite teammates, or sign in anytime.',
      tone: 'success',
    });
  }, [pushToast]);

  const exitGuestMode = useCallback(() => {
    clearGuestSandbox();
    setIsGuestMode(false);
    setGuestSnapshot(null);
    clearSessionState();
  }, [clearSessionState]);

  const markGuestNotificationRead = useCallback((id: string, nextRead: boolean) => {
    guestMarkNotificationRead(id, nextRead);
  }, []);

  const markAllGuestNotificationsRead = useCallback(() => {
    guestMarkAllNotificationsRead();
  }, []);

  // Never clears auth/user state prior to signOut completion
  const logout = useCallback(async () => {
    await signOut(auth);
    disconnectSocket();
    clearSessionState();
    setUser(null);
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      ch.postMessage({ type: 'SIGNED_OUT', ts: Date.now() });
      ch.close();
    }
    try {
      localStorage.setItem(AUTH_LOGOUT_KEY, String(Date.now()));
    } catch {
      // Ignore storage quota errors
    }
  }, [clearSessionState]);

  const requestLogout = useCallback(() => {
    requestConfirm({
      title: 'Are you sure you want to sign out?',
      description: 'You will be signed out of your account and will need to log in again to continue.',
      confirmLabel: 'Sign Out',
      cancelLabel: 'Cancel',
      busyLabel: 'Signing out...',
      destructive: true,
      onConfirm: async () => {
        try {
          await logout();
        } catch (err) {
          const msg = extractActionErrorMessage(err, 'Unable to sign out right now. Please try again.');
          pushToast({ title: 'Sign out failed', description: msg, tone: 'error' });
          throw new Error(msg);
        }
      },
    });
  }, [logout, pushToast, requestConfirm]);

  // Listen to user's workspaces index, incoming email invitations, & notifications
  useEffect(() => {
    if (!authReady || !user) return;

    const indexStart = Date.now();
    logHydrationPhase('user_workspaces:listener_attach', { uid: user.uid });

    const wsQuery = query(collection(db, 'user_workspaces'), where('uid', '==', user.uid));
    const unsubWs = onSnapshot(
      wsQuery,
      (snap) => {
        const links = snap.docs.map((d) => {
          const raw = d.data() as Omit<UserWorkspaceLink, 'id'>;
          return {
            id: d.id,
            ...raw,
            role: normalizeWorkspaceRole(raw.role),
          };
        });
        setWorkspaces(links);
        setWorkspacesIndexLoaded(true);

        const currentPrev = activeWorkspaceIdRef.current;
        if (currentPrev && !links.some((l) => l.workspaceId === currentPrev) && links.length > 0) {
          pushToast({
            title: 'Workspace access updated',
            description: 'Switched to an active workspace because access to the previous workspace ended.',
            tone: 'warning',
          });
        }

        const nextSelected =
          currentPrev && links.some((l) => l.workspaceId === currentPrev)
            ? currentPrev
            : links[0]?.workspaceId || null;

        logHydrationPhase('user_workspaces:index_snapshot', {
          uid: user.uid,
          workspaceId: nextSelected,
          elapsedMs: Date.now() - indexStart,
          details: {
            linkCount: links.length,
            note: nextSelected
              ? 'Deferring workspacesLoaded=true until useWorkspaceData finishes relational hydration.'
              : 'No workspace links present; workspacesLoaded can resolve immediately.',
          },
        });

        setActiveWorkspaceIdState(nextSelected);
      },
      (err) => {
        const classified = classifyWorkspaceError(err, 'user_workspaces');
        logHydrationPhase('user_workspaces:index_error', {
          level: 'error',
          uid: user.uid,
          elapsedMs: Date.now() - indexStart,
          details: { code: classified.code, message: classified.message },
        });
        setWorkspacesIndexLoaded(true);
        setWorkspacesIndexError(classified);
      }
    );

    const notifQuery = query(
      collection(db, 'notifications'),
      where('recipientId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const unsubNotif = onSnapshot(
      notifQuery,
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NotificationItem, 'id'>),
        }));
        setNotifications(items);
      },
      (err) => {
        const classified = classifyWorkspaceError(err, 'notifications');
        pushToast({
          title: 'Notification sync warning',
          description: classified.message,
          tone: 'warning',
        });
      }
    );

    let unsubInvites: () => void = () => {};
    if (user.email) {
      const invQuery = query(
        collection(db, 'user_invitations'),
        where('email', '==', user.email.trim().toLowerCase())
      );
      unsubInvites = onSnapshot(
        invQuery,
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<UserInvitationRecord, 'id'>) }))
            .sort((a, b) => Date.parse(b.expiresAtIso || '') - Date.parse(a.expiresAtIso || ''));
          setPendingInvitations(items);
        },
        () => {
          // Do not break workspace usage if invitation listener errors transiently
        }
      );
    }

    return () => {
      unsubWs();
      unsubNotif();
      unsubInvites();
    };
  }, [authReady, user, syncRevision, pushToast]);

  // Relational workspace data & join hydration hook (strictly isolated by workspaceId)
  const {
    activeWorkspace,
    members,
    membersByUid,
    invitations,
    labels,
    projects,
    joinedProjects,
    boards,
    columns,
    tasks,
    joinedTasks,
    activityLogs,
    widgets,
    hydratedWorkspaceId,
    loading: relationalLoading,
    error: relationalError,
    hydrationTrace,
  } = useWorkspaceData({
    authReady,
    user,
    activeWorkspaceId,
    workspacesIndexLoaded,
    workspaces,
    syncRevision,
  });

  const workspaceDataError = workspacesIndexError || relationalError;
  const workspaceDataLoading =
    Boolean(user && activeWorkspaceId) &&
    (relationalLoading || (hydratedWorkspaceId !== activeWorkspaceId && !workspaceDataError));

  // Gate initial workspacesLoaded on BOTH user_workspaces index AND active workspace relational hydration
  useEffect(() => {
    if (!authReady || !user) return;
    if (!workspacesIndexLoaded) return;

    const noWorkspaces = workspaces.length === 0;
    const relationalReady =
      Boolean(activeWorkspaceId && hydratedWorkspaceId === activeWorkspaceId) ||
      Boolean(workspaceDataError);

    if (noWorkspaces || relationalReady) {
      if (!hasCompletedInitialHydration) {
        logHydrationPhase('workspacesLoaded:resolved', {
          uid: user.uid,
          workspaceId: activeWorkspaceId,
          elapsedMs: Date.now() - authStartedAtRef.current,
          details: {
            noWorkspaces,
            relationalReady,
            source: hydrationTrace.source,
            counts: hydrationTrace.counts,
          },
        });
        setHasCompletedInitialHydration(true);
      }
    } else if (!hasCompletedInitialHydration) {
      logHydrationPhase('workspacesLoaded:waiting_for_relational_hydration', {
        level: 'debug',
        uid: user.uid,
        workspaceId: activeWorkspaceId,
        elapsedMs: Date.now() - authStartedAtRef.current,
        details: {
          workspacesIndexLoaded,
          hydratedWorkspaceId,
          relationalLoading,
        },
      });
    }
  }, [
    authReady,
    user,
    workspacesIndexLoaded,
    workspaces.length,
    activeWorkspaceId,
    hydratedWorkspaceId,
    workspaceDataError,
    hasCompletedInitialHydration,
    hydrationTrace.source,
    hydrationTrace.counts,
    relationalLoading,
  ]);

  const effectiveWorkspaces = guestActive && guestSnapshot ? guestSnapshot.workspaceLinks : workspaces;
  const effectiveActiveWorkspaceId = useMemo(() => {
    if (!guestActive || !guestSnapshot) return activeWorkspaceId;
    if (activeWorkspaceId && guestSnapshot.workspaces.some((w) => w.id === activeWorkspaceId)) {
      return activeWorkspaceId;
    }
    return guestSnapshot.workspaces[0]?.id || null;
  }, [guestActive, guestSnapshot, activeWorkspaceId]);

  const guestJoin = useMemo(() => {
    if (!guestActive || !guestSnapshot || !effectiveActiveWorkspaceId) return null;
    const ws = guestSnapshot.workspaces.find((w) => w.id === effectiveActiveWorkspaceId) || null;
    if (!ws) return null;
    return buildWorkspaceRelationalJoin({
      workspaceId: ws.id,
      workspace: ws,
      members: guestSnapshot.members.filter((m) => m.workspaceId === ws.id),
      invitations: guestSnapshot.invitations.filter((i) => i.workspaceId === ws.id),
      labels: guestSnapshot.labels.filter((l) => l.workspaceId === ws.id),
      projects: guestSnapshot.projects.filter((p) => p.workspaceId === ws.id),
      boards: guestSnapshot.boards.filter((b) => b.workspaceId === ws.id),
      columns: guestSnapshot.columns.filter((c) => c.workspaceId === ws.id),
      tasks: guestSnapshot.tasks.filter((t) => t.workspaceId === ws.id),
      activityLogs: guestSnapshot.activityLogs.filter((a) => a.workspaceId === ws.id),
      widgets: guestSnapshot.widgets.filter((w) => w.workspaceId === ws.id),
    });
  }, [guestActive, guestSnapshot, effectiveActiveWorkspaceId]);

  const effectiveActiveWorkspace = guestJoin ? guestJoin.workspace : activeWorkspace;
  const effectiveMembers = guestJoin ? guestJoin.members : members;
  const effectiveMembersByUid = guestJoin ? guestJoin.membersByUid : membersByUid;
  const effectiveInvitations = guestJoin ? guestJoin.invitations : invitations;
  const effectivePendingInvitations = guestActive ? [] : pendingInvitations;
  const effectiveLabels = guestJoin ? guestJoin.labels : labels;
  const effectiveProjects = guestJoin ? guestJoin.projects : projects;
  const effectiveBoards = guestJoin ? guestJoin.boards : boards;
  const effectiveColumns = guestJoin ? guestJoin.columns : columns;
  const effectiveTasks = guestJoin ? guestJoin.tasks : tasks;
  const effectiveActivityLogs = guestJoin ? guestJoin.activityLogs : activityLogs;
  const effectiveWidgets = guestJoin ? guestJoin.widgets : widgets;
  const effectiveNotifications = guestActive && guestSnapshot ? guestSnapshot.notifications : notifications;
  const effectiveJoinedProjects: JoinedProject[] = guestJoin ? guestJoin.joinedProjects : joinedProjects;
  const effectiveJoinedTasks: JoinedTask[] = guestJoin ? guestJoin.joinedTasks : joinedTasks;

  const workspacesLoaded = guestActive ? true : hasCompletedInitialHydration;
  const actorUid = user?.uid || (guestActive ? guestSnapshot.guestId : null);
  const actorDisplayName =
    effectivePublicProfile?.displayName ||
    user?.displayName ||
    (guestActive ? 'Guest Builder' : 'Member');
  const actorEmail = user?.email || (guestActive ? `${guestSnapshot.guestId}@guest.nexus` : null);

  // Keep selectedProjectId aligned with active workspace projects
  useEffect(() => {
    setSelectedProjectId((prev) =>
      prev && effectiveProjects.some((p) => p.id === prev) ? prev : effectiveProjects[0]?.id || null
    );
  }, [effectiveProjects]);

  const myWorkspaceRole: WorkspaceRole = useMemo(() => {
    if (!actorUid) return 'VIEWER';
    const memberRole = effectiveMembers.find((m) => m.uid === actorUid)?.role;
    const linkRole = effectiveWorkspaces.find((w) => w.workspaceId === effectiveActiveWorkspaceId)?.role;
    return normalizeWorkspaceRole(memberRole || linkRole || 'VIEWER');
  }, [actorUid, effectiveMembers, effectiveWorkspaces, effectiveActiveWorkspaceId]);

  const isWorkspaceMember = useMemo(() => {
    if (!actorUid || !effectiveActiveWorkspaceId) return false;
    return (
      effectiveMembers.some((m) => m.uid === actorUid && m.workspaceId === effectiveActiveWorkspaceId) ||
      effectiveWorkspaces.some((w) => w.workspaceId === effectiveActiveWorkspaceId)
    );
  }, [actorUid, effectiveActiveWorkspaceId, effectiveMembers, effectiveWorkspaces]);

  const canAccess = useCallback(
    (action: AccessAction, scope?: AccessScope, ctx?: AccessContext): boolean => {
      const targetScope = scope ?? (action === 'PLATFORM_ADMIN' ? 'admin' : undefined);
      return evaluateRoleAccess(myWorkspaceRole, action, targetScope, {
        isMember: targetScope === 'admin' ? undefined : isWorkspaceMember,
        workspaceId: effectiveActiveWorkspaceId,
        resourceWorkspaceId: ctx?.resourceWorkspaceId ?? effectiveActiveWorkspaceId,
        isPlatformAdmin: guestActive ? false : isAdmin,
        ...ctx,
      });
    },
    [myWorkspaceRole, isWorkspaceMember, effectiveActiveWorkspaceId, guestActive, isAdmin]
  );

  const capabilities = useMemo(
    () =>
      getWorkspaceCapabilityList(myWorkspaceRole, {
        isMember: isWorkspaceMember,
        workspaceId: effectiveActiveWorkspaceId,
        resourceWorkspaceId: effectiveActiveWorkspaceId,
        isPlatformAdmin: guestActive ? false : isAdmin,
      }),
    [myWorkspaceRole, isWorkspaceMember, effectiveActiveWorkspaceId, guestActive, isAdmin]
  );

  const hasCapability = useCallback(
    (capability: WorkspaceCapability, ctx?: AccessContext): boolean => {
      return (
        roleHasCapability(myWorkspaceRole, capability) &&
        canAccess(capability, undefined, ctx)
      );
    },
    [myWorkspaceRole, canAccess]
  );

  const guardAccess = useCallback(
    (
      action: AccessAction,
      scope?: AccessScope,
      ctx?: AccessContext & { customDeniedMessage?: string }
    ): boolean => {
      const resolvedScope = scope ?? (action === 'PLATFORM_ADMIN' ? 'admin' : undefined);
      const decision = evaluateAccess(myWorkspaceRole, action, resolvedScope, {
        isMember: resolvedScope === 'admin' ? undefined : isWorkspaceMember,
        workspaceId: effectiveActiveWorkspaceId,
        resourceWorkspaceId: ctx?.resourceWorkspaceId ?? effectiveActiveWorkspaceId,
        isPlatformAdmin: guestActive ? false : isAdmin,
        ...ctx,
      });

      if (!decision.allowed) {
        const reason =
          ctx?.customDeniedMessage ||
          decision.reason ||
          'Permission denied: your current workspace role cannot perform this action.';
        const noticeId = createId('deny');
        setAccessDeniedNotice({
          id: noticeId,
          action: decision.action,
          scope: decision.scope,
          role: decision.role,
          reason,
          timestamp: Date.now(),
        });
        pushToast({
          title: 'Action restricted',
          description: reason,
          tone: 'warning',
        });
        window.setTimeout(() => {
          setAccessDeniedNotice((prev) => (prev?.id === noticeId ? null : prev));
        }, 8000);
        return false;
      }

      return true;
    },
    [myWorkspaceRole, isWorkspaceMember, effectiveActiveWorkspaceId, guestActive, isAdmin, pushToast]
  );

  // Auto-reconcile memberUids across pre-existing child docs if any document drifted out of sync with activeWorkspace.memberUids
  useEffect(() => {
    if (!user || !activeWorkspace || workspaceDataLoading) return;
    if (!canAccess('manage', 'member', { resourceWorkspaceId: activeWorkspace.id })) return;
    const authMemberUids = activeWorkspace.memberUids || [];
    if (authMemberUids.length <= 1) return;

    const sortedTarget = [...authMemberUids].sort().join(',');
    const allChildDocs = [...members, ...projects, ...boards, ...columns, ...tasks, ...labels];
    const hasDrift = allChildDocs.some((docItem) => {
      const existing = docItem.memberUids || [];
      return authMemberUids.some((uid) => !existing.includes(uid)) || existing.some((uid) => !authMemberUids.includes(uid));
    });

    if (!hasDrift) return;

    const syncKey = `${activeWorkspace.id}:${sortedTarget}`;
    if (reconciledSyncKeyRef.current === syncKey) return;
    reconciledSyncKeyRef.current = syncKey;

    void syncWorkspaceMemberAccess(activeWorkspace.id, authMemberUids, user.uid).catch(() => {
      // Non-fatal background reconciliation
    });
  }, [user, activeWorkspace, workspaceDataLoading, canAccess, members, projects, boards, columns, tasks, labels]);

  // Keep selectedBoardId aligned with selectedProjectId
  useEffect(() => {
    if (!selectedProjectId) {
      setSelectedBoardId(null);
      return;
    }
    const projectBoards = effectiveBoards.filter((b) => b.projectId === selectedProjectId);
    if (projectBoards.length === 0) {
      setSelectedBoardId(null);
      return;
    }
    if (!selectedBoardId || !projectBoards.some((b) => b.id === selectedBoardId)) {
      const def = projectBoards.find((b) => b.isDefault) || projectBoards[0];
      setSelectedBoardId(def.id);
    }
  }, [selectedProjectId, effectiveBoards, selectedBoardId]);

  // Socket.IO Real-Time Collaboration Integration
  useEffect(() => {
    if (!authReady || !user || !activeWorkspaceId) return;
    const socket = getSocket();

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    const onPresenceSync = (data: { workspaceId: string; peers: PeerPresence[] }) => {
      if (data.workspaceId === activeWorkspaceId) {
        setPeers(data.peers);
      }
    };
    const onPresenceError = (err: { message?: string; code?: string }) => {
      if (err?.message) {
        pushToast({
          title: 'Realtime sync restricted',
          description: err.message,
          tone: 'warning',
        });
      }
    };
    const onCursorMoved = (data: LiveCursor) => {
      if (data.uid === user.uid) return;
      setCursors((prev) => ({ ...prev, [data.uid]: data }));
    };
    const onCursorLeft = (data: { uid: string }) => {
      setCursors((prev) => {
        const next = { ...prev };
        delete next[data.uid];
        return next;
      });
    };
    const onWorkspaceEvent = (event: { actorId: string; actorName: string; summary?: string; type: string }) => {
      if (event.actorId !== user.uid && event.summary) {
        pushToast({
          title: `${event.actorName}`,
          description: event.summary,
          tone: 'info',
        });
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('presence:sync', onPresenceSync);
    socket.on('presence:error', onPresenceError);
    socket.on('cursor:moved', onCursorMoved);
    socket.on('cursor:left', onCursorLeft);
    socket.on('workspace:event', onWorkspaceEvent);

    if (socket.connected) {
      setSocketConnected(true);
    }

    socket.emit('presence:join', {
      workspaceId: activeWorkspaceId,
      boardId: selectedBoardId || undefined,
      uid: user.uid,
      displayName: publicProfile?.displayName || user.displayName || 'Member',
      avatarUrl: publicProfile?.avatarUrl || user.photoURL || undefined,
      activeView,
    });

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('presence:sync', onPresenceSync);
      socket.off('presence:error', onPresenceError);
      socket.off('cursor:moved', onCursorMoved);
      socket.off('cursor:left', onCursorLeft);
      socket.off('workspace:event', onWorkspaceEvent);
    };
  }, [authReady, user, activeWorkspaceId, selectedBoardId, activeView, publicProfile, pushToast]);

  const emitCursorMove = useCallback(
    (boardId: string, x: number, y: number) => {
      if (!activeWorkspaceId || !socketConnected) return;
      const now = Date.now();
      if (now - lastCursorSentRef.current < 45) return;
      lastCursorSentRef.current = now;
      getSocket().emit('cursor:move', {
        workspaceId: activeWorkspaceId,
        boardId,
        x: Math.max(0, Math.min(1, x)),
        y: Math.max(0, Math.min(1, y)),
      });
    },
    [activeWorkspaceId, socketConnected]
  );

  const broadcastWorkspaceEvent = useCallback(
    (event: {
      type: string;
      summary?: string;
      boardId?: string;
      taskId?: string;
      payload?: Record<string, unknown>;
    }) => {
      if (!activeWorkspaceId || !user) return;
      getSocket().emit('workspace:broadcast', {
        workspaceId: activeWorkspaceId,
        actorId: user.uid,
        actorName: publicProfile?.displayName || user.displayName || 'Member',
        ...event,
      });
    },
    [activeWorkspaceId, user, publicProfile]
  );

  const setActiveWorkspaceId = useCallback((id: string) => {
    logHydrationPhase('workspace:switch_requested', {
      workspaceId: id,
      uid: user?.uid || null,
      details: { previousWorkspaceId: activeWorkspaceIdRef.current },
    });
    setActiveWorkspaceIdState(id);
    setSelectedProjectId(null);
    setSelectedBoardId(null);
    setInspectedTaskId(null);
    setCursors({});
    setAccessDeniedNotice(null);
    setWorkspacesIndexError(null);
    reconciledSyncKeyRef.current = null;
  }, [user?.uid]);

  const setTheme = useCallback(
    async (themePreference: ThemePreference) => {
      if (guestActive && guestSnapshot) {
        await updateUserPrivateSettings(guestSnapshot.guestId, { themePreference });
        return;
      }
      if (!user) return;
      const prevPref = privateProfile?.themePreference;
      setPrivateProfile((prev) => (prev ? { ...prev, themePreference } : prev));
      try {
        await updateUserPrivateSettings(user.uid, { themePreference });
      } catch (err) {
        if (prevPref) {
          setPrivateProfile((prev) => (prev ? { ...prev, themePreference: prevPref } : prev));
        }
        pushToast({
          title: 'Failed to save theme',
          description: extractActionErrorMessage(err),
          tone: 'error',
        });
      }
    },
    [guestActive, guestSnapshot, user, privateProfile?.themePreference, pushToast]
  );

  const setReducedMotion = useCallback(
    async (val: boolean) => {
      if (guestActive && guestSnapshot) {
        await updateUserPrivateSettings(guestSnapshot.guestId, { reducedMotion: val });
        return;
      }
      if (!user) return;
      const prevVal = privateProfile?.reducedMotion ?? false;
      setPrivateProfile((prev) => (prev ? { ...prev, reducedMotion: val } : prev));
      try {
        await updateUserPrivateSettings(user.uid, { reducedMotion: val });
      } catch (err) {
        setPrivateProfile((prev) => (prev ? { ...prev, reducedMotion: prevVal } : prev));
        pushToast({
          title: 'Failed to save motion preference',
          description: extractActionErrorMessage(err),
          tone: 'error',
        });
      }
    },
    [guestActive, guestSnapshot, user, privateProfile?.reducedMotion, pushToast]
  );

  const setHighContrast = useCallback(
    async (val: boolean) => {
      if (guestActive && guestSnapshot) {
        await updateUserPrivateSettings(guestSnapshot.guestId, { highContrast: val });
        return;
      }
      if (!user) return;
      const prevVal = privateProfile?.highContrast ?? false;
      setPrivateProfile((prev) => (prev ? { ...prev, highContrast: val } : prev));
      try {
        await updateUserPrivateSettings(user.uid, { highContrast: val });
      } catch (err) {
        setPrivateProfile((prev) => (prev ? { ...prev, highContrast: prevVal } : prev));
        pushToast({
          title: 'Failed to save contrast preference',
          description: extractActionErrorMessage(err),
          tone: 'error',
        });
      }
    },
    [guestActive, guestSnapshot, user, privateProfile?.highContrast, pushToast]
  );

  const setKeyboardShortcutsEnabled = useCallback(
    async (val: boolean) => {
      if (guestActive && guestSnapshot) {
        await updateUserPrivateSettings(guestSnapshot.guestId, { keyboardShortcuts: val });
        return;
      }
      if (!user) return;
      const prevVal = privateProfile?.keyboardShortcuts ?? true;
      setPrivateProfile((prev) => (prev ? { ...prev, keyboardShortcuts: val } : prev));
      try {
        await updateUserPrivateSettings(user.uid, { keyboardShortcuts: val });
      } catch (err) {
        setPrivateProfile((prev) => (prev ? { ...prev, keyboardShortcuts: prevVal } : prev));
        pushToast({
          title: 'Failed to save shortcut preference',
          description: extractActionErrorMessage(err),
          tone: 'error',
        });
      }
    },
    [guestActive, guestSnapshot, user, privateProfile?.keyboardShortcuts, pushToast]
  );

  const createWorkspace = useCallback(
    async (name: string, description?: string, withStarterProject = true) => {
      if (!actorUid) throw new Error('Authentication required');
      const actorObj = user || {
        uid: actorUid,
        email: actorEmail,
        photoURL: effectivePublicProfile?.avatarUrl || null,
      };
      const id = await createWorkspaceWithStarterData({
        user: actorObj,
        displayName: actorDisplayName,
        name,
        description,
        withStarterProject,
      });
      setWorkspacesIndexError(null);
      setActiveWorkspaceIdState(id);
      return id;
    },
    [actorUid, actorEmail, actorDisplayName, user, effectivePublicProfile?.avatarUrl]
  );

  const value: NexusContextValue = {
    authReady,
    user,
    isGuestMode: guestActive,
    guestId: guestActive ? guestSnapshot.guestId : null,
    actorUid,
    actorDisplayName,
    actorEmail,
    enterGuestMode,
    exitGuestMode,
    publicProfile: effectivePublicProfile,
    privateProfile: effectivePrivateProfile,
    isAdmin: guestActive ? false : isAdmin,
    authError,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    logout,
    requestLogout,
    refreshProfile,
    markGuestNotificationRead,
    markAllGuestNotificationsRead,
    workspaces: effectiveWorkspaces,
    workspacesLoaded,
    activeWorkspaceId: effectiveActiveWorkspaceId,
    activeWorkspace: effectiveActiveWorkspace,
    setActiveWorkspaceId,
    myWorkspaceRole,
    isWorkspaceMember,
    capabilities,
    hasCapability,
    canAccess,
    guardAccess,
    accessDeniedNotice,
    dismissAccessDeniedNotice,
    members: effectiveMembers,
    membersByUid: effectiveMembersByUid,
    invitations: effectiveInvitations,
    pendingInvitations: effectivePendingInvitations,
    inviteTokenParam,
    clearInviteTokenParam,
    labels: effectiveLabels,
    projects: effectiveProjects,
    joinedProjects: effectiveJoinedProjects,
    boards: effectiveBoards,
    columns: effectiveColumns,
    tasks: effectiveTasks,
    joinedTasks: effectiveJoinedTasks,
    activityLogs: effectiveActivityLogs,
    widgets: effectiveWidgets,
    notifications: effectiveNotifications,
    workspaceDataLoading: guestActive ? false : workspaceDataLoading,
    workspaceDataError: guestActive ? null : workspaceDataError,
    hydrationTrace,
    retryWorkspaceSync,
    activeView,
    setActiveView,
    selectedProjectId,
    setSelectedProjectId,
    selectedBoardId,
    setSelectedBoardId,
    inspectedTaskId,
    setInspectedTaskId,
    effectiveTheme,
    setTheme,
    reducedMotion,
    setReducedMotion,
    highContrast,
    setHighContrast,
    keyboardShortcutsEnabled,
    setKeyboardShortcutsEnabled,
    socketConnected,
    peers,
    cursors,
    emitCursorMove,
    broadcastWorkspaceEvent,
    toasts,
    pushToast,
    dismissToast,
    confirmDialog,
    requestConfirm,
    closeConfirm,
    commandPaletteOpen,
    setCommandPaletteOpen,
    shortcutsModalOpen,
    setShortcutsModalOpen,
    createWorkspace,
  };

  return <NexusContext.Provider value={value}>{children}</NexusContext.Provider>;
}

export function useNexus() {
  const ctx = useContext(NexusContext);
  if (!ctx) throw new Error('useNexus must be used within NexusProvider');
  return ctx;
}
