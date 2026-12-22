import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Gift,
  Megaphone,
  MessageCircle,
  Star,
  UserPlus,
} from 'lucide-react';
import { db } from '../firebase/config';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useUserProfilesByIds } from '../hooks/usePresence';
import type { ChannelRecord, NavSection, UserGift, UserProfile } from '../types';
import { formatRelativeTime } from '../utils/format';
import { HERO_BANNER_URL } from '../utils/giftCatalog';

interface HomePageProps {
  onNavigate: (section: NavSection) => void;
  onOpenChat: (chatId: string, peerUid: string) => void;
  onViewProfile: (user: UserProfile) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { profile, wallet } = useAuth();

  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [recentGifts, setRecentGifts] = useState<UserGift[]>([]);
  const [myVisibleGiftCount, setMyVisibleGiftCount] = useState<number | null>(null);

  const giftUserUids = useMemo(() => {
    const ids: string[] = [];
    recentGifts.forEach((g) => {
      if (!g.isAnonymous && g.senderId) ids.push(g.senderId);
      if (g.recipientId) ids.push(g.recipientId);
    });
    return ids;
  }, [recentGifts]);
  const giftUsersMap = useUserProfilesByIds(giftUserUids, giftUserUids.length > 0);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const [cSnap, gSnap] = await Promise.all([
          getDocs(query(collection(db, 'channels'), where('isPrivate', '==', false), limit(6))),
          getDocs(query(collection(db, 'userGifts'), orderBy('createdAt', 'desc'), limit(16))),
        ]);
        if (!mounted) return;
        setChannels(cSnap.docs.map((d) => d.data() as ChannelRecord));
        setRecentGifts(
          gSnap.docs
            .map((d) => d.data() as UserGift)
            .filter((g) => g.hiddenFromProfile !== true && g.hiddenByRecipient !== true)
            .slice(0, 6)
        );
      } catch (err) {
        console.warn('Home load error:', err);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!profile?.uid) {
      setMyVisibleGiftCount(null);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'userGifts'), where('recipientId', '==', profile.uid), limit(200)),
      (snap) => {
        const unique = new Map<string, UserGift>();
        snap.docs.forEach((d) => {
          const g = d.data() as UserGift;
          const id = g.id || d.id;
          unique.set(id, g);
        });
        let count = 0;
        unique.forEach((g) => {
          if (g.hiddenFromProfile !== true) count += 1;
        });
        setMyVisibleGiftCount(count);
      },
      () => {}
    );
    return () => unsub();
  }, [profile?.uid]);

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-8">
      {/* Welcome Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0c132c] p-6 sm:p-8">
        <img
          src={HERO_BANNER_URL}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#050711] via-[#050711]/85 to-transparent" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Welcome back, {profile?.displayName || 'Creator'}
            </h1>
            <p className="text-sm text-zinc-300">
              Jump into real-time conversations, public channels, or explore collectible gifts.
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
              <Gift className="w-4 h-4 text-[#8B5CF6]" />
              Stars &amp; Gifts
            </button>
          </div>
        </div>
      </section>

      {/* Summary Metrics Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-4">
          <p className="text-xs text-zinc-500">Stars Balance</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tabular-nums flex items-center gap-2">
            <Star className="w-4 h-4 text-yellow-400 fill-yellow-400" />
            {(wallet?.starsBalance ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-4">
          <p className="text-xs text-zinc-500">Followers</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tabular-nums">
            {(profile?.followersCount ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-4">
          <p className="text-xs text-zinc-500">Friends</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tabular-nums">
            {(profile?.friendsCount ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-4">
          <p className="text-xs text-zinc-500">Gifts Received</p>
          <p className="text-2xl font-bold text-white mt-1 font-mono tabular-nums">
            {(myVisibleGiftCount ?? profile?.giftsReceivedCount ?? 0).toLocaleString()}
          </p>
        </div>
      </section>

      {/* Channels & Recent Gifts Split */}
      <section className="grid lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Public Channels</h2>
            <button
              type="button"
              onClick={() => onNavigate('channels')}
              className="text-xs font-medium text-[#8B5CF6] hover:underline"
            >
              View all
            </button>
          </div>
          {channels.length === 0 ? (
            <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 text-center space-y-2">
              <Megaphone className="w-7 h-7 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No public channels yet</p>
              <button
                type="button"
                onClick={() => onNavigate('channels')}
                className="text-xs text-[#8B5CF6] hover:underline"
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
                  className="w-full bg-[#0d132b] border border-white/8 hover:border-white/15 rounded-xl p-3.5 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{c.name}</p>
                    <p className="text-xs text-zinc-500 truncate">
                      @{c.username} · {c.subscriberCount} subscribers
                    </p>
                  </div>
                  <Megaphone className="w-4 h-4 text-[#8B5CF6] shrink-0" />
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
              className="text-xs font-medium text-[#8B5CF6] hover:underline"
            >
              Gift store
            </button>
          </div>
          {recentGifts.length === 0 ? (
            <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 text-center space-y-2">
              <Gift className="w-7 h-7 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No gifts sent yet</p>
              <button
                type="button"
                onClick={() => onNavigate('stars')}
                className="text-xs text-[#8B5CF6] hover:underline"
              >
                Browse Stars &amp; Gifts
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {recentGifts.map((g) => (
                <div
                  key={g.id}
                  className="bg-[#0d132b] border border-white/8 rounded-xl p-3 flex items-center gap-3"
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
                      {g.isAnonymous ? 'Anonymous' : `@${giftUsersMap.get(g.senderId)?.username || g.senderUsername}`} → @{giftUsersMap.get(g.recipientId)?.username || g.recipientUsername} ·{' '}
                      {formatRelativeTime(g.createdAt)}
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-yellow-400 tabular-nums shrink-0">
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
