import {
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import type { UserProfile } from '../types';
import { makeEdgeId, makePairId, randomId } from '../utils/format';
import { createNotification } from './notifications';

// --- FOLLOW SYSTEM (strictly separate from Friends) ---

export async function followUser(actor: UserProfile, target: UserProfile) {
  if (actor.uid === target.uid) {
    throw new Error('You cannot follow yourself.');
  }
  const edgeId = makeEdgeId(actor.uid, target.uid);
  const edgeRef = doc(db, 'follows', edgeId);
  const actorRef = doc(db, 'users', actor.uid);
  const targetRef = doc(db, 'users', target.uid);
  const status = target.profilePrivacy === 'private' ? 'pending' : 'active';
  try {
    const created = await runTransaction(db, async (tx) => {
      const edgeSnap = await tx.get(edgeRef);
      if (edgeSnap.exists()) return edgeSnap.data().status as 'active' | 'pending';

      const [actorSnap, targetSnap] = await Promise.all([tx.get(actorRef), tx.get(targetRef)]);
      tx.set(edgeRef, {
        followerId: actor.uid,
        targetId: target.uid,
        status,
        createdAt: serverTimestamp(),
      });
      if (status === 'active') {
        if (actorSnap.exists()) {
          tx.update(actorRef, {
            followingCount: Math.max(0, Number(actorSnap.data().followingCount || 0)) + 1,
            updatedAt: serverTimestamp(),
          });
        }
        if (targetSnap.exists()) {
          tx.update(targetRef, {
            followersCount: Math.max(0, Number(targetSnap.data().followersCount || 0)) + 1,
            updatedAt: serverTimestamp(),
          });
        }
      }
      return status;
    });

    await createNotification({
      recipientId: target.uid,
      actorId: actor.uid,
      actorName: actor.displayName,
      actorUsername: actor.username,
      type: 'follow',
      title: created === 'pending' ? 'Follow Request' : 'New Follower',
      body:
        created === 'pending'
          ? `@${actor.username} requested to follow you.`
          : `@${actor.username} started following you.`,
      targetPath: 'friends',
    });
    return created;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `follows/${edgeId}`);
  }
}

