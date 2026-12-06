import { useEffect, useMemo, useState } from 'react';
import { useNexus } from '../context/NexusContext';
import { fetchPublicProfilesByUids } from '../lib/nexusService';
import type { UserPublic } from '../types/nexus';

export interface ResolvedActorProfile {
  uid: string;
  displayName: string;
  avatarUrl?: string;
}

export function useActorProfiles(extraUids: string[] = []) {
  const { user, actorUid, isGuestMode, publicProfile, members, membersByUid } = useNexus();
  const [publicProfilesByUid, setPublicProfilesByUid] = useState<Record<string, UserPublic>>({});

  const uidsKey = useMemo(() => {
    const uids = new Set<string>();
    for (const id of extraUids) {
      if (id) uids.add(id);
    }
    for (const m of members) {
      if (m.uid) uids.add(m.uid);
    }
    return Array.from(uids).sort().join(',');
  }, [extraUids, members]);

  useEffect(() => {
    if (!uidsKey || !user || isGuestMode) {
      setPublicProfilesByUid({});
      return;
    }
    let cancelled = false;
    const uids = uidsKey.split(',').filter(Boolean);
    fetchPublicProfilesByUids(uids)
      .then((profiles) => {
        if (!cancelled) {
          setPublicProfilesByUid(profiles);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [uidsKey, user, isGuestMode]);

  const profilesByUid = useMemo(() => {
    const merged: Record<string, Pick<UserPublic, 'uid' | 'displayName' | 'avatarUrl'>> = {
      ...publicProfilesByUid,
    };
    if (actorUid) {
      const liveAvatar =
        publicProfile?.avatarUrl !== undefined
          ? publicProfile.avatarUrl
          : merged[actorUid]?.avatarUrl ?? user?.photoURL ?? undefined;
      merged[actorUid] = {
        uid: actorUid,
        displayName:
          publicProfile?.displayName ||
          merged[actorUid]?.displayName ||
          user?.displayName ||
          'Guest Builder',
        avatarUrl: liveAvatar,
      };
    }
    return merged;
  }, [publicProfilesByUid, actorUid, user, publicProfile]);

  const resolveActor = useMemo(() => {
    return (actorId: string, fallbackName?: string): ResolvedActorProfile => {
      const profile = profilesByUid[actorId];
      const member = membersByUid[actorId];
      const displayName =
        profile?.displayName || member?.displayName || fallbackName || 'Workspace Member';
      const avatarUrl =
        profile && profile.avatarUrl !== undefined
          ? profile.avatarUrl || undefined
          : member?.avatarUrl || undefined;
      return {
        uid: actorId,
        displayName,
        avatarUrl,
      };
    };
  }, [profilesByUid, membersByUid]);

  return { profilesByUid, resolveActor };
}
