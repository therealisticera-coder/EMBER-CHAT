import type { Timestamp } from 'firebase/firestore';

export type NavSection =
  | 'home'
  | 'chats'
  | 'friends'
  | 'groups'
  | 'channels'
  | 'notifications'
  | 'stars'
  | 'premium'
  | 'verified'
  | 'profile'
  | 'settings'
  | 'admin';

export type ThemeId = 'obsidian' | 'ember' | 'crimson' | 'midnight' | 'solar';
export type WallpaperId = 'obsidian' | 'ember-grid' | 'carbon' | 'crimson-mist';
export type PrivacyLevel = 'everyone' | 'friends' | 'nobody';
export type ProfilePrivacy = 'public' | 'private';

export interface UserProfile {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  bio: string;
  photoURL: string;
  theme: ThemeId;
  profilePrivacy: ProfilePrivacy;
  lastSeenPrivacy: PrivacyLevel;
  showLastSeen?: boolean;
  messagePrivacy: PrivacyLevel;
  online: boolean;
  isPremium: boolean;
  isVerified: boolean;
  isSuspended: boolean;
  followersCount: number;
  followingCount: number;
  friendsCount: number;
  giftsReceivedCount: number;
  lastSeen: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  suspendedAt?: Timestamp | null;
  suspensionReason?: string;
}

