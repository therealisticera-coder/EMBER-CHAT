import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import type { NotificationType } from '../types';
import { randomId } from '../utils/format';

export async function createNotification(params: {
  recipientId: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
}) {
  if (!params.recipientId || params.recipientId === params.actorId) return;
  const id = randomId('notif');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientId: params.recipientId,
      actorId: params.actorId,
      actorName: params.actorName.slice(0, 60),
      actorUsername: params.actorUsername.slice(0, 30),
      type: params.type,
      title: params.title.slice(0, 100),
      body: params.body.slice(0, 300),
      targetPath: params.targetPath.slice(0, 120),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Notification create skipped:', err);
  }
}

export async function markNotificationRead(notifId: string) {
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function markAllNotificationsRead(uid: string) {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', uid),
      where('read', '==', false),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.update(d.ref, { read: true }));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

export async function clearAllNotifications(uid: string) {
  try {
    const q = query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(100));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'notifications');
  }
}

export async function deleteNotification(notifId: string) {
  try {
    await deleteDoc(doc(db, 'notifications', notifId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `notifications/${notifId}`);
  }
}

export async function deleteNotificationsBatch(notifIds: string[]) {
  if (notifIds.length === 0) return;
  try {
    for (let i = 0; i < notifIds.length; i += 400) {
      const batch = writeBatch(db);
      notifIds.slice(i, i + 400).forEach((id) => batch.delete(doc(db, 'notifications', id)));
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'notifications');
  }
}
