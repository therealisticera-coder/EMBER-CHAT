import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import type { ChannelPost, GroupMessage, PollData, UserProfile } from '../types';
import { randomId, USERNAME_REGEX } from '../utils/format';
import { cleanupCloudinaryAttachment } from './chat';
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
  type?: 'text' | 'emoji' | 'image' | 'video' | 'voice' | 'document';
  mediaUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  mediaPublicId?: string;
  mediaResourceType?: 'image' | 'video' | 'raw' | '';
  replyTo?: GroupMessage | null;
}) {
  const messageId = randomId('gmsg');
  const msgType = params.type || 'text';
  const trimmed = params.text.trim().slice(0, 4000);
  const mentions = Array.from(trimmed.matchAll(/@([a-zA-Z0-9_]{3,24})/g)).map((m) => m[1]).slice(0, 10);
  const preview =
    msgType === 'image'
      ? trimmed || 'Photo'
      : msgType === 'video'
      ? trimmed || 'Video'
      : msgType === 'voice'
      ? 'Audio message'
      : msgType === 'document'
      ? params.fileName || 'Document'
      : trimmed;
  try {
    const batch = writeBatch(db);
    const docData: Record<string, unknown> = {
      id: messageId,
      groupId: params.groupId,
      senderId: params.sender.uid,
      senderName: params.sender.displayName.slice(0, 60),
      senderUsername: params.sender.username.slice(0, 30),
      type: msgType,
      text: trimmed,
      replyToId: params.replyTo?.id || '',
      replyToText: (params.replyTo?.text || '').slice(0, 200),
      reactions: {},
      mentions,
      pinned: false,
      unsent: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.mediaUrl) {
      docData.mediaUrl = params.mediaUrl.slice(0, 2000);
    }
    if (params.fileName) {
      docData.fileName = params.fileName.slice(0, 180);
    }
    if (typeof params.fileSize === 'number' && params.fileSize >= 0) {
      docData.fileSize = Math.floor(params.fileSize);
    }
    if (params.fileType) {
      docData.fileType = params.fileType.slice(0, 120);
    }
    if (params.mediaPublicId) {
      docData.mediaPublicId = params.mediaPublicId.slice(0, 300);
    }
    if (params.mediaResourceType) {
      docData.mediaResourceType = params.mediaResourceType;
    }

    batch.set(doc(db, 'groups', params.groupId, 'messages', messageId), docData);
    batch.update(doc(db, 'groups', params.groupId), {
      lastMessageText: `${params.sender.displayName}: ${preview}`.slice(0, 240),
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

export async function unsendGroupMessage(groupId: string, messageId: string) {
  const path = `groups/${groupId}/messages/${messageId}`;
  try {
    const msgRef = doc(db, path);
    const snap = await getDoc(msgRef);
    const deletedData = snap.exists() ? (snap.data() as GroupMessage) : null;

    await deleteDoc(msgRef);

    const remainingSnap = await getDocs(
      query(collection(db, 'groups', groupId, 'messages'), orderBy('createdAt', 'desc'), limit(25))
    );
    const remaining = remainingSnap.docs
      .map((d) => d.data() as GroupMessage)
      .filter((m) => !m.unsent);
    const latest = remaining[0] || null;
    const preview = !latest
      ? ''
      : latest.type === 'image'
      ? latest.text || 'Photo'
      : latest.type === 'video'
      ? latest.text || 'Video'
      : latest.type === 'voice'
      ? 'Audio message'
      : latest.type === 'document'
      ? latest.fileName || 'Document'
      : latest.text || '';

    await updateDoc(doc(db, 'groups', groupId), {
      lastMessageText: latest ? `${latest.senderName}: ${preview}`.slice(0, 240) : '',
      updatedAt: serverTimestamp(),
    });

    if (deletedData?.mediaPublicId) {
      const stillReferenced = remaining.some((m) => m.mediaPublicId === deletedData.mediaPublicId);
      if (!stillReferenced) {
        void cleanupCloudinaryAttachment(deletedData.mediaPublicId, deletedData.mediaResourceType);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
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
  type?: 'text' | 'emoji' | 'image' | 'video' | 'voice' | 'document';
  mediaUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  mediaPublicId?: string;
  mediaResourceType?: 'image' | 'video' | 'raw' | '';
}) {
  const postId = randomId('post');
  try {
    const docData: Record<string, unknown> = {
      id: postId,
      channelId: params.channelId,
      authorId: params.author.uid,
      authorName: params.author.displayName.slice(0, 60),
      type: params.type || 'text',
      text: params.text.trim().slice(0, 4000),
      mediaUrl: (params.mediaUrl || '').slice(0, 2000),
      pinned: false,
      reactions: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.fileName) docData.fileName = params.fileName.slice(0, 180);
    if (typeof params.fileSize === 'number' && params.fileSize >= 0) {
      docData.fileSize = Math.floor(params.fileSize);
    }
    if (params.fileType) docData.fileType = params.fileType.slice(0, 120);
    if (params.mediaPublicId) docData.mediaPublicId = params.mediaPublicId.slice(0, 300);
    if (params.mediaResourceType) docData.mediaResourceType = params.mediaResourceType;

    await setDoc(doc(db, 'channels', params.channelId, 'posts', postId), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `channels/${params.channelId}/posts/${postId}`);
  }
}

export async function deleteChannelPost(channelId: string, postId: string) {
  const path = `channels/${channelId}/posts/${postId}`;
  try {
    const postRef = doc(db, path);
    const snap = await getDoc(postRef);
    const deletedData = snap.exists() ? (snap.data() as ChannelPost) : null;

    await deleteDoc(postRef);

    if (deletedData?.mediaPublicId) {
      const remainingSnap = await getDocs(
        query(collection(db, 'channels', channelId, 'posts'), orderBy('createdAt', 'desc'), limit(25))
      );
      const stillReferenced = remainingSnap.docs.some(
        (d) => (d.data() as ChannelPost).mediaPublicId === deletedData.mediaPublicId
      );
      if (!stillReferenced) {
        void cleanupCloudinaryAttachment(deletedData.mediaPublicId, deletedData.mediaResourceType);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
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

// --- POLLS (GROUPS & CHANNELS) ---

export interface NewPollPayload {
  question: string;
  options: string[];
  multiChoice: boolean;
  anonymous: boolean;
  closesAtMs: number;
}

function buildPollData(input: NewPollPayload): PollData {
  const question = input.question.trim().slice(0, 240);
  if (!question) throw new Error('Poll question is required.');
  const cleanOptions = input.options
    .map((o) => o.trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 10);
  if (cleanOptions.length < 2) throw new Error('Add at least two poll options.');

  const options = cleanOptions.map((text, idx) => ({ id: `opt_${idx + 1}`, text }));
  const counts: Record<string, number> = {};
  options.forEach((o) => {
    counts[o.id] = 0;
  });

  return {
    question,
    options,
    multiChoice: input.multiChoice,
    anonymous: input.anonymous,
    closesAtMs: input.closesAtMs > 0 ? Math.floor(input.closesAtMs) : 0,
    counts,
    totalVotes: 0,
  };
}

export async function createGroupPoll(groupId: string, sender: UserProfile, payload: NewPollPayload) {
  const poll = buildPollData(payload);
  const messageId = randomId('gmsg');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'groups', groupId, 'messages', messageId), {
      id: messageId,
      groupId,
      senderId: sender.uid,
      senderName: sender.displayName.slice(0, 60),
      senderUsername: sender.username.slice(0, 30),
      type: 'poll',
      text: `Poll: ${poll.question}`,
      replyToId: '',
      replyToText: '',
      reactions: {},
      mentions: [],
      pinned: false,
      unsent: false,
      poll,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'groups', groupId), {
      lastMessageText: `Poll: ${poll.question}`.slice(0, 240),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `groups/${groupId}/messages/${messageId}`);
  }
}

export async function createChannelPoll(channelId: string, author: UserProfile, payload: NewPollPayload) {
  const poll = buildPollData(payload);
  const postId = randomId('post');
  try {
    await setDoc(doc(db, 'channels', channelId, 'posts', postId), {
      id: postId,
      channelId,
      authorId: author.uid,
      authorName: author.displayName.slice(0, 60),
      text: `Poll: ${poll.question}`,
      mediaUrl: '',
      pinned: false,
      reactions: {},
      poll,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `channels/${channelId}/posts/${postId}`);
  }
}

async function applyPollVote(
  parentRef: ReturnType<typeof doc>,
  voteRef: ReturnType<typeof doc>,
  voter: UserProfile,
  nextOptionIds: string[]
) {
  await runTransaction(db, async (tx) => {
    const [parentSnap, voteSnap] = await Promise.all([tx.get(parentRef), tx.get(voteRef)]);
    if (!parentSnap.exists()) throw new Error('Poll not found.');
    const poll = parentSnap.data().poll as PollData | undefined;
    if (!poll) throw new Error('This item does not contain a poll.');
    if (poll.closesAtMs > 0 && Date.now() > poll.closesAtMs) {
      throw new Error('This poll has closed.');
    }

    const validIds = new Set(poll.options.map((o) => o.id));
    const sanitizedNext = Array.from(new Set(nextOptionIds.filter((id) => validIds.has(id))));
    const finalSelection = poll.multiChoice ? sanitizedNext : sanitizedNext.slice(0, 1);

    const prevSelection: string[] = voteSnap.exists()
      ? (voteSnap.data().optionIds as string[]) || []
      : [];

    const nextCounts: Record<string, number> = { ...(poll.counts || {}) };
    prevSelection.forEach((id) => {
      nextCounts[id] = Math.max(0, Number(nextCounts[id] || 0) - 1);
    });
    finalSelection.forEach((id) => {
      nextCounts[id] = Number(nextCounts[id] || 0) + 1;
    });

    const hadVoted = prevSelection.length > 0;
    const nowVoting = finalSelection.length > 0;
    let nextTotal = Number(poll.totalVotes || 0);
    if (!hadVoted && nowVoting) nextTotal += 1;
    if (hadVoted && !nowVoting) nextTotal = Math.max(0, nextTotal - 1);

    tx.update(parentRef, {
      poll: {
        question: poll.question,
        options: poll.options,
        multiChoice: poll.multiChoice,
        anonymous: poll.anonymous,
        closesAtMs: poll.closesAtMs,
        counts: nextCounts,
        totalVotes: nextTotal,
      },
      updatedAt: serverTimestamp(),
    });

    tx.set(voteRef, {
      uid: voter.uid,
      displayName: voter.displayName.slice(0, 60),
      username: voter.username.slice(0, 30),
      optionIds: finalSelection,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function voteGroupPoll(groupId: string, messageId: string, voter: UserProfile, optionIds: string[]) {
  try {
    await applyPollVote(
      doc(db, 'groups', groupId, 'messages', messageId),
      doc(db, 'groups', groupId, 'messages', messageId, 'pollVotes', voter.uid),
      voter,
      optionIds
    );
  } catch (err) {
    if (err instanceof Error && (err.message.includes('closed') || err.message.includes('Poll'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `groups/${groupId}/messages/${messageId}/pollVotes/${voter.uid}`);
  }
}

export async function voteChannelPoll(channelId: string, postId: string, voter: UserProfile, optionIds: string[]) {
  try {
    await applyPollVote(
      doc(db, 'channels', channelId, 'posts', postId),
      doc(db, 'channels', channelId, 'posts', postId, 'pollVotes', voter.uid),
      voter,
      optionIds
    );
  } catch (err) {
    if (err instanceof Error && (err.message.includes('closed') || err.message.includes('Poll'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `channels/${channelId}/posts/${postId}/pollVotes/${voter.uid}`);
  }
}
