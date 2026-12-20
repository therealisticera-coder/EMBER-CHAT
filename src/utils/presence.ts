import type { Timestamp } from 'firebase/firestore';
import type { PresenceRecord, PrivacyLevel, UserProfile } from '../types';

export const PRESENCE_HEARTBEAT_MS = 60_000;
export const PRESENCE_IDLE_MS = 180_000;
export const PRESENCE_STALE_MS = 150_000;

export function getEffectiveShowLastSeen(profile: Pick<UserProfile, 'showLastSeen' | 'lastSeenPrivacy'> | null | undefined): boolean {
  if (!profile) return true;
  if (typeof profile.showLastSeen === 'boolean') {
    return profile.showLastSeen && profile.lastSeenPrivacy !== 'nobody';
  }
  return profile.lastSeenPrivacy !== 'nobody';
}

export function getEffectiveVisibility(
  showLastSeen: boolean,
  lastSeenPrivacy: PrivacyLevel | undefined
): PrivacyLevel {
  if (!showLastSeen) return 'nobody';
  if (lastSeenPrivacy === 'friends') return 'friends';
  return 'everyone';
}

export function toTimestampMs(ts: Timestamp | null | undefined): number | null {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') {
    const ms = ts.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  const num = Number(ts);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function isPresenceActive(
  presence: Pick<PresenceRecord, 'online' | 'lastSeen'> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!presence || presence.online !== true) return false;
  const seenMs = toTimestampMs(presence.lastSeen);
  if (seenMs === null) return false;
  return nowMs - seenMs <= PRESENCE_STALE_MS;
}

export function formatLastSeenStatus(
  presence: Pick<PresenceRecord, 'online' | 'lastSeen'> | null | undefined,
  nowMs = Date.now()
): string {
  if (!presence) return '';
  if (isPresenceActive(presence, nowMs)) return 'Active now';
  const seenMs = toTimestampMs(presence.lastSeen);
  if (seenMs === null) return '';

  const diffSec = Math.max(0, Math.floor((nowMs - seenMs) / 1000));
  if (diffSec < 60) return 'Last seen just now';

  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    return `Last seen ${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`;
  }

  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return `Last seen ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }

  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `Last seen ${days} ${days === 1 ? 'day' : 'days'} ago`;
  }

  const date = new Date(seenMs);
  return `Last seen ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

export function canViewPresence(params: {
  viewerUid: string | undefined;
  isAdmin: boolean;
  targetUid: string | undefined;
  presence: PresenceRecord | null | undefined;
  isFriend?: boolean;
}): boolean {
  const { viewerUid, isAdmin, targetUid, presence, isFriend = false } = params;
  if (!targetUid || !presence) return false;
  if (isAdmin || (viewerUid && viewerUid === targetUid)) return true;
  if (!presence.showLastSeen || presence.visibility === 'nobody') return false;
  if (presence.visibility === 'friends') return isFriend;
  return true;
}
