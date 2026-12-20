import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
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
  Clock,
  ExternalLink,
  Gift,
  History,
  Lock,
  Send,
  ShoppingBag,
  Star,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { Avatar } from '../components/Avatar';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useUserProfilesByIds } from '../hooks/usePresence';
import {
  sendGiftTransaction,
  submitStarPurchaseRequest,
  uploadStarProof,
} from '../services/gifts';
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
import { extractErrorMessage, formatRelativeTime, safeUrl } from '../utils/format';
import { CATEGORY_LABELS } from '../utils/giftCatalog';

type StarsTab = 'store' | 'requests' | 'leaderboard' | 'history';

export function StarsGiftsPage() {
  const { profile, wallet, authReady } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<StarsTab>('store');
  const [category, setCategory] = useState<'all' | GiftCategory>('all');
  const [catalog, setCatalog] = useState<GiftCatalogItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [knownRecipientUids, setKnownRecipientUids] = useState<string[]>([]);
  const [transactions, setTransactions] = useState<StarTransaction[]>([]);
  const [requests, setRequests] = useState<StarPurchaseRequest[]>([]);
  const [allGifts, setAllGifts] = useState<UserGift[]>([]);

  const [selectedGift, setSelectedGift] = useState<GiftCatalogItem | null>(null);
  const [recipientUid, setRecipientUid] = useState('');
  const [giftMessage, setGiftMessage] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [sending, setSending] = useState(false);

  // Buy Stars Request Modal
  const [showBuyStars, setShowBuyStars] = useState(false);
  const [buyAmount, setBuyAmount] = useState('500');
  const [buyNote, setBuyNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofUrlInput, setProofUrlInput] = useState('');
  const [submittingBuy, setSubmittingBuy] = useState(false);
  const proofInputRef = useRef<HTMLInputElement | null>(null);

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
        limit(80)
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
    return () => { uCat(); uTx(); uReq(); };
  }, [authReady, profile?.uid]);

  const userMap = useUserProfilesByIds(knownRecipientUids, authReady && Boolean(profile?.uid));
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

  const handleProofChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofFile(file);
  };

  const handleSubmitBuyStars = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const amount = Math.floor(Number(buyAmount));
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Enter a valid Star amount.', 'error');
      return;
    }
    if (!proofFile && !proofUrlInput.trim() && !buyNote.trim()) {
      showToast('Please attach payment proof or add a payment note.', 'error');
      return;
    }

    setSubmittingBuy(true);
    try {
      let proofUrl = proofUrlInput.trim() ? safeUrl(proofUrlInput.trim()) : '';
      let proofFileName = '';
      if (proofUrlInput.trim() && !proofUrl) {
        throw new Error('Payment proof URL must start with https:// or http://');
      }
      if (proofFile) {
        proofUrl = await uploadStarProof(profile.uid, proofFile);
        proofFileName = proofFile.name;
      }

      await submitStarPurchaseRequest({
        user: profile,
        requestedAmount: amount,
        note: buyNote,
        proofUrl,
        proofFileName,
      });

      showToast('Star purchase request submitted for review!', 'success');
      setShowBuyStars(false);
      setBuyAmount('500');
      setBuyNote('');
      setProofFile(null);
      setProofUrlInput('');
      setTab('requests');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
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
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-6 bg-[#111111] border border-white/10 rounded-2xl p-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Stars &amp; Gifts</h1>
          <p className="text-sm text-zinc-400">
            Send collectible gifts powered by live <span className="text-[#FF6A00] font-semibold">EMBER STARS</span> pricing managed by @TEAMEMBER.
          </p>
          <p className="text-xs text-zinc-500">
            New accounts begin with 0 Stars. Submit a Buy Stars request to top up your wallet.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <div className="flex items-center gap-4 bg-[#0a0a0a] border border-[#FF6A00]/30 rounded-2xl px-5 py-3.5">
            <div className="w-11 h-11 rounded-xl ember-gradient ember-glow-sm flex items-center justify-center">
              <Star className="w-5 h-5 text-white fill-white" />
            </div>
            <div>
              <p className="text-xs text-zinc-400">Stars Balance</p>
              <p className="text-2xl font-bold text-white font-mono tabular-nums">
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
        <div className="flex items-center gap-1 p-1 bg-[#111111] border border-white/8 rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('store')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'store' ? 'bg-[#FF6A00] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            Marketplace
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'requests' ? 'bg-[#FF6A00] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            My Requests{pendingReqCount > 0 ? ` (${pendingReqCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'leaderboard' ? 'bg-[#FF6A00] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            Leaderboard
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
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

      {/* Live Firestore Gift Grid */}
      {tab === 'store' && (
        !catalogLoaded ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 rounded-2xl bg-[#111111] border border-white/8 animate-pulse" />
            ))}
          </div>
        ) : filteredGifts.length === 0 ? (
          <div className="bg-[#111111] border border-white/8 rounded-2xl p-12 text-center space-y-2">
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
                className="group bg-[#111111] border border-white/8 hover:border-[#FF6A00]/45 rounded-2xl overflow-hidden flex flex-col transition-colors"
              >
                <div className="relative aspect-square bg-[#0E0E0E] overflow-hidden">
                  <GiftVisual
                    imageKey={gift.imageKey}
                    imageUrl={gift.imageUrl}
                    name={gift.name}
                    className="w-full h-full"
                  />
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

      {/* User Star Purchase Requests */}
      {tab === 'requests' && (
        <div className="bg-[#111111] border border-white/8 rounded-2xl overflow-hidden">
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
              {requests.map((req) => (
                <div key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
                    <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                      <span>{formatRelativeTime(req.createdAt)}</span>
                      {safeUrl(req.proofUrl) && (
                        <a
                          href={safeUrl(req.proofUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#FF6A00] hover:underline inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          {req.proofFileName || 'View proof'}
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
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
              No Star transactions yet.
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
              <GiftVisual
                imageKey={selectedGift.imageKey}
                imageUrl={selectedGift.imageUrl}
                name={selectedGift.name}
                className="w-16 h-16 rounded-xl shrink-0"
              />
              <div>
                <p className="text-sm font-semibold text-white">{selectedGift.name}</p>
                <p className="text-xs text-[#FF6A00] font-mono font-semibold tabular-nums">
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
                className="w-full px-3 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white"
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
            className="w-full max-w-md bg-[#121212] border border-white/10 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <Star className="w-5 h-5 text-[#FF6A00] fill-[#FF6A00]" />
                Buy Stars Request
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
              Submit the amount of Stars you want along with payment proof (screenshot or PDF) or a payment note. @TEAMEMBER will review and credit your wallet.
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white font-mono tabular-nums"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[100, 500, 1000, 2500, 5000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setBuyAmount(String(preset))}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-[#FF6A00]/20 text-[11px] font-mono text-zinc-300 hover:text-[#FF6A00]"
                  >
                    {preset.toLocaleString()} ★
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium text-zinc-300">Payment Proof (image or PDF, max 10 MB)</span>
              <input
                ref={proofInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                onChange={handleProofChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => proofInputRef.current?.click()}
                className="w-full px-3.5 py-3 rounded-xl border border-dashed border-white/20 hover:border-[#FF6A00]/60 bg-[#0a0a0a] text-xs text-zinc-300 flex items-center justify-center gap-2 transition-colors"
              >
                <Upload className="w-4 h-4 text-[#FF6A00]" />
                {proofFile ? proofFile.name : 'Upload screenshot or PDF receipt'}
              </button>
              {proofFile && (
                <button
                  type="button"
                  onClick={() => setProofFile(null)}
                  className="text-[11px] text-zinc-500 hover:text-[#FF4D4D]"
                >
                  Remove selected file
                </button>
              )}
              <input
                type="url"
                value={proofUrlInput}
                onChange={(e) => setProofUrlInput(e.target.value)}
                placeholder="Or paste proof link (https://...)"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0a0a0a] border border-white/10 text-xs text-white placeholder-zinc-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="buy-note" className="text-xs font-medium text-zinc-300">
                Payment Note / Message
              </label>
              <textarea
                id="buy-note"
                rows={3}
                maxLength={500}
                value={buyNote}
                onChange={(e) => setBuyNote(e.target.value)}
                placeholder="Reference ID, payment method, or note for @TEAMEMBER..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white placeholder-zinc-500 resize-none"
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
                className="px-5 py-2 rounded-xl ember-gradient text-sm font-semibold text-white disabled:opacity-50"
              >
                {submittingBuy ? 'Submitting...' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
