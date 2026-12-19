import {
  arrayRemove,
  arrayUnion,
  deleteDoc,
  deleteField,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import type { ChannelPost, GroupMessage, UserProfile } from '../types';
import { randomId, USERNAME_REGEX } from '../utils/format';
import { createNotification } from './notifications';

// --- GROUPS ---

export async function createGroup(params: {
  creator: UserProfile;
  name: string;
  description: string;
  initialMembers: UserProfile[];
}) {
  const groupId = randomId('grp');
  const uniqueMembers = [params.creator, ...params.initialMembers.filter((m) => m.uid !== params.creator.uid)].slice(0, 50);
  const memberIds = uniqueMembers.map((m) => m.uid);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupId), {
      id: groupId,
      name: params.name.trim().slice(0, 80),
      description: params.description.trim().slice(0, 300),
      photoURL: '',
      creatorId: params.creator.uid,
      memberCount: memberIds.length,
      memberIds,
      lastMessageText: `${params.creator.displayName} created the group`,
      isDeleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    uniqueMembers.forEach((m) => {
      batch.set(doc(db, 'groups', groupId, 'members', m.uid), {
        uid: m.uid,
        groupId,
        role: m.uid === params.creator.uid ? 'owner' : 'member',
        displayName: m.displayName.slice(0, 60),
        username: m.username.slice(0, 30),
        joinedAt: serverTimestamp(),
      });
    });

    await batch.commit();

    for (const m of uniqueMembers) {
      if (m.uid !== params.creator.uid) {
        await createNotification({
          recipientId: m.uid,
          actorId: params.creator.uid,
          actorName: params.creator.displayName,
          actorUsername: params.creator.username,
          type: 'group_invite',
          title: 'Added to Group',
          body: `@${params.creator.username} added you to "${params.name.trim()}"`,
          targetPath: 'groups',
        });
      }
    }

    return groupId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `groups/${groupId}`);
  }
}

export async function addMemberToGroup(groupId: string, actor: UserProfile, member: UserProfile, groupName: string) {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupId, 'members', member.uid), {
      uid: member.uid,
      groupId,
      role: 'member',
      displayName: member.displayName.slice(0, 60),
      username: member.username.slice(0, 30),
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'groups', groupId), {
      memberIds: arrayUnion(member.uid),
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await createNotification({
      recipientId: member.uid,
      actorId: actor.uid,
      actorName: actor.displayName,
      actorUsername: actor.username,
      type: 'group_invite',
      title: 'Group Invitation',
      body: `@${actor.username} added you to "${groupName}"`,
      targetPath: 'groups',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groups/${groupId}`);
  }
}

export async function removeMemberFromGroup(groupId: string, uid: string) {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupId, 'members', uid));
    batch.update(doc(db, 'groups', groupId), {
      memberIds: arrayRemove(uid),
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groups/${groupId}`);
  }
}

export async function setGroupMemberRole(groupId: string, uid: string, role: 'admin' | 'member') {
  try {
    await updateDoc(doc(db, 'groups', groupId, 'members', uid), { role });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groups/${groupId}/members/${uid}`);
  }
}

export async function sendGroupMessage(params: {
  groupId: string;
  sender: UserProfile;
  text: string;
  replyTo?: GroupMessage | null;
}) {
  const messageId = randomId('gmsg');
  const trimmed = params.text.trim().slice(0, 4000);
  const mentions = Array.from(trimmed.matchAll(/@([a-zA-Z0-9_]{3,24})/g)).map((m) => m[1]).slice(0, 10);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', params.groupId, 'messages', messageId), {
      id: messageId,
      groupId: params.groupId,
      senderId: params.sender.uid,
      senderName: params.sender.displayName.slice(0, 60),
      senderUsername: params.sender.username.slice(0, 30),
      type: 'text',
      text: trimmed,
      replyToId: params.replyTo?.id || '',
      replyToText: (params.replyTo?.text || '').slice(0, 200),
      reactions: {},
      mentions,
      pinned: false,
      unsent: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'groups', params.groupId), {
      lastMessageText: `${params.sender.displayName}: ${trimmed}`.slice(0, 240),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `groups/${params.groupId}/messages/${messageId}`);
  }
}

export async function toggleGroupMessageReaction(groupId: string, msg: GroupMessage, uid: string, emoji: string) {
  try {
    const ref = doc(db, 'groups', groupId, 'messages', msg.id);
    if (msg.reactions?.[uid] === emoji) {
      await updateDoc(ref, { [`reactions.${uid}`]: deleteField(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, { [`reactions.${uid}`]: emoji, updatedAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groups/${groupId}/messages/${msg.id}`);
  }
}

