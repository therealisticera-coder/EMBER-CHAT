import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { USERNAME_REGEX } from '../utils/format';

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'support',
  'help',
  'owner',
  'official',
  'anonymous',
  'null',
  'undefined',
  'ember',
  'emberchat',
  'ember_chat',
  'team_ember',
  'moderator',
  'mod',
  'staff',
  'security',
  'settings',
  'profile',
  'notifications',
  'friends',
  'chats',
  'groups',
  'channels',
  'stars',
  'gifts',
]);

export interface UsernameValidation {
  valid: boolean;
  normalized: string;
  lower: string;
  error?: string;
}

export type UsernameAvailabilityStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'taken'
  | 'current'
  | 'case_only'
  | 'invalid'
  | 'error';

export function normalizeUsernameInput(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export function validateUsername(raw: string, currentUsername = ''): UsernameValidation {
  const normalized = normalizeUsernameInput(raw);
  const lower = normalized.toLowerCase();
  const currentLower = normalizeUsernameInput(currentUsername).toLowerCase();

  if (!normalized) {
    return { valid: false, normalized, lower, error: 'Username is required.' };
  }
  if (normalized.length < 3 || normalized.length > 24) {
    return { valid: false, normalized, lower, error: 'Username must be between 3 and 24 characters.' };
  }
  if (!USERNAME_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      lower,
      error: 'Use only letters, numbers, and underscores (no spaces or special characters).',
    };
  }
  if (/^_+$/.test(normalized)) {
    return { valid: false, normalized, lower, error: 'Username must include at least one letter or number.' };
  }
  if (lower !== currentLower && RESERVED_USERNAMES.has(lower)) {
    return { valid: false, normalized, lower, error: 'This username is reserved. Please choose another.' };
  }

  return { valid: true, normalized, lower };
}

export async function checkUsernameAvailability(
  raw: string,
  currentUid: string,
  currentUsername = ''
): Promise<{ status: UsernameAvailabilityStatus; normalized: string; error?: string }> {
  const v = validateUsername(raw, currentUsername);
  if (!v.valid) {
    return { status: 'invalid', normalized: v.normalized, error: v.error };
  }

  const currentNorm = normalizeUsernameInput(currentUsername);
  if (v.normalized === currentNorm) {
    return { status: 'current', normalized: v.normalized };
  }
  if (v.lower === currentNorm.toLowerCase()) {
    return { status: 'case_only', normalized: v.normalized };
  }

  try {
    const snap = await getDoc(doc(db, 'usernames', v.lower));
    if (!snap.exists()) {
      return { status: 'available', normalized: v.normalized };
    }
    const existingUid = snap.data()?.uid as string | undefined;
    if (existingUid === currentUid) {
      return { status: 'case_only', normalized: v.normalized };
    }
    return { status: 'taken', normalized: v.normalized, error: `@${v.normalized} is already taken.` };
  } catch (err) {
    console.warn('Username availability check error:', err);
    return { status: 'error', normalized: v.normalized, error: 'Unable to check availability right now.' };
  }
}

async function syncOwnGroupMemberUsernames(uid: string, newUsername: string) {
  try {
    const gSnap = await getDocs(
      query(collection(db, 'groups'), where('memberIds', 'array-contains', uid), limit(100))
    );
    await Promise.allSettled(
      gSnap.docs.map((gDoc) =>
        updateDoc(doc(db, 'groups', gDoc.id, 'members', uid), {
          username: newUsername,
        })
      )
    );
  } catch (err) {
    console.warn('Group member username sync skipped:', err);
  }
}

/**
 * Atomically updates a user's unique username and username-to-UID index mapping.
 * Uses a Firestore transaction + strict security rules (getAfter / existsAfter) so
 * concurrent claims cannot overwrite or duplicate handles and users can only change
 * their own username. Preserves UID, chats, friends, follows, gifts, and Stars.
 */
export async function changeUsername(params: {
  uid: string;
  currentUsername: string;
  newRawUsername: string;
}): Promise<{ username: string; usernameLower: string }> {
  const { uid, currentUsername, newRawUsername } = params;
  if (!uid) throw new Error('You must be signed in to change your username.');

  const v = validateUsername(newRawUsername, currentUsername);
  if (!v.valid) {
    throw new Error(v.error || 'Invalid username format.');
  }

  const newUsername = v.normalized;
  const newLower = v.lower;
  const userRef = doc(db, 'users', uid);

  let committed = false;
  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('Your profile record could not be found.');
      }

      const userData = userSnap.data();
      if (userData.uid !== uid) {
        throw new Error('You can only change your own username.');
      }
      if (userData.isSuspended === true) {
        throw new Error('Suspended accounts cannot change their username.');
      }

      const oldUsername = String(userData.username || currentUsername || '');
      const oldLower = String(userData.usernameLower || oldUsername.toLowerCase());

      if (newUsername === oldUsername && newLower === oldLower) {
        throw new Error('That is already your current username.');
      }

      const newHandleRef = doc(db, 'usernames', newLower);
      const newHandleSnap = await tx.get(newHandleRef);

      if (newHandleSnap.exists() && newHandleSnap.data()?.uid !== uid) {
        throw new Error(`@${newUsername} is already taken. Please choose another username.`);
      }

      const oldHandleRef = oldLower ? doc(db, 'usernames', oldLower) : null;
      const oldHandleSnap =
        oldHandleRef && oldLower !== newLower ? await tx.get(oldHandleRef) : null;

      if (oldLower === newLower && newHandleSnap.exists()) {
        // Case-only change (e.g., @alex -> @Alex) preserves original createdAt
        tx.update(newHandleRef, {
          username: newUsername,
        });
      } else {
        tx.set(newHandleRef, {
          uid,
          username: newUsername,
          createdAt: serverTimestamp(),
        });
      }

      if (oldHandleRef && oldHandleSnap && oldHandleSnap.exists() && oldLower !== newLower) {
        if (oldHandleSnap.data()?.uid === uid) {
          tx.delete(oldHandleRef);
        }
      }

      tx.update(userRef, {
        username: newUsername,
        usernameLower: newLower,
        updatedAt: serverTimestamp(),
      });
    });
    committed = true;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('already taken') ||
        err.message.includes('already your current') ||
        err.message.includes('only change your own') ||
        err.message.includes('Suspended accounts') ||
        err.message.includes('could not be found'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }

  if (committed) {
    void syncOwnGroupMemberUsernames(uid, newUsername);
  }

  return { username: newUsername, usernameLower: newLower };
}
