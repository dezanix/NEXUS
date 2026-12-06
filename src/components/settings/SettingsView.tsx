import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, LogIn, Monitor, Moon, Save, Sun, Trash2, Upload, X } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import {
  deleteUserAccount,
  updateUserPrivateSettings,
  updateUserPublicProfile,
} from '../../lib/nexusService';
import { cn } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import type { ThemePreference } from '../../types/nexus';
import { Avatar } from '../ui/Primitives';

export function SettingsView() {
  const {
    user,
    isGuestMode,
    guestId,
    actorUid,
    actorDisplayName,
    actorEmail,
    exitGuestMode,
    publicProfile,
    privateProfile,
    effectiveTheme,
    refreshProfile,
    setTheme,
    reducedMotion,
    setReducedMotion,
    highContrast,
    setHighContrast,
    keyboardShortcutsEnabled,
    setKeyboardShortcutsEnabled,
    requestConfirm,
    pushToast,
  } = useNexus();

  const [displayName, setDisplayName] = useState(publicProfile?.displayName || actorDisplayName || '');
  const [jobTitle, setJobTitle] = useState(publicProfile?.jobTitle || '');
  const [bio, setBio] = useState(publicProfile?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(
    publicProfile?.avatarUrl !== undefined ? publicProfile.avatarUrl : user?.photoURL || ''
  );
  const [isDiscoverable, setIsDiscoverable] = useState(publicProfile?.isDiscoverable !== false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [copiedGuestId, setCopiedGuestId] = useState(false);

  const [inAppAssigned, setInAppAssigned] = useState(privateProfile?.notificationPrefs?.inAppAssigned !== false);
  const [inAppComments, setInAppComments] = useState(privateProfile?.notificationPrefs?.inAppComments !== false);
  const [inAppDeadlines, setInAppDeadlines] = useState(privateProfile?.notificationPrefs?.inAppDeadlines !== false);
  const [emailDigest, setEmailDigest] = useState<'INSTANT' | 'DAILY' | 'NONE'>(
    privateProfile?.notificationPrefs?.emailDigest || 'INSTANT'
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    setDisplayName(publicProfile?.displayName || user?.displayName || '');
    setJobTitle(publicProfile?.jobTitle || '');
    setBio(publicProfile?.bio || '');
    setAvatarUrl(
      publicProfile?.avatarUrl !== undefined ? publicProfile.avatarUrl : user?.photoURL || ''
    );
    setIsDiscoverable(publicProfile?.isDiscoverable !== false);
  }, [publicProfile, user]);

  useEffect(() => {
    if (!privateProfile?.notificationPrefs) return;
    setInAppAssigned(privateProfile.notificationPrefs.inAppAssigned !== false);
    setInAppComments(privateProfile.notificationPrefs.inAppComments !== false);
    setInAppDeadlines(privateProfile.notificationPrefs.inAppDeadlines !== false);
    setEmailDigest(privateProfile.notificationPrefs.emailDigest || 'INSTANT');
  }, [privateProfile]);

  const hasProfileChanges = useMemo(() => {
    if (!actorUid) return false;
    const baseName = (publicProfile?.displayName || user?.displayName || '').trim();
    const baseJob = (publicProfile?.jobTitle || '').trim();
    const baseBio = (publicProfile?.bio || '').trim();
    const baseAvatar = (
      publicProfile?.avatarUrl !== undefined ? publicProfile.avatarUrl : user?.photoURL || ''
    ).trim();
    const baseDiscoverable = publicProfile?.isDiscoverable !== false;
    return (
      displayName.trim() !== baseName ||
      jobTitle.trim() !== baseJob ||
      bio.trim() !== baseBio ||
      avatarUrl.trim() !== baseAvatar ||
      isDiscoverable !== baseDiscoverable
    );
  }, [actorUid, user, publicProfile, displayName, jobTitle, bio, avatarUrl, isDiscoverable]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorUid || !displayName.trim() || !hasProfileChanges) return;
    setSavingProfile(true);
    try {
      await updateUserPublicProfile(
        actorUid,
        {
          displayName: displayName.trim(),
          jobTitle: jobTitle.trim(),
          bio: bio.trim(),
          avatarUrl: avatarUrl.trim(),
          isDiscoverable,
        },
        actorEmail
      );
      await refreshProfile();
      pushToast({ title: 'Profile updated', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Update failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !actorUid) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      pushToast({
        title: 'Unsupported image format',
        description: 'Please upload a PNG, JPG, WebP, or GIF image.',
        tone: 'error',
      });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      pushToast({
        title: 'Image exceeds 2 MB limit',
        description: 'Choose a smaller profile photo under 2 MB.',
        tone: 'error',
      });
      return;
    }

    setUploadingAvatar(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected image file.'));
        reader.readAsDataURL(file);
      });

      if (isGuestMode && !user) {
        setAvatarUrl(dataUrl);
        await updateUserPublicProfile(
          actorUid,
          {
            displayName: displayName.trim() || actorDisplayName || 'Guest Builder',
            avatarUrl: dataUrl,
          },
          actorEmail
        );
        await refreshProfile();
        pushToast({
          title: 'Guest avatar updated',
          description: 'Your photo now appears across sandbox boards and activity feeds.',
          tone: 'success',
        });
        return;
      }

      if (!user) return;
      const commaIdx = dataUrl.indexOf(',');
      const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

      const idToken = await user.getIdToken();
      const resp = await fetch('/api/avatars/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as { avatarUrl?: string; error?: string };
      if (!resp.ok || !json.avatarUrl) {
        throw new Error(json.error || `Avatar upload failed (${resp.status})`);
      }

      setAvatarUrl(json.avatarUrl);
      await updateUserPublicProfile(
        user.uid,
        {
          displayName: displayName.trim() || user.displayName || 'Nexus Member',
          avatarUrl: json.avatarUrl,
        },
        user.email
      );
      await refreshProfile();
      pushToast({
        title: 'Profile photo updated',
        description: 'Your avatar now appears across activity feeds and boards.',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Photo upload failed',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveNotificationPrefs = async () => {
    if (!actorUid) return;
    setSavingPrefs(true);
    try {
      await updateUserPrivateSettings(actorUid, {
        notificationPrefs: {
          inAppAssigned,
          inAppComments,
          inAppDeadlines,
          emailDigest,
        },
      });
      await refreshProfile();
      pushToast({ title: 'Notification preferences saved', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to save preferences',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleDeleteAccount = () => {
    if (!user) return;
    requestConfirm({
      title: 'Delete your account permanently?',
      description:
        'Your profile, preferences, notifications, and workspace memberships will be permanently erased. If you own any workspaces, transfer ownership or delete them first.',
      confirmLabel: 'Delete Account',
      busyLabel: 'Deleting account...',
      destructive: true,
      onConfirm: async () => {
        await deleteUserAccount(user);
        pushToast({ title: 'Account deleted', tone: 'info' });
      },
    });
  };

  const copyGuestId = async () => {
    if (!guestId) return;
    try {
      await navigator.clipboard.writeText(guestId);
      setCopiedGuestId(true);
      setTimeout(() => setCopiedGuestId(false), 2000);
      pushToast({ title: 'Guest ID copied', description: guestId, tone: 'info' });
    } catch {
      pushToast({ title: 'Guest ID', description: guestId, tone: 'info' });
    }
  };

  const currentTheme: ThemePreference = privateProfile?.themePreference
    ? privateProfile.themePreference
    : effectiveTheme === 'dark'
    ? 'DARK'
    : 'LIGHT';

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          User Settings
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage your collaboration profile, theme appearance, accessibility, and alert preferences.
        </p>
      </div>

      {isGuestMode && guestId && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/[0.06] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                Guest Test Session
              </p>
              <button
                type="button"
                onClick={copyGuestId}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-mono text-xs font-medium hover:bg-indigo-500/25 cursor-pointer"
                title="Copy Guest ID"
              >
                <span>{guestId}</span>
                {copiedGuestId ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Full interactive sandbox enabled with your generated Guest ID. Create an account anytime to persist workspaces in the cloud.
            </p>
          </div>
          <button
            type="button"
            onClick={exitGuestMode}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white shrink-0 cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In / Create Account</span>
          </button>
        </div>
      )}

      {/* Profile Card */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar name={displayName || 'User'} src={avatarUrl || undefined} size="lg" />
            <div>
              <h2 className="font-display text-sm font-semibold">Profile Identity</h2>
              <p className="text-xs text-slate-500 font-mono">{actorEmail || guestId}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#171B26] transition-colors cursor-pointer whitespace-nowrap shrink-0',
                uploadingAvatar && 'opacity-50 pointer-events-none'
              )}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingAvatar ? 'Uploading...' : 'Upload Photo'}</span>
              <input
                type="file"
                className="hidden"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleAvatarUpload}
                disabled={uploadingAvatar}
              />
            </label>
            {avatarUrl.trim() && (
              <button
                type="button"
                onClick={() => setAvatarUrl('')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-50 dark:hover:bg-[#171B26] transition-colors whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Use Initials</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1.5">Display Name</label>
            <input
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5">Job Title</label>
            <input
              type="text"
              maxLength={100}
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5">Avatar URL (or upload a photo above)</label>
          <input
            type="text"
            maxLength={2000}
            value={avatarUrl}
            onChange={(e) => setAvatarUrl(e.target.value)}
            placeholder="https://... or /api/avatars/file/..."
            className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5">Bio</label>
          <textarea
            rows={2}
            maxLength={500}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3 py-2 text-sm"
          />
        </div>

        <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={isDiscoverable}
            onChange={(e) => setIsDiscoverable(e.target.checked)}
          />
          <span>Allow email invitations to notify my account when invited directly</span>
        </label>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile || !hasProfileChanges}
            title={!hasProfileChanges ? 'No changes to save' : undefined}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingProfile ? 'Saving...' : 'Save Profile'}</span>
          </button>
        </div>
      </form>

      {/* Theme & Accessibility */}
      <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-6 space-y-5">
        <h2 className="font-display text-sm font-semibold">Appearance &amp; Accessibility</h2>

        <div className="grid grid-cols-3 gap-3">
          {([
            { id: 'DARK', label: 'Dark', icon: <Moon className="w-4 h-4" /> },
            { id: 'LIGHT', label: 'Light', icon: <Sun className="w-4 h-4" /> },
            { id: 'SYSTEM', label: 'System', icon: <Monitor className="w-4 h-4" /> },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTheme(opt.id)}
              className={cn(
                'flex items-center justify-center gap-2 py-2.5 rounded-lg border text-xs font-medium transition-colors',
                currentTheme === opt.id
                  ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-[#232838] text-slate-600 dark:text-slate-400'
              )}
            >
              {opt.icon}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        <div className="space-y-3 pt-2">
          <label className="flex items-center justify-between text-xs">
            <span>Reduced motion (minimize animations and parallax)</span>
            <input
              type="checkbox"
              checked={reducedMotion}
              onChange={(e) => setReducedMotion(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between text-xs">
            <span>High contrast borders and surface separation</span>
            <input
              type="checkbox"
              checked={highContrast}
              onChange={(e) => setHighContrast(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between text-xs">
            <span>Enable single-key navigation shortcuts (G + D/B/P/C/A, ?)</span>
            <input
              type="checkbox"
              checked={keyboardShortcutsEnabled}
              onChange={(e) => setKeyboardShortcutsEnabled(e.target.checked)}
            />
          </label>
        </div>
      </div>

      {/* Notification Preferences */}
      <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-6 space-y-4">
        <h2 className="font-display text-sm font-semibold">Notification Preferences</h2>
        <div className="space-y-2.5 text-xs">
          <label className="flex items-center justify-between">
            <span>Task assignment alerts</span>
            <input
              type="checkbox"
              checked={inAppAssigned}
              onChange={(e) => setInAppAssigned(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between">
            <span>Real-time comment notifications</span>
            <input
              type="checkbox"
              checked={inAppComments}
              onChange={(e) => setInAppComments(e.target.checked)}
            />
          </label>
          <label className="flex items-center justify-between">
            <span>Upcoming deadline reminders</span>
            <input
              type="checkbox"
              checked={inAppDeadlines}
              onChange={(e) => setInAppDeadlines(e.target.checked)}
            />
          </label>
          <div className="flex items-center justify-between pt-1">
            <span>Digest cadence</span>
            <select
              value={emailDigest}
              onChange={(e) => setEmailDigest(e.target.value as 'INSTANT' | 'DAILY' | 'NONE')}
              className="rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-2.5 py-1.5 text-xs"
            >
              <option value="INSTANT">Instant</option>
              <option value="DAILY">Daily summary</option>
              <option value="NONE">Disabled</option>
            </select>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingPrefs}
            onClick={handleSaveNotificationPrefs}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] hover:bg-slate-50 dark:hover:bg-[#171B26] disabled:opacity-50"
          >
            {savingPrefs ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </div>

      {/* Danger Zone (Authenticated) or Guest Session Exit */}
      {isGuestMode ? (
        <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-6 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Guest Session Controls
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Exiting Guest Session clears your temporary sandbox data ({guestId}) and returns you to the login screen.
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={exitGuestMode}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Exit Guest Session &amp; Sign In</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-red-500/30 bg-red-500/[0.04] p-6 space-y-3">
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
            <AlertTriangle className="w-4 h-4" />
            <h2 className="font-display text-sm font-semibold">Danger Zone</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Permanently delete your account, profile, preferences, and workspace memberships. Workspaces where you are the sole Owner must be transferred or deleted before account deletion.
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleDeleteAccount}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Account</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