export async function acceptFollowRequest(target: UserProfile, followerId: string) {
  const edgeId = makeEdgeId(followerId, target.uid);
  const edgeRef = doc(db, 'follows', edgeId);
  const followerRef = doc(db, 'users', followerId);
  const targetRef = doc(db, 'users', target.uid);
  try {
    await runTransaction(db, async (tx) => {
      const edgeSnap = await tx.get(edgeRef);
      if (
        !edgeSnap.exists() ||
        edgeSnap.data().targetId !== target.uid ||
        edgeSnap.data().status !== 'pending'
      ) {
        return;
      }
      const [followerSnap, targetSnap] = await Promise.all([tx.get(followerRef), tx.get(targetRef)]);
      tx.update(edgeRef, { status: 'active' });
      if (followerSnap.exists()) {
        tx.update(followerRef, {
          followingCount: Math.max(0, Number(followerSnap.data().followingCount || 0)) + 1,
          updatedAt: serverTimestamp(),
        });
      }
      if (targetSnap.exists()) {
        tx.update(targetRef, {
          followersCount: Math.max(0, Number(targetSnap.data().followersCount || 0)) + 1,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `follows/${edgeId}`);
  }
}

export async function unfollowUser(actorUid: string, targetUid: string, _wasActive = true) {
  const edgeId = makeEdgeId(actorUid, targetUid);
  const edgeRef = doc(db, 'follows', edgeId);
  const actorRef = doc(db, 'users', actorUid);
  const targetRef = doc(db, 'users', targetUid);
  try {
    await runTransaction(db, async (tx) => {
      const edgeSnap = await tx.get(edgeRef);
      if (!edgeSnap.exists()) return;
      const isActuallyActive = edgeSnap.data().status === 'active';
      const [actorSnap, targetSnap] = isActuallyActive
        ? await Promise.all([tx.get(actorRef), tx.get(targetRef)])
        : [null, null];

      tx.delete(edgeRef);

      if (isActuallyActive) {
        if (actorSnap?.exists()) {
          const curFollowing = Number(actorSnap.data().followingCount || 0);
          if (curFollowing > 0) {
            tx.update(actorRef, {
              followingCount: curFollowing - 1,
              updatedAt: serverTimestamp(),
            });
          }
        }
        if (targetSnap?.exists()) {
          const curFollowers = Number(targetSnap.data().followersCount || 0);
          if (curFollowers > 0) {
            tx.update(targetRef, {
              followersCount: curFollowers - 1,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `follows/${edgeId}`);
  }
}

// --- FRIEND SYSTEM ---

export async function sendFriendRequest(actor: UserProfile, target: UserProfile) {
  if (actor.uid === target.uid) {
    throw new Error('You cannot send a friend request to yourself.');
  }
  const reqId = makeEdgeId(actor.uid, target.uid);
  const reverseReqId = makeEdgeId(target.uid, actor.uid);
  const pairId = makePairId(actor.uid, target.uid);
  const reqRef = doc(db, 'friendRequests', reqId);
  const reverseReqRef = doc(db, 'friendRequests', reverseReqId);
  const pairRef = doc(db, 'friendships', pairId);
  try {
    const needsRecreate = await runTransaction(db, async (tx) => {
      const [pairSnap, outSnap, inSnap] = await Promise.all([
        tx.get(pairRef),
        tx.get(reqRef),
        tx.get(reverseReqRef),
      ]);
      if (pairSnap.exists()) {
        throw new Error(`You and @${target.username} are already friends.`);
      }
      if (outSnap.exists() && outSnap.data().status === 'pending') {
        throw new Error(`Friend request already sent to @${target.username}.`);
      }
      if (inSnap.exists() && inSnap.data().status === 'pending') {
        throw new Error(`@${target.username} already sent you a friend request. Check Requests to accept it.`);
      }
      if (outSnap.exists()) {
        // Previous request was rejected/stale: delete first so rules allow fresh create
        tx.delete(reqRef);
        return true;
      }
      tx.set(reqRef, {
        fromUid: actor.uid,
        toUid: target.uid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return false;
    });

    if (needsRecreate) {
      await setDoc(reqRef, {
        fromUid: actor.uid,
        toUid: target.uid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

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
    if (
      err instanceof Error &&
      (err.message.includes('cannot send a friend request') ||
        err.message.includes('already friends') ||
        err.message.includes('already sent'))
    ) {
      throw err;
    }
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
  const reqRef = doc(db, 'friendRequests', reqId);
  try {
    await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('Friend request no longer exists.');
      }
      const data = reqSnap.data();
      if (data.toUid !== toUid) {
        throw new Error('You can only reject friend requests sent to you.');
      }
      if (data.status !== 'pending') {
        throw new Error('This friend request is no longer pending.');
      }
      tx.update(reqRef, {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('no longer exists') ||
        err.message.includes('only reject') ||
        err.message.includes('no longer pending'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `friendRequests/${reqId}`);
  }
}

export async function acceptFriendRequest(actor: UserProfile, fromUid: string) {
  if (!actor.uid || !fromUid || actor.uid === fromUid) {
    throw new Error('Invalid friend request.');
  }
  const reqId = makeEdgeId(fromUid, actor.uid);
  const pairId = makePairId(actor.uid, fromUid);
  const [uidA, uidB] = [actor.uid, fromUid].sort();
  const reqRef = doc(db, 'friendRequests', reqId);
  const pairRef = doc(db, 'friendships', pairId);
  const actorRef = doc(db, 'users', actor.uid);
  const fromRef = doc(db, 'users', fromUid);
  try {
    const createdFriendship = await runTransaction(db, async (tx) => {
      const [reqSnap, pairSnap, actorSnap, fromSnap] = await Promise.all([
        tx.get(reqRef),
        tx.get(pairRef),
        tx.get(actorRef),
        tx.get(fromRef),
      ]);
      if (!reqSnap.exists()) {
        throw new Error('Friend request no longer exists.');
      }
      const reqData = reqSnap.data();
      if (reqData.toUid !== actor.uid) {
        throw new Error('You can only accept friend requests sent to you.');
      }
      if (reqData.status !== 'pending') {
        if (pairSnap.exists()) return false;
        throw new Error('This friend request is no longer pending.');
      }

      tx.update(reqRef, {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });

      if (pairSnap.exists()) {
        return false;
      }

      tx.set(pairRef, {
        uidA,
        uidB,
        members: [uidA, uidB],
        createdAt: serverTimestamp(),
      });
      if (actorSnap.exists()) {
        tx.update(actorRef, {
          friendsCount: Math.max(0, Number(actorSnap.data().friendsCount || 0)) + 1,
          updatedAt: serverTimestamp(),
        });
      }
      if (fromSnap.exists()) {
        tx.update(fromRef, {
          friendsCount: Math.max(0, Number(fromSnap.data().friendsCount || 0)) + 1,
          updatedAt: serverTimestamp(),
        });
      }
      return true;
    });

    if (createdFriendship) {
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
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Invalid friend request') ||
        err.message.includes('no longer exists') ||
        err.message.includes('only accept') ||
        err.message.includes('no longer pending'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `friendships/${pairId}`);
  }
}

export async function removeFriend(uid1: string, uid2: string) {
  const pairId = makePairId(uid1, uid2);
  const pairRef = doc(db, 'friendships', pairId);
  const u1Ref = doc(db, 'users', uid1);
  const u2Ref = doc(db, 'users', uid2);
  try {
    await runTransaction(db, async (tx) => {
      const pairSnap = await tx.get(pairRef);
      if (!pairSnap.exists()) return;
      const [u1Snap, u2Snap] = await Promise.all([tx.get(u1Ref), tx.get(u2Ref)]);
      tx.delete(pairRef);
      if (u1Snap.exists()) {
        const cur1 = Number(u1Snap.data().friendsCount || 0);
        if (cur1 > 0) {
          tx.update(u1Ref, { friendsCount: cur1 - 1, updatedAt: serverTimestamp() });
        }
      }
      if (u2Snap.exists()) {
        const cur2 = Number(u2Snap.data().friendsCount || 0);
        if (cur2 > 0) {
          tx.update(u2Ref, { friendsCount: cur2 - 1, updatedAt: serverTimestamp() });
        }
      }
    });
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
