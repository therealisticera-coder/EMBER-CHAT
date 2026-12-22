import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import type { ChannelPost, GroupMessage, UserGift } from '../types';
import { cleanupCloudinaryAttachment } from './chat';

const BATCH_LIMIT = 400;

async function commitInChunks<T>(
  items: T[],
  apply: (batch: ReturnType<typeof writeBatch>, item: T) => void
) {
  for (let i = 0; i < items.length; i += BATCH_LIMIT) {
    const chunk = items.slice(i, i + BATCH_LIMIT);
    if (chunk.length === 0) continue;
    const batch = writeBatch(db);
    chunk.forEach((item) => apply(batch, item));
    await batch.commit();
  }
}

export async function reconcileUserVisibleGiftCount(uid: string): Promise<number> {
  if (!uid) return 0;
  try {
    const [giftsSnap, userSnap] = await Promise.all([
      getDocs(query(collection(db, 'userGifts'), where('recipientId', '==', uid))),
      getDoc(doc(db, 'users', uid)),
    ]);

    const unique = new Map<string, UserGift>();
    giftsSnap.docs.forEach((d) => {
      const data = d.data() as UserGift;
      const id = data.id || d.id;
      unique.set(id, data);
    });

    let visibleCount = 0;
    unique.forEach((g) => {
      if (g.hiddenFromProfile !== true) visibleCount += 1;
    });

    if (userSnap.exists()) {
      const current = userSnap.data()?.giftsReceivedCount;
      if (current !== visibleCount) {
        await updateDoc(doc(db, 'users', uid), {
          giftsReceivedCount: visibleCount,
          updatedAt: serverTimestamp(),
        });
      }
    }

    return visibleCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function reconcileAllUsersVisibleGiftCounts(): Promise<{
  updatedUsers: number;
  totalUsers: number;
}> {
  try {
    const [usersSnap, giftsSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'userGifts')),
    ]);

    const seenGiftIds = new Set<string>();
    const visibleCounts = new Map<string, number>();

    giftsSnap.docs.forEach((d) => {
      const g = d.data() as UserGift;
      const id = g.id || d.id;
      if (seenGiftIds.has(id)) return;
      seenGiftIds.add(id);
      if (g.recipientId && g.hiddenFromProfile !== true) {
        visibleCounts.set(g.recipientId, (visibleCounts.get(g.recipientId) || 0) + 1);
      }
    });

    const updates: Array<{ uid: string; count: number }> = [];
    usersSnap.docs.forEach((d) => {
      const uid = d.id;
      const expected = visibleCounts.get(uid) || 0;
      const current = d.data()?.giftsReceivedCount;
      if (current !== expected) {
        updates.push({ uid, count: expected });
      }
    });

    await commitInChunks(updates, (batch, item) => {
      batch.update(doc(db, 'users', item.uid), {
        giftsReceivedCount: item.count,
        updatedAt: serverTimestamp(),
      });
    });

    return { updatedUsers: updates.length, totalUsers: usersSnap.size };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'users');
  }
}

export async function setGiftProfileVisibility(
  giftId: string,
  hidden: boolean,
  recipientId?: string
) {
  try {
    let targetUid = recipientId;
    if (!targetUid) {
      const snap = await getDoc(doc(db, 'userGifts', giftId));
      if (snap.exists()) {
        targetUid = (snap.data() as UserGift).recipientId;
      }
    }
    await updateDoc(doc(db, 'userGifts', giftId), {
      hiddenFromProfile: hidden,
    });
    if (targetUid) {
      await reconcileUserVisibleGiftCount(targetUid);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userGifts/${giftId}`);
  }
}

export async function batchSetGiftProfileVisibility(
  giftIds: string[],
  hidden: boolean,
  recipientId?: string
) {
  if (giftIds.length === 0) return;
  try {
    await commitInChunks(giftIds, (batch, id) => {
      batch.update(doc(db, 'userGifts', id), { hiddenFromProfile: hidden });
    });
    if (recipientId) {
      await reconcileUserVisibleGiftCount(recipientId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'userGifts');
  }
}

export async function setGiftAdminHistoryVisibility(giftId: string, hidden: boolean) {
  try {
    await updateDoc(doc(db, 'userGifts', giftId), {
      hiddenByAdmin: hidden,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userGifts/${giftId}`);
  }
}

export async function batchSetGiftAdminHistoryVisibility(giftIds: string[], hidden: boolean) {
  if (giftIds.length === 0) return;
  try {
    await commitInChunks(giftIds, (batch, id) => {
      batch.update(doc(db, 'userGifts', id), { hiddenByAdmin: hidden });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'userGifts');
  }
}

export async function permanentlyDeleteGift(gift: UserGift): Promise<number> {
  try {
    await deleteDoc(doc(db, 'userGifts', gift.id));
    if (gift.recipientId) {
      return await reconcileUserVisibleGiftCount(gift.recipientId);
    }
    return 0;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `userGifts/${gift.id}`);
  }
}

