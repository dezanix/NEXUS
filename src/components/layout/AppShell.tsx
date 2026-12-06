import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Command,
  Compass,
  FolderKanban,
  HelpCircle,
  Kanban,
  LayoutDashboard,
  LogIn,
  LogOut,
  MailCheck,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { acceptWorkspaceInvitation, rejectWorkspaceInvitation } from '../../lib/nexusService';
import { ROLE_META } from '../../lib/rbac';
import { cn } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import type { AppView } from '../../types/nexus';
import { Avatar, Modal } from '../ui/Primitives';
import { RouteTransitionBar } from '../motion/MotionSystem';

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    isGuestMode,
    guestId,
    actorDisplayName,
    exitGuestMode,
    publicProfile,
    isAdmin,
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    setActiveWorkspaceId,
    myWorkspaceRole,
    pendingInvitations,
    inviteTokenParam,
    clearInviteTokenParam,
    activeView,
    setActiveView,
    projects,
    selectedProjectId,
    notifications,
    peers,
    socketConnected,
    effectiveTheme,
    setTheme,
    keyboardShortcutsEnabled,
    setCommandPaletteOpen,
    setShortcutsModalOpen,
    createWorkspace,
    requestLogout,
    pushToast,
    accessDeniedNotice,
    dismissAccessDeniedNotice,
  } = useNexus();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [createWsOpen, setCreateWsOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);

  const gPrefixRef = useRef(false);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeProject = projects.find((p) => p.id === selectedProjectId);
  const actionableInvites = pendingInvitations.filter(
    (inv) => inv.status === 'PENDING' && Date.parse(inv.expiresAtIso) > Date.now()
  );

  const handleAcceptInvite = async (inviteId: string) => {
    if (!user) return;
    const inv = actionableInvites.find((i) => i.id === inviteId);
    if (!inv) return;
    setInviteBusyId(inviteId);
    try {
      const wsId = await acceptWorkspaceInvitation({
        invite: inv,
        user,
        displayName: publicProfile?.displayName || user.displayName || 'Member',
        tokenCheck: inviteTokenParam && inv.token === inviteTokenParam ? inviteTokenParam : undefined,
      });
      setActiveWorkspaceId(wsId);
      clearInviteTokenParam();
      pushToast({
        title: `Joined ${inv.workspaceName}`,
        description: `Loaded workspace as ${ROLE_META[inv.role]?.label || inv.role}.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Unable to accept invitation',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setInviteBusyId(null);
    }
  };

  const handleRejectInvite = async (inviteId: string) => {
    if (!user) return;
    const inv = actionableInvites.find((i) => i.id === inviteId);
    if (!inv) return;
    setInviteBusyId(inviteId);
    try {
      await rejectWorkspaceInvitation({ invite: inv, user });
      if (inviteTokenParam === inv.token) clearInviteTokenParam();
      pushToast({ title: 'Invitation declined', tone: 'info' });
    } catch (err) {
      pushToast({
        title: 'Unable to decline invitation',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setInviteBusyId(null);
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }

      if (!keyboardShortcutsEnabled) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsModalOpen((v) => !v);
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        gPrefixRef.current = true;
        window.setTimeout(() => {
          gPrefixRef.current = false;
        }, 900);
        return;
      }

      if (gPrefixRef.current) {
        gPrefixRef.current = false;
        const k = e.key.toLowerCase();
        if (k === 'd') setActiveView('dashboard');
        else if (k === 'b') setActiveView('board');
        else if (k === 'p') setActiveView('projects');
        else if (k === 'c') setActiveView('calendar');
        else if (k === 'a') setActiveView('analytics');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboardShortcutsEnabled, setActiveView, setCommandPaletteOpen, setShortcutsModalOpen]);

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'board', label: 'Board', icon: <Kanban className="w-4 h-4" /> },
    { id: 'projects', label: 'Projects', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'calendar', label: 'Calendar & Timeline', icon: <Calendar className="w-4 h-4" /> },
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'workspace', label: 'Team & Workspace', icon: <Users className="w-4 h-4" /> },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: <Bell className="w-4 h-4" />,
      badge: unreadCount > 0 ? unreadCount : undefined,
    },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  if (isAdmin) {
    navItems.push({ id: 'admin', label: 'Admin Console', icon: <Shield className="w-4 h-4" /> });
  }

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setCreatingWs(true);
    try {
      await createWorkspace(newWsName.trim(), newWsDesc.trim(), true);
      setCreateWsOpen(false);
      setNewWsName('');
      setNewWsDesc('');
      pushToast({ title: 'Workspace created', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to create workspace',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setCreatingWs(false);
    }
  };

  const viewLabelMap: Record<AppView, string> = {
    dashboard: 'Dashboard',
    board: activeProject ? `${activeProject.name} / Board` : 'Kanban Board',
    projects: 'Projects',
    calendar: 'Calendar & Timeline',
    analytics: 'Analytics',
    workspace: 'Team & Workspace',
    notifications: 'Notifications',
    admin: 'Admin Console',
    settings: 'User Settings',
  };

  const SidebarContent = ({ mobile = false }: { mobile?: boolean }) => (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-[#11141C] border-r border-slate-200 dark:border-[#232838]">
      <div className="p-3 space-y-4">
        {/* Brand + Collapse */}
        <div className="flex items-center justify-between px-1.5 py-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center font-display font-bold text-white text-xs shrink-0">
              N
            </div>
            {(!sidebarCollapsed || mobile) && (
              <span className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-white truncate">
                NEXUS
              </span>
            )}
          </div>
          {mobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#171B26] transition-colors"
            >
              {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Workspace Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setWsDropdownOpen((o) => !o)}
            className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-2 text-left hover:border-indigo-500/40 transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-5 h-5 rounded bg-indigo-600/15 text-indigo-600 dark:text-indigo-400 font-display text-xs font-semibold flex items-center justify-center shrink-0">
                {(activeWorkspace?.name || 'W')[0].toUpperCase()}
              </div>
              {(!sidebarCollapsed || mobile) && (
                <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                  {activeWorkspace?.name || 'Select Workspace'}
                </span>
              )}
            </div>
            {(!sidebarCollapsed || mobile) && <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
          </button>

          <AnimatePresence>
            {wsDropdownOpen && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#171B26] shadow-xl p-1.5"
              >
                <div className="max-h-48 overflow-y-auto space-y-0.5">
                  {workspaces.map((ws) => (
                    <button
                      key={ws.workspaceId}
                      type="button"
                      onClick={() => {
                        setActiveWorkspaceId(ws.workspaceId);
                        setWsDropdownOpen(false);
                      }}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-left transition-colors',
                        ws.workspaceId === activeWorkspaceId
                          ? 'bg-indigo-600/15 text-indigo-600 dark:text-indigo-300 font-medium'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1F2433]'
                      )}
                    >
                      <span className="truncate">{ws.workspaceName}</span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {ROLE_META[ws.role]?.label || ws.role}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="mt-1 pt-1 border-t border-slate-200 dark:border-[#232838]">
                  <button
                    type="button"
                    onClick={() => {
                      setWsDropdownOpen(false);
                      setCreateWsOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New workspace</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Navigation Links */}
        <nav className="space-y-1">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  if (mobile) setMobileMenuOpen(false);
                }}
                title={sidebarCollapsed && !mobile ? item.label : undefined}
                className={cn(
                  'relative w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap',
                  active
                    ? 'text-indigo-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-[#171B26]'
                )}
              >
                {active && (
                  <motion.div
                    layoutId={mobile ? 'activeNavMobile' : 'activeNavDesktop'}
                    transition={{ type: 'spring', stiffness: 460, damping: 35 }}
                    className="absolute inset-0 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/80 dark:border-indigo-500/25"
                  />
                )}
                <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <span className={cn('shrink-0', active ? 'text-indigo-600 dark:text-indigo-400' : '')}>
                    {item.icon}
                  </span>
                  {(!sidebarCollapsed || mobile) && <span className="truncate">{item.label}</span>}
                </div>
                {(!sidebarCollapsed || mobile) && item.badge !== undefined && (
                  <span className="relative z-10 font-mono text-[10px] tabular-nums text-indigo-600 dark:text-indigo-400 font-semibold">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Sidebar Footer Controls */}
      <div className="p-3 border-t border-slate-200 dark:border-[#232838] space-y-2">
        {(!sidebarCollapsed || mobile) && (
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(true)}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#171B26] transition-colors"
          >
            <span className="flex items-center gap-2">
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Shortcuts</span>
            </span>
            <kbd className="font-mono text-[10px] text-slate-400">?</kbd>
          </button>
        )}

        <div className="flex items-center justify-between gap-2 px-1.5 py-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar
              name={actorDisplayName}
              src={publicProfile?.avatarUrl || user?.photoURL || undefined}
              size="sm"
            />
            {(!sidebarCollapsed || mobile) && (
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                  {actorDisplayName}
                </p>
                <p className="text-[11px] text-slate-500 truncate font-mono">
                  {isGuestMode
                    ? `${ROLE_META[myWorkspaceRole].label} · ${guestId}`
                    : `${ROLE_META[myWorkspaceRole].label} · ${user?.email}`}
                </p>
              </div>
            )}
          </div>
          {(!sidebarCollapsed || mobile) && (
            <button
              type="button"
              onClick={isGuestMode ? exitGuestMode : requestLogout}
              title={isGuestMode ? 'Sign in or create account' : 'Sign out'}
              aria-label={isGuestMode ? 'Sign in or create account' : 'Sign out'}
              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500 hover:bg-slate-100 dark:hover:bg-[#171B26] transition-colors shrink-0"
            >
              {isGuestMode ? <LogIn className="w-3.5 h-3.5" /> : <LogOut className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#090B10] text-slate-900 dark:text-slate-100">
      <RouteTransitionBar triggerKey={`${activeWorkspaceId}_${activeView}`} />

      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden md:block shrink-0 transition-[width] duration-200',
          sidebarCollapsed ? 'w-[68px]' : 'w-[248px]'
        )}
      >
        <div className="sticky top-0 h-screen">
          <SidebarContent />
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-slate-950/60"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="relative z-10 w-72 h-full"
            >
              <SidebarContent mobile />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb trail left — Search & primary controls right */}
        <header className="sticky top-0 z-30 h-14 flex items-center justify-between gap-4 px-4 sm:px-6 border-b border-slate-200 dark:border-[#232838] bg-white/85 dark:bg-[#090B10]/85 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="md:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#171B26]"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                {activeWorkspace?.name || 'Workspace'}
              </span>
              <span className="text-slate-400" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {viewLabelMap[activeView]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Real-time Socket.IO presence indicator & peer avatars */}
            <div className="hidden sm:flex items-center gap-2 pr-2 border-r border-slate-200 dark:border-[#232838]">
              <div className="flex -space-x-1.5">
                {peers.slice(0, 4).map((peer) => (
                  <div key={peer.uid} title={`${peer.displayName} (online)`}>
                    <Avatar
                      name={peer.displayName}
                      src={peer.avatarUrl}
                      size="xs"
                      ringColor={peer.color}
                    />
                  </div>
                ))}
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                <span
                  className={cn(
                    'w-1.5 h-1.5 rounded-full',
                    socketConnected ? 'bg-emerald-500' : 'bg-amber-500'
                  )}
                />
                <span className="tabular-nums">{peers.length || 1} online</span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#11141C] text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 font-mono text-[10px] text-slate-400">
                <Command className="w-2.5 h-2.5" />K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setTheme(effectiveTheme === 'dark' ? 'LIGHT' : 'DARK')}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-[#232838] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#171B26] transition-colors"
            >
              {effectiveTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setActiveView('notifications')}
              aria-label="Notifications"
              className="relative p-2 rounded-lg border border-slate-200 dark:border-[#232838] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#171B26] transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-indigo-600 text-[10px] font-mono font-semibold text-white flex items-center justify-center tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-5">
          {isGuestMode && guestId && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/[0.07] px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Compass className="w-4 h-4 text-indigo-500 shrink-0" />
                <p className="text-xs text-slate-700 dark:text-slate-200 truncate">
                  <strong className="font-semibold text-slate-900 dark:text-white">Guest Sandbox</strong>
                  {' · '}ID:{' '}
                  <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-300">
                    {guestId}
                  </span>
                  {' · '}Full interactive workspace enabled — test every feature before signing in.
                </p>
              </div>
              <button
                type="button"
                onClick={exitGuestMode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white shrink-0 transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In / Create Account</span>
              </button>
            </div>
          )}
          {actionableInvites.length > 0 && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/[0.06] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <MailCheck className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    Invitation to join {actionableInvites[0].workspaceName} as{' '}
                    {ROLE_META[actionableInvites[0].role]?.label || actionableInvites[0].role}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sent by {actionableInvites[0].invitedByName}
                    {actionableInvites.length > 1 ? ` · +${actionableInvites.length - 1} more invite` : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={inviteBusyId === actionableInvites[0].id}
                  onClick={() => handleRejectInvite(actionableInvites[0].id)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#232838] text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171B26] disabled:opacity-50"
                >
                  Decline
                </button>
                <button
                  type="button"
                  disabled={inviteBusyId === actionableInvites[0].id}
                  onClick={() => handleAcceptInvite(actionableInvites[0].id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{inviteBusyId === actionableInvites[0].id ? 'Joining...' : 'Accept'}</span>
                </button>
              </div>
            </div>
          )}
          <AnimatePresence>
            {accessDeniedNotice && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                role="alert"
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                      Action Denied ({ROLE_META[accessDeniedNotice.role]?.label || accessDeniedNotice.role})
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                      {accessDeniedNotice.reason}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={dismissAccessDeniedNotice}
                  aria-label="Dismiss permission notice"
                  className="p-1 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          {children}
        </main>
      </div>

      {/* Create Workspace Modal */}
      <Modal
        open={createWsOpen}
        onClose={() => setCreateWsOpen(false)}
        title="Create Workspace"
        description="Provision a separate workspace with its own projects, boards, and member roles."
      >
        <form onSubmit={handleCreateWorkspace} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Workspace Name
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="e.g. Cloud Infrastructure"
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Description
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={newWsDesc}
              onChange={(e) => setNewWsDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateWsOpen(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingWs || !newWsName.trim()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
            >
              {creatingWs ? 'Creating...' : 'Create Workspace'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
