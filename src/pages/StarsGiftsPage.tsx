import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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
  Check,
  CheckSquare,
  Clock,
  Eye,
  EyeOff,
  Gift,
  History,
  Lock,
  Send,
  ShoppingBag,
  Square,
  Star,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useUserProfilesByIds } from '../hooks/usePresence';
import {
  sendGiftTransaction,
  submitStarPurchaseRequest,
} from '../services/gifts';
import {
  batchDeleteResolvedStarPurchaseRequests,
  batchSetGiftHistoryVisibility,
  batchSetTransactionsHidden,
  deleteResolvedStarPurchaseRequest,
  setGiftHistoryVisibility,
  setGiftProfileVisibility,
  setTransactionHidden,
} from '../services/history';
import type {
  DirectChat,
  Friendship,
  GiftCatalogItem,
  GiftCategory,
  StarPurchaseRequest,
  StarTransaction,
  UserGift,
} from '../types';
import { playGiftChime } from '../utils/audio';
import { extractErrorMessage, formatRelativeTime } from '../utils/format';
import { CATEGORY_LABELS } from '../utils/giftCatalog';

type StarsTab = 'store' | 'my_gifts' | 'requests' | 'leaderboard' | 'history';

export function StarsGiftsPage() {
  const { profile, wallet, authReady } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<StarsTab>('store');
  const [giftHistSide, setGiftHistSide] = useState<'received' | 'sent'>('received');
  const [category, setCategory] = useState<'all' | GiftCategory>('all');
  const [catalog, setCatalog] = useState<GiftCatalogItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [knownRecipientUids, setKnownRecipientUids] = useState<string[]>([]);
  const [transactions, setTransactions] = useState<StarTransaction[]>([]);
  const [requests, setRequests] = useState<StarPurchaseRequest[]>([]);
  const [allGifts, setAllGifts] = useState<UserGift[]>([]);
  const [receivedGifts, setReceivedGifts] = useState<UserGift[]>([]);
  const [sentGifts, setSentGifts] = useState<UserGift[]>([]);

  // Selection & Clear Controls
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const [selectedGift, setSelectedGift] = useState<GiftCatalogItem | null>(null);
  const [recipientUid, setRecipientUid] = useState('');
  const [giftMessage, setGiftMessage] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [sending, setSending] = useState(false);

  // Buy Stars Request Modal
  const [showBuyStars, setShowBuyStars] = useState(false);
  const [buyAmount, setBuyAmount] = useState('500');
  const [buyNote, setBuyNote] = useState('');
  const [submittingBuy, setSubmittingBuy] = useState(false);
  const buyInFlightRef = useRef(false);

  useEffect(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
  }, [tab, giftHistSide]);

  useEffect(() => {
    if (!authReady || !profile?.uid) return;
    const uCat = onSnapshot(query(collection(db, 'giftsCatalog'), limit(100)), (snap) => {
      const list = snap.docs.map((d) => d.data() as GiftCatalogItem);
      list.sort((a, b) => a.price - b.price);
      setCatalog(list);
      setCatalogLoaded(true);
    });
    const uTx = onSnapshot(
      query(
        collection(db, 'starTransactions'),
        where('userId', '==', profile.uid),
        limit(100)
      ),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as StarTransaction);
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setTransactions(list);
      }
    );
    const uReq = onSnapshot(
      query(
        collection(db, 'starPurchaseRequests'),
        where('userId', '==', profile.uid),
        limit(50)
      ),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as StarPurchaseRequest);
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setRequests(list);
      },
      () => {}
    );
    const uRecv = onSnapshot(
      query(collection(db, 'userGifts'), where('recipientId', '==', profile.uid), limit(80)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserGift);
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setReceivedGifts(list);
      },
      () => {}
    );
    const uSent = onSnapshot(
      query(collection(db, 'userGifts'), where('senderId', '==', profile.uid), limit(80)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserGift);
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setSentGifts(list);
      },
      () => {}
    );
    void Promise.all([
      getDocs(query(collection(db, 'friendships'), where('members', 'array-contains', profile.uid), limit(50))),
      getDocs(query(collection(db, 'chats'), where('participants', 'array-contains', profile.uid), limit(50))),
      getDocs(query(collection(db, 'userGifts'), orderBy('createdAt', 'desc'), limit(150))),
    ]).then(([fSnap, cSnap, gSnap]) => {
      const gifts = gSnap.docs.map((d) => d.data() as UserGift);
      setAllGifts(gifts);
      const ids = new Set<string>([profile.uid]);
      fSnap.docs.forEach((d) => {
        const f = d.data() as Friendship;
        const peer = f.uidA === profile.uid ? f.uidB : f.uidA;
        if (peer) ids.add(peer);
      });
      cSnap.docs.forEach((d) => {
        const c = d.data() as DirectChat;
        const peer = c.participants.find((id) => id !== profile.uid);
        if (peer) ids.add(peer);
      });
      setKnownRecipientUids(Array.from(ids));
    });
    return () => { uCat(); uTx(); uReq(); uRecv(); uSent(); };
  }, [authReady, profile?.uid]);

  const giftProfileUids = useMemo(() => {
    const ids = new Set<string>(knownRecipientUids);
    receivedGifts.forEach((g) => {
      if (!g.isAnonymous && g.senderId) ids.add(g.senderId);
      if (g.recipientId) ids.add(g.recipientId);
    });
    sentGifts.forEach((g) => {
      if (g.recipientId) ids.add(g.recipientId);
    });
    allGifts.forEach((g) => {
      if (g.recipientId) ids.add(g.recipientId);
    });
    return Array.from(ids);
  }, [knownRecipientUids, receivedGifts, sentGifts, allGifts]);

  const userMap = useUserProfilesByIds(giftProfileUids, authReady && Boolean(profile?.uid));
  const users = useMemo(() => {
    const list = Array.from(userMap.values());
    if (profile && !userMap.has(profile.uid)) list.unshift(profile);
    return list;
  }, [userMap, profile]);

  const activeCatalog = useMemo(() => catalog.filter((g) => g.active !== false), [catalog]);
  const activeUsers = useMemo(() => users.filter((u) => !u.isSuspended), [users]);

  const filteredGifts = activeCatalog.filter(
    (g) => category === 'all' || g.category === category
  );

  const leaderboard = useMemo(() => {
    const counts = new Map<string, { username: string; count: number; totalValue: number }>();
    allGifts.forEach((g) => {
      const liveUser = userMap.get(g.recipientId);
      const cur = counts.get(g.recipientId) || {
        username: liveUser?.username || g.recipientUsername,
        count: 0,
        totalValue: 0,
      };
      if (liveUser?.username) cur.username = liveUser.username;
      cur.count += 1;
      cur.totalValue += g.price;
      counts.set(g.recipientId, cur);
    });
    return Array.from(counts.entries())
      .map(([uid, info]) => ({ uid, ...info, user: userMap.get(uid) }))
      .sort((a, b) => b.totalValue - a.totalValue)
      .slice(0, 15);
  }, [allGifts, userMap]);

  const handleSendGift = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedGift) return;
    const recipient = activeUsers.find((u) => u.uid === recipientUid);
    if (!recipient) {
      showToast('Please select an active recipient.', 'error');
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

  const handleSubmitBuyStars = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || buyInFlightRef.current || submittingBuy) return;
    const amount = Math.floor(Number(buyAmount));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
      showToast('Enter a valid Star amount between 1 and 10,000,000.', 'error');
      return;
    }

    buyInFlightRef.current = true;
    setSubmittingBuy(true);
    try {
      const reqId = await submitStarPurchaseRequest({
        user: profile,
        requestedAmount: amount,
        note: buyNote,
      });

      showToast(
        `Star purchase request submitted (${amount.toLocaleString()} ★ · ID: ${reqId.slice(0, 12)}).`,
        'success'
      );
      setShowBuyStars(false);
      setBuyAmount('500');
      setBuyNote('');
      setTab('requests');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      buyInFlightRef.current = false;
      setSubmittingBuy(false);
    }
  };

  const pendingReqCount = requests.filter((r) => r.status === 'pending').length;

  const statusBadge = (status: StarPurchaseRequest['status']) => {
    if (status === 'approved') {
      return (
        <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-medium text-emerald-400 capitalize">
          Approved
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="px-2 py-0.5 rounded-lg bg-[#FF3030]/15 border border-[#FF3030]/30 text-[11px] font-medium text-[#FF5555] capitalize">
          Rejected
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] font-medium text-amber-400 capitalize">
        Pending
      </span>
    );
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Header & Stars Wallet */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-6 bg-[#0d132b] border border-white/10 rounded-2xl p-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Stars &amp; Gifts</h1>
          <p className="text-sm text-zinc-400">
            Send collectible gifts powered by live <span className="text-yellow-400 font-semibold">EMBER STARS</span> pricing managed by @TEAMEMBER.
          </p>
          <p className="text-xs text-zinc-500">
            Select your desired Star amount and submit a Buy Stars request to top up your wallet.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <div className="flex items-center gap-4 bg-[#080d1e] border border-yellow-400/35 rounded-2xl px-5 py-3.5">
            <div className="w-11 h-11 rounded-xl bg-yellow-400/15 border border-yellow-400/40 flex items-center justify-center">
              <Star className="w-5 h-5 text-yellow-400 fill-yellow-400" />
            </div>
            <div>
              <p className="text-xs text-yellow-200/80">Stars Balance</p>
              <p className="text-2xl font-bold text-yellow-400 font-mono tabular-nums">
                {(wallet?.starsBalance ?? 0).toLocaleString()}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowBuyStars(true)}
            className="px-5 py-3.5 rounded-2xl ember-gradient ember-glow-sm text-sm font-semibold text-white inline-flex items-center justify-center gap-2 hover:opacity-95 transition-opacity whitespace-nowrap"
          >
            <ShoppingBag className="w-4 h-4" />
            Buy Stars
          </button>
        </div>
      </section>

      {/* Primary Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#0d132b] border border-white/8 rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('store')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'store' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            Marketplace
          </button>
          <button
            type="button"
            onClick={() => setTab('my_gifts')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'my_gifts' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            My Gifts
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'requests' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            My Requests{pendingReqCount > 0 ? ` (${pendingReqCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'leaderboard' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            Leaderboard
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'history' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Transactions
          </button>
        </div>

        {tab === 'store' && (
          <div className="flex items-center gap-1 p-1 bg-[#0d132b] border border-white/8 rounded-xl overflow-x-auto">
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

      {/* Live Firestore Gift Grid */}
      {tab === 'store' && (
        !catalogLoaded ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 rounded-2xl bg-[#0d132b] border border-white/8 animate-pulse" />
            ))}
          </div>
        ) : filteredGifts.length === 0 ? (
          <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-12 text-center space-y-2">
            <Gift className="w-9 h-9 text-zinc-600 mx-auto" />
            <p className="text-sm font-medium text-zinc-200">
              {activeCatalog.length === 0
                ? 'Gift marketplace is currently empty'
                : 'No gifts in this category'}
            </p>
            <p className="text-xs text-zinc-500">
              {activeCatalog.length === 0
                ? 'All gift prices come live from the database. Once @TEAMEMBER publishes gifts in the Admin Console, they will appear here.'
                : 'Try selecting another category filter.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredGifts.map((gift) => (
              <article
                key={gift.id}
                className="group bg-[#0d132b] border border-white/8 hover:border-[#8B5CF6]/45 rounded-2xl overflow-hidden flex flex-col transition-colors"
              >
                <div className="relative aspect-square bg-[#0b1128] overflow-hidden">
                  <GiftVisual
                    imageKey={gift.imageKey}
                    imageUrl={gift.imageUrl}
                    name={gift.name}
                    className="w-full h-full"
                  />
                  {gift.isPremiumOnly && (
                    <div className="absolute top-3 left-3 flex items-center gap-1 px-2 py-1 rounded-lg bg-black/75 backdrop-blur-sm text-[11px] font-medium text-[#8B5CF6]">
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
                    <div className="flex items-center gap-1 text-sm font-mono font-bold text-yellow-400 tabular-nums shrink-0">
                      <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                      {gift.price.toLocaleString()}
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed flex-1">{gift.description}</p>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedGift(gift);
                      setRecipientUid(
                        activeUsers.find((u) => u.uid !== profile?.uid)?.uid || profile?.uid || ''
                      );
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
        )
      )}

      {/* My Personal Gift History (Received & Sent — Separate from Profile Display) */}
      {tab === 'my_gifts' && (() => {
        const visibleReceived = receivedGifts.filter((g) => g.hiddenByRecipient !== true);
        const visibleSent = sentGifts.filter((g) => g.hiddenBySender !== true);
        const currentList = giftHistSide === 'received' ? visibleReceived : visibleSent;
        const allSelected =
          currentList.length > 0 && currentList.every((g) => selectedIds.has(g.id));

        const toggleSelect = (id: string) => {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          });
        };

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-[#0d132b] border border-white/8 rounded-xl">
                <button
                  type="button"
                  onClick={() => setGiftHistSide('received')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    giftHistSide === 'received' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Received ({visibleReceived.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGiftHistSide('sent')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    giftHistSide === 'sent' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Sent ({visibleSent.length})
                </button>
              </div>

              {currentList.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectMode ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (allSelected) setSelectedIds(new Set());
                          else setSelectedIds(new Set(currentList.map((g) => g.id)));
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        {allSelected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                        {allSelected ? 'Deselect All' : 'Select All'}
                      </button>
                      <button
                        type="button"
                        disabled={selectedIds.size === 0 || actionBusy}
                        onClick={() => {
                          const ids = Array.from(selectedIds);
                          setConfirmState({
                            title: `Remove ${ids.length} gift${ids.length === 1 ? '' : 's'} from history?`,
                            description:
                              giftHistSide === 'received'
                                ? 'Hides these gifts from your personal Received Gifts history only. Your profile display, sender records, and Star balances are NOT modified.'
                                : 'Hides these gifts from your personal Sent Gifts history only. The recipient’s gift, profile display, and Star balances are NOT modified.',
                            confirmLabel: 'Remove from History',
                            onConfirm: async () => {
                              setConfirmState(null);
                              setActionBusy(true);
                              try {
                                await batchSetGiftHistoryVisibility(
                                  ids,
                                  giftHistSide === 'received' ? 'recipient' : 'sender',
                                  true
                                );
                                setSelectedIds(new Set());
                                setSelectMode(false);
                                showToast(`Removed ${ids.length} item(s) from gift history.`, 'success');
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setActionBusy(false);
                              }
                            },
                          });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-xs font-medium text-rose-200 inline-flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove ({selectedIds.size})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectMode(false);
                          setSelectedIds(new Set());
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-zinc-300"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectMode(true);
                          setSelectedIds(new Set());
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5"
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                        Select
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => {
                          const ids = currentList.map((g) => g.id);
                          setConfirmState({
                            title: `Clear all ${giftHistSide} gift history?`,
                            description:
                              giftHistSide === 'received'
                                ? 'Hides these records from your Received Gifts history only. Your profile display (showcase), sender records, and Star transactions remain intact.'
                                : 'Hides these records from your Sent Gifts history only. The recipient’s gift, profile display, and Star transactions remain intact.',
                            confirmLabel: 'Clear History',
                            onConfirm: async () => {
                              setConfirmState(null);
                              setActionBusy(true);
                              try {
                                await batchSetGiftHistoryVisibility(
                                  ids,
                                  giftHistSide === 'received' ? 'recipient' : 'sender',
                                  true
                                );
                                setSelectedIds(new Set());
                                showToast(`${giftHistSide === 'received' ? 'Received' : 'Sent'} gift history cleared.`, 'success');
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setActionBusy(false);
                              }
                            },
                          });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear History
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="bg-[#0d132b] border border-white/8 rounded-2xl overflow-hidden">
              {currentList.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <Gift className="w-8 h-8 text-zinc-600 mx-auto" />
                  <p className="text-sm text-zinc-300">
                    No {giftHistSide} gift history entries
                  </p>
                  <p className="text-xs text-zinc-500">
                    {giftHistSide === 'received'
                      ? 'Profile display visibility is managed separately from your gift history.'
                      : 'Gifts you send will appear here.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-white/8">
                  {currentList.map((g) => {
                    const selected = selectedIds.has(g.id);
                    const isHiddenProfile = g.hiddenFromProfile === true;
                    return (
                      <div
                        key={g.id}
                        className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          selected ? 'bg-[#171230]' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {selectMode && (
                            <button
                              type="button"
                              onClick={() => toggleSelect(g.id)}
                              className="w-5 h-5 rounded-md border border-white/25 bg-black/40 flex items-center justify-center shrink-0"
                              aria-label={selected ? 'Deselect gift' : 'Select gift'}
                            >
                              {selected && <Check className="w-3.5 h-3.5 text-[#8B5CF6]" />}
                            </button>
                          )}
                          <GiftVisual
                            imageKey={g.imageKey}
                            imageUrl={g.imageUrl}
                            name={g.giftName}
                            className="w-12 h-12 rounded-xl shrink-0"
                          />
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-semibold text-white truncate">{g.giftName}</p>
                            <p className="text-xs text-zinc-400 truncate">
                              {giftHistSide === 'received'
                                ? `From ${g.isAnonymous ? 'Anonymous' : `@${userMap.get(g.senderId)?.username || g.senderUsername}`}`
                                : `To @${userMap.get(g.recipientId)?.username || g.recipientUsername}`}{' '}
                              · {formatRelativeTime(g.createdAt)}
                            </p>
                            {g.message && <p className="text-xs text-zinc-500 truncate italic">"{g.message}"</p>}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-yellow-400 tabular-nums mr-1">
                            {g.price.toLocaleString()} ★
                          </span>
                          {giftHistSide === 'received' && !selectMode && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={async () => {
                                setActionBusy(true);
                                try {
                                  await setGiftProfileVisibility(g.id, !isHiddenProfile);
                                  showToast(
                                    isHiddenProfile
                                      ? `"${g.giftName}" restored to your profile showcase.`
                                      : `"${g.giftName}" removed from your profile showcase.`,
                                    'success'
                                  );
                                } catch (err) {
                                  showToast(extractErrorMessage(err), 'error');
                                } finally {
                                  setActionBusy(false);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs text-zinc-200 inline-flex items-center gap-1 disabled:opacity-40"
                            >
                              {isHiddenProfile ? (
                                <>
                                  <Eye className="w-3.5 h-3.5 text-[#8B5CF6]" /> Show on Profile
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" /> Hide from Profile
                                </>
                              )}
                            </button>
                          )}
                          {!selectMode && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                setConfirmState({
                                  title: 'Remove from gift history?',
                                  description:
                                    giftHistSide === 'received'
                                      ? 'Hides this gift from your Received Gifts history only. Profile showcase display, sender records, and Star balances are NOT changed.'
                                      : 'Hides this gift from your Sent Gifts history only. The recipient’s gift and Star balances are NOT changed.',
                                  confirmLabel: 'Remove from History',
                                  onConfirm: async () => {
                                    setConfirmState(null);
                                    setActionBusy(true);
                                    try {
                                      await setGiftHistoryVisibility(
                                        g.id,
                                        giftHistSide === 'received' ? 'recipient' : 'sender',
                                        true
                                      );
                                      showToast('Removed from gift history.', 'success');
                                    } catch (err) {
                                      showToast(extractErrorMessage(err), 'error');
                                    } finally {
                                      setActionBusy(false);
                                    }
                                  },
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1 disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* User Star Purchase Requests */}
      {tab === 'requests' && (() => {
        const resolvedReqs = requests.filter((r) => r.status !== 'pending');
        const allResolvedSelected =
          resolvedReqs.length > 0 && resolvedReqs.every((r) => selectedIds.has(r.id));

        const toggleSelect = (id: string) => {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          });
        };

        return (
          <div className="space-y-3">
            {resolvedReqs.length > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {selectMode ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (allResolvedSelected) setSelectedIds(new Set());
                        else setSelectedIds(new Set(resolvedReqs.map((r) => r.id)));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                    >
                      {allResolvedSelected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" />
                      ) : (
                        <Square className="w-3.5 h-3.5" />
                      )}
                      {allResolvedSelected ? 'Deselect All' : 'Select Resolved'}
                    </button>
                    <button
                      type="button"
                      disabled={selectedIds.size === 0 || actionBusy}
                      onClick={() => {
                        const ids = Array.from(selectedIds);
                        setConfirmState({
                          title: `Delete ${ids.length} resolved request${ids.length === 1 ? '' : 's'}?`,
                          description:
                            'Permanently deletes the selected approved/rejected request history records. Your Stars wallet balance is NOT affected.',
                          confirmLabel: 'Delete Selected',
                          onConfirm: async () => {
                            setConfirmState(null);
                            setActionBusy(true);
                            try {
                              await batchDeleteResolvedStarPurchaseRequests(ids);
                              setSelectedIds(new Set());
                              setSelectMode(false);
                              showToast(`Deleted ${ids.length} request history record(s).`, 'success');
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setActionBusy(false);
                            }
                          },
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-xs font-medium text-rose-200 inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete ({selectedIds.size})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode(false);
                        setSelectedIds(new Set());
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-zinc-300"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode(true);
                        setSelectedIds(new Set());
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      Select
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        const ids = resolvedReqs.map((r) => r.id);
                        setConfirmState({
                          title: `Clear ${ids.length} resolved request${ids.length === 1 ? '' : 's'}?`,
                          description:
                            'Deletes only approved and rejected Star purchase request records. Pending requests and your Stars wallet remain untouched.',
                          confirmLabel: 'Clear Resolved',
                          onConfirm: async () => {
                            setConfirmState(null);
                            setActionBusy(true);
                            try {
                              await batchDeleteResolvedStarPurchaseRequests(ids);
                              setSelectedIds(new Set());
                              showToast(`Cleared ${ids.length} resolved request(s).`, 'success');
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setActionBusy(false);
                            }
                          },
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear History
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="bg-[#0d132b] border border-white/8 rounded-2xl overflow-hidden">
              {requests.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <ShoppingBag className="w-8 h-8 text-zinc-600 mx-auto" />
                  <p className="text-sm text-zinc-300">No Star purchase requests yet</p>
                  <button
                    type="button"
                    onClick={() => setShowBuyStars(true)}
                    className="px-4 py-2 rounded-xl ember-gradient text-xs font-semibold text-white"
                  >
                    Request Stars
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-white/8">
                  {requests.map((req) => {
                    const isResolved = req.status !== 'pending';
                    const selected = selectedIds.has(req.id);
                    return (
                      <div
                        key={req.id}
                        className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          selected ? 'bg-[#171230]' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {selectMode && isResolved && (
                            <button
                              type="button"
                              onClick={() => toggleSelect(req.id)}
                              className="mt-1 w-5 h-5 rounded-md border border-white/25 bg-black/40 flex items-center justify-center shrink-0"
                              aria-label={selected ? 'Deselect request' : 'Select request'}
                            >
                              {selected && <Check className="w-3.5 h-3.5 text-[#8B5CF6]" />}
                            </button>
                          )}
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-white font-mono tabular-nums">
                                {req.requestedAmount.toLocaleString()} ★ requested
                              </span>
                              {statusBadge(req.status)}
                              {req.status === 'approved' && req.approvedAmount > 0 && (
                                <span className="text-xs font-mono text-emerald-400 tabular-nums">
                                  +{req.approvedAmount.toLocaleString()} ★ credited
                                </span>
                              )}
                            </div>
                            {req.note && <p className="text-xs text-zinc-300">{req.note}</p>}
                            {req.reviewNote && (
                              <p className="text-xs text-zinc-400">
                                Admin note: <span className="text-zinc-200">{req.reviewNote}</span>
                              </p>
                            )}
                            <div className="flex items-center gap-3 text-[11px] text-zinc-500 flex-wrap">
                              <span>{formatRelativeTime(req.createdAt)}</span>
                              <span className="font-mono text-zinc-500">ID: {req.id}</span>
                            </div>
                          </div>
                        </div>

                        {isResolved && !selectMode && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              setConfirmState({
                                title: 'Delete Star request record?',
                                description: `Permanently deletes this ${req.status} request from your history. Your Stars wallet balance is NOT affected.`,
                                confirmLabel: 'Delete',
                                onConfirm: async () => {
                                  setConfirmState(null);
                                  setActionBusy(true);
                                  try {
                                    await deleteResolvedStarPurchaseRequest(req.id);
                                    showToast('Request history record deleted.', 'success');
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  } finally {
                                    setActionBusy(false);
                                  }
                                },
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1 shrink-0 disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Leaderboard */}
      {tab === 'leaderboard' && (
        <div className="bg-[#0d132b] border border-white/8 rounded-2xl overflow-hidden">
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
                    <span className={`w-7 text-center font-mono font-bold tabular-nums ${idx < 3 ? 'text-[#8B5CF6]' : 'text-zinc-500'}`}>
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
                  <div className="font-mono font-bold text-yellow-400 tabular-nums text-sm shrink-0">
                    {row.totalValue.toLocaleString()} ★
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Transactions (User Soft-Hide Display Only — Financial Logs Preserved) */}
      {tab === 'history' && (() => {
        const visibleTxs = transactions.filter((tx) => tx.hiddenByOwner !== true);
        const allTxSelected =
          visibleTxs.length > 0 && visibleTxs.every((tx) => selectedIds.has(tx.id));

        const toggleSelect = (id: string) => {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          });
        };

        return (
          <div className="space-y-3">
            {visibleTxs.length > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {selectMode ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (allTxSelected) setSelectedIds(new Set());
                        else setSelectedIds(new Set(visibleTxs.map((tx) => tx.id)));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                    >
                      {allTxSelected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" />
                      ) : (
                        <Square className="w-3.5 h-3.5" />
                      )}
                      {allTxSelected ? 'Deselect All' : 'Select All'}
                    </button>
                    <button
                      type="button"
                      disabled={selectedIds.size === 0 || actionBusy}
                      onClick={() => {
                        const ids = Array.from(selectedIds);
                        setConfirmState({
                          title: `Clear ${ids.length} selected transaction${ids.length === 1 ? '' : 's'} from display?`,
                          description:
                            'Hides these entries from your personal Transactions view only. Underlying financial audit records and your Stars balance are never deleted.',
                          confirmLabel: 'Clear Selected',
                          onConfirm: async () => {
                            setConfirmState(null);
                            setActionBusy(true);
                            try {
                              await batchSetTransactionsHidden(ids, true);
                              setSelectedIds(new Set());
                              setSelectMode(false);
                              showToast(`Cleared ${ids.length} transaction(s) from your history.`, 'success');
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setActionBusy(false);
                            }
                          },
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-xs font-medium text-rose-200 inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear ({selectedIds.size})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode(false);
                        setSelectedIds(new Set());
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-zinc-300"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode(true);
                        setSelectedIds(new Set());
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      Select
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        const ids = visibleTxs.map((tx) => tx.id);
                        setConfirmState({
                          title: 'Clear transaction history display?',
                          description:
                            'Hides all displayed transactions from your view only. Your Stars balance, gifts, and underlying audit logs remain completely intact.',
                          confirmLabel: 'Clear History',
                          onConfirm: async () => {
                            setConfirmState(null);
                            setActionBusy(true);
                            try {
                              await batchSetTransactionsHidden(ids, true);
                              setSelectedIds(new Set());
                              showToast('Transaction history cleared from display.', 'success');
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setActionBusy(false);
                            }
                          },
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear History
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="bg-[#0d132b] border border-white/8 rounded-2xl overflow-hidden">
              {visibleTxs.length === 0 ? (
                <div className="p-10 text-center text-sm text-zinc-400">
                  No Star transactions to display.
                </div>
              ) : (
                <div className="divide-y divide-white/8">
                  {visibleTxs.map((tx) => {
                    const selected = selectedIds.has(tx.id);
                    return (
                      <div
                        key={tx.id}
                        className={`p-4 flex items-center justify-between gap-4 ${
                          selected ? 'bg-[#171230]' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {selectMode && (
                            <button
                              type="button"
                              onClick={() => toggleSelect(tx.id)}
                              className="w-5 h-5 rounded-md border border-white/25 bg-black/40 flex items-center justify-center shrink-0"
                              aria-label={selected ? 'Deselect transaction' : 'Select transaction'}
                            >
                              {selected && <Check className="w-3.5 h-3.5 text-[#8B5CF6]" />}
                            </button>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">{tx.giftName || tx.type}</p>
                            <p className="text-xs text-zinc-500 capitalize">
                              {tx.type.replace(/_/g, ' ')} · {formatRelativeTime(tx.createdAt)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span
                            className={`font-mono font-semibold text-sm tabular-nums ${
                              tx.direction === 'credit' ? 'text-emerald-400' : 'text-[#8B5CF6]'
                            }`}
                          >
                            {tx.direction === 'credit' ? '+' : '-'}{tx.amount.toLocaleString()} ★
                          </span>
                          {!selectMode && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                setConfirmState({
                                  title: 'Hide this transaction?',
                                  description:
                                    'Removes this entry from your personal Transactions view only. Financial audit logs and your Stars balance remain untouched.',
                                  confirmLabel: 'Hide Entry',
                                  onConfirm: async () => {
                                    setConfirmState(null);
                                    setActionBusy(true);
                                    try {
                                      await setTransactionHidden(tx.id, true);
                                      showToast('Transaction removed from your view.', 'success');
                                    } catch (err) {
                                      showToast(extractErrorMessage(err), 'error');
                                    } finally {
                                      setActionBusy(false);
                                    }
                                  },
                                })
                              }
                              className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 disabled:opacity-40"
                              title="Hide transaction from my history"
                              aria-label="Hide transaction from my history"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Send Gift Modal */}
      {selectedGift && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSendGift}
            className="w-full max-w-md bg-[#0f1632] border border-white/10 rounded-2xl p-6 space-y-4"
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

            <div className="flex items-center gap-4 p-3 rounded-xl bg-[#080d1e] border border-white/8">
              <GiftVisual
                imageKey={selectedGift.imageKey}
                imageUrl={selectedGift.imageUrl}
                name={selectedGift.name}
                className="w-16 h-16 rounded-xl shrink-0"
              />
              <div>
                <p className="text-sm font-semibold text-white">{selectedGift.name}</p>
                <p className="text-xs text-[#8B5CF6] font-mono font-semibold tabular-nums">
                  {selectedGift.price.toLocaleString()} Stars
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
                className="w-full px-3 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
              >
                {activeUsers.map((u) => (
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="rounded accent-[#8B5CF6]"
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
                {sending ? 'Sending...' : `Send for ${selectedGift.price.toLocaleString()} ★`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Buy Stars Purchase Request Modal */}
      {showBuyStars && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitBuyStars}
            className="w-full max-w-md bg-[#0f1632] border border-white/10 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <Star className="w-5 h-5 text-yellow-400 fill-yellow-400" />
                Buy Stars
              </h2>
              <button
                type="button"
                onClick={() => setShowBuyStars(false)}
                className="text-zinc-400 hover:text-white"
                aria-label="Close buy stars modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Select the number of Stars you want and click <strong className="text-yellow-300">Buy Stars</strong> to send a request to @TEAMEMBER for review.
            </p>

            <div className="space-y-1.5">
              <label htmlFor="buy-amount" className="text-xs font-medium text-zinc-300">
                Stars Amount
              </label>
              <input
                id="buy-amount"
                type="number"
                min={1}
                max={10000000}
                step={1}
                required
                value={buyAmount}
                onChange={(e) => setBuyAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-yellow-300 font-mono tabular-nums"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[100, 500, 1000, 2500, 5000].map((preset) => {
                  const selected = Number(buyAmount) === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBuyAmount(String(preset))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors ${
                        selected
                          ? 'bg-yellow-400/20 border-yellow-400/50 text-yellow-300 font-semibold'
                          : 'bg-white/5 border-transparent hover:bg-yellow-400/15 text-zinc-300 hover:text-yellow-300'
                      }`}
                    >
                      {preset.toLocaleString()} ★
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="buy-note" className="text-xs font-medium text-zinc-300">
                Note (optional)
              </label>
              <textarea
                id="buy-note"
                rows={2}
                maxLength={500}
                value={buyNote}
                onChange={(e) => setBuyNote(e.target.value)}
                placeholder="Optional message for @TEAMEMBER..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white placeholder-zinc-500 resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowBuyStars(false)}
                className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingBuy}
                className="px-5 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-sm font-bold text-slate-950 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Star className="w-4 h-4 fill-slate-950" />
                {submittingBuy ? 'Submitting...' : 'Buy Stars'}
              </button>
            </div>
          </form>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        loading={actionBusy}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState) void confirmState.onConfirm();
        }}
      />
    </div>
  );
}
