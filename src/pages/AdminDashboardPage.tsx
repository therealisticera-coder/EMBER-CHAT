import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  BadgeCheck,
  Check,
  Flame,
  Gift,
  Plus,
  Search,
  Shield,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { db, OWNER_HANDLE } from '../firebase/config';
import { Avatar, UserBadges } from '../components/Avatar';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { seedGiftCatalogIfAdmin } from '../services/gifts';
import { createNotification } from '../services/notifications';
import type {
  ChannelRecord,
  GiftCatalogItem,
  GroupRecord,
  ReportRecord,
  StarTransaction,
  StatusRequest,
  UserProfile,
} from '../types';
import { extractErrorMessage, formatRelativeTime, randomId } from '../utils/format';

type AdminTab = 'overview' | 'users' | 'premium' | 'verified' | 'reports' | 'groups' | 'channels' | 'gifts' | 'transactions';

export function AdminDashboardPage() {
  const { isAdmin, profile } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [premReqs, setPremReqs] = useState<StatusRequest[]>([]);
  const [verReqs, setVerReqs] = useState<StatusRequest[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [catalog, setCatalog] = useState<GiftCatalogItem[]>([]);
  const [txs, setTxs] = useState<StarTransaction[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [uS, pS, vS, rS, gS, cS, catS, tS] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(200))),
        getDocs(query(collection(db, 'premiumRequests'), limit(100))),
        getDocs(query(collection(db, 'verificationRequests'), limit(100))),
        getDocs(query(collection(db, 'reports'), limit(100))),
        getDocs(query(collection(db, 'groups'), limit(100))),
        getDocs(query(collection(db, 'channels'), limit(100))),
        getDocs(query(collection(db, 'giftsCatalog'), limit(50))),
        getDocs(query(collection(db, 'starTransactions'), limit(100))),
      ]);
      setUsers(uS.docs.map((d) => d.data() as UserProfile));
      setPremReqs(pS.docs.map((d) => d.data() as StatusRequest));
      setVerReqs(vS.docs.map((d) => d.data() as StatusRequest));
      setReports(rS.docs.map((d) => d.data() as ReportRecord));
      setGroups(gS.docs.map((d) => d.data() as GroupRecord));
      setChannels(cS.docs.map((d) => d.data() as ChannelRecord));
      setCatalog(catS.docs.map((d) => d.data() as GiftCatalogItem));
      setTxs(tS.docs.map((d) => d.data() as StarTransaction));
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) void loadAll();
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto p-12 text-center space-y-3">
        <Shield className="w-10 h-10 text-[#FF3030] mx-auto" />
        <h1 className="text-xl font-bold text-white">Restricted Owner Area</h1>
        <p className="text-sm text-zinc-400">
          Only the authorized {OWNER_HANDLE} owner account can access the Admin Console.
        </p>
      </div>
    );
  }

  const toggleUserField = async (target: UserProfile, field: 'isPremium' | 'isVerified' | 'isSuspended') => {
    try {
      const next = !target[field];
      await updateDoc(doc(db, 'users', target.uid), {
        [field]: next,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) => prev.map((u) => (u.uid === target.uid ? { ...u, [field]: next } : u)));
      showToast(`Updated ${target.username}: ${field} = ${String(next)}`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const grantDemoStars = async (target: UserProfile, amount: number) => {
    try {
      await updateDoc(doc(db, 'wallets', target.uid), {
        starsBalance: increment(amount),
        updatedAt: serverTimestamp(),
      });
      const txId = randomId('tx_adm');
      await setDoc(doc(db, 'starTransactions', txId), {
        id: txId,
        type: 'admin_adjust',
        userId: target.uid,
        counterpartyId: profile?.uid || 'admin',
        giftId: '',
        giftName: 'Owner DEMO STARS Grant',
        amount,
        direction: 'credit',
        createdAt: serverTimestamp(),
      });
      showToast(`Granted ${amount.toLocaleString()} DEMO STARS to @${target.username}`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const reviewRequest = async (
    kind: 'premium' | 'verified',
    req: StatusRequest,
    decision: 'approved' | 'rejected'
  ) => {
    try {
      const col = kind === 'premium' ? 'premiumRequests' : 'verificationRequests';
      await updateDoc(doc(db, col, req.uid), {
        status: decision,
        reviewedBy: profile?.uid || 'owner',
        reviewNote: decision === 'approved' ? 'Approved by @TEAMEMBER' : 'Request declined by @TEAMEMBER',
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', req.uid), {
        [kind === 'premium' ? 'isPremium' : 'isVerified']: decision === 'approved',
        updatedAt: serverTimestamp(),
      });
      await createNotification({
        recipientId: req.uid,
        actorId: profile?.uid || 'owner',
        actorName: 'TEAM EMBER',
        actorUsername: 'TEAMEMBER',
        type:
          kind === 'premium'
            ? decision === 'approved'
              ? 'premium_approved'
              : 'premium_rejected'
            : decision === 'approved'
            ? 'verified_approved'
            : 'verified_rejected',
        title: `${kind === 'premium' ? 'EMBER PREMIUM' : 'EMBER VERIFIED'} ${decision}`,
        body:
          decision === 'approved'
            ? `Your ${kind} badge has been activated!`
            : `Your ${kind} request was declined.`,
        targetPath: 'profile',
      });
      showToast(`${kind} request ${decision} for @${req.username}`, 'success');
      void loadAll();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const filteredUsers = users.filter((u) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase().replace(/^@/, '');
    return u.usernameLower.includes(q) || u.displayName.toLowerCase().includes(q);
  });

  const tabs: { id: AdminTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'users', label: `Users (${users.length})` },
    { id: 'premium', label: `Premium (${premReqs.filter((r) => r.status === 'pending').length})` },
    { id: 'verified', label: `Verified (${verReqs.filter((r) => r.status === 'pending').length})` },
    { id: 'reports', label: `Reports (${reports.filter((r) => r.status === 'open').length})` },
    { id: 'groups', label: `Groups (${groups.length})` },
    { id: 'channels', label: `Channels (${channels.length})` },
    { id: 'gifts', label: `Gifts (${catalog.length})` },
    { id: 'transactions', label: 'Transactions' },
  ];

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Shield className="w-6 h-6 text-[#FF6A00]" />
            Owner Admin Console
          </h1>
          <p className="text-sm text-zinc-400">
            Secured by verified Firestore admin authorization for {OWNER_HANDLE}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white"
        >
          Refresh Data
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#111111] border border-white/8 rounded-xl overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              tab === t.id ? 'bg-[#FF6A00] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-40 rounded-2xl bg-[#111111] border border-white/8 animate-pulse" />
      ) : (
        <>
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Registered Users', val: users.length },
                  { label: 'Pending Premium', val: premReqs.filter((r) => r.status === 'pending').length },
                  { label: 'Pending Verified', val: verReqs.filter((r) => r.status === 'pending').length },
                  { label: 'Open Reports', val: reports.filter((r) => r.status === 'open').length },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-[#111111] border border-white/8 rounded-2xl p-5">
                    <p className="text-xs text-zinc-500">{kpi.label}</p>
                    <p className="text-3xl font-bold text-white font-mono tabular-nums mt-1">{kpi.val}</p>
                  </div>
                ))}
              </div>

              {catalog.length === 0 && (
                <div className="bg-[#1a110c] border border-[#FF6A00]/35 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-white">Gift Catalog Not Published</p>
                    <p className="text-xs text-zinc-300">
                      Publish the 12 official EMBER CHAT collectible gifts to Firestore so users can send gifts with DEMO STARS.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await seedGiftCatalogIfAdmin();
                      showToast('12 collectible gifts published to Firestore!', 'success');
                      void loadAll();
                    }}
                    className="px-4 py-2.5 rounded-xl ember-gradient text-xs font-semibold text-white whitespace-nowrap inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    Publish Gift Catalog
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'users' && (
            <div className="space-y-4">
              <div className="relative max-w-sm">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search users..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#111111] border border-white/10 text-sm text-white"
                />
              </div>
              <div className="space-y-2">
                {filteredUsers.map((u) => (
                  <div
                    key={u.uid}
                    className="bg-[#111111] border border-white/8 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={u.photoURL} name={u.displayName} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-sm font-semibold text-white truncate">{u.displayName}</span>
                          <UserBadges isVerified={u.isVerified} isPremium={u.isPremium} />
                          {u.isSuspended && <span className="text-[11px] text-[#FF4D4D] ml-1">Suspended</span>}
                        </div>
                        <p className="text-xs text-zinc-500">@{u.username}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void toggleUserField(u, 'isPremium')}
                        className="px-3 py-1.5 rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Flame className="w-3.5 h-3.5" />
                        {u.isPremium ? 'Revoke Premium' : 'Grant Premium'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleUserField(u, 'isVerified')}
                        className="px-3 py-1.5 rounded-lg bg-[#3B9EFF]/15 text-[#3B9EFF] text-xs font-medium inline-flex items-center gap-1"
                      >
                        <BadgeCheck className="w-3.5 h-3.5" />
                        {u.isVerified ? 'Revoke Verified' : 'Verify'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void grantDemoStars(u, 1000)}
                        className="px-3 py-1.5 rounded-lg bg-white/8 text-zinc-200 text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Star className="w-3.5 h-3.5 text-[#FF6A00]" />
                        +1,000 Stars
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleUserField(u, 'isSuspended')}
                        className="px-3 py-1.5 rounded-lg bg-[#FF3030]/15 text-[#FF5555] text-xs font-medium"
                      >
                        {u.isSuspended ? 'Restore' : 'Suspend'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(tab === 'premium' || tab === 'verified') && (
            <div className="space-y-3">
              {(tab === 'premium' ? premReqs : verReqs).length === 0 ? (
                <p className="text-sm text-zinc-400 bg-[#111111] border border-white/8 rounded-2xl p-8 text-center">
                  No {tab} requests yet.
                </p>
              ) : (
                (tab === 'premium' ? premReqs : verReqs).map((r) => (
                  <div
                    key={r.uid}
                    className="bg-[#111111] border border-white/8 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {r.displayName} <span className="text-zinc-500 font-normal">@{r.username}</span>
                      </p>
                      <p className="text-xs text-zinc-400 mt-0.5">{r.note || 'No note provided.'}</p>
                      <p className="text-[11px] text-zinc-500 capitalize mt-1">Status: {r.status}</p>
                    </div>
                    {r.status === 'pending' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void reviewRequest(tab, r, 'approved')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void reviewRequest(tab, r, 'rejected')}
                          className="px-3 py-1.5 rounded-lg bg-[#FF3030] text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'reports' && (
            <div className="space-y-3">
              {reports.length === 0 ? (
                <p className="text-sm text-zinc-400 bg-[#111111] border border-white/8 rounded-2xl p-8 text-center">
                  No abuse reports submitted.
                </p>
              ) : (
                reports.map((rep) => (
                  <div key={rep.id} className="bg-[#111111] border border-white/8 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-white">
                        @{rep.reporterUsername} reported @{rep.targetUsername}
                      </p>
                      <p className="text-xs text-[#FF6A00]">{rep.reason}</p>
                      <p className="text-xs text-zinc-400 mt-1">{rep.details}</p>
                      <p className="text-[11px] text-zinc-500 capitalize mt-1">Status: {rep.status}</p>
                    </div>
                    {rep.status === 'open' && (
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await updateDoc(doc(db, 'reports', rep.id), { status: 'resolved', updatedAt: serverTimestamp() });
                            void loadAll();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateDoc(doc(db, 'reports', rep.id), { status: 'dismissed', updatedAt: serverTimestamp() });
                            void loadAll();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-xs font-medium"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'groups' && (
            <div className="space-y-2">
              {groups.map((g) => (
                <div key={g.id} className="bg-[#111111] border border-white/8 rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-white">{g.name}</p>
                    <p className="text-xs text-zinc-500">{g.memberCount} members</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteDoc(doc(db, 'groups', g.id));
                      showToast('Group removed.', 'success');
                      void loadAll();
                    }}
                    className="p-2 text-[#FF4D4D] hover:bg-[#FF3030]/10 rounded-lg"
                    title="Delete group"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'channels' && (
            <div className="space-y-2">
              {channels.map((c) => (
                <div key={c.id} className="bg-[#111111] border border-white/8 rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-white">{c.name}</p>
                    <p className="text-xs text-zinc-500">@{c.username} · {c.subscriberCount} subscribers</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteDoc(doc(db, 'channels', c.id));
                      showToast('Channel removed.', 'success');
                      void loadAll();
                    }}
                    className="p-2 text-[#FF4D4D] hover:bg-[#FF3030]/10 rounded-lg"
                    title="Delete channel"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'gifts' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={async () => {
                  await seedGiftCatalogIfAdmin();
                  showToast('Gift catalog synced to Firestore.', 'success');
                  void loadAll();
                }}
                className="px-4 py-2 rounded-xl ember-gradient text-xs font-semibold text-white inline-flex items-center gap-2"
              >
                <Gift className="w-4 h-4" />
                Sync / Publish Official 12-Gift Catalog
              </button>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {catalog.map((g) => (
                  <div key={g.id} className="bg-[#111111] border border-white/8 rounded-xl p-4 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">{g.name}</p>
                      <p className="text-xs text-zinc-500 capitalize">{g.category} · {g.rarity}</p>
                    </div>
                    <span className="font-mono text-xs text-[#FF6A00] font-semibold tabular-nums">{g.price} ★</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'transactions' && (
            <div className="bg-[#111111] border border-white/8 rounded-2xl overflow-hidden divide-y divide-white/8">
              {txs.map((t) => (
                <div key={t.id} className="p-4 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium text-white">{t.giftName || t.type}</p>
                    <p className="text-xs text-zinc-500">{t.userId.slice(0, 12)} · {formatRelativeTime(t.createdAt)}</p>
                  </div>
                  <span className={`font-mono font-semibold tabular-nums ${t.direction === 'credit' ? 'text-emerald-400' : 'text-[#FF6A00]'}`}>
                    {t.direction === 'credit' ? '+' : '-'}{t.amount.toLocaleString()} ★
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
