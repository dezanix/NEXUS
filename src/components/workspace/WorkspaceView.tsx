import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Clock,
  Copy,
  LogOut,
  Mail,
  Save,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import {
  deleteWorkspace,
  expireInvitation,
  leaveWorkspace,
  removeWorkspaceMember,
  revokeInvitation,
  sendWorkspaceInvitationsBatch,
  transferWorkspaceOwnership,
  updateWorkspaceDetails,
  updateWorkspaceMemberRole,
} from '../../lib/nexusService';
import { parseBulkInviteEmails } from '../../lib/inviteBatch';
import {
  canChangeMemberRole,
  canRemoveWorkspaceMember,
  getAssignableInviteRoles,
  normalizeWorkspaceRole,
  ROLE_META,
} from '../../lib/rbac';
import { cn } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import type { InvitableRole, WorkspaceRole } from '../../types/nexus';
import { TeamActivityFeed } from '../activity/TeamActivityFeed';
import { useActorProfiles } from '../../hooks/useActorProfiles';
import { WorkspaceErrorState } from '../motion/MotionSystem';
import { Avatar } from '../ui/Primitives';

export function WorkspaceView() {
  const {
    user,
    isGuestMode,
    guestId,
    actorUid,
    actorDisplayName,
    activeWorkspaceId,
    activeWorkspace,
    myWorkspaceRole,
    canAccess,
    guardAccess,
    members,
    invitations,
    workspaceDataError,
    retryWorkspaceSync,
    requestConfirm,
    pushToast,
  } = useNexus();

  const { resolveActor } = useActorProfiles();

  const [wsName, setWsName] = useState(activeWorkspace?.name || '');
  const [wsDesc, setWsDesc] = useState(activeWorkspace?.description || '');
  const [savingWs, setSavingWs] = useState(false);

  const assignableRoles = useMemo(
    () => getAssignableInviteRoles(myWorkspaceRole),
    [myWorkspaceRole]
  );

  const [inviteMode, setInviteMode] = useState<'chips' | 'bulk'>('chips');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteQueue, setInviteQueue] = useState<string[]>([]);
  const [bulkInviteText, setBulkInviteText] = useState('');
  const [inviteRole, setInviteRole] = useState<InvitableRole>('MEMBER');
  const [inviting, setInviting] = useState(false);
  const [generatedInvites, setGeneratedInvites] = useState<
    Array<{ email: string; token: string; url: string; registeredAccountFound: boolean }>
  >([]);
  const [skippedInvites, setSkippedInvites] = useState<Array<{ email: string; reason: string }>>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [roleUpdatingUid, setRoleUpdatingUid] = useState<string | null>(null);
  const [inviteActionId, setInviteActionId] = useState<string | null>(null);
  const [transferTargetUid, setTransferTargetUid] = useState<string>('');

  const canInvite = canAccess('invite', 'member');
  const canManageInvitations = canAccess('delete', 'member');
  const canUpdateWorkspace = canAccess('update', 'workspace');
  const canDeleteWorkspace = canAccess('delete', 'workspace');
  const canTransferOwnership = canAccess('transfer', 'workspace');

  const hasWorkspaceChanges = useMemo(() => {
    if (!activeWorkspace) return false;
    return (
      wsName.trim() !== (activeWorkspace.name || '').trim() ||
      wsDesc.trim() !== (activeWorkspace.description || '').trim()
    );
  }, [activeWorkspace, wsName, wsDesc]);

  const ownerCount = useMemo(
    () => members.filter((m) => normalizeWorkspaceRole(m.role) === 'OWNER').length,
    [members]
  );

  const nonOwnerCandidates = useMemo(
    () => members.filter((m) => m.uid !== actorUid && normalizeWorkspaceRole(m.role) !== 'OWNER'),
    [members, actorUid]
  );

  const pendingInvitePreview = useMemo(() => {
    if (inviteMode === 'bulk') {
      return parseBulkInviteEmails(bulkInviteText, inviteQueue);
    }
    return parseBulkInviteEmails(inviteEmail, inviteQueue);
  }, [inviteMode, bulkInviteText, inviteEmail, inviteQueue]);

  const totalPendingInviteCount = inviteQueue.length + pendingInvitePreview.validEmails.length;

  useEffect(() => {
    setWsName(activeWorkspace?.name || '');
    setWsDesc(activeWorkspace?.description || '');
  }, [activeWorkspace]);

  useEffect(() => {
    if (assignableRoles.length > 0 && !assignableRoles.includes(inviteRole)) {
      setInviteRole(assignableRoles.includes('MEMBER') ? 'MEMBER' : assignableRoles[0]);
    }
  }, [assignableRoles, inviteRole]);

  useEffect(() => {
    if (nonOwnerCandidates.length > 0 && !nonOwnerCandidates.some((m) => m.uid === transferTargetUid)) {
      setTransferTargetUid(nonOwnerCandidates[0].uid);
    } else if (nonOwnerCandidates.length === 0) {
      setTransferTargetUid('');
    }
  }, [nonOwnerCandidates, transferTargetUid]);

  if (workspaceDataError) {
    return (
      <WorkspaceErrorState
        error={workspaceDataError}
        onRetry={retryWorkspaceSync}
      />
    );
  }

  const copyInviteLink = async (token: string, key: string) => {
    const link = `${window.location.origin}?invite=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
      pushToast({ title: 'Invitation link copied', tone: 'info' });
    } catch {
      pushToast({
        title: 'Copy link manually',
        description: link,
        tone: 'info',
      });
    }
  };

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !wsName.trim() || !hasWorkspaceChanges) return;
    if (!guardAccess('update', 'workspace', { resourceWorkspaceId: activeWorkspaceId })) return;
    setSavingWs(true);
    try {
      await updateWorkspaceDetails(
        activeWorkspaceId,
        { name: wsName, description: wsDesc },
        activeWorkspace?.memberUids
      );
      pushToast({ title: 'Workspace settings saved', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setSavingWs(false);
    }
  };

  const switchInviteMode = (nextMode: 'chips' | 'bulk') => {
    if (nextMode === inviteMode) return;
    if (nextMode === 'bulk') {
      const merged = [
        ...inviteQueue,
        ...parseBulkInviteEmails(inviteEmail, inviteQueue).validEmails,
      ];
      setBulkInviteText(merged.join('\n'));
      setInviteEmail('');
      setInviteQueue([]);
    } else {
      const parsed = parseBulkInviteEmails(bulkInviteText, inviteQueue);
      if (parsed.validEmails.length > 0) {
        setInviteQueue((prev) => [...prev, ...parsed.validEmails]);
      }
      setInviteEmail(parsed.invalidTokens.join(', '));
      setBulkInviteText('');
    }
    setInviteMode(nextMode);
  };

  const commitChipInput = (rawText: string) => {
    const parsed = parseBulkInviteEmails(rawText, inviteQueue);
    if (parsed.validEmails.length > 0) {
      setInviteQueue((prev) => [...prev, ...parsed.validEmails]);
    }
    if (parsed.invalidTokens.length > 0) {
      setInviteEmail(parsed.invalidTokens.join(', '));
      pushToast({
        title: 'Some entries skipped',
        description: `Invalid email format: ${parsed.invalidTokens.slice(0, 3).join(', ')}${
          parsed.invalidTokens.length > 3 ? ` (+${parsed.invalidTokens.length - 3} more)` : ''
        }`,
        tone: 'warning',
      });
    } else {
      setInviteEmail('');
    }
  };

  const handleChipKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';' || e.key === 'Tab') {
      if (!inviteEmail.trim()) {
        if (e.key !== 'Enter' && e.key !== 'Tab') e.preventDefault();
        return;
      }
      e.preventDefault();
      commitChipInput(inviteEmail);
      return;
    }
    if (e.key === 'Backspace' && !inviteEmail && inviteQueue.length > 0) {
      setInviteQueue((prev) => prev.slice(0, -1));
    }
  };

  const handleChipPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!pasted) return;
    if (/[\s,;<>]/.test(pasted)) {
      e.preventDefault();
      commitChipInput(`${inviteEmail} ${pasted}`);
    }
  };

  const copyAllInviteLinks = async () => {
    if (generatedInvites.length === 0) return;
    const text = generatedInvites.map((item) => `${item.email}: ${item.url}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId('all');
      setTimeout(() => setCopiedId((prev) => (prev === 'all' ? null : prev)), 2000);
      pushToast({
        title: `Copied ${generatedInvites.length} invitation links`,
        tone: 'info',
      });
    } catch {
      pushToast({
        title: 'Clipboard unavailable',
        description: 'Please copy the individual invitation links below.',
        tone: 'warning',
      });
    }
  };

  const handleEmailInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !activeWorkspace || !actorUid) return;
    if (!guardAccess('invite', 'member', { resourceWorkspaceId: activeWorkspaceId })) return;

    const rawRemainder = inviteMode === 'bulk' ? bulkInviteText : inviteEmail;
    const parsedRemainder = parseBulkInviteEmails(rawRemainder, inviteQueue);
    const allTargetEmails = [...inviteQueue, ...parsedRemainder.validEmails];

    if (allTargetEmails.length === 0) {
      pushToast({
        title: 'Enter valid email address(es)',
        description:
          parsedRemainder.invalidTokens.length > 0
            ? `Unrecognized email: ${parsedRemainder.invalidTokens.slice(0, 3).join(', ')}`
            : 'Type or paste one or more email addresses separated by commas or new lines.',
        tone: 'error',
      });
      return;
    }

    setInviting(true);
    try {
      const res = await sendWorkspaceInvitationsBatch({
        workspaceId: activeWorkspaceId,
        workspaceName: activeWorkspace.name,
        workspaceSlug: activeWorkspace.slug,
        emails: allTargetEmails,
        actorRole: myWorkspaceRole,
        role: inviteRole,
        invitedByUid: actorUid,
        invitedByName: actorDisplayName,
        currentMemberUids: activeWorkspace.memberUids,
        currentMembers: members,
        existingInvitations: invitations,
      });

      const createdLinks = res.sent.map((item) => ({
        email: item.email,
        token: item.token,
        url: `${window.location.origin}?invite=${encodeURIComponent(item.token)}`,
        registeredAccountFound: item.registeredAccountFound,
      }));
      const formatSkipped = parsedRemainder.invalidTokens.map((tok) => ({
        email: tok,
        reason: 'Invalid email format',
      }));
      const combinedSkipped = [...res.skipped, ...formatSkipped];

      setGeneratedInvites(createdLinks);
      setSkippedInvites(combinedSkipped);

      if (res.sent.length > 0) {
        setInviteQueue([]);
        setInviteEmail('');
        setBulkInviteText('');
      }

      if (res.sent.length === 0 && combinedSkipped.length > 0) {
        pushToast({
          title: 'No invitations sent',
          description: `${combinedSkipped[0].email}: ${combinedSkipped[0].reason}`,
          tone: 'warning',
        });
      } else if (res.sent.length === 1) {
        const only = res.sent[0];
        pushToast({
          title: 'Invitation sent',
          description: only.registeredAccountFound
            ? `Registered user notified and invitation link generated for ${only.email}.`
            : `Invitation link generated for ${only.email}.${
                combinedSkipped.length > 0 ? ` (${combinedSkipped.length} skipped)` : ''
              }`,
          tone: 'success',
        });
      } else {
        const notifiedCount = res.sent.filter((s) => s.registeredAccountFound).length;
        pushToast({
          title: `${res.sent.length} invitations sent`,
          description: `${
            notifiedCount > 0 ? `${notifiedCount} existing account(s) notified. ` : ''
          }${combinedSkipped.length > 0 ? `${combinedSkipped.length} skipped.` : 'All invitation links are ready below.'}`,
          tone: 'success',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Invitation failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (memberUid: string, nextRole: WorkspaceRole) => {
    if (!activeWorkspaceId || !actorUid) return;
    const targetMember = members.find((m) => m.uid === memberUid);
    if (
      !guardAccess('manage', 'member', {
        resourceWorkspaceId: activeWorkspaceId,
        targetRole: targetMember?.role,
        nextRole,
        isSelf: memberUid === actorUid,
        ownerCount,
      })
    ) {
      return;
    }
    setRoleUpdatingUid(memberUid);
    try {
      await updateWorkspaceMemberRole({
        workspaceId: activeWorkspaceId,
        actorUid,
        actorRole: myWorkspaceRole,
        members,
        targetUid: memberUid,
        nextRole,
      });
      pushToast({
        title: 'Member role updated',
        description: `Role set to ${ROLE_META[nextRole].label}.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Role update failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setRoleUpdatingUid(null);
    }
  };

  const handleRemoveMember = (memberUid: string, name: string) => {
    if (!activeWorkspaceId || !activeWorkspace || !actorUid) return;
    const targetMember = members.find((m) => m.uid === memberUid);
    if (
      !guardAccess('delete', 'member', {
        resourceWorkspaceId: activeWorkspaceId,
        targetRole: targetMember?.role,
        isSelf: memberUid === actorUid,
        ownerCount,
      })
    ) {
      return;
    }
    requestConfirm({
      title: `Remove ${name}?`,
      description: 'They will immediately lose access to all projects, boards, tasks, and analytics in this workspace.',
      confirmLabel: 'Remove Member',
      busyLabel: 'Removing member...',
      destructive: true,
      onConfirm: async () => {
        await removeWorkspaceMember({
          workspaceId: activeWorkspaceId,
          actorUid,
          actorRole: myWorkspaceRole,
          members,
          targetUid: memberUid,
          currentMemberUids: activeWorkspace.memberUids,
        });
        pushToast({ title: `${name} removed from workspace`, tone: 'info' });
      },
    });
  };

  const handleTransferOwnership = () => {
    if (!activeWorkspaceId || !activeWorkspace || !actorUid || !transferTargetUid) return;
    if (!guardAccess('transfer', 'workspace', { resourceWorkspaceId: activeWorkspaceId })) return;
    const recipient = members.find((m) => m.uid === transferTargetUid);
    if (!recipient) return;
    const recipientName = resolveActor(recipient.uid, recipient.displayName).displayName;

    requestConfirm({
      title: `Transfer ownership to ${recipientName}?`,
      description: `You will become an Admin and ${recipientName} will become the sole Owner of "${activeWorkspace.name}".`,
      confirmLabel: 'Transfer Ownership',
      busyLabel: 'Transferring...',
      destructive: true,
      onConfirm: async () => {
        await transferWorkspaceOwnership({
          workspaceId: activeWorkspaceId,
          currentOwnerUid: actorUid,
          newOwnerUid: recipient.uid,
          members,
        });
        pushToast({
          title: 'Ownership transferred',
          description: `${recipientName} is now the workspace Owner.`,
          tone: 'success',
        });
      },
    });
  };

  const handleLeaveWorkspace = () => {
    if (!activeWorkspaceId || !activeWorkspace || !user) return;
    requestConfirm({
      title: `Leave "${activeWorkspace.name}"?`,
      description: 'You will immediately lose access to this workspace unless an administrator invites you again.',
      confirmLabel: 'Leave Workspace',
      busyLabel: 'Leaving...',
      destructive: true,
      onConfirm: async () => {
        await leaveWorkspace({
          workspaceId: activeWorkspaceId,
          userUid: user.uid,
          ownerId: activeWorkspace.ownerId,
          currentMemberUids: activeWorkspace.memberUids,
        });
        pushToast({ title: `Left ${activeWorkspace.name}`, tone: 'info' });
      },
    });
  };

  const handleDeleteWorkspace = () => {
    if (!activeWorkspaceId || !activeWorkspace) return;
    if (!guardAccess('delete', 'workspace', { resourceWorkspaceId: activeWorkspaceId })) return;
    requestConfirm({
      title: `Delete "${activeWorkspace.name}"?`,
      description: 'This permanently deletes the workspace along with all projects, boards, columns, tasks, comments, and member memberships. This cannot be undone.',
      confirmLabel: 'Delete Workspace',
      busyLabel: 'Deleting workspace...',
      destructive: true,
      onConfirm: async () => {
        await deleteWorkspace(activeWorkspaceId, activeWorkspace.ownerId);
        pushToast({ title: 'Workspace permanently deleted', tone: 'info' });
      },
    });
  };

  const handleRevokeInvitation = (inviteId: string, email: string) => {
    if (!activeWorkspaceId) return;
    if (!guardAccess('delete', 'member', { resourceWorkspaceId: activeWorkspaceId })) return;
    requestConfirm({
      title: `Revoke invitation for ${email}?`,
      description: 'The invitation link will immediately become invalid and can no longer be accepted.',
      confirmLabel: 'Revoke Invitation',
      busyLabel: 'Revoking...',
      destructive: true,
      onConfirm: async () => {
        await revokeInvitation(activeWorkspaceId, inviteId);
        pushToast({ title: `Invitation revoked for ${email}`, tone: 'info' });
      },
    });
  };

  const handleExpireInvitation = async (inviteId: string, email: string) => {
    if (!activeWorkspaceId) return;
    if (!guardAccess('delete', 'member', { resourceWorkspaceId: activeWorkspaceId })) return;
    setInviteActionId(inviteId);
    try {
      await expireInvitation(activeWorkspaceId, inviteId);
      pushToast({ title: `Invitation marked expired for ${email}`, tone: 'info' });
    } catch (err) {
      pushToast({
        title: 'Failed to expire invitation',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setInviteActionId(null);
    }
  };

  const myRoleMeta = ROLE_META[normalizeWorkspaceRole(myWorkspaceRole)];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Team &amp; Workspace
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage workspace configuration, 5-tier RBAC member roles, invitations, and audit activity.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {isGuestMode && guestId && (
            <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-mono text-indigo-600 dark:text-indigo-300">
              {guestId}
            </div>
          )}
          <div className="rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] px-3 py-1.5 text-xs">
            <span className="text-slate-500 mr-1.5">Your Role:</span>
            <span className={cn('font-semibold', myRoleMeta.textClass)}>{myRoleMeta.label}</span>
          </div>

          {!isGuestMode && user && normalizeWorkspaceRole(myWorkspaceRole) !== 'OWNER' && activeWorkspace && (
            <button
              type="button"
              onClick={handleLeaveWorkspace}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Leave Workspace</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Members & Invitations */}
        <div className="lg:col-span-2 space-y-6">
          {/* Invite Form (Single or Unlimited Multi-Person Batch) */}
          {canInvite && assignableRoles.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Invite Team Members
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Add one email or paste any number of emails (no limit). Separate with commas, spaces, or new lines.
                  </p>
                </div>

                <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] p-0.5 text-[11px] font-medium shrink-0">
                  <button
                    type="button"
                    onClick={() => switchInviteMode('chips')}
                    className={cn(
                      'px-2.5 py-1 rounded-md transition-colors',
                      inviteMode === 'chips'
                        ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    )}
                  >
                    Quick / Multi-Add
                  </button>
                  <button
                    type="button"
                    onClick={() => switchInviteMode('bulk')}
                    className={cn(
                      'px-2.5 py-1 rounded-md transition-colors',
                      inviteMode === 'bulk'
                        ? 'bg-white dark:bg-[#171B26] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    )}
                  >
                    Bulk Paste
                  </button>
                </div>
              </div>

              <form onSubmit={handleEmailInvite} className="mt-3 space-y-2.5">
                {inviteMode === 'chips' ? (
                  <div className="rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] p-2 focus-within:ring-2 focus-within:ring-indigo-500">
                    {inviteQueue.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pb-2 mb-2 border-b border-slate-200/80 dark:border-[#232838]">
                        {inviteQueue.map((email) => (
                          <span
                            key={email}
                            className="inline-flex items-center gap-1 rounded-md bg-indigo-500/10 border border-indigo-500/25 px-2 py-0.5 text-xs font-mono text-indigo-700 dark:text-indigo-300"
                          >
                            <span className="truncate max-w-[220px]">{email}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setInviteQueue((prev) => prev.filter((item) => item !== email))
                              }
                              aria-label={`Remove ${email}`}
                              className="text-indigo-500 hover:text-indigo-700 dark:hover:text-white"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <input
                      type="text"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      onKeyDown={handleChipKeyDown}
                      onPaste={handleChipPaste}
                      placeholder={
                        inviteQueue.length === 0
                          ? 'teammate@company.com (press Enter/comma or paste multiple emails)'
                          : 'Add more emails...'
                      }
                      className="w-full bg-transparent px-1.5 py-1 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <textarea
                      rows={4}
                      value={bulkInviteText}
                      onChange={(e) => setBulkInviteText(e.target.value)}
                      placeholder={'Paste unlimited emails separated by new lines, commas, or spaces:\nalice@company.com, bob@company.com\n"Charlie" <charlie@company.com>'}
                      className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                    />
                    {pendingInvitePreview.invalidTokens.length > 0 && (
                      <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                        Ignoring {pendingInvitePreview.invalidTokens.length} invalid entr
                        {pendingInvitePreview.invalidTokens.length === 1 ? 'y' : 'ies'}:{' '}
                        {pendingInvitePreview.invalidTokens.slice(0, 3).join(', ')}
                        {pendingInvitePreview.invalidTokens.length > 3 ? '…' : ''}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">
                      {totalPendingInviteCount === 0
                        ? 'No limit on batch size'
                        : `${totalPendingInviteCount} recipient${totalPendingInviteCount === 1 ? '' : 's'} queued`}
                    </span>
                    {(inviteQueue.length > 0 || bulkInviteText.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          setInviteQueue([]);
                          setInviteEmail('');
                          setBulkInviteText('');
                        }}
                        className="text-slate-500 hover:text-red-500 underline"
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 ml-auto">
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as InvitableRole)}
                      aria-label="Invited role"
                      className="rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {assignableRoles.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_META[r].label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={inviting || totalPendingInviteCount === 0}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>
                        {inviting
                          ? `Sending${totalPendingInviteCount > 1 ? ` (${totalPendingInviteCount})` : ''}...`
                          : totalPendingInviteCount > 1
                          ? `Send ${totalPendingInviteCount} Invites`
                          : 'Send Invite'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>

              {generatedInvites.length === 1 && skippedInvites.length === 0 && (
                <div className="mt-3 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                      Shareable Invitation Link Ready
                    </p>
                    <p className="font-mono text-xs text-slate-700 dark:text-slate-300 truncate">
                      {generatedInvites[0].url}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyInviteLink(generatedInvites[0].token, 'latest')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-indigo-600 hover:bg-indigo-700 text-white shrink-0"
                  >
                    {copiedId === 'latest' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'latest' ? 'Copied' : 'Copy Link'}</span>
                  </button>
                </div>
              )}

              {(generatedInvites.length > 1 || (generatedInvites.length > 0 && skippedInvites.length > 0)) && (
                <div className="mt-3 rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                      {generatedInvites.length} Invitation Link{generatedInvites.length === 1 ? '' : 's'} Ready
                    </p>
                    <button
                      type="button"
                      onClick={copyAllInviteLinks}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-indigo-600 hover:bg-indigo-700 text-white shrink-0"
                    >
                      {copiedId === 'all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === 'all' ? 'Copied All' : 'Copy All Links'}</span>
                    </button>
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-indigo-500/15 rounded-md bg-white/70 dark:bg-[#090B10]/70 border border-indigo-500/20">
                    {generatedInvites.map((item) => (
                      <div key={item.token} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-slate-800 dark:text-slate-200 truncate">{item.email}</span>
                        <button
                          type="button"
                          onClick={() => copyInviteLink(item.token, `batch_${item.token}`)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                        >
                          {copiedId === `batch_${item.token}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === `batch_${item.token}` ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {skippedInvites.length > 0 && (
                <div className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 space-y-1">
                  <p className="font-medium">
                    Skipped {skippedInvites.length} address{skippedInvites.length === 1 ? '' : 'es'}:
                  </p>
                  <ul className="max-h-24 overflow-y-auto space-y-0.5 text-[11px]">
                    {skippedInvites.map((s, idx) => (
                      <li key={`${s.email}_${idx}`} className="truncate">
                        <span className="font-mono">{s.email}</span> — {s.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Member Roster Table */}
          <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232838] flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Workspace Members
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">{members.length} total</span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-[#232838]">
              {members.map((m) => {
                const normalizedRole = normalizeWorkspaceRole(m.role);
                const roleInfo = ROLE_META[normalizedRole];
                const isSelf = m.uid === actorUid;
                const roleCheck = canChangeMemberRole({
                  actorRole: myWorkspaceRole,
                  targetCurrentRole: m.role,
                  nextRole: normalizedRole === 'ADMIN' ? 'MEMBER' : 'ADMIN',
                  isSelf,
                  ownerCount,
                });
                const removeCheck = canRemoveWorkspaceMember({
                  actorRole: myWorkspaceRole,
                  targetRole: m.role,
                  isSelf,
                  ownerCount,
                });

                const actor = resolveActor(m.uid, m.displayName);

                return (
                  <div key={m.uid} className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={actor.displayName} src={actor.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {actor.displayName}
                          {isSelf && (
                            <span className="ml-2 text-xs text-slate-400">(You)</span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 truncate">{m.email || m.uid}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!isSelf && roleCheck.allowed ? (
                        <select
                          value={normalizedRole}
                          disabled={roleUpdatingUid === m.uid}
                          onChange={(e) => handleRoleChange(m.uid, e.target.value as WorkspaceRole)}
                          aria-label={`Role for ${actor.displayName}`}
                          className="rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                        >
                          <option value="ADMIN">Admin</option>
                          <option value="MANAGER">Manager</option>
                          <option value="MEMBER">Member</option>
                          <option value="VIEWER">Viewer</option>
                        </select>
                      ) : (
                        <span className={cn('text-xs font-mono font-medium', roleInfo.textClass)}>
                          {roleInfo.label}
                        </span>
                      )}

                      {!isSelf && removeCheck.allowed && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m.uid, actor.displayName)}
                          aria-label={`Remove ${actor.displayName}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-[#171B26]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Invitations Table */}
          {invitations.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232838] flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Sent Invitations
                </h2>
                <span className="font-mono text-xs text-slate-500 tabular-nums">{invitations.length} records</span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-[#232838]">
                {invitations.map((inv) => {
                  const isExpiredTime =
                    inv.status === 'PENDING' &&
                    Boolean(inv.expiresAtIso) &&
                    Date.parse(inv.expiresAtIso) <= Date.now();
                  const effectiveStatus = isExpiredTime ? 'EXPIRED' : inv.status;
                  const roleLabel = ROLE_META[normalizeWorkspaceRole(inv.role)].label;

                  return (
                    <div key={inv.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{inv.email}</p>
                          <p className="text-slate-500">
                            {roleLabel} ·{' '}
                            <span
                              className={cn(
                                'font-medium',
                                effectiveStatus === 'PENDING' && 'text-indigo-500',
                                effectiveStatus === 'ACCEPTED' && 'text-emerald-500',
                                (effectiveStatus === 'REVOKED' || effectiveStatus === 'REJECTED') && 'text-red-500',
                                effectiveStatus === 'EXPIRED' && 'text-amber-500'
                              )}
                            >
                              {effectiveStatus}
                            </span>
                            {inv.expiresAtIso && (
                              <span> · Expires {new Date(inv.expiresAtIso).toLocaleDateString()}</span>
                            )}
                          </p>
                        </div>
                      </div>

                      {canInvite && effectiveStatus === 'PENDING' && (
                        <div className="flex items-center gap-3 shrink-0">
                          {inv.token && (
                            <button
                              type="button"
                              onClick={() => copyInviteLink(inv.token, inv.id)}
                              className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              {copiedId === inv.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedId === inv.id ? 'Copied' : 'Copy Link'}</span>
                            </button>
                          )}
                          {canManageInvitations && (
                            <>
                              <button
                                type="button"
                                disabled={inviteActionId === inv.id}
                                onClick={() => handleExpireInvitation(inv.id, inv.email)}
                                className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 hover:underline disabled:opacity-50"
                              >
                                <Clock className="w-3.5 h-3.5" />
                                <span>Expire</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRevokeInvitation(inv.id, inv.email)}
                                className="inline-flex items-center gap-1 text-red-500 hover:underline"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Revoke</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Workspace Settings, Ownership Transfer, Danger Zone & Activity Feed */}
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Workspace Settings
            </h2>
            <form onSubmit={handleSaveWorkspace} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Workspace Name
                </label>
                <input
                  type="text"
                  required
                  disabled={!canUpdateWorkspace}
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  disabled={!canUpdateWorkspace}
                  value={wsDesc}
                  onChange={(e) => setWsDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              {canUpdateWorkspace && (
                <button
                  type="submit"
                  disabled={savingWs || !wsName.trim() || !hasWorkspaceChanges}
                  title={!hasWorkspaceChanges ? 'No changes to save' : undefined}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingWs ? 'Saving...' : 'Save Settings'}</span>
                </button>
              )}
            </form>
          </div>

          {canTransferOwnership && (
            <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-amber-500" />
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Transfer Ownership
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Assign another active member as Owner before stepping down to Admin or leaving this workspace.
              </p>
              {nonOwnerCandidates.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Invite at least one additional member to transfer ownership.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <select
                    value={transferTargetUid}
                    onChange={(e) => setTransferTargetUid(e.target.value)}
                    aria-label="New workspace owner"
                    className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {nonOwnerCandidates.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {resolveActor(m.uid, m.displayName).displayName} ({ROLE_META[normalizeWorkspaceRole(m.role)].label})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!transferTargetUid}
                    onClick={handleTransferOwnership}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 disabled:opacity-50"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>Transfer Ownership</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {canDeleteWorkspace && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/[0.04] p-5 space-y-3">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <AlertTriangle className="w-4 h-4" />
                <h2 className="font-display text-sm font-semibold">Danger Zone</h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Permanently remove this workspace, all projects, boards, columns, tasks, and member access records.
              </p>
              <button
                type="button"
                onClick={handleDeleteWorkspace}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Workspace</span>
              </button>
            </div>
          )}

        </div>
      </div>

      <TeamActivityFeed variant="full" />
    </div>
  );
}
