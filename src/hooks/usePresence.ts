import { useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { PresenceRecord, UserProfile } from '../types';

export function useNow(intervalMs = 30_000): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return nowMs;
}

/**
 * Subscribe to individual /presence/{uid} documents.
 * Firestore security rules enforce showLastSeen / friends-only / admin access;
 * permission denials resolve to null so hidden statuses are never exposed.
 */
export function usePresenceMap(
  uids: string[],
  enabled = true
): Record<string, PresenceRecord | null> {
  const [map, setMap] = useState<Record<string, PresenceRecord | null>>({});

  const key = useMemo(() => {
    const unique = Array.from(new Set(uids.filter(Boolean))).slice(0, 50).sort();
    return unique.join(',');
  }, [uids]);

  useEffect(() => {
    if (!enabled || !key) {
      setMap({});
      return;
    }
    const targetIds = key.split(',').filter(Boolean);
    const unsubs = targetIds.map((targetUid) =>
      onSnapshot(
        doc(db, 'presence', targetUid),
        (snap) => {
          setMap((prev) => ({
            ...prev,
            [targetUid]: snap.exists() ? (snap.data() as PresenceRecord) : null,
          }));
        },
        () => {
          // Hidden by Firestore rules (Show Last Seen OFF or friends-only) or missing
          setMap((prev) => ({
            ...prev,
            [targetUid]: null,
          }));
        }
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [enabled, key]);

  return map;
}

/**
 * Fetch specific /users/{uid} documents by ID without running a collection list query.
 * Keeps member discovery locked down while preserving chats, friends, groups, and gifts.
 */
export function useUserProfilesByIds(uids: string[], enabled = true): Map<string, UserProfile> {
  const cacheRef = useRef<Map<string, UserProfile>>(new Map());
  const [version, setVersion] = useState(0);

  const key = useMemo(() => {
    const unique = Array.from(new Set(uids.filter(Boolean))).slice(0, 60).sort();
    return unique.join(',');
  }, [uids]);

  useEffect(() => {
    if (!enabled || !key) return;
    let active = true;
    const missing = key.split(',').filter((id) => id && !cacheRef.current.has(id));
    if (missing.length === 0) return;

    void Promise.all(
      missing.map(async (id) => {
        try {
          const snap = await getDoc(doc(db, 'users', id));
          if (snap.exists() && active) {
            cacheRef.current.set(id, snap.data() as UserProfile);
            return true;
          }
        } catch {
          // ignore inaccessible or deleted user docs
        }
        return false;
      })
    ).then((results) => {
      if (active && results.some(Boolean)) {
        setVersion((v) => v + 1);
      }
    });

    return () => {
      active = false;
    };
  }, [enabled, key]);

  return useMemo(() => {
    const next = new Map<string, UserProfile>();
    if (!key) return next;
    for (const id of key.split(',')) {
      const p = cacheRef.current.get(id);
      if (p) next.set(id, p);
    }
    void version;
    return next;
  }, [key, version]);
}