export async function toggleGroupMessagePin(groupId: string, msg: GroupMessage) {
  try {
    await updateDoc(doc(db, 'groups', groupId, 'messages', msg.id), {
      pinned: !msg.pinned,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groups/${groupId}/messages/${msg.id}`);
  }
}

export async function deleteGroup(groupId: string) {
  try {
    await deleteDoc(doc(db, 'groups', groupId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `groups/${groupId}`);
  }
}

// --- CHANNELS ---

export async function createChannel(params: {
  creator: UserProfile;
  name: string;
  username: string;
  description: string;
  isPrivate: boolean;
}) {
  const cleanHandle = params.username.trim().replace(/^@/, '');
  if (!USERNAME_REGEX.test(cleanHandle)) {
    throw new Error('Channel username must be 3–24 characters (letters, numbers, underscore).');
  }
  const channelId = randomId('ch');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'channels', channelId), {
      id: channelId,
      username: cleanHandle,
      usernameLower: cleanHandle.toLowerCase(),
      name: params.name.trim().slice(0, 80),
      description: params.description.trim().slice(0, 400),
      photoURL: '',
      isPrivate: params.isPrivate,
      creatorId: params.creator.uid,
      subscriberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'channels', channelId, 'subscribers', params.creator.uid), {
      uid: params.creator.uid,
      channelId,
      role: 'owner',
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
    return channelId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `channels/${channelId}`);
  }
}

export async function joinChannel(channelId: string, uid: string) {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'channels', channelId, 'subscribers', uid), {
      uid,
      channelId,
      role: 'subscriber',
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'channels', channelId), {
      subscriberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `channels/${channelId}/subscribers/${uid}`);
  }
}

export async function leaveChannel(channelId: string, uid: string) {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'channels', channelId, 'subscribers', uid));
    batch.update(doc(db, 'channels', channelId), {
      subscriberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `channels/${channelId}/subscribers/${uid}`);
  }
}

export async function publishChannelPost(params: {
  channelId: string;
  author: UserProfile;
  text: string;
}) {
  const postId = randomId('post');
  try {
    await setDoc(doc(db, 'channels', params.channelId, 'posts', postId), {
      id: postId,
      channelId: params.channelId,
      authorId: params.author.uid,
      authorName: params.author.displayName.slice(0, 60),
      text: params.text.trim().slice(0, 4000),
      mediaUrl: '',
      pinned: false,
      reactions: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `channels/${params.channelId}/posts/${postId}`);
  }
}

export async function toggleChannelPostReaction(channelId: string, post: ChannelPost, uid: string, emoji: string) {
  try {
    const ref = doc(db, 'channels', channelId, 'posts', post.id);
    if (post.reactions?.[uid] === emoji) {
      await updateDoc(ref, { [`reactions.${uid}`]: deleteField(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, { [`reactions.${uid}`]: emoji, updatedAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `channels/${channelId}/posts/${post.id}`);
  }
}

export async function toggleChannelPostPin(channelId: string, post: ChannelPost) {
  try {
    await updateDoc(doc(db, 'channels', channelId, 'posts', post.id), {
      pinned: !post.pinned,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `channels/${channelId}/posts/${post.id}`);
  }
}

export async function deleteChannel(channelId: string) {
  try {
    await deleteDoc(doc(db, 'channels', channelId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `channels/${channelId}`);
  }
}
