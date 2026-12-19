import { useEffect, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Gift,
  Megaphone,
  MessageCircle,
  Search,
  Star,
  UserPlus,
  Users,
} from 'lucide-react';
import { db } from '../firebase/config';
import { Avatar, UserBadges } from '../components/Avatar';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { ensureDirectChat } from '../services/chat';
import type { ChannelRecord, NavSection, UserGift, UserProfile } from '../types';
import { extractErrorMessage, formatRelativeTime } from '../utils/format';
import { HERO_BANNER_URL } from '../utils/giftCatalog';

interface HomePageProps {
  onNavigate: (section: NavSection) => void;
  onOpenChat: (chatId: string, peerUid: string) => void;
  onViewProfile: (user: UserProfile) => void;
}

export function HomePage({ onNavigate, onOpenChat, onViewProfile }: HomePageProps) {
  const { profile, wallet } = useAuth();
  const { showToast } = useToast();

  const [searchText, setSearchText] = useState('');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [recentGifts, setRecentGifts] = useState<UserGift[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const [uSnap, cSnap, gSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'), limit(24))),
          getDocs(query(collection(db, 'channels'), where('isPrivate', '==', false), limit(6))),
          getDocs(query(collection(db, 'userGifts'), orderBy('createdAt', 'desc'), limit(6))),
        ]);
        if (!mounted) return;
        setUsers(uSnap.docs.map((d) => d.data() as UserProfile));
        setChannels(cSnap.docs.map((d) => d.data() as ChannelRecord));
        setRecentGifts(gSnap.docs.map((d) => d.data() as UserGift));
      } catch (err) {
        console.warn('Home load error:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  const filteredUsers = users
    .filter((u) => u.uid !== profile?.uid && !u.isSuspended)
    .filter((u) => {
      if (!searchText.trim()) return true;
      const q = searchText.trim().toLowerCase().replace(/^@/, '');
      return u.usernameLower.includes(q) || u.displayName.toLowerCase().includes(q);
    });

  const activeUsers = users.filter((u) => u.uid !== profile?.uid && !u.isSuspended && u.online).slice(0, 8);

  const handleMessage = async (peer: UserProfile) => {
    if (!profile) return;
    try {
      const chatId = await ensureDirectChat(profile, peer);
      onOpenChat(chatId, peer.uid);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-8">
      {/* Welcome Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#101010] p-6 sm:p-8">
        <img
          src={HERO_BANNER_URL}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#080808] via-[#080808]/85 to-transparent" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Welcome back, {profile?.displayName || 'Creator'}
            </h1>
            <p className="text-sm text-zinc-300">
              Search members by username, jump into real-time conversations, or explore collectible gifts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('chats')}
              className="px-4 py-2.5 rounded-xl ember-gradient ember-glow-sm text-sm font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap hover:opacity-95 transition-opacity"
            >
              <MessageCircle className="w-4 h-4" />
              Open Chats
            </button>
            <button
              type="button"
              onClick={() => onNavigate('stars')}
              className="px-4 py-2.5 rounded-xl bg-white/8 hover:bg-white/12 border border-white/10 text-sm font-medium text-white inline-flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <Gift className="w-4 h-4 text-[#FF6A00]" />
              Stars &amp; Gifts
            </button>
          </div>
        </div>
      </section>

      {/* Summary Metrics Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111111] border border-white/8 rounded-2xl p-4">
          <p className="text-xs text-zinc-500">Stars Balance</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tabular-nums flex items-center gap-2">
            <Star className="w-4 h-4 text-[#FF6A00] fill-[#FF6A00]" />
            {(wallet?.starsBalance ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="bg-[#111111] border border-white/8 rounded-2xl p-4">
          <p className="text-xs text-zinc-500">Followers</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tabular-nums">
            {(profile?.followersCount ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="bg-[#111111] border border-white/8 rounded-2xl p-4">
          <p className="text-xs text-zinc-500">Friends</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tabular-nums">
            {(profile?.friendsCount ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="bg-[#111111] border border-white/8 rounded-2xl p-4">
          <p className="text-xs text-zinc-500">Gifts Received</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tabular-nums">
            {(profile?.giftsReceivedCount ?? 0).toLocaleString()}
          </p>
        </div>
      </section>

      {/* Global User Search */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-white">Discover Members</h2>
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search by @username or name..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#111111] border border-white/10 text-sm text-white placeholder-zinc-500 focus:border-[#FF6A00]"
            />
          </div>
        </div>

        {activeUsers.length > 0 && !searchText && (
          <div className="space-y-2">
            <p className="text-xs text-zinc-500">Active right now</p>
            <div className="flex items-center gap-4 overflow-x-auto pb-2">
              {activeUsers.map((u) => (
                <button
                  key={u.uid}
                  type="button"
                  onClick={() => onViewProfile(u)}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
                >
                  <Avatar src={u.photoURL} name={u.displayName} size="md" online showOnline />
                  <span className="text-[11px] text-zinc-300 group-hover:text-white truncate w-full text-center">
                    {u.displayName.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-[#111111] border border-white/8 animate-pulse" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="bg-[#111111] border border-white/8 rounded-2xl p-8 text-center space-y-2">
            <Users className="w-8 h-8 text-zinc-600 mx-auto" />
            <p className="text-sm font-medium text-zinc-300">No members found</p>
            <p className="text-xs text-zinc-500">
              {searchText
                ? 'Try a different username or display name.'
                : 'Other members will appear here once they join EMBER CHAT.'}
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredUsers.slice(0, 9).map((u) => (
              <div
                key={u.uid}
                className="bg-[#111111] border border-white/8 hover:border-white/15 rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onViewProfile(u)}
                  className="flex items-center gap-3 min-w-0 text-left flex-1"
                >
                  <Avatar src={u.photoURL} name={u.displayName} size="md" online={u.online} showOnline />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-sm font-semibold text-white truncate">{u.displayName}</span>
                      <UserBadges isVerified={u.isVerified} isPremium={u.isPremium} size="sm" />
                    </div>
                    <p className="text-xs text-zinc-500 truncate">@{u.username}</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
                      {u.followersCount} followers · {u.friendsCount} friends
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleMessage(u)}
                  className="w-9 h-9 rounded-xl bg-white/5 hover:bg-[#FF6A00]/20 text-zinc-300 hover:text-[#FF6A00] flex items-center justify-center shrink-0 transition-colors"
                  title={`Message ${u.displayName}`}
                  aria-label={`Message ${u.displayName}`}
                >
                  <MessageCircle className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Channels & Recent Gifts Split */}
      <section className="grid lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Public Channels</h2>
            <button
              type="button"
              onClick={() => onNavigate('channels')}
              className="text-xs font-medium text-[#FF6A00] hover:underline"
            >
              View all
            </button>
          </div>
          {channels.length === 0 ? (
            <div className="bg-[#111111] border border-white/8 rounded-2xl p-6 text-center space-y-2">
              <Megaphone className="w-7 h-7 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No public channels yet</p>
              <button
                type="button"
                onClick={() => onNavigate('channels')}
                className="text-xs text-[#FF6A00] hover:underline"
              >
                Create the first channel
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {channels.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onNavigate('channels')}
                  className="w-full bg-[#111111] border border-white/8 hover:border-white/15 rounded-xl p-3.5 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{c.name}</p>
                    <p className="text-xs text-zinc-500 truncate">
                      @{c.username} · {c.subscriberCount} subscribers
                    </p>
                  </div>
                  <Megaphone className="w-4 h-4 text-[#FF6A00] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Recently Received Gifts</h2>
            <button
              type="button"
              onClick={() => onNavigate('stars')}
              className="text-xs font-medium text-[#FF6A00] hover:underline"
            >
              Gift store
            </button>
          </div>
          {recentGifts.length === 0 ? (
            <div className="bg-[#111111] border border-white/8 rounded-2xl p-6 text-center space-y-2">
              <Gift className="w-7 h-7 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No gifts sent yet</p>
              <button
                type="button"
                onClick={() => onNavigate('stars')}
                className="text-xs text-[#FF6A00] hover:underline"
              >
                Browse Stars &amp; Gifts
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {recentGifts.map((g) => (
                <div
                  key={g.id}
                  className="bg-[#111111] border border-white/8 rounded-xl p-3 flex items-center gap-3"
                >
                  <GiftVisual
                    imageKey={g.imageKey}
                    imageUrl={g.imageUrl}
                    name={g.giftName}
                    className="w-11 h-11 rounded-lg shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white truncate">{g.giftName}</p>
                    <p className="text-xs text-zinc-500 truncate">
                      {g.isAnonymous ? 'Anonymous' : `@${g.senderUsername}`} → @{g.recipientUsername} ·{' '}
                      {formatRelativeTime(g.createdAt)}
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-[#FF6A00] tabular-nums shrink-0">
                    {g.price} ★
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Quick Action Bar */}
      <section className="flex flex-wrap items-center gap-3 pt-2 border-t border-white/8 text-xs text-zinc-500">
        <button
          type="button"
          onClick={() => onNavigate('friends')}
          className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-white transition-colors"
        >
          <UserPlus className="w-3.5 h-3.5" />
          Manage friends &amp; follows
        </button>
        <span aria-hidden="true">·</span>
        <span>EMBER CHAT by TEAM EMBER</span>
      </section>
    </div>
  );
}
