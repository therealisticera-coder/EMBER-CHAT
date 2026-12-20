import {
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/config';
import type { ChatMessage, MessageType, UserProfile, WallpaperId } from '../types';
import { validateChatAttachmentClient, type UploadedAttachment } from '../utils/attachments';
import { makeDirectChatId, randomId } from '../utils/format';
import { createNotification } from './notifications';

export async function ensureDirectChat(me: UserProfile, peer: UserProfile): Promise<string> {
  if (!me.uid || !peer.uid) {
    throw new Error('Both user profiles are required to start a chat.');
  }
  if (me.uid === peer.uid) {
    throw new Error('You cannot start a direct chat with yourself.');
  }
  const chatId = makeDirectChatId(me.uid, peer.uid);
  const participants = [me.uid, peer.uid].sort();
  try {
    const chatRef = doc(db, 'chats', chatId);
    const snap = await getDoc(chatRef);
    if (!snap.exists()) {
      const batch = writeBatch(db);
      batch.set(chatRef, {
        id: chatId,
        type: 'direct',
        participants,
        lastMessageText: '',
        lastMessageType: 'text',
        lastMessageSenderId: '',
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'chats', chatId, 'meta', me.uid), {
        uid: me.uid,
        chatId,
        hiddenFromList: false,
        clearedAtMs: 0,
        pinned: false,
        archived: false,
        unreadCount: 0,
        isTyping: false,
        wallpaper: 'ember-grid',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'chats', chatId, 'meta', peer.uid), {
        uid: peer.uid,
        chatId,
        hiddenFromList: false,
        clearedAtMs: 0,
        pinned: false,
        archived: false,
        unreadCount: 0,
        isTyping: false,
        wallpaper: 'ember-grid',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      const myMetaRef = doc(db, 'chats', chatId, 'meta', me.uid);
      const myMetaSnap = await getDoc(myMetaRef);
      if (!myMetaSnap.exists()) {
        await setDoc(myMetaRef, {
          uid: me.uid,
          chatId,
          hiddenFromList: false,
          clearedAtMs: 0,
          pinned: false,
          archived: false,
          unreadCount: 0,
          isTyping: false,
          wallpaper: 'ember-grid',
          updatedAt: serverTimestamp(),
        });
      } else if (myMetaSnap.data()?.hiddenFromList) {
        await updateDoc(myMetaRef, {
          hiddenFromList: false,
          updatedAt: serverTimestamp(),
        });
      }
    }
    return chatId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}`);
  }
}

export async function uploadChatAttachment(params: {
  scope: 'dm' | 'group';
  contextId: string;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<UploadedAttachment> {
  validateChatAttachmentClient(params.file);

  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to upload attachments.');
  }

  const idToken = await user.getIdToken();
  const formData = new FormData();
  formData.append('scope', params.scope);
  formData.append('contextId', params.contextId);
  formData.append('file', params.file);

  return new Promise<UploadedAttachment>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/chat/upload-attachment');
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);

    xhr.upload.onprogress = (evt) => {
      if (params.onProgress && evt.lengthComputable && evt.total > 0) {
        params.onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      let data: Partial<UploadedAttachment> & { error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        // non-JSON fallback
      }

      if (
        xhr.status >= 200 &&
        xhr.status < 300 &&
        typeof data.url === 'string' &&
        data.url.startsWith('https://') &&
        typeof data.category === 'string'
      ) {
        params.onProgress?.(100);
        resolve({
          url: data.url,
          publicId: data.publicId || '',
          resourceType: data.resourceType || 'raw',
          fileName: data.fileName || params.file.name,
          fileType: data.fileType || params.file.type || 'application/octet-stream',
          fileExt: data.fileExt || '',
          fileSize: typeof data.fileSize === 'number' ? data.fileSize : params.file.size,
          category: data.category,
        });
        return;
      }

      if (data.error) {
        reject(new Error(data.error));
        return;
      }
      if (xhr.status === 404) {
        reject(
          new Error(
            'Attachment upload backend route (/api/chat/upload-attachment) is unavailable on this host.'
          )
        );
        return;
      }
      reject(new Error(`Attachment upload failed (HTTP ${xhr.status}).`));
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading attachment. Please check your connection and try again.'));
    };

    xhr.send(formData);
  });
}

export async function sendChatMessage(params: {
  chatId: string;
  sender: UserProfile;
  peerId: string;
  type: MessageType;
  text: string;
  mediaUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  mediaPublicId?: string;
  mediaResourceType?: 'image' | 'video' | 'raw' | '';
  replyTo?: ChatMessage | null;
  forwardedFrom?: string;
  giftPayload?: { giftId?: string; giftName?: string; imageKey?: string; imageUrl?: string; price?: number } | null;
}) {
  const messageId = randomId('msg');
  const trimmedText = params.text.trim().slice(0, 4000);
  const previewText =
    params.type === 'gift'
      ? `Sent a gift: ${params.giftPayload?.giftName || 'Gift'}`
      : params.type === 'image'
      ? trimmedText || 'Photo'
      : params.type === 'video'
      ? trimmedText || 'Video'
      : params.type === 'voice'
      ? 'Voice message'
      : params.type === 'document'
      ? params.fileName || 'Document'
      : params.type === 'call'
      ? trimmedText || 'Call'
      : trimmedText;

  try {
    const batch = writeBatch(db);
    const msgRef = doc(db, 'chats', params.chatId, 'messages', messageId);
    const messageDoc: Record<string, unknown> = {
      id: messageId,
      chatId: params.chatId,
      senderId: params.sender.uid,
      type: params.type,
      text: trimmedText,
      mediaUrl: (params.mediaUrl || '').slice(0, 2000),
      fileName: (params.fileName || '').slice(0, 180),
      fileSize: Math.max(0, Math.floor(params.fileSize || 0)),
      replyToId: params.replyTo?.id || '',
      replyToText: (params.replyTo?.text || '').slice(0, 200),
      replyToSender: (params.replyTo?.senderId === params.sender.uid ? params.sender.username : params.replyTo?.replyToSender || 'User').slice(0, 60),
      forwardedFrom: (params.forwardedFrom || '').slice(0, 60),
      reactions: {},
      pinned: false,
      edited: false,
      unsent: false,
      deletedFor: [],
      readBy: [params.sender.uid],
      deliveredTo: [params.sender.uid],
      giftPayload: params.giftPayload || null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.fileType) {
      messageDoc.fileType = params.fileType.slice(0, 120);
    }
    if (params.mediaPublicId) {
      messageDoc.mediaPublicId = params.mediaPublicId.slice(0, 300);
    }
    if (params.mediaResourceType) {
      messageDoc.mediaResourceType = params.mediaResourceType;
    }
    batch.set(msgRef, messageDoc);

    batch.update(doc(db, 'chats', params.chatId), {
      lastMessageText: previewText.slice(0, 240),
      lastMessageType: params.type,
      lastMessageSenderId: params.sender.uid,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(
      doc(db, 'chats', params.chatId, 'meta', params.peerId),
      {
        uid: params.peerId,
        chatId: params.chatId,
        hiddenFromList: false,
        unreadCount: increment(1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    batch.set(
      doc(db, 'chats', params.chatId, 'meta', params.sender.uid),
      {
        uid: params.sender.uid,
        chatId: params.chatId,
        hiddenFromList: false,
        isTyping: false,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();

    if (params.type !== 'call') {
      await createNotification({
        recipientId: params.peerId,
        actorId: params.sender.uid,
        actorName: params.sender.displayName,
        actorUsername: params.sender.username,
        type: 'message',
        title: params.sender.displayName,
        body: previewText.slice(0, 140),
        targetPath: `chats:${params.chatId}`,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `chats/${params.chatId}/messages/${messageId}`);
  }
}

export async function editChatMessage(chatId: string, messageId: string, newText: string) {
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
      text: newText.trim().slice(0, 4000),
      edited: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/messages/${messageId}`);
  }
}

export async function toggleMessageReaction(chatId: string, msg: ChatMessage, uid: string, emoji: string) {
  const path = `chats/${chatId}/messages/${msg.id}`;
  try {
    const current = msg.reactions?.[uid];
    if (current === emoji) {
      await updateDoc(doc(db, path), {
        [`reactions.${uid}`]: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, path), {
        [`reactions.${uid}`]: emoji,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function togglePinMessage(chatId: string, msg: ChatMessage) {
  const path = `chats/${chatId}/messages/${msg.id}`;
  try {
    await updateDoc(doc(db, path), {
      pinned: !msg.pinned,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- ALL 7 DELETION OPTIONS ---

// 1. Delete one message for myself
export async function deleteMessageForMe(chatId: string, messageId: string, uid: string) {
  const path = `chats/${chatId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, path), {
      deletedFor: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// 2. Unsend one message for everyone (sender only)
export async function unsendMessageForEveryone(chatId: string, messageId: string) {
  const path = `chats/${chatId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, path), {
      unsent: true,
      text: '',
      mediaUrl: '',
      fileName: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// 3 & 7. Clear entire chat / Delete chat history in one click (retains conversation in list)
export async function clearChatHistoryForUser(chatId: string, uid: string) {
  try {
    const msgsSnap = await getDocs(query(collection(db, 'chats', chatId, 'messages'), limit(300)));
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((d) => {
      batch.update(d.ref, {
        deletedFor: arrayUnion(uid),
        updatedAt: serverTimestamp(),
      });
    });
    batch.set(
      doc(db, 'chats', chatId, 'meta', uid),
      {
        uid,
        chatId,
        clearedAtMs: Date.now(),
        unreadCount: 0,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
  }
}

// 4. Delete entire conversation (removes from user's chat list + clears history for user)
export async function deleteEntireConversationForUser(chatId: string, uid: string) {
  try {
    const msgsSnap = await getDocs(query(collection(db, 'chats', chatId, 'messages'), limit(300)));
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((d) => {
      batch.update(d.ref, {
        deletedFor: arrayUnion(uid),
        updatedAt: serverTimestamp(),
      });
    });
    batch.set(
      doc(db, 'chats', chatId, 'meta', uid),
      {
        uid,
        chatId,
        hiddenFromList: true,
        pinned: false,
        archived: false,
        clearedAtMs: Date.now(),
        unreadCount: 0,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/meta/${uid}`);
  }
}

// 5 & 6. Delete multiple selected messages / Select all & delete
export async function deleteMultipleMessagesForMe(chatId: string, messageIds: string[], uid: string) {
  if (!messageIds.length) return;
  try {
    const batch = writeBatch(db);
    messageIds.slice(0, 200).forEach((mid) => {
      batch.update(doc(db, 'chats', chatId, 'messages', mid), {
        deletedFor: arrayUnion(uid),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/messages`);
  }
}

export async function setChatMetaFlag(
  chatId: string,
  uid: string,
  updates: Partial<{
    pinned: boolean;
    archived: boolean;
    unreadCount: number;
    isTyping: boolean;
    wallpaper: WallpaperId;
  }>
) {
  try {
    await setDoc(
      doc(db, 'chats', chatId, 'meta', uid),
      {
        uid,
        chatId,
        ...updates,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/meta/${uid}`);
  }
}

export async function markMessagesRead(chatId: string, messages: ChatMessage[], uid: string) {
  const unread = messages.filter((m) => m.senderId !== uid && !m.readBy.includes(uid)).slice(0, 40);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    unread.forEach((m) => {
      batch.update(doc(db, 'chats', chatId, 'messages', m.id), {
        readBy: arrayUnion(uid),
        deliveredTo: arrayUnion(uid),
        updatedAt: serverTimestamp(),
      });
    });
    batch.set(
      doc(db, 'chats', chatId, 'meta', uid),
      { uid, chatId, unreadCount: 0, updatedAt: serverTimestamp() },
      { merge: true }
    );
    await batch.commit();
  } catch {
    // non-fatal read receipt update
  }
}
