import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, RefreshCw, Shield, ShieldOff } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { useActorProfiles } from '../../hooks/useActorProfiles';
import { fetchAdminOverview, grantPlatformAdmin, revokePlatformAdmin } from '../../lib/nexusService';
import { formatBytes } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import type { Board, Task, UserPrivate } from '../../types/nexus';
import { Avatar } from '../ui/Primitives';

interface RuntimeMetrics {
  uptimeSeconds: number;
  memoryMb: number;
  activeSocketClients: number;
  activeWorkspaces: number;
  storedAttachments: number;
  storedBytes: number;
}

export function AdminView() {
  const { user, isAdmin, activityLogs, requestConfirm, pushToast } = useNexus();
  const auditActorIds = useMemo(
    () => activityLogs.slice(0, 20).map((log) => log.actorId).filter(Boolean),
    [activityLogs]
  );
  const { resolveActor } = useActorProfiles(auditActorIds);
  const [loading, setLoading] = useState(true);
  const [runtime, setRuntime] = useState<RuntimeMetrics | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [overview, setOverview] = useState<{
    users: UserPrivate[];
    workspaces: Array<{ id: string; name: string; slug: string; ownerId: string; memberCount: number }>;
    admins: Array<{ uid: string; email: string; role: string }>;
    recentTasks: Task[];
    recentBoards: Board[];
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setRuntimeError(null);
    setOverviewError(null);

    try {
      const token = await user?.getIdToken();
      const [rtResult, ovResult] = await Promise.allSettled([
        fetch('/api/admin/metrics', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }).then(async (r) => {
          if (!r.ok) {
            const payload = (await r.json().catch(() => null)) as { error?: string } | null;
            throw new Error(payload?.error || `Metrics API returned HTTP ${r.status}`);
          }
          return (await r.json()) as RuntimeMetrics;
        }),
        fetchAdminOverview(),
      ]);

      if (rtResult.status === 'fulfilled') {
        setRuntime(rtResult.value);
      } else {
        setRuntime(null);
        setRuntimeError(extractActionErrorMessage(rtResult.reason, 'Failed to load server runtime metrics.'));
      }

      if (ovResult.status === 'fulfilled') {
        setOverview(ovResult.value);
      } else {
        setOverview(null);
        setOverviewError(extractActionErrorMessage(ovResult.reason, 'Failed to load Firestore platform overview.'));
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (isAdmin) {
      void loadData();
    }
  }, [isAdmin, loadData]);

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-8 text-center">
        <h2 className="font-display text-lg font-semibold">Restricted Access</h2>
        <p className="mt-1 text-sm text-slate-500">
          Platform administrator privileges are required to view this console.
        </p>
      </div>
    );
  }

  const adminUidSet = new Set(overview?.admins.map((a) => a.uid) || []);

  const handleToggleAdmin = (target: UserPrivate) => {
    if (target.uid === user?.uid) return;
    const currentlyAdmin = adminUidSet.has(target.uid);

    if (currentlyAdmin) {
      requestConfirm({
        title: `Revoke admin privileges for ${target.email}?`,
        description: 'They will immediately lose access to the platform-wide Admin Console and metrics APIs.',
        confirmLabel: 'Revoke Admin',
        busyLabel: 'Revoking...',
        destructive: true,
        onConfirm: async () => {
          await revokePlatformAdmin(target.uid);
          pushToast({ title: 'Admin privileges revoked', tone: 'info' });
          await loadData();
        },
      });
    } else {
      requestConfirm({
        title: `Grant platform admin to ${target.email}?`,
        description: 'This grants platform-wide administrative access across users and workspaces.',
        confirmLabel: 'Make Admin',
        busyLabel: 'Granting...',
        destructive: false,
        onConfirm: async () => {
          await grantPlatformAdmin(target.uid, target.email);
          pushToast({ title: 'Platform admin granted', tone: 'success' });
          await loadData();
        },
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Admin Console
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Platform-wide user roster, workspace monitoring, system logs, and runtime capacity.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Loading...' : 'Refresh'}</span>
        </button>
      </div>

      {(runtimeError || overviewError) && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/[0.06] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              {overviewError && <p>Platform overview error: {overviewError}</p>}
              {runtimeError && <p>Runtime metrics error: {runtimeError}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-4">
          <p className="text-xs text-slate-500">Registered Users</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
            {loading ? '—' : overviewError ? 'Error' : overview?.users.length ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-4">
          <p className="text-xs text-slate-500">Total Workspaces</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
            {loading ? '—' : overviewError ? 'Error' : overview?.workspaces.length ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-4">
          <p className="text-xs text-slate-500">Live WebSocket Clients</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
            {loading ? '—' : runtimeError ? 'Error' : runtime ? runtime.activeSocketClients : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-4">
          <p className="text-xs text-slate-500">Attachment Storage</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
            {loading ? '—' : runtimeError ? 'Error' : runtime ? formatBytes(runtime.storedBytes) : '—'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* User Management */}
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232838]">
            <h2 className="font-display text-sm font-semibold">User &amp; Role Management</h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-[#232838] max-h-80 overflow-y-auto">
            {overviewError ? (
              <div className="px-5 py-6 text-xs text-red-600 dark:text-red-400">
                Unable to load user directory: {overviewError}
              </div>
            ) : (overview?.users || []).length === 0 && !loading ? (
              <div className="px-5 py-6 text-xs text-slate-500">No users found.</div>
            ) : (
              (overview?.users || []).map((u) => {
                const isUserAdmin = adminUidSet.has(u.uid) || u.email === 'mhfahim4504@gmail.com';
                return (
                  <div key={u.uid} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{u.email}</p>
                      <p className="text-slate-500 font-mono">
                        {isUserAdmin ? 'SUPER_ADMIN' : 'USER'} · Theme: {u.themePreference}
                      </p>
                    </div>
                    {u.uid !== user?.uid && (
                      <button
                        type="button"
                        onClick={() => handleToggleAdmin(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#232838] hover:bg-slate-50 dark:hover:bg-[#171B26] shrink-0"
                      >
                        {isUserAdmin ? (
                          <>
                            <ShieldOff className="w-3.5 h-3.5 text-red-500" />
                            <span>Revoke Admin</span>
                          </>
                        ) : (
                          <>
                            <Shield className="w-3.5 h-3.5 text-indigo-500" />
                            <span>Make Admin</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Workspace Monitoring */}
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232838]">
            <h2 className="font-display text-sm font-semibold">Workspace Monitor</h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-[#232838] max-h-80 overflow-y-auto">
            {overviewError ? (
              <div className="px-5 py-6 text-xs text-red-600 dark:text-red-400">
                Unable to load workspace monitor: {overviewError}
              </div>
            ) : (overview?.workspaces || []).length === 0 && !loading ? (
              <div className="px-5 py-6 text-xs text-slate-500">No workspaces registered.</div>
            ) : (
              (overview?.workspaces || []).map((ws) => (
                <div key={ws.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{ws.name}</p>
                    <p className="text-slate-500 font-mono truncate">/{ws.slug}</p>
                  </div>
                  <span className="font-mono text-slate-500 tabular-nums shrink-0">
                    {ws.memberCount} members
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* System Activity Logs */}
      <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232838]">
          <h2 className="font-display text-sm font-semibold">System Audit Stream</h2>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-[#232838] max-h-72 overflow-y-auto">
          {activityLogs.slice(0, 20).map((log) => {
            const actor = resolveActor(log.actorId, log.actorName);
            return (
              <div key={log.id} className="px-5 py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar name={actor.displayName} src={actor.avatarUrl} size="xs" />
                  <div className="min-w-0 truncate">
                    <span className="font-mono text-indigo-500 mr-2">{log.action}</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">{actor.displayName}</span>{' '}
                    <span className="text-slate-500">{log.summary}</span>
                  </div>
                </div>
                <span className="font-mono text-[11px] text-slate-400 shrink-0">{log.entityType}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
