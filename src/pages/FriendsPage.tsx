import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Ban,
  Check,
  MessageCircle,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { Avatar, UserBadges } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useNow, usePresenceMap, useUserProfilesByIds } from '../hooks/usePresence';
import { ensureDirectChat } from '../services/chat';
import {
  acceptFollowRequest,
  acceptFriendRequest,
  blockUser,
  cancelFriendRequest,
  followUser,
  rejectFriendRequest,
  removeFriend,
  sendFriendRequest,
  unblockUser,
  unfollowUser,
} from '../services/social';
import type { BlockEdge, FollowEdge, FriendRequest, Friendship, UserProfile } from '../types';
import { extractErrorMessage, USERNAME_REGEX } from '../utils/format';
import { canViewPresence, isPresenceActive } from '../utils/presence';

type TabId = 'friends' | 'requests' | 'followers' | 'following' | 'discover' | 'blocked';

interface FriendsPageProps {
  onOpenChat: (chatId: string, peerUid: string) => void;
  onViewProfile: (user: UserProfile) => void;
}

export function FriendsPage({ onOpenChat, onViewProfile }: FriendsPageProps) {
  const { profile, authReady, isAdmin } = useAuth();
  const { showToast } = useToast();
  const nowMs = useNow(30_000);

  const [tab, setTab] = useState<TabId>('friends');
  const [search, setSearch] = useState('');
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [incomingReqs, setIncomingReqs] = useState<FriendRequest[]>([]);
  const [outgoingReqs, setOutgoingReqs] = useState<FriendRequest[]>([]);
  const [followers, setFollowers] = useState<FollowEdge[]>([]);
  const [following, setFollowing] = useState<FollowEdge[]>([]);
  const [blocks, setBlocks] = useState<BlockEdge[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [discoverResult, setDiscoverResult] = useState<UserProfile | null>(null);
  const [discoverError, setDiscoverError] = useState('');
  const [discoverSearched, setDiscoverSearched] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const uid = profile?.uid;

  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubs = [
      onSnapshot(
        query(collection(db, 'friendships'), where('members', 'array-contains', uid), limit(100)),
        (snap) => setFriendships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Friendship, 'id'>) })))
      ),
      onSnapshot(
        query(collection(db, 'friendRequests'), where('toUid', '==', uid), where('status', '==', 'pending'), limit(50)),
        (snap) => setIncomingReqs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) })))
      ),
      onSnapshot(
        query(collection(db, 'friendRequests'), where('fromUid', '==', uid), where('status', '==', 'pending'), limit(50)),
        (snap) => setOutgoingReqs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) })))
      ),
      onSnapshot(query(collection(db, 'follows'), where('targetId', '==', uid), limit(100)), (snap) =>
        setFollowers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FollowEdge, 'id'>) })))
      ),
      onSnapshot(query(collection(db, 'follows'), where('followerId', '==', uid), limit(100)), (snap) =>
        setFollowing(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FollowEdge, 'id'>) })))
      ),
      onSnapshot(query(collection(db, 'blocks'), where('blockerId', '==', uid), limit(100)), (snap) =>
        setBlocks(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BlockEdge, 'id'>) })))
      ),
    ];

    return () => unsubs.forEach((u) => u());
  }, [authReady, uid]);

  const friendIds = useMemo(
    () => new Set(friendships.map((f) => (f.uidA === uid ? f.uidB : f.uidA))),
    [friendships, uid]
  );
  const incomingIds = useMemo(() => new Set(incomingReqs.map((r) => r.fromUid)), [incomingReqs]);
  const outgoingIds = useMemo(() => new Set(outgoingReqs.map((r) => r.toUid)), [outgoingReqs]);
  const followingMap = useMemo(() => new Map(following.map((f) => [f.targetId, f])), [following]);
  const blockedIds = useMemo(() => new Set(blocks.map((b) => b.blockedId)), [blocks]);

  const relatedUids = useMemo(() => {
    const ids = new Set<string>();
    friendIds.forEach((id) => ids.add(id));
    incomingIds.forEach((id) => ids.add(id));
    outgoingIds.forEach((id) => ids.add(id));
    followers.forEach((f) => ids.add(f.followerId));
    following.forEach((f) => ids.add(f.targetId));
    blocks.forEach((b) => ids.add(b.blockedId));
    return Array.from(ids);
  }, [friendIds, incomingIds, outgoingIds, followers, following, blocks]);

  const userMap = useUserProfilesByIds(relatedUids, authReady && Boolean(uid));
  const presenceTargetIds = useMemo(() => {
    if (!discoverResult?.uid || relatedUids.includes(discoverResult.uid)) return relatedUids;
    return [...relatedUids, discoverResult.uid];
  }, [relatedUids, discoverResult?.uid]);
  const presenceMap = usePresenceMap(presenceTargetIds, authReady && Boolean(uid));

  const handleFindUser = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = discoverQuery.trim().replace(/^@/, '');
    setDiscoverError('');
    setDiscoverResult(null);
    setDiscoverSearched(true);

    if (!cleaned) {
      setDiscoverError('Enter a username to find.');
      return;
    }

    if (!USERNAME_REGEX.test(cleaned)) {
      setDiscoverError('Enter a valid username (3–24 letters, numbers, or underscores).');
      return;
    }

    setDiscoverBusy(true);
    try {
      const usernameSnap = await getDoc(doc(db, 'usernames', cleaned.toLowerCase()));
      if (!usernameSnap.exists()) {
        setDiscoverError(`No user found with username @${cleaned}.`);
        return;
      }

      const foundUid = usernameSnap.data()?.uid as string | undefined;
      if (!foundUid) {
        setDiscoverError(`No user found with username @${cleaned}.`);
        return;
      }

      if (foundUid === uid) {
        setDiscoverError("That's your own account.");
        return;
      }

      const userSnap = await getDoc(doc(db, 'users', foundUid));
      if (!userSnap.exists()) {
        setDiscoverError(`No user found with username @${cleaned}.`);
        return;
      }

      const foundUser = userSnap.data() as UserProfile;
      if (foundUser.isSuspended) {
        setDiscoverError(`No user found with username @${cleaned}.`);
        return;
      }

      setDiscoverResult(foundUser);
    } catch (err) {
      setDiscoverError(extractErrorMessage(err));
    } finally {
      setDiscoverBusy(false);
    }
  };

  const runAction = async (key: string, fn: () => Promise<void>, successMsg?: string) => {
    setBusyId(key);
    try {
      await fn();
      if (successMsg) showToast(successMsg, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenChat = async (peer: UserProfile) => {
    if (!profile) return;
    await runAction(peer.uid, async () => {
      const chatId = await ensureDirectChat(profile, peer);
      onOpenChat(chatId, peer.uid);
    });
  };

  const matchSearch = (u?: UserProfile) => {
    if (!u) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase().replace(/^@/, '');
    return u.usernameLower.includes(q) || u.displayName.toLowerCase().includes(q);
  };

  const renderUserRow = (target: UserProfile, extra?: React.ReactNode) => {
    const isFriend = friendIds.has(target.uid);
    const hasOut = outgoingIds.has(target.uid);
    const hasIn = incomingIds.has(target.uid);
    const followEdge = followingMap.get(target.uid);
    const isBlocked = blockedIds.has(target.uid);
    const targetPresence = presenceMap[target.uid];
    const canShowStatus = canViewPresence({
      viewerUid: uid,
      isAdmin,
      targetUid: target.uid,
      presence: targetPresence,
      isFriend,
    });

    return (
      <div
        key={target.uid}
        className="bg-[#0d132b] border border-white/8 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <button
          type="button"
          onClick={() => onViewProfile(target)}
          className="flex items-center gap-3 min-w-0 text-left flex-1"
        >
          <Avatar
            src={target.photoURL}
            name={target.displayName}
            size="md"
            online={canShowStatus && isPresenceActive(targetPresence, nowMs)}
            showOnline={canShowStatus}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-sm font-semibold text-white truncate">{target.displayName}</span>
              <UserBadges isVerified={target.isVerified} isPremium={target.isPremium} />
            </div>
            <p className="text-xs text-zinc-500 truncate">
              @{target.username} · {target.followersCount} followers · {target.friendsCount} friends
            </p>
            {target.bio && <p className="text-xs text-zinc-400 truncate mt-0.5">{target.bio}</p>}
          </div>
        </button>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {extra}
          {!isBlocked && (
            <>
              {/* Separate Follow Button */}
              {followEdge ? (
                <button
                  type="button"
                  disabled={busyId === `fl_${target.uid}`}
                  onClick={() =>
                    setConfirmState({
                      title: 'Unfollow user?',
                      description: `Stop following @${target.username}? This will not remove them from your friends list.`,
                      confirmLabel: 'Unfollow',
                      onConfirm: async () => {
                        setConfirmState(null);
                        await runAction(
                          `fl_${target.uid}`,
                          () => unfollowUser(uid!, target.uid, followEdge.status === 'active'),
                          `Unfollowed @${target.username}`
                        );
                      },
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 whitespace-nowrap"
                >
                  {followEdge.status === 'pending' ? 'Requested' : 'Following'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyId === `fl_${target.uid}`}
                  onClick={() =>
                    profile &&
                    void runAction(
                      `fl_${target.uid}`,
                      async () => {
                        const st = await followUser(profile, target);
                        showToast(st === 'pending' ? 'Follow request sent.' : `Following @${target.username}`, 'success');
                      }
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 text-xs font-medium text-[#8B5CF6] whitespace-nowrap"
                >
                  Follow
                </button>
              )}

              {/* Separate Friend Button */}
              {isFriend ? (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmState({
                      title: 'Remove friend?',
                      description: `Remove @${target.username} from your friends? You can still follow them separately.`,
                      confirmLabel: 'Remove friend',
                      onConfirm: async () => {
                        setConfirmState(null);
                        await runAction(
                          `fr_${target.uid}`,
                          () => removeFriend(uid!, target.uid),
                          `Removed @${target.username} from friends`
                        );
                      },
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-[#FF3030]/15 text-xs font-medium text-zinc-200 hover:text-[#FF5A5A] inline-flex items-center gap-1 whitespace-nowrap"
                  title="Click to remove friend"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Friends
                </button>
              ) : hasOut ? (
                <button
                  type="button"
                  onClick={() =>
                    void runAction(
                      `fr_${target.uid}`,
                      () => cancelFriendRequest(uid!, target.uid),
                      'Friend request canceled'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-300 whitespace-nowrap"
                  title="Click to cancel request"
                >
                  Request Sent
                </button>
              ) : hasIn ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      profile &&
                      void runAction(
                        `fr_${target.uid}`,
                        () => acceptFriendRequest(profile, target.uid),
                        `You and @${target.username} are now friends!`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg ember-gradient text-xs font-semibold text-white inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Accept Request
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(
                        `fr_${target.uid}`,
                        () => rejectFriendRequest(target.uid, uid!),
                        'Request rejected'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-300 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    profile &&
                    void runAction(
                      `fr_${target.uid}`,
                      () => sendFriendRequest(profile, target),
                      `Friend request sent to @${target.username}`
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add Friend
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleOpenChat(target)}
                className="p-2 rounded-lg bg-white/5 hover:bg-[#8B5CF6]/20 text-zinc-300 hover:text-[#8B5CF6] transition-colors"
                title="Message"
                aria-label={`Message ${target.displayName}`}
              >
                <MessageCircle className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setConfirmState({
                    title: 'Block user?',
                    description: `Block @${target.username}? You can unblock them later from the Blocked tab or Settings.`,
                    confirmLabel: 'Block',
                    onConfirm: async () => {
                      setConfirmState(null);
                      await runAction(
                        `blk_${target.uid}`,
                        () => blockUser(uid!, target.uid),
                        `Blocked @${target.username}`
                      );
                    },
                  })
                }
                className="p-2 rounded-lg bg-white/5 hover:bg-[#FF3030]/20 text-zinc-400 hover:text-[#FF4D4D] transition-colors"
                title="Block user"
                aria-label={`Block ${target.displayName}`}
              >
                <Ban className="w-4 h-4" />
              </button>
            </>
          )}
          {isBlocked && (
            <button
              type="button"
              onClick={() =>
                void runAction(
                  `ublk_${target.uid}`,
                  () => unblockUser(uid!, target.uid),
                  `Unblocked @${target.username}`
                )
              }
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white"
            >
              Unblock
            </button>
          )}
        </div>
      </div>
    );
  };

  const pendingFollowReqs = followers.filter((f) => f.status === 'pending');
  const activeFollowers = followers.filter((f) => f.status === 'active');

  const tabs: { id: TabId; label: string; count?: number }[] = [
    { id: 'friends', label: 'Friends', count: friendships.length },
    { id: 'requests', label: 'Requests', count: incomingReqs.length + pendingFollowReqs.length },
    { id: 'followers', label: 'Followers', count: activeFollowers.length },
    { id: 'following', label: 'Following', count: following.length },
    { id: 'discover', label: 'Discover' },
    { id: 'blocked', label: 'Blocked', count: blocks.length },
  ];

  const friendUsers = Array.from(friendIds)
    .map((id) => userMap.get(id))
    .filter((u): u is UserProfile => Boolean(u) && matchSearch(u));

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Friends &amp; Social Graph</h1>
          <p className="text-sm text-zinc-400">
            Follow lists and mutual friendships are completely separate systems.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-sm text-white placeholder-zinc-500 focus:border-[#8B5CF6]"
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#0d132b] border border-white/8 rounded-xl overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
              tab === t.id ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <span>{t.label}</span>
            {typeof t.count === 'number' && t.count > 0 && (
              <span className="tabular-nums opacity-85">({t.count})</span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="space-y-3">
        {tab === 'friends' && (
          friendUsers.length === 0 ? (
            <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-10 text-center space-y-2">
              <Users className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm font-medium text-zinc-300">No friends yet</p>
              <p className="text-xs text-zinc-500">Your accepted friend connections appear here.</p>
            </div>
          ) : (
            friendUsers.map((u) => renderUserRow(u))
          )
        )}

        {tab === 'requests' && (
          <div className="space-y-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-300">Incoming Friend Requests ({incomingReqs.length})</h2>
                {incomingReqs.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        title: `Clear all ${incomingReqs.length} incoming friend request${incomingReqs.length === 1 ? '' : 's'}?`,
                        description: 'Declines and removes all pending incoming friend requests.',
                        confirmLabel: 'Clear Requests',
                        onConfirm: async () => {
                          setConfirmState(null);
                          await runAction(
                            'clear_in_fr',
                            async () => {
                              await Promise.all(
                                incomingReqs.map((r) => rejectFriendRequest(r.fromUid, uid!))
                              );
                            },
                            'Incoming friend requests cleared.'
                          );
                        },
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear All
                  </button>
                )}
              </div>
              {incomingReqs.length === 0 ? (
                <p className="text-xs text-zinc-500 bg-[#0d132b] border border-white/8 rounded-xl p-5">
                  No pending friend requests.
                </p>
              ) : (
                incomingReqs.map((r) => {
                  const sender = userMap.get(r.fromUid);
                  if (!sender) return null;
                  return (
                    <div
                      key={r.id}
                      className="bg-[#0d132b] border border-white/8 rounded-2xl p-4 flex items-center justify-between gap-4"
                    >
                      <button
                        type="button"
                        onClick={() => onViewProfile(sender)}
                        className="flex items-center gap-3 text-left min-w-0"
                      >
                        <Avatar src={sender.photoURL} name={sender.displayName} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="text-sm font-semibold text-white truncate">{sender.displayName}</span>
                            <UserBadges isVerified={sender.isVerified} isPremium={sender.isPremium} />
                          </div>
                          <p className="text-xs text-zinc-500">@{sender.username} wants to be friends</p>
                        </div>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            profile &&
                            void runAction(r.id, () => acceptFriendRequest(profile, sender.uid), 'Friend added!')
                          }
                          className="px-3 py-1.5 rounded-lg ember-gradient text-xs font-semibold text-white inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(r.id, () => rejectFriendRequest(sender.uid, uid!), 'Request rejected')
                          }
                          className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-300 inline-flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-300">Private Follow Requests ({pendingFollowReqs.length})</h2>
                {pendingFollowReqs.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        title: `Clear all ${pendingFollowReqs.length} follow request${pendingFollowReqs.length === 1 ? '' : 's'}?`,
                        description: 'Declines and removes all pending follow requests sent to your account.',
                        confirmLabel: 'Clear Requests',
                        onConfirm: async () => {
                          setConfirmState(null);
                          await runAction(
                            'clear_in_fl',
                            async () => {
                              await Promise.all(
                                pendingFollowReqs.map((f) => unfollowUser(f.followerId, uid!, false))
                              );
                            },
                            'Pending follow requests cleared.'
                          );
                        },
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear All
                  </button>
                )}
              </div>
              {pendingFollowReqs.length === 0 ? (
                <p className="text-xs text-zinc-500 bg-[#0d132b] border border-white/8 rounded-xl p-5">
                  No pending follow requests.
                </p>
              ) : (
                pendingFollowReqs.map((f) => {
                  const reqUser = userMap.get(f.followerId);
                  if (!reqUser) return null;
                  return (
                    <div
                      key={f.id}
                      className="bg-[#0d132b] border border-white/8 rounded-2xl p-4 flex items-center justify-between gap-4"
                    >
                      <button
                        type="button"
                        onClick={() => onViewProfile(reqUser)}
                        className="flex items-center gap-3 min-w-0 text-left"
                      >
                        <Avatar src={reqUser.photoURL} name={reqUser.displayName} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <p className="text-sm font-semibold text-white truncate">{reqUser.displayName}</p>
                            <UserBadges isVerified={reqUser.isVerified} isPremium={reqUser.isPremium} />
                          </div>
                          <p className="text-xs text-zinc-500">@{reqUser.username} requested to follow you</p>
                        </div>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            profile &&
                            void runAction(f.id, () => acceptFollowRequest(profile, reqUser.uid), 'Follow approved')
                          }
                          className="px-3 py-1.5 rounded-lg bg-[#8B5CF6] text-xs font-semibold text-white"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void runAction(f.id, () => unfollowUser(reqUser.uid, uid!, false), 'Declined')}
                          className="px-3 py-1.5 rounded-lg bg-white/8 text-xs font-medium text-zinc-300"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {outgoingReqs.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-zinc-300">Outgoing Friend Requests ({outgoingReqs.length})</h2>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmState({
                        title: `Cancel all ${outgoingReqs.length} outgoing friend request${outgoingReqs.length === 1 ? '' : 's'}?`,
                        description: 'Withdraws all pending friend requests you have sent.',
                        confirmLabel: 'Cancel All',
                        onConfirm: async () => {
                          setConfirmState(null);
                          await runAction(
                            'clear_out_fr',
                            async () => {
                              await Promise.all(
                                outgoingReqs.map((r) => cancelFriendRequest(uid!, r.toUid))
                              );
                            },
                            'Outgoing friend requests canceled.'
                          );
                        },
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    Cancel All
                  </button>
                </div>
                {outgoingReqs.map((r) => {
                  const target = userMap.get(r.toUid);
                  if (!target) return null;
                  return renderUserRow(target);
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'followers' && (
          activeFollowers.length === 0 ? (
            <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-10 text-center space-y-2">
              <UserCheck className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No followers yet</p>
            </div>
          ) : (
            activeFollowers
              .map((f) => userMap.get(f.followerId))
              .filter((u): u is UserProfile => Boolean(u) && matchSearch(u))
              .map((u) => renderUserRow(u))
          )
        )}

        {tab === 'following' && (
          following.length === 0 ? (
            <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-10 text-center space-y-2">
              <UserPlus className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">You are not following anyone yet</p>
            </div>
          ) : (
            following
              .map((f) => userMap.get(f.targetId))
              .filter((u): u is UserProfile => Boolean(u) && matchSearch(u))
              .map((u) => renderUserRow(u))
          )
        )}


        {tab === 'discover' && (
          <div className="space-y-4">
            <form
              onSubmit={(e) => void handleFindUser(e)}
              className="bg-[#0d132b] border border-white/8 rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div>
                <h2 className="text-sm font-semibold text-white">Find by exact username</h2>
                <p className="text-xs text-zinc-400">
                  Enter someone&apos;s exact @username to view their profile, follow, or send a friend request.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={discoverQuery}
                    onChange={(e) => setDiscoverQuery(e.target.value)}
                    placeholder="Enter username (e.g. alex_ember)"
                    autoComplete="off"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white placeholder-zinc-500 focus:border-[#8B5CF6]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={discoverBusy}
                  className="px-5 py-2.5 rounded-xl ember-gradient text-sm font-semibold text-white disabled:opacity-50 shrink-0"
                >
                  {discoverBusy ? 'Finding...' : 'Find'}
                </button>
              </div>
            </form>

            {discoverError && (
              <div className="bg-[#0d132b] border border-[#FF3030]/25 rounded-2xl p-5 text-sm text-zinc-300">
                {discoverError}
              </div>
            )}

            {discoverResult && renderUserRow(discoverResult)}

            {!discoverSearched && !discoverResult && !discoverError && (
              <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-10 text-center space-y-2">
                <Search className="w-8 h-8 text-zinc-600 mx-auto" />
                <p className="text-sm text-zinc-300">Search for a user by their exact username</p>
                <p className="text-xs text-zinc-500">
                  Member directories remain private — only exact username lookups are shown here.
                </p>
              </div>
            )}
          </div>
        )}

        {tab === 'blocked' && (
          blocks.length === 0 ? (
            <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-10 text-center space-y-2">
              <Ban className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No blocked accounts</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setConfirmState({
                      title: `Unblock all ${blocks.length} account${blocks.length === 1 ? '' : 's'}?`,
                      description: 'Removes every account from your blocked list.',
                      confirmLabel: 'Unblock All',
                      onConfirm: async () => {
                        setConfirmState(null);
                        await runAction(
                          'clear_blocks',
                          async () => {
                            await Promise.all(
                              blocks.map((b) => unblockUser(uid!, b.blockedId))
                            );
                          },
                          'Blocked list cleared.'
                        );
                      },
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Unblock All
                </button>
              </div>
              {blocks
                .map((b) => userMap.get(b.blockedId))
                .filter((u): u is UserProfile => Boolean(u))
                .map((u) => renderUserRow(u))}
            </div>
          )
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState) void confirmState.onConfirm();
        }}
      />
    </div>
  );
}
