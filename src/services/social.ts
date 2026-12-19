import {
  deleteDoc,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import type { UserProfile } from '../types';
import { makeEdgeId, makePairId, randomId } from '../utils/format';
import { createNotification } from './notifications';

// --- FOLLOW SYSTEM (strictly separate from Friends) ---

export async function followUser(actor: UserProfile, target: UserProfile) {
  const edgeId = makeEdgeId(actor.uid, target.uid);
  const status = target.profilePrivacy === 'private' ? 'pending' : 'active';
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'follows', edgeId), {
      followerId: actor.uid,
      targetId: target.uid,
      status,
      createdAt: serverTimestamp(),
    });
    if (status === 'active') {
      batch.update(doc(db, 'users', actor.uid), {
        followingCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', target.uid), {
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await createNotification({
      recipientId: target.uid,
      actorId: actor.uid,
      actorName: actor.displayName,
      actorUsername: actor.username,
      type: 'follow',
      title: status === 'pending' ? 'Follow Request' : 'New Follower',
      body:
        status === 'pending'
          ? `@${actor.username} requested to follow you.`
          : `@${actor.username} started following you.`,
      targetPath: 'friends',
    });
    return status;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `follows/${edgeId}`);
  }
}

export async function acceptFollowRequest(target: UserProfile, followerId: string) {
  const edgeId = makeEdgeId(followerId, target.uid);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'follows', edgeId), { status: 'active' });
    batch.update(doc(db, 'users', followerId), {
      followingCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', target.uid), {
      followersCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `follows/${edgeId}`);
  }
}

export async function unfollowUser(actorUid: string, targetUid: string, wasActive = true) {
  const edgeId = makeEdgeId(actorUid, targetUid);
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'follows', edgeId));
    if (wasActive) {
      batch.update(doc(db, 'users', actorUid), {
        followingCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', targetUid), {
        followersCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `follows/${edgeId}`);
  }
}

// --- FRIEND SYSTEM ---

export async function sendFriendRequest(actor: UserProfile, target: UserProfile) {
  const reqId = makeEdgeId(actor.uid, target.uid);
  try {
    await setDoc(doc(db, 'friendRequests', reqId), {
      fromUid: actor.uid,
      toUid: target.uid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await createNotification({
      recipientId: target.uid,
      actorId: actor.uid,
      actorName: actor.displayName,
      actorUsername: actor.username,
      type: 'friend_request',
      title: 'Friend Request',
      body: `@${actor.username} sent you a friend request.`,
      targetPath: 'friends',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `friendRequests/${reqId}`);
  }
}

export async function cancelFriendRequest(fromUid: string, toUid: string) {
  const reqId = makeEdgeId(fromUid, toUid);
  try {
    await deleteDoc(doc(db, 'friendRequests', reqId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `friendRequests/${reqId}`);
  }
}

export async function rejectFriendRequest(fromUid: string, toUid: string) {
  const reqId = makeEdgeId(fromUid, toUid);
  try {
    await updateDoc(doc(db, 'friendRequests', reqId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `friendRequests/${reqId}`);
  }
}

export async function acceptFriendRequest(actor: UserProfile, fromUid: string) {
  const reqId = makeEdgeId(fromUid, actor.uid);
  const pairId = makePairId(actor.uid, fromUid);
  const [uidA, uidB] = [actor.uid, fromUid].sort();
  try {
    const existingPair = await getDoc(doc(db, 'friendships', pairId));
    const batch = writeBatch(db);
    batch.update(doc(db, 'friendRequests', reqId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    if (!existingPair.exists()) {
      batch.set(doc(db, 'friendships', pairId), {
        uidA,
        uidB,
        members: [uidA, uidB],
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', actor.uid), {
        friendsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', fromUid), {
        friendsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await createNotification({
      recipientId: fromUid,
      actorId: actor.uid,
      actorName: actor.displayName,
      actorUsername: actor.username,
      type: 'friend_accepted',
      title: 'Friend Request Accepted',
      body: `@${actor.username} accepted your friend request.`,
      targetPath: 'friends',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `friendships/${pairId}`);
  }
}

export async function removeFriend(uid1: string, uid2: string) {
  const pairId = makePairId(uid1, uid2);
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'friendships', pairId));
    batch.update(doc(db, 'users', uid1), {
      friendsCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', uid2), {
      friendsCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    // Clean any old accepted request docs silently
    await deleteDoc(doc(db, 'friendRequests', makeEdgeId(uid1, uid2))).catch(() => {});
    await deleteDoc(doc(db, 'friendRequests', makeEdgeId(uid2, uid1))).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `friendships/${pairId}`);
  }
}

// --- BLOCK & REPORT SYSTEM ---

export async function blockUser(blockerId: string, blockedId: string) {
  const blockId = makeEdgeId(blockerId, blockedId);
  try {
    await setDoc(doc(db, 'blocks', blockId), {
      blockerId,
      blockedId,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `blocks/${blockId}`);
  }
}

export async function unblockUser(blockerId: string, blockedId: string) {
  const blockId = makeEdgeId(blockerId, blockedId);
  try {
    await deleteDoc(doc(db, 'blocks', blockId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `blocks/${blockId}`);
  }
}

export async function submitReport(params: {
  reporter: UserProfile;
  target: UserProfile;
  reason: string;
  details: string;
}) {
  const id = randomId('rep');
  try {
    await setDoc(doc(db, 'reports', id), {
      id,
      reporterId: params.reporter.uid,
      reporterUsername: params.reporter.username,
      targetUid: params.target.uid,
      targetUsername: params.target.username,
      reason: params.reason.trim().slice(0, 100),
      details: params.details.trim().slice(0, 600),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${id}`);
  }
}