export interface PresenceRecord {
  uid: string;
  online: boolean;
  showLastSeen: boolean;
  visibility: PrivacyLevel;
  lastSeen: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface UserPrivate {
  uid: string;
  email: string;
  notificationSound: boolean;
  pushNotifications: boolean;
  readReceipts: boolean;
  profileVisitorsPrivacy: boolean;
  chatWallpaper: WallpaperId;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Wallet {
  uid: string;
  starsBalance: number;
  totalSent: number;
  totalReceived: number;
  initialDemoGranted: boolean;
  updatedAt: Timestamp | null;
}

export type GiftCategory = 'classic' | 'luxury' | 'chill_flames' | 'exclusive';
export type GiftRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface GiftCatalogItem {
  id: string;
  name: string;
  category: GiftCategory;
  description: string;
  price: number;
  imageKey: string;
  imageUrl?: string;
  rarity: GiftRarity;
  isPremiumOnly: boolean;
  active: boolean;
  createdAt: Timestamp | null;
  updatedAt?: Timestamp | null;
  updatedBy?: string;
}

export interface UserGift {
  id: string;
  giftId: string;
  giftName: string;
  imageKey: string;
  imageUrl?: string;
  price: number;
  senderId: string;
  senderUsername: string;
  recipientId: string;
  recipientUsername: string;
  message: string;
  isAnonymous: boolean;
  hiddenFromProfile?: boolean;
  hiddenByRecipient?: boolean;
  hiddenBySender?: boolean;
  hiddenByAdmin?: boolean;
  hiddenFromRecentReceived?: boolean;
  createdAt: Timestamp | null;
}

export interface StarTransaction {
  id: string;
  type: 'demo_grant' | 'star_purchase' | 'gift_sent' | 'gift_received' | 'admin_adjust';
  userId: string;
  counterpartyId: string;
  giftId: string;
  giftName: string;
  amount: number;
  direction: 'credit' | 'debit';
  hiddenByOwner?: boolean;
  createdAt: Timestamp | null;
}

export interface StarPurchaseRequest {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  photoURL: string;
  requestedAmount: number;
  approvedAmount: number;
  note: string;
  proofUrl: string;
  proofFileName: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string;
  reviewNote: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  reviewedAt: Timestamp | null;
}

export interface FollowEdge {
  id: string;
  followerId: string;
  targetId: string;
  status: 'active' | 'pending';
  createdAt: Timestamp | null;
}

export interface FriendRequest {
  id: string;
  fromUid: string;
  toUid: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Friendship {
  id: string;
  uidA: string;
  uidB: string;
  members: string[];
  createdAt: Timestamp | null;
}

export interface BlockEdge {
  id: string;
  blockerId: string;
  blockedId: string;
  createdAt: Timestamp | null;
}

export interface DirectChat {
  id: string;
  type: 'direct';
  participants: string[];
  lastMessageText: string;
  lastMessageType: string;
  lastMessageSenderId: string;
  lastMessageAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMeta {
  uid: string;
  chatId: string;
  hiddenFromList: boolean;
  clearedAtMs: number;
  pinned: boolean;
  archived: boolean;
  unreadCount: number;
  isTyping: boolean;
  wallpaper: WallpaperId;
  updatedAt: Timestamp | null;
}

export type MessageType = 'text' | 'emoji' | 'image' | 'video' | 'voice' | 'document' | 'gift' | 'call';

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  type: MessageType;
  text: string;
  mediaUrl: string;
  fileName: string;
  fileSize: number;
  fileType?: string;
  mediaPublicId?: string;
  mediaResourceType?: 'image' | 'video' | 'raw' | '';
  replyToId: string;
  replyToText: string;
  replyToSender: string;
  forwardedFrom: string;
  reactions: Record<string, string>;
  pinned: boolean;
  edited: boolean;
  unsent: boolean;
  deletedFor: string[];
  readBy: string[];
  deliveredTo: string[];
  giftPayload: { giftId?: string; giftName?: string; imageKey?: string; imageUrl?: string; price?: number } | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GroupRecord {
  id: string;
  name: string;
  description: string;
  photoURL: string;
  creatorId: string;
  memberCount: number;
  memberIds: string[];
  lastMessageText: string;
  isDeleted: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GroupMember {
  uid: string;
  groupId: string;
  role: 'owner' | 'admin' | 'member';
  displayName: string;
  username: string;
  joinedAt: Timestamp | null;
}

export interface PollOption {
  id: string;
  text: string;
}

export interface PollData {
  question: string;
  options: PollOption[];
  multiChoice: boolean;
  anonymous: boolean;
  closesAtMs: number;
  counts: Record<string, number>;
  totalVotes: number;
}

export interface PollVote {
  uid: string;
  displayName: string;
  username: string;
  optionIds: string[];
  updatedAt: Timestamp | null;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  type: 'text' | 'emoji' | 'image' | 'video' | 'voice' | 'document' | 'system' | 'poll';
  text: string;
  mediaUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  mediaPublicId?: string;
  mediaResourceType?: 'image' | 'video' | 'raw' | '';
  replyToId: string;
  replyToText: string;
  reactions: Record<string, string>;
  mentions: string[];
  pinned: boolean;
  unsent: boolean;
  poll?: PollData | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChannelRecord {
  id: string;
  username: string;
  usernameLower: string;
  name: string;
  description: string;
  photoURL: string;
  isPrivate: boolean;
  creatorId: string;
  subscriberCount: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChannelSubscriber {
  uid: string;
  channelId: string;
  role: 'owner' | 'admin' | 'subscriber';
  joinedAt: Timestamp | null;
}

export interface ChannelPost {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  type?: 'text' | 'emoji' | 'image' | 'video' | 'voice' | 'document' | 'poll';
  text: string;
  mediaUrl: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  mediaPublicId?: string;
  mediaResourceType?: 'image' | 'video' | 'raw' | '';
  pinned: boolean;
  reactions: Record<string, string>;
  poll?: PollData | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CallRecord {
  id: string;
  callerId: string;
  callerName: string;
  callerUsername: string;
  callerPhoto: string;
  calleeId: string;
  calleeName: string;
  calleeUsername: string;
  calleePhoto: string;
  type: 'audio' | 'video';
  status: 'ringing' | 'accepted' | 'rejected' | 'ended' | 'missed';
  offer: { type?: string; sdp?: string } | null;
  answer: { type?: string; sdp?: string } | null;
  durationSeconds: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StatusRequest {
  uid: string;
  username: string;
  displayName: string;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string;
  reviewNote: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type NotificationType =
  | 'message'
  | 'friend_request'
  | 'friend_accepted'
  | 'follow'
  | 'group_invite'
  | 'channel_post'
  | 'incoming_call'
  | 'missed_call'
  | 'gift_received'
  | 'star_request'
  | 'star_approved'
  | 'star_rejected'
  | 'account_suspended'
  | 'account_restored'
  | 'premium_approved'
  | 'premium_rejected'
  | 'verified_approved'
  | 'verified_rejected'
  | 'system';

export interface NotificationRecord {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
  read: boolean;
  createdAt: Timestamp | null;
}

export interface ReportRecord {
  id: string;
  reporterId: string;
  reporterUsername: string;
  targetUid: string;
  targetUsername: string;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}
