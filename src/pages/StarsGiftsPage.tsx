import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
  History,
  Lock,
  Send,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { Avatar } from '../components/Avatar';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { sendGiftTransaction } from '../services/gifts';
import type {
  GiftCatalogItem,
  GiftCategory,
  StarTransaction,
  UserGift,
  UserProfile,
} from '../types';
import { playGiftChime } from '../utils/audio';
import { extractErrorMessage, formatRelativeTime } from '../utils/format';
import { CATEGORY_LABELS, DEFAULT_GIFT_CATALOG } from '../utils/giftCatalog';

type StarsTab = 'store' | 'leaderboard' | 'history';

export function StarsGiftsPage() {
  const { profile, wallet, authReady } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<StarsTab>('store');
  const [category, setCategory] = useState<'all' | GiftCategory>('all');
  const [catalog, setCatalog] = useState<GiftCatalogItem[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [transactions, setTransactions] = useState<StarTransaction[]>([]);
  const [allGifts, setAllGifts] = useState<UserGift[]>([]);

  const [selectedGift, setSelectedGift] = useState<(Omit<GiftCatalogItem, 'createdAt' | 'active'>) | null>(null);
  const [recipientUid, setRecipientUid] = useState('');
  const [giftMessage, setGiftMessage] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!authReady || !profile?.uid) return;
    const uCat = onSnapshot(query(collection(db, 'giftsCatalog'), limit(50)), (snap) => {
      setCatalog(snap.docs.map((d) => d.data() as GiftCatalogItem));
    });
    const uTx = onSnapshot(
      query(
        collection(db, 'starTransactions'),
        where('userId', '==', profile.uid),
        limit(50)
      ),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as StarTransaction);
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setTransactions(list);
      }
    );
    void Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'userGifts'), orderBy('createdAt', 'desc'), limit(100))),
    ]).then(([uSnap, gSnap]) => {
      setUsers(uSnap.docs.map((d) => d.data() as UserProfile));
      setAllGifts(gSnap.docs.map((d) => d.data() as UserGift));
    });
    return () => { uCat(); uTx(); };
  }, [authReady, profile?.uid]);

  const effectiveCatalog = useMemo(() => {
    if (catalog.length > 0) return catalog.filter((g) => g.active);
    return DEFAULT_GIFT_CATALOG;
  }, [catalog]);

  const filteredGifts = effectiveCatalog.filter(
    (g) => category === 'all' || g.category === category
  );

  const leaderboard = useMemo(() => {
    const counts = new Map<string, { username: string; count: number; totalValue: number }>();
    allGifts.forEach((g) => {
      const cur = counts.get(g.recipientId) || { username: g.recipientUsername, count: 0, totalValue: 0 };
      cur.count += 1;
      cur.totalValue += g.price;
      counts.set(g.recipientId, cur);
    });
    return Array.from(counts.entries())
      .map(([uid, info]) => ({ uid, ...info, user: users.find((u) => u.uid === uid) }))
      .sort((a, b) => b.totalValue - a.totalValue)
      .slice(0, 15);
  }, [allGifts, users]);

  const handleSendGift = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedGift) return;
    const recipient = users.find((u) => u.uid === recipientUid);
    if (!recipient) {
      showToast('Please select a recipient.', 'error');
      return;
    }
    setSending(true);
    try {
      await sendGiftTransaction({
        sender: profile,
        recipient,
        gift: selectedGift,
        message: giftMessage,
        isAnonymous,
      });
      playGiftChime();
      showToast(`Sent ${selectedGift.name} to @${recipient.username}!`, 'success');
      setSelectedGift(null);
      setGiftMessage('');
      setIsAnonymous(false);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Header & DEMO STARS Wallet */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-6 bg-[#111111] border border-white/10 rounded-2xl p-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Stars &amp; Gifts</h1>
          <p className="text-sm text-zinc-400">
            Collectible gifts powered exclusively by <span className="text-[#FF6A00] font-semibold">DEMO STARS</span> credits — no real-money payments.
          </p>
          {catalog.length === 0 && (
            <p className="text-xs text-amber-400 pt-1">
              Preview catalog shown. Ask @TEAMEMBER to publish the live catalog in the Admin Console to enable gift transfers.
            </p>
          )}
        </div>

        <div className="flex items-center gap-4 bg-[#0a0a0a] border border-[#FF6A00]/30 rounded-2xl px-5 py-4 shrink-0">
          <div className="w-11 h-11 rounded-xl ember-gradient ember-glow-sm flex items-center justify-center">
            <Star className="w-5 h-5 text-white fill-white" />
          </div>
          <div>
            <p className="text-xs text-zinc-400">DEMO STARS Balance</p>
            <p className="text-2xl font-bold text-white font-mono tabular-nums">
              {(wallet?.starsBalance ?? 0).toLocaleString()}
            </p>
          </div>
        </div>
      </section>

      {/* Primary Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#111111] border border-white/8 rounded-xl">
          <button
            type="button"
            onClick={() => setTab('store')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              tab === 'store' ? 'bg-[#FF6A00] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            Marketplace
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              tab === 'leaderboard' ? 'bg-[#FF6A00] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            Leaderboard
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              tab === 'history' ? 'bg-[#FF6A00] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Transactions
          </button>
        </div>

        {tab === 'store' && (
          <div className="flex items-center gap-1 p-1 bg-[#111111] border border-white/8 rounded-xl overflow-x-auto">
            {(['all', 'classic', 'luxury', 'chill_flames', 'exclusive'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  category === cat ? 'bg-white/12 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 3-Column Gift Grid */}
      {tab === 'store' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredGifts.map((gift) => (
            <article
              key={gift.id}
              className="group bg-[#111111] border border-white/8 hover:border-[#FF6A00]/45 rounded-2xl overflow-hidden flex flex-col transition-colors"
            >
              <div className="relative aspect-square bg-[#0E0E0E] overflow-hidden">
                <GiftVisual imageKey={gift.imageKey} name={gift.name} className="w-full h-full" />
                {gift.isPremiumOnly && (
                  <div className="absolute top-3 left-3 flex items-center gap-1 px-2 py-1 rounded-lg bg-black/75 backdrop-blur-sm text-[11px] font-medium text-[#FF6A00]">
                    <Lock className="w-3 h-3" />
                    Premium
                  </div>
                )}
              </div>

              <div className="p-5 flex flex-col flex-1 gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-white">{gift.name}</h2>
                    <p className="text-xs text-zinc-500 capitalize">
                      {CATEGORY_LABELS[gift.category]} · {gift.rarity}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 text-sm font-mono font-bold text-[#FF6A00] tabular-nums shrink-0">
                    <Star className="w-4 h-4 fill-[#FF6A00]" />
                    {gift.price.toLocaleString()}
                  </div>
                </div>

                <p className="text-xs text-zinc-400 leading-relaxed flex-1">{gift.description}</p>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedGift(gift);
                    setRecipientUid(users.find((u) => u.uid !== profile?.uid)?.uid || profile?.uid || '');
                  }}
                  className="w-full py-2.5 rounded-xl ember-gradient ember-glow-sm text-sm font-semibold text-white flex items-center justify-center gap-2 hover:opacity-95 transition-opacity"
                >
                  <Send className="w-4 h-4" />
                  Send Gift
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Leaderboard */}
      {tab === 'leaderboard' && (
        <div className="bg-[#111111] border border-white/8 rounded-2xl overflow-hidden">
          {leaderboard.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Trophy className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">No gift leaderboard entries yet</p>
              <p className="text-xs text-zinc-500">Send the first collectible gift to appear here.</p>
            </div>
          ) : (
            <div className="divide-y divide-white/8">
              {leaderboard.map((row, idx) => (
                <div key={row.uid} className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <span className={`w-7 text-center font-mono font-bold tabular-nums ${idx < 3 ? 'text-[#FF6A00]' : 'text-zinc-500'}`}>
                      #{idx + 1}
                    </span>
                    <Avatar src={row.user?.photoURL} name={row.user?.displayName || row.username} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {row.user?.displayName || `@${row.username}`}
                      </p>
                      <p className="text-xs text-zinc-500">@{row.username} · {row.count} gifts</p>
                    </div>
                  </div>
                  <div className="font-mono font-bold text-[#FF6A00] tabular-nums text-sm shrink-0">
                    {row.totalValue.toLocaleString()} ★
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Transactions */}
      {tab === 'history' && (
        <div className="bg-[#111111] border border-white/8 rounded-2xl overflow-hidden">
          {transactions.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-400">
              No DEMO STARS transactions yet.
            </div>
          ) : (
            <div className="divide-y divide-white/8">
              {transactions.map((tx) => (
                <div key={tx.id} className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-white">{tx.giftName || tx.type}</p>
                    <p className="text-xs text-zinc-500 capitalize">
                      {tx.type.replace(/_/g, ' ')} · {formatRelativeTime(tx.createdAt)}
                    </p>
                  </div>
                  <span
                    className={`font-mono font-semibold text-sm tabular-nums ${
                      tx.direction === 'credit' ? 'text-emerald-400' : 'text-[#FF6A00]'
                    }`}
                  >
                    {tx.direction === 'credit' ? '+' : '-'}{tx.amount.toLocaleString()} ★
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Send Gift Modal */}
      {selectedGift && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSendGift}
            className="w-full max-w-md bg-[#121212] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Send {selectedGift.name}</h2>
              <button
                type="button"
                onClick={() => setSelectedGift(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-4 p-3 rounded-xl bg-[#0a0a0a] border border-white/8">
              <GiftVisual imageKey={selectedGift.imageKey} name={selectedGift.name} className="w-16 h-16 rounded-xl shrink-0" />
              <div>
                <p className="text-sm font-semibold text-white">{selectedGift.name}</p>
                <p className="text-xs text-[#FF6A00] font-mono font-semibold tabular-nums">
                  {selectedGift.price.toLocaleString()} DEMO STARS
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gift-recipient" className="text-xs font-medium text-zinc-300">
                Recipient
              </label>
              <select
                id="gift-recipient"
                required
                value={recipientUid}
                onChange={(e) => setRecipientUid(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white"
              >
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.displayName} (@{u.username}){u.uid === profile?.uid ? ' — yourself' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gift-msg" className="text-xs font-medium text-zinc-300">
                Message (optional)
              </label>
              <input
                id="gift-msg"
                type="text"
                maxLength={200}
                value={giftMessage}
                onChange={(e) => setGiftMessage(e.target.value)}
                placeholder="Write a note with your gift..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="rounded accent-[#FF6A00]"
              />
              Send anonymously
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedGift(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending}
                className="px-5 py-2 rounded-xl ember-gradient text-sm font-semibold text-white disabled:opacity-50"
              >
                {sending ? 'Sending...' : `Send for ${selectedGift.price} ★`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
