import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Check, CheckCheck, MailCheck, Settings, X } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import {
  acceptWorkspaceInvitation,
  markAllNotificationsRead,
  markNotificationRead,
  rejectWorkspaceInvitation,
} from '../../lib/nexusService';
import { normalizeWorkspaceRole, ROLE_META } from '../../lib/rbac';
import { cn, formatRelativeTime } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import type { UserInvitationRecord } from '../../types/nexus';
import { EmptyStateIllustration } from '../motion/MotionSystem';

export function NotificationsView() {
  const {
    user,
    publicProfile,
    notifications,
    pendingInvitations,
    setActiveWorkspaceId,
    setActiveView,
    clearInviteTokenParam,
    pushToast,
  } = useNexus();
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [markingAll, setMarkingAll] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [optimisticRead, setOptimisticRead] = useState<Record<string, boolean>>({});
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);

  useEffect(() => {
    setOptimisticRead((prev) => {
      const entries = Object.entries(prev);
      if (entries.length === 0) return prev;
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const [id, val] of entries) {
        const live = notifications.find((n) => n.id === id);
        if (!live || live.isRead === val) {
          changed = true;
        } else {
          next[id] = val;
        }
      }
      return changed ? next : prev;
    });
  }, [notifications]);

  const actionableInvitations = useMemo(
    () =>
      pendingInvitations.filter(
        (inv) =>
          inv.status === 'PENDING' &&
          (!inv.expiresAtIso || Date.parse(inv.expiresAtIso) > Date.now())
      ),
    [pendingInvitations]
  );

  const resolvedNotifications = useMemo(
    () =>
      notifications.map((n) => ({
        ...n,
        isRead: n.id in optimisticRead ? optimisticRead[n.id] : n.isRead,
      })),
    [notifications, optimisticRead]
  );

  const visible = resolvedNotifications.filter((n) => (filter === 'UNREAD' ? !n.isRead : true));
  const unreadIds = resolvedNotifications.filter((n) => !n.isRead).map((n) => n.id);

  const handleMarkAll = async () => {
    if (unreadIds.length === 0) return;
    setMarkingAll(true);
    setOptimisticRead((prev) => {
      const next = { ...prev };
      unreadIds.forEach((id) => {
        next[id] = true;
      });
      return next;
    });
    try {
      await markAllNotificationsRead(unreadIds);
      pushToast({ title: 'All notifications marked as read', tone: 'success' });
    } catch (err) {
      setOptimisticRead((prev) => {
        const next = { ...prev };
        unreadIds.forEach((id) => {
          delete next[id];
        });
        return next;
      });
      pushToast({
        title: 'Failed to mark notifications read',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setMarkingAll(false);
    }
  };

  const handleToggleRead = async (id: string, nextRead: boolean) => {
    setTogglingId(id);
    setOptimisticRead((prev) => ({ ...prev, [id]: nextRead }));
    try {
      await markNotificationRead(id, nextRead);
    } catch (err) {
      setOptimisticRead((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      pushToast({
        title: 'Failed to update notification',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleNotificationClick = async (id: string, currentlyRead: boolean) => {
    if (currentlyRead || togglingId === id) return;
    await handleToggleRead(id, true);
  };

  const handleAcceptInvite = async (invite: UserInvitationRecord) => {
    if (!user) return;
    setInviteBusyId(invite.id);
    try {
      const wsId = await acceptWorkspaceInvitation({
        invite,
        user,
        displayName: publicProfile?.displayName || user.displayName || 'Team Member',
      });
      clearInviteTokenParam();
      setActiveWorkspaceId(wsId);
      setActiveView('dashboard');
      pushToast({
        title: `Joined ${invite.workspaceName}`,
        description: `Access granted as ${ROLE_META[normalizeWorkspaceRole(invite.role)].label}.`,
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

  const handleDeclineInvite = async (invite: UserInvitationRecord) => {
    if (!user) return;
    setInviteBusyId(invite.id);
    try {
      await rejectWorkspaceInvitation({ invite, user });
      clearInviteTokenParam();
      pushToast({
        title: `Declined invitation to ${invite.workspaceName}`,
        tone: 'info',
      });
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

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Real-time alerts for task assignments, comments, deadlines, and workspace invites.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveView('settings')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C]"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Preferences</span>
          </button>
          <button
            type="button"
            disabled={unreadIds.length === 0 || markingAll}
            onClick={handleMarkAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>{markingAll ? 'Updating...' : 'Mark all read'}</span>
          </button>
        </div>
      </div>

      {actionableInvitations.length > 0 && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/[0.06] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-indigo-500/20 flex items-center gap-2">
            <MailCheck className="w-4 h-4 text-indigo-500" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Pending Workspace Invitations ({actionableInvitations.length})
            </h2>
          </div>
          <div className="divide-y divide-indigo-500/15">
            {actionableInvitations.map((inv) => {
              const roleLabel = ROLE_META[normalizeWorkspaceRole(inv.role)].label;
              const busy = inviteBusyId === inv.id;
              return (
                <div key={inv.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {inv.workspaceName}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      Invited by {inv.invitedByName} as <span className="font-semibold">{roleLabel}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeclineInvite(inv)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#171B26] disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Decline</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAcceptInvite(inv)}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{busy ? 'Joining...' : 'Accept'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#11141C] border border-slate-200 dark:border-[#232838]">
        {(['ALL', 'UNREAD'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={cn(
              'px-3 py-1.5 text-xs font-medium rounded-md transition-colors',
              filter === tab
                ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500'
            )}
          >
            {tab === 'ALL' ? `All (${resolvedNotifications.length})` : `Unread (${unreadIds.length})`}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <EmptyStateIllustration
          title="You are all caught up"
          description="New task assignments, mentions, and workspace alerts will appear here in real time."
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] divide-y divide-slate-200 dark:divide-[#232838] overflow-hidden">
          {visible.map((item) => (
            <div
              key={item.id}
              className={cn(
                'flex items-stretch justify-between gap-2 transition-colors',
                !item.isRead
                  ? 'bg-indigo-500/[0.04] hover:bg-indigo-500/[0.07]'
                  : 'hover:bg-slate-50 dark:hover:bg-[#171B26]'
              )}
            >
              <button
                type="button"
                onClick={() => handleNotificationClick(item.id, item.isRead)}
                aria-label={
                  item.isRead ? item.title : `${item.title} — click to mark as read`
                }
                className="flex-1 flex items-start gap-3 min-w-0 px-5 py-4 text-left cursor-pointer focus:outline-none"
              >
                <div
                  className={cn(
                    'mt-1 shrink-0',
                    item.isRead ? 'text-slate-400 dark:text-slate-500' : 'text-indigo-500'
                  )}
                >
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {!item.isRead && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <p
                      className={cn(
                        'text-sm truncate',
                        item.isRead
                          ? 'font-normal text-slate-700 dark:text-slate-300'
                          : 'font-semibold text-slate-900 dark:text-slate-100'
                      )}
                    >
                      {item.title}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {item.message}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {item.type.replace(/_/g, ' ')} · {formatRelativeTime(item.createdAt)}
                  </p>
                </div>
              </button>

              <div className="flex items-start py-4 pr-5 shrink-0">
                <button
                  type="button"
                  disabled={togglingId === item.id}
                  onClick={() => handleToggleRead(item.id, !item.isRead)}
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 disabled:opacity-50"
                >
                  {togglingId === item.id ? 'Saving...' : item.isRead ? 'Mark unread' : 'Mark read'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
