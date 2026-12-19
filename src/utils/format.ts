import type { Timestamp } from 'firebase/firestore';
import { friendlyStorageError, isStorageError } from './storageUpload';

export const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,24}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export function makeDirectChatId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return sanitizeId(`dm_${sorted[0].slice(0, 48)}_${sorted[1].slice(0, 48)}`);
}

export function makePairId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort();
  return sanitizeId(`${sorted[0].slice(0, 56)}_${sorted[1].slice(0, 56)}`);
}

export function makeEdgeId(fromUid: string, toUid: string): string {
  return sanitizeId(`${fromUid.slice(0, 56)}_${toUid.slice(0, 56)}`);
}

export function randomId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
  return sanitizeId(`${prefix}_${rand}`);
}

export function safeUrl(url: string | undefined | null): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  return '';
}

export function formatTime(ts: Timestamp | null | undefined): string {
  if (!ts) return '';
  const date = ts.toDate ? ts.toDate() : new Date(Number(ts));
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatRelativeTime(ts: Timestamp | null | undefined): string {
  if (!ts) return 'Just now';
  const date = ts.toDate ? ts.toDate() : new Date(Number(ts));
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function tsToMs(ts: Timestamp | null | undefined): number {
  if (!ts) return Date.now();
  return ts.toMillis ? ts.toMillis() : Date.now();
}

export function extractErrorMessage(err: unknown): string {
  if (!err) return 'An unexpected error occurred.';
  if (isStorageError(err)) {
    return friendlyStorageError(err);
  }
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message);
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.includes('Missing or insufficient permissions')) {
          return 'Permission denied by database security rules.';
        }
        return parsed.error;
      }
    } catch {
      // plain error string
    }
    if (err.message.includes('auth/operation-not-allowed')) {
      return 'Email/Password sign-in is not yet enabled in Firebase Console. Use Google Sign-In or enable Email/Password under Authentication → Sign-in method.';
    }
    if (err.message.includes('auth/invalid-credential')) {
      return 'Invalid email or password.';
    }
    if (err.message.includes('auth/email-already-in-use')) {
      return 'An account with this email already exists.';
    }
    if (err.message.includes('auth/popup-closed-by-user')) {
      return 'Sign-in popup was closed before completing.';
    }
    return err.message;
  }
  return String(err);
}