export async function setGiftHistoryVisibility(
  giftId: string,
  role: 'recipient' | 'sender',
  hidden: boolean
) {
  const field = role === 'recipient' ? 'hiddenByRecipient' : 'hiddenBySender';
  try {
    await updateDoc(doc(db, 'userGifts', giftId), { [field]: hidden });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userGifts/${giftId}`);
  }
}

export async function batchSetGiftHistoryVisibility(
  giftIds: string[],
  role: 'recipient' | 'sender',
  hidden: boolean
) {
  if (giftIds.length === 0) return;
  const field = role === 'recipient' ? 'hiddenByRecipient' : 'hiddenBySender';
  try {
    await commitInChunks(giftIds, (batch, id) => {
      batch.update(doc(db, 'userGifts', id), { [field]: hidden });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'userGifts');
  }
}

export async function batchSetGiftRecentReceivedVisibility(
  giftIds: string[],
  hidden: boolean
) {
  if (giftIds.length === 0) return;
  try {
    await commitInChunks(giftIds, (batch, id) => {
      batch.update(doc(db, 'userGifts', id), { hiddenFromRecentReceived: hidden });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'userGifts');
  }
}

export async function setTransactionHidden(txId: string, hidden: boolean) {
  try {
    await updateDoc(doc(db, 'starTransactions', txId), {
      hiddenByOwner: hidden,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `starTransactions/${txId}`);
  }
}

export async function batchSetTransactionsHidden(txIds: string[], hidden: boolean) {
  if (txIds.length === 0) return;
  try {
    await commitInChunks(txIds, (batch, id) => {
      batch.update(doc(db, 'starTransactions', id), { hiddenByOwner: hidden });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'starTransactions');
  }
}

export async function deleteResolvedStarPurchaseRequest(reqId: string) {
  try {
    await deleteDoc(doc(db, 'starPurchaseRequests', reqId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `starPurchaseRequests/${reqId}`);
  }
}

export async function batchDeleteResolvedStarPurchaseRequests(reqIds: string[]) {
  if (reqIds.length === 0) return;
  try {
    await commitInChunks(reqIds, (batch, id) => {
      batch.delete(doc(db, 'starPurchaseRequests', id));
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'starPurchaseRequests');
  }
}

export async function deleteResolvedStatusRequest(
  type: 'premium' | 'verified',
  uid: string
) {
  const col = type === 'premium' ? 'premiumRequests' : 'verificationRequests';
  try {
    await deleteDoc(doc(db, col, uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${col}/${uid}`);
  }
}

export async function batchDeleteDocs(collectionName: string, ids: string[]) {
  if (ids.length === 0) return;
  try {
    await commitInChunks(ids, (batch, id) => {
      batch.delete(doc(db, collectionName, id));
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, collectionName);
  }
}

export async function clearGroupMessages(groupId: string): Promise<number> {
  try {
    const snap = await getDocs(
      query(collection(db, 'groups', groupId, 'messages'), limit(350))
    );
    if (snap.empty) {
      await updateDoc(doc(db, 'groups', groupId), {
        lastMessageText: '',
        updatedAt: serverTimestamp(),
      });
      return 0;
    }

    const mediaRefs: Array<{ publicId: string; resourceType?: 'image' | 'video' | 'raw' | '' }> = [];
    snap.docs.forEach((d) => {
      const m = d.data() as GroupMessage;
      if (m.mediaPublicId) {
        mediaRefs.push({ publicId: m.mediaPublicId, resourceType: m.mediaResourceType });
      }
    });

    await commitInChunks(snap.docs, (batch, d) => {
      batch.delete(d.ref);
    });

    await updateDoc(doc(db, 'groups', groupId), {
      lastMessageText: '',
      updatedAt: serverTimestamp(),
    });

    mediaRefs.forEach((ref) => {
      void cleanupCloudinaryAttachment(ref.publicId, ref.resourceType);
    });

    return snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `groups/${groupId}/messages`);
  }
}

export async function clearChannelPosts(channelId: string): Promise<number> {
  try {
    const snap = await getDocs(
      query(collection(db, 'channels', channelId, 'posts'), limit(350))
    );
    if (snap.empty) return 0;

    const mediaRefs: Array<{ publicId: string; resourceType?: 'image' | 'video' | 'raw' | '' }> = [];
    snap.docs.forEach((d) => {
      const p = d.data() as ChannelPost;
      if (p.mediaPublicId) {
        mediaRefs.push({ publicId: p.mediaPublicId, resourceType: p.mediaResourceType });
      }
    });

    await commitInChunks(snap.docs, (batch, d) => {
      batch.delete(d.ref);
    });

    mediaRefs.forEach((ref) => {
      void cleanupCloudinaryAttachment(ref.publicId, ref.resourceType);
    });

    return snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `channels/${channelId}/posts`);
  }
}
