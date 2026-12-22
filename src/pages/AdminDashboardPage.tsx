import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BadgeCheck,
  Bell,
  Check,
  CheckCheck,
  CheckSquare,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  Gift,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Square,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db, OWNER_HANDLE } from '../firebase/config';
import { Avatar, UserBadges } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useNow } from '../hooks/usePresence';
import {
  adjustUserStars,
  approveStarPurchaseRequest,
  createGiftCatalogItem,
  deleteGiftCatalogItem,
  rejectStarPurchaseRequest,
  seedGiftCatalogIfAdmin,
  updateGiftCatalogItem,
  uploadGiftImage,
} from '../services/gifts';
import {
  batchDeleteDocs,
  batchSetGiftAdminHistoryVisibility,
  permanentlyDeleteGift,
  reconcileAllUsersVisibleGiftCounts,
  setGiftAdminHistoryVisibility,
} from '../services/history';
import {
  clearAllNotifications,
  createNotification,
  deleteNotification,
  deleteNotificationsBatch,
  markAllNotificationsRead,
} from '../services/notifications';
import type {
  ChannelRecord,
  GiftCatalogItem,
  GiftCategory,
  GiftRarity,
  GroupRecord,
  NotificationRecord,
  PresenceRecord,
  ReportRecord,
  StarPurchaseRequest,
  StarTransaction,
  StatusRequest,
  UserGift,
  UserProfile,
  Wallet,
} from '../types';
import {
  extractErrorMessage,
  formatBytes,
  formatRelativeTime,
  randomId,
  safeUrl,
  tsToMs,
} from '../utils/format';
import { CATEGORY_LABELS } from '../utils/giftCatalog';
import { formatLastSeenStatus, isPresenceActive } from '../utils/presence';
import { validateImageFile } from '../utils/storageUpload';

type AdminTab =
  | 'overview'
  | 'star_requests'
  | 'stars_manage'
  | 'gifts'
  | 'access'
  | 'users'
  | 'premium'
  | 'verified'
  | 'reports'
  | 'groups'
  | 'channels'
  | 'gift_history'
  | 'transactions'
  | 'activity';

const IMAGE_KEY_OPTIONS = [
  'gift_box',
  'heart_ribbon',
  'teddy_bear',
  'red_rose',
  'birthday_cake',
  'flower_bouquet',
  'rocket',
  'trophy',
  'diamond_ring',
  'blue_diamond',
  'celebration_bottle',
  'chill_flame_crown',
];

const PAGE_SIZE = 20;

export function AdminDashboardPage() {
  const { isAdmin, profile } = useAuth();
  const { showToast } = useToast();
  const nowMs = useNow(30_000);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [presenceMap, setPresenceMap] = useState<Record<string, PresenceRecord>>({});
  const [premReqs, setPremReqs] = useState<StatusRequest[]>([]);
  const [verReqs, setVerReqs] = useState<StatusRequest[]>([]);
  const [starReqs, setStarReqs] = useState<StarPurchaseRequest[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [catalog, setCatalog] = useState<GiftCatalogItem[]>([]);
  const [giftHistory, setGiftHistory] = useState<UserGift[]>([]);
  const [txs, setTxs] = useState<StarTransaction[]>([]);
  const [walletsMap, setWalletsMap] = useState<Record<string, Wallet>>({});
  const [adminNotifs, setAdminNotifs] = useState<NotificationRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  // Stars Management UI state
  const [starsSearch, setStarsSearch] = useState('');
  const [selectedStarsUid, setSelectedStarsUid] = useState<string>('');
  const [starsAction, setStarsAction] = useState<'increase' | 'decrease'>('increase');
  const [starsAmountInput, setStarsAmountInput] = useState('');
  const [starsReasonInput, setStarsReasonInput] = useState('');
  const [adjustingStars, setAdjustingStars] = useState(false);

  // Star Requests UI state
  const [starReqFilter, setStarReqFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [creditInputs, setCreditInputs] = useState<Record<string, string>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [previewProof, setPreviewProof] = useState<{ url: string; title: string } | null>(null);
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  // Gift Management UI state
  const [giftCategoryFilter, setGiftCategoryFilter] = useState<'all' | GiftCategory>('all');
  const [giftModalOpen, setGiftModalOpen] = useState(false);
  const [editingGift, setEditingGift] = useState<GiftCatalogItem | null>(null);
  const [giftName, setGiftName] = useState('');
  const [giftDesc, setGiftDesc] = useState('');
  const [giftPrice, setGiftPrice] = useState('100');
  const [giftCategory, setGiftCategory] = useState<GiftCategory>('classic');
  const [giftRarity, setGiftRarity] = useState<GiftRarity>('common');
  const [giftImageKey, setGiftImageKey] = useState('gift_box');
  const [giftImageUrl, setGiftImageUrl] = useState('');
  const [giftImageFile, setGiftImageFile] = useState<File | null>(null);
  const [giftImagePreviewUrl, setGiftImagePreviewUrl] = useState('');
  const [giftUploadProgress, setGiftUploadProgress] = useState<number | null>(null);
  const [giftFormError, setGiftFormError] = useState('');
  const [giftPremiumOnly, setGiftPremiumOnly] = useState(false);
  const [giftActive, setGiftActive] = useState(true);
  const [savingGift, setSavingGift] = useState(false);
  const giftFileRef = useRef<HTMLInputElement | null>(null);

  // User Access Management UI state
  const [accessFilter, setAccessFilter] = useState<'all' | 'active' | 'removed'>('all');
  const [suspendReasonTarget, setSuspendReasonTarget] = useState<UserProfile | null>(null);
  const [suspendReason, setSuspendReason] = useState('');

  // History & Transactions filters/pagination
  const [ghSort, setGhSort] = useState<'newest' | 'oldest' | 'price_desc' | 'price_asc'>('newest');
  const [ghShowCleared, setGhShowCleared] = useState(false);
  const [ghPage, setGhPage] = useState(1);
  const [syncingCounts, setSyncingCounts] = useState(false);
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | StarTransaction['type']>('all');
  const [txDirFilter, setTxDirFilter] = useState<'all' | 'credit' | 'debit'>('all');
  const [txSort, setTxSort] = useState<'newest' | 'oldest' | 'amount_desc'>('newest');
  const [txPage, setTxPage] = useState(1);

  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [uS, pS, vS, sS, rS, gS, cS, catS, ugS, tS] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(300))),
        getDocs(query(collection(db, 'premiumRequests'), limit(150))),
        getDocs(query(collection(db, 'verificationRequests'), limit(150))),
        getDocs(query(collection(db, 'starPurchaseRequests'), limit(200))),
        getDocs(query(collection(db, 'reports'), limit(150))),
        getDocs(query(collection(db, 'groups'), limit(150))),
        getDocs(query(collection(db, 'channels'), limit(150))),
        getDocs(query(collection(db, 'giftsCatalog'), limit(100))),
        getDocs(query(collection(db, 'userGifts'), limit(300))),
        getDocs(query(collection(db, 'starTransactions'), limit(300))),
      ]);
      setUsers(uS.docs.map((d) => d.data() as UserProfile));
      setPremReqs(pS.docs.map((d) => d.data() as StatusRequest));
      setVerReqs(vS.docs.map((d) => d.data() as StatusRequest));
      const sList = sS.docs
        .map((d) => d.data() as StarPurchaseRequest)
        .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
      setStarReqs(sList);
      setCreditInputs((prev) => {
        const next = { ...prev };
        sList.forEach((req) => {
          if (next[req.id] === undefined) next[req.id] = String(req.requestedAmount);
        });
        return next;
      });
      setReports(rS.docs.map((d) => d.data() as ReportRecord));
      setGroups(gS.docs.map((d) => d.data() as GroupRecord));
      setChannels(cS.docs.map((d) => d.data() as ChannelRecord));
      setCatalog(
        catS.docs
          .map((d) => d.data() as GiftCatalogItem)
          .sort((a, b) => a.price - b.price)
      );
      setGiftHistory(
        ugS.docs
          .map((d) => {
            const data = d.data() as UserGift;
            return { ...data, id: data.id || d.id };
          })
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
      );
      setTxs(
        tS.docs
          .map((d) => d.data() as StarTransaction)
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
      );
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!giftImageFile) {
      setGiftImagePreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(giftImageFile);
    setGiftImagePreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [giftImageFile]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadAll();
    const unsubWallets = onSnapshot(
      query(collection(db, 'wallets'), limit(300)),
      (snap) => {
        const next: Record<string, Wallet> = {};
        snap.docs.forEach((d) => {
          next[d.id] = d.data() as Wallet;
        });
        setWalletsMap(next);
      },
      (err) => {
        console.warn('Admin wallets stream warning:', err);
      }
    );
    const unsubPresence = onSnapshot(
      query(collection(db, 'presence'), limit(300)),
      (snap) => {
        const next: Record<string, PresenceRecord> = {};
        snap.docs.forEach((d) => {
          next[d.id] = d.data() as PresenceRecord;
        });
        setPresenceMap(next);
      },
      () => {}
    );
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(300)),
      (snap) => {
        setUsers(snap.docs.map((d) => d.data() as UserProfile));
      },
      (err) => {
        console.warn('Admin users stream warning:', err);
      }
    );
    return () => {
      unsubWallets();
      unsubPresence();
      unsubUsers();
    };
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || !profile?.uid) {
      setAdminNotifs([]);
      return;
    }
    const unsubNotifs = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('recipientId', '==', profile.uid),
        limit(100)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as NotificationRecord)
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        setAdminNotifs(list);
      },
      (err) => {
        console.warn('Admin notifications stream warning:', err);
      }
    );
    return () => unsubNotifs();
  }, [isAdmin, profile?.uid]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [tab, starReqFilter]);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = (ids: string[]) => {
    setSelectedIds((prev) => {
      const allPicked = ids.length > 0 && ids.every((id) => prev.has(id));
      if (allPicked) return new Set();
      return new Set(ids);
    });
  };

  useEffect(() => {
    setGhPage(1);
    setTxPage(1);
  }, [search, txTypeFilter, txDirFilter, txSort, ghSort]);

  const userMap = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);

  const starsFilteredUsers = useMemo(() => {
    const q = starsSearch.trim().toLowerCase().replace(/^@/, '');
    if (!q) return users;
    return users.filter(
      (u) =>
        u.usernameLower.includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
    );
  }, [users, starsSearch]);

  const selectedStarsUser = useMemo(
    () => (selectedStarsUid ? userMap.get(selectedStarsUid) || null : null),
    [selectedStarsUid, userMap]
  );

  const adminAdjustHistory = useMemo(
    () => txs.filter((t) => t.type === 'admin_adjust'),
    [txs]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, '');
    if (!q) return users;
    return users.filter(
      (u) =>
        u.usernameLower.includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
    );
  }, [users, search]);

  const accessUsers = useMemo(() => {
    return filteredUsers.filter((u) => {
      if (accessFilter === 'active') return !u.isSuspended;
      if (accessFilter === 'removed') return Boolean(u.isSuspended);
      return true;
    });
  }, [filteredUsers, accessFilter]);

  const filteredStarReqs = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, '');
    return starReqs.filter((r) => {
      if (starReqFilter !== 'all' && r.status !== starReqFilter) return false;
      if (!q) return true;
      return (
        r.username.toLowerCase().includes(q) ||
        r.displayName.toLowerCase().includes(q) ||
        r.userId.toLowerCase().includes(q)
      );
    });
  }, [starReqs, starReqFilter, search]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((g) => {
      if (giftCategoryFilter !== 'all' && g.category !== giftCategoryFilter) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q)
      );
    });
  }, [catalog, giftCategoryFilter, search]);

  const adminVisibleGiftHistory = useMemo(
    () => giftHistory.filter((g) => g.hiddenByAdmin !== true),
    [giftHistory]
  );

  const adminClearedGiftHistory = useMemo(
    () => giftHistory.filter((g) => g.hiddenByAdmin === true),
    [giftHistory]
  );

  useEffect(() => {
    if (ghShowCleared && adminClearedGiftHistory.length === 0) {
      setGhShowCleared(false);
    }
  }, [ghShowCleared, adminClearedGiftHistory.length]);

  const filteredGiftHistory = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, '');
    const source = ghShowCleared ? adminClearedGiftHistory : adminVisibleGiftHistory;
    const list = source.filter((g) => {
      if (!q) return true;
      const liveSender = (!g.isAnonymous && userMap.get(g.senderId)?.usernameLower) || '';
      const liveRecipient = userMap.get(g.recipientId)?.usernameLower || '';
      return (
        g.giftName.toLowerCase().includes(q) ||
        g.senderUsername.toLowerCase().includes(q) ||
        g.recipientUsername.toLowerCase().includes(q) ||
        liveSender.includes(q) ||
        liveRecipient.includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (ghSort === 'oldest') return tsToMs(a.createdAt) - tsToMs(b.createdAt);
      if (ghSort === 'price_desc') return b.price - a.price;
      if (ghSort === 'price_asc') return a.price - b.price;
      return tsToMs(b.createdAt) - tsToMs(a.createdAt);
    });
  }, [adminVisibleGiftHistory, adminClearedGiftHistory, ghShowCleared, search, ghSort, userMap]);

  const filteredTxs = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, '');
    const list = txs.filter((t) => {
      if (txTypeFilter !== 'all' && t.type !== txTypeFilter) return false;
      if (txDirFilter !== 'all' && t.direction !== txDirFilter) return false;
      if (!q) return true;
      const usr = userMap.get(t.userId);
      return (
        t.userId.toLowerCase().includes(q) ||
        (t.giftName || '').toLowerCase().includes(q) ||
        t.type.toLowerCase().includes(q) ||
        (usr?.usernameLower || '').includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (txSort === 'oldest') return tsToMs(a.createdAt) - tsToMs(b.createdAt);
      if (txSort === 'amount_desc') return b.amount - a.amount;
      return tsToMs(b.createdAt) - tsToMs(a.createdAt);
    });
  }, [txs, txTypeFilter, txDirFilter, txSort, search, userMap]);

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

  const toggleUserField = async (target: UserProfile, field: 'isPremium' | 'isVerified') => {
    try {
      const next = !target[field];
      await updateDoc(doc(db, 'users', target.uid), {
        [field]: next,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) => prev.map((u) => (u.uid === target.uid ? { ...u, [field]: next } : u)));
      showToast(`Updated @${target.username}: ${field} = ${String(next)}`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const setAccountSuspended = async (target: UserProfile, suspend: boolean, reason = '') => {
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        isSuspended: suspend,
        suspendedAt: suspend ? serverTimestamp() : null,
        suspensionReason: suspend ? reason.trim().slice(0, 300) : '',
        online: suspend ? false : target.online,
        updatedAt: serverTimestamp(),
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? {
                ...u,
                isSuspended: suspend,
                suspensionReason: suspend ? reason.trim() : '',
                online: suspend ? false : u.online,
              }
            : u
        )
      );

      await createNotification({
        recipientId: target.uid,
        actorId: profile?.uid || 'owner',
        actorName: 'TEAM EMBER',
        actorUsername: 'TEAMEMBER',
        type: suspend ? 'account_suspended' : 'account_restored',
        title: suspend ? 'Account Removed from Website' : 'Account Restored',
        body: suspend
          ? reason.trim()
            ? `Your account was removed by @TEAMEMBER: ${reason.trim()}`
            : 'Your account was temporarily removed from EMBER CHAT by @TEAMEMBER.'
          : 'Your account has been restored by @TEAMEMBER. Welcome back!',
        targetPath: 'home',
      });

      showToast(
        suspend
          ? `@${target.username} has been removed from the website.`
          : `@${target.username} has been restored to the website.`,
        'success'
      );
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const executeStarAdjustment = async (
    target: UserProfile,
    action: 'increase' | 'decrease',
    amount: number,
    reason?: string
  ) => {
    if (!profile) return;
    setAdjustingStars(true);
    try {
      const res = await adjustUserStars({
        adminUid: profile.uid,
        target,
        action,
        amount,
        reason,
      });
      showToast(
        `${action === 'increase' ? 'Added' : 'Deducted'} ${amount.toLocaleString()} Stars ${
          action === 'increase' ? 'to' : 'from'
        } @${target.username}. New balance: ${res.newBalance.toLocaleString()} ★`,
        'success'
      );
      if (selectedStarsUid === target.uid) {
        setStarsAmountInput('');
        setStarsReasonInput('');
      }
      void loadAll();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setAdjustingStars(false);
    }
  };

  const requestQuickStarsGrant = (target: UserProfile, amount: number) => {
    const current = walletsMap[target.uid]?.starsBalance ?? 0;
    setConfirmState({
      title: `Add ${amount.toLocaleString()} Stars to @${target.username}?`,
      description: `Current balance: ${current.toLocaleString()} ★ → New balance: ${(current + amount).toLocaleString()} ★. This atomic adjustment is recorded in admin transaction history.`,
      confirmLabel: `Add ${amount.toLocaleString()} ★`,
      onConfirm: async () => {
        setConfirmState(null);
        await executeStarAdjustment(target, 'increase', amount, 'Admin Quick Stars Grant');
      },
    });
  };

  const reviewStatusRequest = async (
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

  // --- Gift Modal Helpers ---
  const openAddGiftModal = () => {
    setEditingGift(null);
    setGiftName('');
    setGiftDesc('');
    setGiftPrice('100');
    setGiftCategory('classic');
    setGiftRarity('common');
    setGiftImageKey('gift_box');
    setGiftImageUrl('');
    setGiftImageFile(null);
    setGiftUploadProgress(null);
    setGiftFormError('');
    setGiftPremiumOnly(false);
    setGiftActive(true);
    if (giftFileRef.current) giftFileRef.current.value = '';
    setGiftModalOpen(true);
  };

  const openEditGiftModal = (g: GiftCatalogItem) => {
    setEditingGift(g);
    setGiftName(g.name);
    setGiftDesc(g.description);
    setGiftPrice(String(g.price));
    setGiftCategory(g.category);
    setGiftRarity(g.rarity);
    setGiftImageKey(g.imageKey || 'gift_box');
    setGiftImageUrl(g.imageUrl || '');
    setGiftImageFile(null);
    setGiftUploadProgress(null);
    setGiftFormError('');
    setGiftPremiumOnly(Boolean(g.isPremiumOnly));
    setGiftActive(g.active !== false);
    if (giftFileRef.current) giftFileRef.current.value = '';
    setGiftModalOpen(true);
  };

  const handleGiftFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    setGiftFormError('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      validateImageFile(file, {
        allowGif: true,
        maxBytes: 5 * 1024 * 1024,
        label: 'Gift image',
      });
      setGiftImageFile(file);
    } catch (err) {
      setGiftImageFile(null);
      setGiftFormError(extractErrorMessage(err));
      if (giftFileRef.current) giftFileRef.current.value = '';
    }
  };

  const handleSaveGift = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setGiftFormError('');
    setGiftUploadProgress(null);

    const priceNum = Math.floor(Number(giftPrice));
    if (!giftName.trim()) {
      setGiftFormError('Gift name is required.');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0 || priceNum > 1000000) {
      setGiftFormError('Enter a valid Star price between 1 and 1,000,000.');
      return;
    }

    setSavingGift(true);
    try {
      let finalImageUrl = giftImageUrl.trim();
      if (!giftImageFile && finalImageUrl && !safeUrl(finalImageUrl)) {
        throw new Error('Image URL must start with https:// or http://');
      }

      if (editingGift) {
        if (giftImageFile) {
          setGiftUploadProgress(0);
          finalImageUrl = await uploadGiftImage(editingGift.id, giftImageFile, (pct) => {
            setGiftUploadProgress(pct);
          });
        }
        await updateGiftCatalogItem(editingGift.id, profile.uid, {
          name: giftName,
          description: giftDesc,
          price: priceNum,
          category: giftCategory,
          rarity: giftRarity,
          imageKey: giftImageKey,
          imageUrl: finalImageUrl,
          isPremiumOnly: giftPremiumOnly,
          active: giftActive,
        });
        showToast(`Updated "${giftName.trim()}" (${priceNum.toLocaleString()} ★).`, 'success');
      } else {
        const giftId = randomId('gft');
        if (giftImageFile) {
          setGiftUploadProgress(0);
          finalImageUrl = await uploadGiftImage(giftId, giftImageFile, (pct) => {
            setGiftUploadProgress(pct);
          });
        }
        await createGiftCatalogItem({
          id: giftId,
          adminUid: profile.uid,
          name: giftName,
          description: giftDesc,
          price: priceNum,
          category: giftCategory,
          rarity: giftRarity,
          imageKey: giftImageKey,
          imageUrl: finalImageUrl,
          isPremiumOnly: giftPremiumOnly,
          active: giftActive,
        });
        showToast(`Added "${giftName.trim()}" to marketplace!`, 'success');
      }
      setGiftImageFile(null);
      setGiftUploadProgress(null);
      setGiftModalOpen(false);
      void loadAll();
    } catch (err) {
      const msg = extractErrorMessage(err);
      setGiftUploadProgress(null);
      setGiftFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingGift(false);
    }
  };

  const pendingStarCount = starReqs.filter((r) => r.status === 'pending').length;
  const removedUsersCount = users.filter((u) => u.isSuspended).length;

  const tabs: { id: AdminTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'star_requests', label: `Star Requests (${pendingStarCount})` },
    { id: 'stars_manage', label: 'Stars Management' },
    { id: 'gifts', label: `Gift Management (${catalog.length})` },
    { id: 'access', label: `User Access (${removedUsersCount})` },
    { id: 'users', label: `Users (${users.length})` },
    { id: 'premium', label: `Premium (${premReqs.filter((r) => r.status === 'pending').length})` },
    { id: 'verified', label: `Verified (${verReqs.filter((r) => r.status === 'pending').length})` },
    { id: 'reports', label: `Reports (${reports.filter((r) => r.status === 'open').length})` },
    { id: 'groups', label: `Groups (${groups.length})` },
    { id: 'channels', label: `Channels (${channels.length})` },
    { id: 'gift_history', label: `Gift History (${adminVisibleGiftHistory.length})` },
    { id: 'transactions', label: `Transactions (${txs.length})` },
    { id: 'activity', label: `Activity (${adminNotifs.length})` },
  ];

  const ghTotalPages = Math.max(1, Math.ceil(filteredGiftHistory.length / PAGE_SIZE));
  const ghSlice = filteredGiftHistory.slice((ghPage - 1) * PAGE_SIZE, ghPage * PAGE_SIZE);
  const txTotalPages = Math.max(1, Math.ceil(filteredTxs.length / PAGE_SIZE));
  const txSlice = filteredTxs.slice((txPage - 1) * PAGE_SIZE, txPage * PAGE_SIZE);

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Shield className="w-6 h-6 text-[#8B5CF6]" />
            Owner Admin Console
          </h1>
          <p className="text-sm text-zinc-400">
            Secured by verified Firestore admin authorization for {OWNER_HANDLE}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white self-start sm:self-auto"
        >
          Refresh Data
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#0d132b] border border-white/8 rounded-xl overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              tab === t.id ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-40 rounded-2xl bg-[#0d132b] border border-white/8 animate-pulse" />
      ) : (
        <>
          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                {[
                  { label: 'Registered Users', val: users.length },
                  { label: 'Pending Star Requests', val: pendingStarCount },
                  { label: 'Removed Accounts', val: removedUsersCount },
                  { label: 'Pending Premium', val: premReqs.filter((r) => r.status === 'pending').length },
                  { label: 'Pending Verified', val: verReqs.filter((r) => r.status === 'pending').length },
                  { label: 'Open Reports', val: reports.filter((r) => r.status === 'open').length },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-[#0d132b] border border-white/8 rounded-2xl p-5">
                    <p className="text-xs text-zinc-500">{kpi.label}</p>
                    <p className="text-3xl font-bold text-white font-mono tabular-nums mt-1">{kpi.val}</p>
                  </div>
                ))}
              </div>

              {catalog.length === 0 && (
                <div className="bg-[#1a110c] border border-[#8B5CF6]/35 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-white">Gift Catalog Not Published</p>
                    <p className="text-xs text-zinc-300">
                      Publish the 12 official EMBER CHAT collectible gifts to Firestore so users can send gifts with live database pricing.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await seedGiftCatalogIfAdmin(profile?.uid);
                        showToast('12 collectible gifts published to Firestore!', 'success');
                        void loadAll();
                      } catch (err) {
                        showToast(extractErrorMessage(err), 'error');
                      }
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

          {/* STAR PURCHASE REQUESTS */}
          {tab === 'star_requests' && (() => {
            const resolvedFiltered = filteredStarReqs.filter((r) => r.status !== 'pending');
            const resolvedIds = resolvedFiltered.map((r) => r.id);
            const selectedResolved = resolvedIds.filter((id) => selectedIds.has(id));
            const allResolvedPicked =
              resolvedIds.length > 0 && resolvedIds.every((id) => selectedIds.has(id));

            return (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search username, display name, or UID..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-sm text-white"
                  />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-1 p-1 bg-[#0d132b] border border-white/8 rounded-xl overflow-x-auto">
                    {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStarReqFilter(st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize whitespace-nowrap ${
                          starReqFilter === st ? 'ember-gradient text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  {resolvedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleSelectAll(resolvedIds)}
                      className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {allResolvedPicked ? <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" /> : <Square className="w-3.5 h-3.5" />}
                      {allResolvedPicked ? 'Deselect' : `Select Resolved (${resolvedIds.length})`}
                    </button>
                  )}
                  {selectedResolved.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Permanently delete ${selectedResolved.length} selected Star request${selectedResolved.length === 1 ? '' : 's'}?`,
                          description:
                            'Permanently deletes the selected approved/rejected request records. Pending requests, user wallets, and credited Star balances remain untouched.',
                          confirmLabel: `Delete (${selectedResolved.length})`,
                          onConfirm: async () => {
                            setBulkBusy(true);
                            try {
                              await batchDeleteDocs('starPurchaseRequests', selectedResolved);
                              setSelectedIds(new Set());
                              setConfirmState(null);
                              showToast(`Deleted ${selectedResolved.length} Star request record(s).`, 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setBulkBusy(false);
                            }
                          },
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Selected ({selectedResolved.length})
                    </button>
                  )}
                  {starReqs.some((r) => r.status !== 'pending') && (
                    <button
                      type="button"
                      onClick={() => {
                        const resolved = starReqs.filter((r) => r.status !== 'pending');
                        setConfirmState({
                          title: `Clear ${resolved.length} resolved Star request${resolved.length === 1 ? '' : 's'}?`,
                          description:
                            'Permanently removes approved and rejected Star request history records. Pending requests, user wallets, and credited balances remain untouched.',
                          confirmLabel: 'Clear History',
                          onConfirm: async () => {
                            setBulkBusy(true);
                            try {
                              await batchDeleteDocs(
                                'starPurchaseRequests',
                                resolved.map((r) => r.id)
                              );
                              setSelectedIds(new Set());
                              setConfirmState(null);
                              showToast(`Cleared ${resolved.length} historical Star request record(s).`, 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setBulkBusy(false);
                            }
                          },
                        });
                      }}
                      className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear History
                    </button>
                  )}
                </div>
              </div>

              {filteredStarReqs.length === 0 ? (
                <p className="text-sm text-zinc-400 bg-[#0d132b] border border-white/8 rounded-2xl p-8 text-center">
                  No matching Star purchase requests.
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredStarReqs.map((req) => {
                    const reqUser = userMap.get(req.userId);
                    const proof = safeUrl(req.proofUrl);
                    const isPdf = proof.toLowerCase().includes('.pdf') || req.proofFileName?.toLowerCase().endsWith('.pdf');
                    const isPending = req.status === 'pending';
                    const isPicked = selectedIds.has(req.id);
                    const creditVal = creditInputs[req.id] ?? String(req.requestedAmount);
                    const noteVal = reviewNotes[req.id] ?? '';

                    return (
                      <div
                        key={req.id}
                        className={`bg-[#0d132b] border rounded-2xl p-5 space-y-4 ${
                          isPicked ? 'border-[#8B5CF6]/70' : 'border-white/8'
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                          <div className="flex items-start gap-3 min-w-0">
                            {!isPending && (
                              <button
                                type="button"
                                onClick={() => toggleSelected(req.id)}
                                className="mt-1 text-zinc-400 hover:text-white shrink-0"
                                aria-label={isPicked ? 'Deselect request' : 'Select request'}
                              >
                                {isPicked ? (
                                  <CheckSquare className="w-4 h-4 text-[#8B5CF6]" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                            )}
                            <Avatar
                              src={reqUser?.photoURL || req.photoURL}
                              name={reqUser?.displayName || req.displayName}
                              size="md"
                            />
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-semibold text-white">
                                  {reqUser?.displayName || req.displayName}
                                </span>
                                <span className="text-xs text-zinc-400">@{req.username}</span>
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[11px] font-medium capitalize ${
                                    req.status === 'approved'
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : req.status === 'rejected'
                                      ? 'bg-[#FF3030]/15 text-[#FF5555]'
                                      : 'bg-amber-500/15 text-amber-400'
                                  }`}
                                >
                                  {req.status}
                                </span>
                              </div>
                              <p className="text-[11px] text-zinc-500 font-mono">UID: {req.userId}</p>
                              <p className="text-xs text-zinc-400">{formatRelativeTime(req.createdAt)}</p>
                            </div>
                          </div>

                          <div className="text-left md:text-right shrink-0">
                            <p className="text-xs text-zinc-500">Requested Amount</p>
                            <p className="text-xl font-bold text-yellow-400 font-mono tabular-nums">
                              {req.requestedAmount.toLocaleString()} ★
                            </p>
                            {req.status === 'approved' && (
                              <p className="text-xs text-emerald-400 font-mono tabular-nums">
                                Credited: {req.approvedAmount.toLocaleString()} ★
                              </p>
                            )}
                          </div>
                        </div>

                        {req.note && (
                          <div className="bg-[#080d1e] border border-white/8 rounded-xl p-3 text-xs text-zinc-300">
                            <span className="text-zinc-500 block mb-0.5">User Message / Payment Note:</span>
                            {req.note}
                          </div>
                        )}

                        {proof && (
                          <div className="flex flex-wrap items-center gap-3">
                            {!isPdf && (
                              <button
                                type="button"
                                onClick={() => setPreviewProof({ url: proof, title: `Payment Proof — @${req.username}` })}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs text-white"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#8B5CF6]" />
                                Preview Screenshot
                              </button>
                            )}
                            <a
                              href={proof}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-[#8B5CF6]"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              {req.proofFileName || 'Open Proof File'}
                            </a>
                          </div>
                        )}

                        {isPending ? (
                          <div className="grid sm:grid-cols-[180px_1fr_auto] gap-3 pt-2 border-t border-white/8 items-end">
                            <div className="space-y-1">
                              <label className="text-[11px] text-zinc-400 block">
                                Custom Stars to Credit
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={10000000}
                                value={creditVal}
                                onChange={(e) =>
                                  setCreditInputs((prev) => ({ ...prev, [req.id]: e.target.value }))
                                }
                                className="w-full px-3 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white font-mono tabular-nums"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] text-zinc-400 block">
                                Admin Note (optional)
                              </label>
                              <input
                                type="text"
                                maxLength={300}
                                value={noteVal}
                                onChange={(e) =>
                                  setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                                }
                                placeholder="Reason or confirmation note..."
                                className="w-full px-3 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-xs text-white"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busyReqId === req.id}
                                onClick={() => {
                                  const amount = Math.floor(Number(creditVal));
                                  if (!Number.isFinite(amount) || amount <= 0) {
                                    showToast('Enter a valid positive Star amount to credit.', 'error');
                                    return;
                                  }
                                  setConfirmState({
                                    title: `Approve & credit ${amount.toLocaleString()} Stars?`,
                                    description: `User @${req.username} requested ${req.requestedAmount.toLocaleString()} Stars. This action atomically credits ${amount.toLocaleString()} Stars and cannot be repeated.`,
                                    confirmLabel: `Credit ${amount.toLocaleString()} ★`,
                                    onConfirm: async () => {
                                      setConfirmState(null);
                                      setBusyReqId(req.id);
                                      try {
                                        await approveStarPurchaseRequest({
                                          request: req,
                                          adminUid: profile?.uid || 'owner',
                                          creditAmount: amount,
                                          reviewNote: noteVal,
                                        });
                                        showToast(`Approved and credited ${amount.toLocaleString()} Stars to @${req.username}.`, 'success');
                                        void loadAll();
                                      } catch (err) {
                                        showToast(extractErrorMessage(err), 'error');
                                      } finally {
                                        setBusyReqId(null);
                                      }
                                    },
                                  });
                                }}
                                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={busyReqId === req.id}
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Reject Star purchase request?',
                                    description: `Decline @${req.username}'s request for ${req.requestedAmount.toLocaleString()} Stars. No Stars will be credited.`,
                                    confirmLabel: 'Reject Request',
                                    onConfirm: async () => {
                                      setConfirmState(null);
                                      setBusyReqId(req.id);
                                      try {
                                        await rejectStarPurchaseRequest({
                                          request: req,
                                          adminUid: profile?.uid || 'owner',
                                          reviewNote: noteVal,
                                        });
                                        showToast(`Rejected Star request from @${req.username}.`, 'info');
                                        void loadAll();
                                      } catch (err) {
                                        showToast(extractErrorMessage(err), 'error');
                                      } finally {
                                        setBusyReqId(null);
                                      }
                                    },
                                  })
                                }
                                className="px-3.5 py-2 rounded-xl bg-[#FF3030] hover:opacity-90 text-xs font-semibold text-white inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <X className="w-3.5 h-3.5" />
                                Reject
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/8 flex-wrap">
                            <p className="text-xs text-zinc-400">
                              {req.reviewNote ? (
                                <>Review note: <span className="text-zinc-200">{req.reviewNote}</span></>
                              ) : (
                                <>Request ID: <span className="font-mono text-zinc-500">{req.id}</span></>
                              )}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: 'Delete Star request record?',
                                  description: `Delete this ${req.status} request record from @${req.username}. Wallet balances are NOT modified.`,
                                  confirmLabel: 'Delete',
                                  onConfirm: async () => {
                                    setConfirmState(null);
                                    try {
                                      await deleteDoc(doc(db, 'starPurchaseRequests', req.id));
                                      showToast('Star request record deleted.', 'success');
                                      void loadAll();
                                    } catch (err) {
                                      showToast(extractErrorMessage(err), 'error');
                                    }
                                  },
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            );
          })()}

          {/* STARS MANAGEMENT */}
          {tab === 'stars_manage' && (() => {
            const currentBal = selectedStarsUser
              ? Math.max(0, Math.floor(Number(walletsMap[selectedStarsUser.uid]?.starsBalance || 0)))
              : 0;
            const parsedAmt = Math.floor(Number(starsAmountInput));
            const validAmt = Number.isFinite(parsedAmt) && parsedAmt > 0 && parsedAmt <= 10000000;
            const nextBal =
              starsAction === 'increase' ? currentBal + (validAmt ? parsedAmt : 0) : currentBal - (validAmt ? parsedAmt : 0);
            const wouldGoNegative = starsAction === 'decrease' && validAmt && parsedAmt > currentBal;

            return (
              <div className="space-y-6">
                <div className="grid lg:grid-cols-[1fr_1.1fr] gap-5">
                  {/* Search & Select User */}
                  <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-5 space-y-4">
                    <div>
                      <h2 className="text-base font-semibold text-white">Select User</h2>
                      <p className="text-xs text-zinc-400">
                        Search by username, display name, or UID to inspect and adjust their live Stars balance.
                      </p>
                    </div>

                    <div className="relative">
                      <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={starsSearch}
                        onChange={(e) => setStarsSearch(e.target.value)}
                        placeholder="Search username, display name, or UID..."
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
                      />
                    </div>

                    <div className="max-h-[360px] overflow-y-auto space-y-1.5 pr-1">
                      {starsFilteredUsers.length === 0 ? (
                        <p className="text-xs text-zinc-500 text-center py-6">No matching users found.</p>
                      ) : (
                        starsFilteredUsers.map((u) => {
                          const bal = Math.max(0, Math.floor(Number(walletsMap[u.uid]?.starsBalance || 0)));
                          const isSelected = selectedStarsUid === u.uid;
                          return (
                            <button
                              key={u.uid}
                              type="button"
                              onClick={() => {
                                setSelectedStarsUid(u.uid);
                                setStarsAmountInput('');
                                setStarsReasonInput('');
                              }}
                              className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                                isSelected
                                  ? 'bg-[#8B5CF6]/12 border-[#8B5CF6]/60'
                                  : 'bg-[#080d1e] border-white/8 hover:border-white/20'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar src={u.photoURL} name={u.displayName} size="sm" />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-white truncate">{u.displayName}</p>
                                  <p className="text-[11px] text-zinc-500 truncate">@{u.username}</p>
                                </div>
                              </div>
                              <span className="font-mono text-xs font-semibold text-[#8B5CF6] tabular-nums shrink-0">
                                {bal.toLocaleString()} ★
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Increase / Decrease Control Panel */}
                  <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-5 space-y-5">
                    <div>
                      <h2 className="text-base font-semibold text-white">Adjust Stars Balance</h2>
                      <p className="text-xs text-zinc-400">
                        All changes run inside an atomic Firebase transaction, cannot go negative, and are permanently logged.
                      </p>
                    </div>

                    {!selectedStarsUser ? (
                      <div className="rounded-xl bg-[#080d1e] border border-dashed border-white/15 p-8 text-center space-y-2">
                        <Star className="w-7 h-7 text-zinc-600 mx-auto" />
                        <p className="text-sm text-zinc-300">Select a user on the left</p>
                        <p className="text-xs text-zinc-500">
                          You can view their current balance and increase or decrease Stars here.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="p-4 rounded-xl bg-[#080d1e] border border-white/10 flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar src={selectedStarsUser.photoURL} name={selectedStarsUser.displayName} size="md" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-sm font-semibold text-white truncate">{selectedStarsUser.displayName}</p>
                                <UserBadges isVerified={selectedStarsUser.isVerified} isPremium={selectedStarsUser.isPremium} />
                              </div>
                              <p className="text-xs text-zinc-400">@{selectedStarsUser.username}</p>
                              <p className="text-[10px] text-zinc-500 font-mono truncate">UID: {selectedStarsUser.uid}</p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-[11px] text-zinc-500">Current Balance</p>
                            <p className="text-xl font-bold text-[#8B5CF6] font-mono tabular-nums">
                              {currentBal.toLocaleString()} ★
                            </p>
                          </div>
                        </div>

                        {/* Action Toggle */}
                        <div className="grid grid-cols-2 gap-2 p-1 bg-[#080d1e] border border-white/10 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setStarsAction('increase')}
                            className={`py-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                              starsAction === 'increase'
                                ? 'bg-emerald-600 text-white'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            <Plus className="w-4 h-4" />
                            Increase Stars
                          </button>
                          <button
                            type="button"
                            onClick={() => setStarsAction('decrease')}
                            className={`py-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                              starsAction === 'decrease'
                                ? 'bg-[#FF3030] text-white'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            <Minus className="w-4 h-4" />
                            Decrease Stars
                          </button>
                        </div>

                        <div className="grid sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label htmlFor="adj-amount" className="text-xs text-zinc-300">
                              {starsAction === 'increase' ? 'Stars to Add' : 'Stars to Deduct'}
                            </label>
                            <input
                              id="adj-amount"
                              type="number"
                              min={1}
                              max={10000000}
                              step={1}
                              value={starsAmountInput}
                              onChange={(e) => setStarsAmountInput(e.target.value)}
                              placeholder="e.g. 500"
                              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white font-mono tabular-nums"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="adj-reason" className="text-xs text-zinc-300">
                              Reason / Note (optional)
                            </label>
                            <input
                              id="adj-reason"
                              type="text"
                              maxLength={60}
                              value={starsReasonInput}
                              onChange={(e) => setStarsReasonInput(e.target.value)}
                              placeholder={
                                starsAction === 'increase' ? 'Bonus, refund, correction...' : 'Chargeback, reversal, correction...'
                              }
                              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
                            />
                          </div>
                        </div>

                        {/* Preview */}
                        {validAmt && (
                          <div
                            className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 text-xs ${
                              wouldGoNegative
                                ? 'bg-[#FF3030]/10 border-[#FF3030]/35 text-[#FF8A8A]'
                                : 'bg-[#080d1e] border-white/10 text-zinc-300'
                            }`}
                          >
                            <span>
                              {wouldGoNegative
                                ? `Cannot deduct ${parsedAmt.toLocaleString()} Stars — balance would become negative.`
                                : 'Balance preview after update:'}
                            </span>
                            {!wouldGoNegative && (
                              <span className="font-mono font-semibold tabular-nums shrink-0">
                                {currentBal.toLocaleString()} ★ →{' '}
                                <span className={starsAction === 'increase' ? 'text-emerald-400' : 'text-[#8B5CF6]'}>
                                  {nextBal.toLocaleString()} ★
                                </span>
                              </span>
                            )}
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={adjustingStars || !validAmt || wouldGoNegative}
                          onClick={() => {
                            if (!validAmt || wouldGoNegative) return;
                            const actionLabel = starsAction === 'increase' ? 'Increase' : 'Decrease';
                            setConfirmState({
                              title: `${actionLabel} @${selectedStarsUser.username}'s Stars?`,
                              description: `${
                                starsAction === 'increase' ? 'Add' : 'Deduct'
                              } ${parsedAmt.toLocaleString()} Stars ${
                                starsAction === 'increase' ? 'to' : 'from'
                              } @${selectedStarsUser.username}. Current balance: ${currentBal.toLocaleString()} ★ → New balance: ${nextBal.toLocaleString()} ★.${
                                starsReasonInput.trim() ? ` Note: "${starsReasonInput.trim()}"` : ''
                              }`,
                              confirmLabel:
                                starsAction === 'increase'
                                  ? `Add ${parsedAmt.toLocaleString()} ★`
                                  : `Confirm Deduct ${parsedAmt.toLocaleString()} ★`,
                              onConfirm: async () => {
                                setConfirmState(null);
                                await executeStarAdjustment(
                                  selectedStarsUser,
                                  starsAction,
                                  parsedAmt,
                                  starsReasonInput
                                );
                              },
                            });
                          }}
                          className={`w-full py-2.5 rounded-xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2 disabled:opacity-40 ${
                            starsAction === 'increase'
                              ? 'bg-emerald-600 hover:bg-emerald-500'
                              : 'bg-[#FF3030] hover:opacity-90'
                          }`}
                        >
                          {starsAction === 'increase' ? <Plus className="w-4 h-4" /> : <Minus className="w-4 h-4" />}
                          {adjustingStars
                            ? 'Updating Balance...'
                            : starsAction === 'increase'
                            ? 'Increase Stars'
                            : 'Decrease Stars'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Admin Stars Adjustment History */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">
                      Admin Stars Adjustment History ({adminAdjustHistory.length})
                    </h3>
                  </div>
                  <div className="bg-[#0d132b] border border-white/8 rounded-2xl overflow-hidden divide-y divide-white/8">
                    {adminAdjustHistory.length === 0 ? (
                      <p className="p-8 text-center text-sm text-zinc-400">
                        No manual Stars adjustments recorded yet.
                      </p>
                    ) : (
                      adminAdjustHistory.slice(0, 50).map((t) => {
                        const usr = userMap.get(t.userId);
                        const isCredit = t.direction === 'credit';
                        return (
                          <div key={t.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold ${
                                    isCredit
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : 'bg-[#FF3030]/15 text-[#FF6666]'
                                  }`}
                                >
                                  {isCredit ? 'Increased' : 'Decreased'}
                                </span>
                                <span className="font-medium text-white truncate">
                                  {usr ? `@${usr.username}` : t.userId}
                                </span>
                                <span className="text-xs text-zinc-400 truncate">· {t.giftName || 'Admin Adjustment'}</span>
                              </div>
                              <p className="text-[11px] text-zinc-500 font-mono truncate">
                                User UID: {t.userId} · Admin ID: {t.counterpartyId || 'admin'} · {formatRelativeTime(t.createdAt)}
                              </p>
                            </div>
                            <span
                              className={`font-mono font-bold tabular-nums shrink-0 ${
                                isCredit ? 'text-emerald-400' : 'text-[#FF5555]'
                              }`}
                            >
                              {isCredit ? '+' : '-'}{t.amount.toLocaleString()} ★
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* GIFT MANAGEMENT */}
          {tab === 'gifts' && (
            <div className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={openAddGiftModal}
                    className="px-4 py-2 rounded-xl ember-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    Add New Gift
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await seedGiftCatalogIfAdmin(profile?.uid);
                        showToast('Official 12-gift catalog synced to Firestore.', 'success');
                        void loadAll();
                      } catch (err) {
                        showToast(extractErrorMessage(err), 'error');
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5"
                  >
                    <Gift className="w-4 h-4 text-[#8B5CF6]" />
                    Sync Official 12-Gift Catalog
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search gifts..."
                      className="pl-8 pr-3 py-1.5 rounded-xl bg-[#0d132b] border border-white/10 text-xs text-white"
                    />
                  </div>
                  <select
                    value={giftCategoryFilter}
                    onChange={(e) => setGiftCategoryFilter(e.target.value as 'all' | GiftCategory)}
                    className="px-3 py-1.5 rounded-xl bg-[#0d132b] border border-white/10 text-xs text-white"
                  >
                    {(['all', 'classic', 'luxury', 'chill_flames', 'exclusive'] as const).map((cat) => (
                      <option key={cat} value={cat}>{CATEGORY_LABELS[cat]}</option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredCatalog.length === 0 ? (
                <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-10 text-center space-y-2">
                  <Gift className="w-8 h-8 text-zinc-600 mx-auto" />
                  <p className="text-sm text-zinc-300">No gifts found in database catalog.</p>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredCatalog.map((g) => (
                    <div
                      key={g.id}
                      className={`bg-[#0d132b] border rounded-2xl overflow-hidden flex flex-col ${
                        g.active === false ? 'border-white/5 opacity-70' : 'border-white/10'
                      }`}
                    >
                      <div className="aspect-[4/3] relative bg-[#080d1e]">
                        <GiftVisual
                          imageKey={g.imageKey}
                          imageUrl={g.imageUrl}
                          name={g.name}
                          className="w-full h-full"
                        />
                        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold ${
                              g.active === false
                                ? 'bg-zinc-900/90 text-zinc-400 border border-white/10'
                                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            }`}
                          >
                            {g.active === false ? 'Disabled' : 'Active'}
                          </span>
                        </div>
                      </div>
                      <div className="p-4 flex flex-col flex-1 gap-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">{g.name}</p>
                            <p className="text-[11px] text-zinc-500 capitalize">
                              {CATEGORY_LABELS[g.category]} · {g.rarity}
                              {g.isPremiumOnly ? ' · Premium' : ''}
                            </p>
                          </div>
                          <span className="font-mono text-sm text-[#8B5CF6] font-bold tabular-nums shrink-0">
                            {g.price.toLocaleString()} ★
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 line-clamp-2 flex-1">{g.description}</p>
                        <p className="text-[10px] text-zinc-500">
                          Created {formatRelativeTime(g.createdAt)}
                          {g.updatedAt ? ` · Updated ${formatRelativeTime(g.updatedAt)}` : ''}
                        </p>
                        <div className="flex items-center gap-2 pt-2 border-t border-white/8">
                          <button
                            type="button"
                            onClick={() => openEditGiftModal(g)}
                            className="flex-1 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center justify-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateGiftCatalogItem(g.id, profile?.uid || 'owner', {
                                  active: g.active === false,
                                });
                                showToast(
                                  g.active === false ? `Enabled ${g.name}.` : `Disabled ${g.name}.`,
                                  'success'
                                );
                                void loadAll();
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-zinc-300"
                          >
                            {g.active === false ? 'Enable' : 'Disable'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: `Delete "${g.name}" from store?`,
                                description:
                                  'This removes the gift from the marketplace so it cannot be purchased again. All historical gift records and Star transactions are preserved.',
                                confirmLabel: 'Delete Gift',
                                onConfirm: async () => {
                                  setConfirmState(null);
                                  try {
                                    await deleteGiftCatalogItem(g.id);
                                    showToast(`Deleted "${g.name}". Historical records preserved.`, 'success');
                                    void loadAll();
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  }
                                },
                              })
                            }
                            className="p-1.5 rounded-lg text-[#FF4D4D] hover:bg-[#FF3030]/15"
                            aria-label={`Delete ${g.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* USER ACCESS MANAGEMENT (Remove / Restore from Website) */}
          {tab === 'access' && (
            <div className="space-y-4">
              <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-4 text-xs text-zinc-400 leading-relaxed">
                <strong className="text-white">Remove from Website</strong> suspends an account, hides it from discovery/search/New Chat/Forward, and blocks protected database actions without deleting their profile or history. You can restore removed accounts at any time. Permanent account deletion is handled separately from user Settings. Full authentication session revocation runs via Cloud Functions on the Firebase Blaze plan.
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search username, display name, or UID..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-sm text-white"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-[#0d132b] border border-white/8 rounded-xl">
                  {(['all', 'active', 'removed'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setAccessFilter(f)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${
                        accessFilter === f ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {accessUsers.map((u) => {
                  const isOwner = u.uid === profile?.uid;
                  return (
                    <div
                      key={u.uid}
                      className="bg-[#0d132b] border border-white/8 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar src={u.photoURL} name={u.displayName} size="md" />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold text-white truncate">{u.displayName}</span>
                            <UserBadges isVerified={u.isVerified} isPremium={u.isPremium} />
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold ${
                                u.isSuspended
                                  ? 'bg-[#FF3030]/15 text-[#FF5555] border border-[#FF3030]/30'
                                  : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                              }`}
                            >
                              {u.isSuspended ? 'Removed' : 'Active'}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-400">
                            @{u.username} · Registered {formatRelativeTime(u.createdAt)}
                          </p>
                          <p className="text-[11px] text-zinc-500 font-mono truncate">UID: {u.uid}</p>
                          {u.isSuspended && u.suspensionReason && (
                            <p className="text-[11px] text-[#FF8080]">Reason: {u.suspensionReason}</p>
                          )}
                        </div>
                      </div>

                      {!isOwner && (
                        <div className="shrink-0">
                          {u.isSuspended ? (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: `Add @${u.username} back to website?`,
                                  description:
                                    'This restores their account access, visibility in discovery/search, and notifies the user.',
                                  confirmLabel: 'Add Back to Website',
                                  onConfirm: async () => {
                                    setConfirmState(null);
                                    await setAccountSuspended(u, false);
                                  },
                                })
                              }
                              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Add Back to Website
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setSuspendReasonTarget(u);
                                setSuspendReason('');
                              }}
                              className="px-3.5 py-2 rounded-xl bg-[#FF3030]/15 hover:bg-[#FF3030]/25 border border-[#FF3030]/30 text-xs font-semibold text-[#FF5555] inline-flex items-center gap-1.5"
                            >
                              <ShieldOff className="w-3.5 h-3.5" />
                              Remove from Website
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* USERS (Existing tab preserved) */}
          {tab === 'users' && (
            <div className="space-y-4">
              <div className="relative max-w-sm">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search users..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-sm text-white"
                />
              </div>
              <div className="space-y-2">
                {filteredUsers.map((u) => {
                  const p = presenceMap[u.uid];
                  const statusLabel = p ? formatLastSeenStatus(p, nowMs) : '';
                  const isHiddenFromOthers = p ? !p.showLastSeen : u.lastSeenPrivacy === 'nobody';
                  return (
                  <div
                    key={u.uid}
                    className="bg-[#0d132b] border border-white/8 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={u.photoURL}
                        name={u.displayName}
                        size="md"
                        online={Boolean(p && isPresenceActive(p, nowMs))}
                        showOnline={Boolean(p)}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-sm font-semibold text-white truncate">{u.displayName}</span>
                          <UserBadges isVerified={u.isVerified} isPremium={u.isPremium} />
                          {u.isSuspended && <span className="text-[11px] text-[#FF4D4D] ml-1">Removed</span>}
                        </div>
                        <p className="text-xs text-zinc-500">
                          @{u.username} ·{' '}
                          <span className="font-mono text-[#8B5CF6] tabular-nums">
                            {Math.max(0, Math.floor(Number(walletsMap[u.uid]?.starsBalance || 0))).toLocaleString()} ★
                          </span>
                          {statusLabel && ` · ${statusLabel}`}
                          {isHiddenFromOthers && ' · Last seen hidden'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void toggleUserField(u, 'isPremium')}
                        className="px-3 py-1.5 rounded-lg bg-[#8B5CF6]/15 text-[#8B5CF6] text-xs font-medium inline-flex items-center gap-1"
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
                        onClick={() => requestQuickStarsGrant(u, 1000)}
                        className="px-3 py-1.5 rounded-lg bg-white/8 text-zinc-200 text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Star className="w-3.5 h-3.5 text-yellow-400 fill-yellow-400" />
                        +1,000 Stars
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStarsUid(u.uid);
                          setStarsAction('decrease');
                          setStarsAmountInput('');
                          setStarsReasonInput('');
                          setTab('stars_manage');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#FF3030]/15 hover:bg-[#FF3030]/25 text-[#FF6666] text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Minus className="w-3.5 h-3.5" />
                        Manage Stars
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* PREMIUM & VERIFIED */}
          {(tab === 'premium' || tab === 'verified') && (() => {
            const list = tab === 'premium' ? premReqs : verReqs;
            const colName = tab === 'premium' ? 'premiumRequests' : 'verificationRequests';
            const resolved = list.filter((r) => r.status !== 'pending');
            const resolvedIds = resolved.map((r) => r.uid);
            const selectedResolved = resolvedIds.filter((id) => selectedIds.has(id));
            const allResolvedPicked =
              resolvedIds.length > 0 && resolvedIds.every((id) => selectedIds.has(id));

            return (
              <div className="space-y-3">
                {resolved.length > 0 && (
                  <div className="flex items-center justify-end gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => toggleSelectAll(resolvedIds)}
                      className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                    >
                      {allResolvedPicked ? <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" /> : <Square className="w-3.5 h-3.5" />}
                      {allResolvedPicked ? 'Deselect' : `Select Resolved (${resolvedIds.length})`}
                    </button>
                    {selectedResolved.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: `Permanently delete ${selectedResolved.length} selected ${tab} record${selectedResolved.length === 1 ? '' : 's'}?`,
                            description:
                              'Permanently deletes the selected approved/rejected request records. Active pending requests and user Premium/Verified badges are preserved.',
                            confirmLabel: `Delete (${selectedResolved.length})`,
                            onConfirm: async () => {
                              setBulkBusy(true);
                              try {
                                await batchDeleteDocs(colName, selectedResolved);
                                setSelectedIds(new Set());
                                setConfirmState(null);
                                showToast(`Deleted ${selectedResolved.length} ${tab} request record(s).`, 'success');
                                void loadAll();
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setBulkBusy(false);
                              }
                            },
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Selected ({selectedResolved.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Clear ${resolved.length} resolved ${tab} request${resolved.length === 1 ? '' : 's'}?`,
                          description:
                            'Permanently deletes only approved and rejected request records. Active pending requests and user Premium/Verified badges are preserved.',
                          confirmLabel: 'Clear History',
                          onConfirm: async () => {
                            setBulkBusy(true);
                            try {
                              await batchDeleteDocs(colName, resolvedIds);
                              setSelectedIds(new Set());
                              setConfirmState(null);
                              showToast(`Cleared ${resolved.length} ${tab} request history record(s).`, 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setBulkBusy(false);
                            }
                          },
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear History
                    </button>
                  </div>
                )}
                {list.length === 0 ? (
                  <p className="text-sm text-zinc-400 bg-[#0d132b] border border-white/8 rounded-2xl p-8 text-center">
                    No {tab} requests yet.
                  </p>
                ) : (
                  list.map((r) => {
                    const isPicked = selectedIds.has(r.uid);
                    return (
                      <div
                        key={r.uid}
                        className={`bg-[#0d132b] border rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          isPicked ? 'border-[#8B5CF6]/70' : 'border-white/8'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {r.status !== 'pending' && (
                            <button
                              type="button"
                              onClick={() => toggleSelected(r.uid)}
                              className="mt-0.5 text-zinc-400 hover:text-white shrink-0"
                              aria-label={isPicked ? 'Deselect request' : 'Select request'}
                            >
                              {isPicked ? (
                                <CheckSquare className="w-4 h-4 text-[#8B5CF6]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white">
                              {r.displayName} <span className="text-zinc-500 font-normal">@{r.username}</span>
                            </p>
                            <p className="text-xs text-zinc-400 mt-0.5">{r.note || 'No note provided.'}</p>
                            <p className="text-[11px] text-zinc-500 capitalize mt-1">Status: {r.status}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          {r.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void reviewStatusRequest(tab, r, 'approved')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => void reviewStatusRequest(tab, r, 'rejected')}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <X className="w-3.5 h-3.5" /> Reject
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: `Permanently delete ${tab} request record?`,
                                  description: `Removes this ${r.status} record for @${r.username}. The user's active ${tab === 'premium' ? 'Premium' : 'Verified'} status is preserved.`,
                                  confirmLabel: 'Delete',
                                  onConfirm: async () => {
                                    setConfirmState(null);
                                    try {
                                      await deleteDoc(doc(db, colName, r.uid));
                                      showToast(`${tab} history record deleted.`, 'success');
                                      void loadAll();
                                    } catch (err) {
                                      showToast(extractErrorMessage(err), 'error');
                                    }
                                  },
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })()}

          {/* REPORTS */}
          {tab === 'reports' && (() => {
            const resolvedReports = reports.filter((rep) => rep.status !== 'open');
            const allReportIds = reports.map((rep) => rep.id);
            const selectedReportIds = allReportIds.filter((id) => selectedIds.has(id));
            const allReportsPicked =
              allReportIds.length > 0 && allReportIds.every((id) => selectedIds.has(id));

            return (
              <div className="space-y-3">
                {reports.length > 0 && (
                  <div className="flex items-center justify-end gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => toggleSelectAll(allReportIds)}
                      className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                    >
                      {allReportsPicked ? <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" /> : <Square className="w-3.5 h-3.5" />}
                      {allReportsPicked ? 'Deselect' : `Select All (${allReportIds.length})`}
                    </button>
                    {selectedReportIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: `Permanently delete ${selectedReportIds.length} selected report${selectedReportIds.length === 1 ? '' : 's'}?`,
                            description:
                              'This permanently removes the selected abuse reports from Firestore.',
                            confirmLabel: `Delete (${selectedReportIds.length})`,
                            onConfirm: async () => {
                              setBulkBusy(true);
                              try {
                                await batchDeleteDocs('reports', selectedReportIds);
                                setSelectedIds(new Set());
                                setConfirmState(null);
                                showToast(`Deleted ${selectedReportIds.length} report(s).`, 'success');
                                void loadAll();
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setBulkBusy(false);
                              }
                            },
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Selected ({selectedReportIds.length})
                      </button>
                    )}
                    {resolvedReports.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: `Clear ${resolvedReports.length} resolved report${resolvedReports.length === 1 ? '' : 's'}?`,
                            description:
                              'Permanently deletes resolved and dismissed reports from history. Open reports remain visible for review.',
                            confirmLabel: 'Clear History',
                            onConfirm: async () => {
                              setBulkBusy(true);
                              try {
                                await batchDeleteDocs(
                                  'reports',
                                  resolvedReports.map((rep) => rep.id)
                                );
                                setSelectedIds(new Set());
                                setConfirmState(null);
                                showToast(`Cleared ${resolvedReports.length} report history record(s).`, 'success');
                                void loadAll();
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setBulkBusy(false);
                              }
                            },
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear History
                      </button>
                    )}
                  </div>
                )}
                {reports.length === 0 ? (
                  <p className="text-sm text-zinc-400 bg-[#0d132b] border border-white/8 rounded-2xl p-8 text-center">
                    No abuse reports submitted.
                  </p>
                ) : (
                  reports.map((rep) => {
                    const isPicked = selectedIds.has(rep.id);
                    return (
                      <div
                        key={rep.id}
                        className={`bg-[#0d132b] border rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          isPicked ? 'border-[#8B5CF6]/70' : 'border-white/8'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleSelected(rep.id)}
                            className="mt-0.5 text-zinc-400 hover:text-white shrink-0"
                            aria-label={isPicked ? 'Deselect report' : 'Select report'}
                          >
                            {isPicked ? (
                              <CheckSquare className="w-4 h-4 text-[#8B5CF6]" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white">
                              @{userMap.get(rep.reporterId)?.username || rep.reporterUsername} reported @{userMap.get(rep.targetUid)?.username || rep.targetUsername}
                            </p>
                            <p className="text-xs text-purple-300">{rep.reason}</p>
                            <p className="text-xs text-zinc-400 mt-1">{rep.details}</p>
                            <p className="text-[11px] text-zinc-500 capitalize mt-1">Status: {rep.status}</p>
                          </div>
                        </div>
                        <div className="flex gap-2 shrink-0 flex-wrap">
                          {rep.status === 'open' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await updateDoc(doc(db, 'reports', rep.id), {
                                      status: 'resolved',
                                      updatedAt: serverTimestamp(),
                                    });
                                    showToast('Report marked as resolved.', 'success');
                                    void loadAll();
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                              >
                                Resolve
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await updateDoc(doc(db, 'reports', rep.id), {
                                      status: 'dismissed',
                                      updatedAt: serverTimestamp(),
                                    });
                                    showToast('Report dismissed.', 'info');
                                    void loadAll();
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-xs font-medium"
                              >
                                Dismiss
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: 'Permanently delete report record?',
                                description: `Permanently delete this report filed by @${rep.reporterUsername} against @${rep.targetUsername}.`,
                                confirmLabel: 'Delete',
                                onConfirm: async () => {
                                  setConfirmState(null);
                                  try {
                                    await deleteDoc(doc(db, 'reports', rep.id));
                                    showToast('Report deleted.', 'success');
                                    void loadAll();
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  }
                                },
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Delete
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })()}

          {/* GROUPS */}
          {tab === 'groups' && (
            <div className="space-y-2">
              {groups.length === 0 ? (
                <p className="text-sm text-zinc-400 bg-[#0d132b] border border-white/8 rounded-2xl p-8 text-center">
                  No groups found.
                </p>
              ) : (
                groups.map((g) => (
                  <div key={g.id} className="bg-[#0d132b] border border-white/8 rounded-xl p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{g.name}</p>
                      <p className="text-xs text-zinc-500">{g.memberCount} members</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Permanently delete group "${g.name}"?`,
                          description:
                            'This permanently deletes the group record from Ember Chat. Member accounts are NOT affected.',
                          confirmLabel: 'Delete Group',
                          onConfirm: async () => {
                            setConfirmState(null);
                            try {
                              await deleteDoc(doc(db, 'groups', g.id));
                              showToast('Group removed.', 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            }
                          },
                        })
                      }
                      className="p-2 text-[#FF4D4D] hover:bg-[#FF3030]/10 rounded-lg shrink-0"
                      title="Delete group"
                      aria-label="Delete group"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* CHANNELS */}
          {tab === 'channels' && (
            <div className="space-y-2">
              {channels.length === 0 ? (
                <p className="text-sm text-zinc-400 bg-[#0d132b] border border-white/8 rounded-2xl p-8 text-center">
                  No channels found.
                </p>
              ) : (
                channels.map((c) => (
                  <div key={c.id} className="bg-[#0d132b] border border-white/8 rounded-xl p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{c.name}</p>
                      <p className="text-xs text-zinc-500">@{c.username} · {c.subscriberCount} subscribers</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Permanently delete channel "${c.name}"?`,
                          description:
                            'This permanently deletes the channel record from Ember Chat. Subscriber accounts are NOT affected.',
                          confirmLabel: 'Delete Channel',
                          onConfirm: async () => {
                            setConfirmState(null);
                            try {
                              await deleteDoc(doc(db, 'channels', c.id));
                              showToast('Channel removed.', 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            }
                          },
                        })
                      }
                      className="p-2 text-[#FF4D4D] hover:bg-[#FF3030]/10 rounded-lg shrink-0"
                      title="Delete channel"
                      aria-label="Delete channel"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* GIFT TRANSACTION HISTORY */}
          {tab === 'gift_history' && (() => {
            const visibleIds = filteredGiftHistory.map((g) => g.id);
            const selectedGhIds = visibleIds.filter((id) => selectedIds.has(id));
            const allGhPicked =
              visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setGhPage(1);
                      }}
                      placeholder="Search gift, sender, or recipient..."
                      className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-sm text-white"
                    />
                  </div>
                  <select
                    value={ghSort}
                    onChange={(e) => setGhSort(e.target.value as typeof ghSort)}
                    className="px-3 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-xs text-white"
                  >
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="price_desc">Highest price</option>
                    <option value="price_asc">Lowest price</option>
                  </select>
                  <button
                    type="button"
                    disabled={syncingCounts}
                    onClick={async () => {
                      setSyncingCounts(true);
                      try {
                        const result = await reconcileAllUsersVisibleGiftCounts();
                        showToast(
                          result.updatedUsers === 0
                            ? `All ${result.totalUsers} user gift counts are already in sync.`
                            : `Synced visible gift counts for ${result.updatedUsers} of ${result.totalUsers} users.`,
                          'success'
                        );
                        void loadAll();
                      } catch (err) {
                        showToast(extractErrorMessage(err), 'error');
                      } finally {
                        setSyncingCounts(false);
                      }
                    }}
                    className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                    title="Reconcile every user's stored gift count with their actual visible profile gifts"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingCounts ? 'animate-spin' : ''}`} />
                    {syncingCounts ? 'Syncing...' : 'Sync Gift Counts'}
                  </button>
                  {adminClearedGiftHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setGhShowCleared((v) => !v);
                        setSelectedIds(new Set());
                        setGhPage(1);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 ${
                        ghShowCleared
                          ? 'bg-[#8B5CF6]/20 border border-[#8B5CF6]/40 text-purple-200'
                          : 'bg-white/8 hover:bg-white/12 text-zinc-200'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {ghShowCleared ? 'Back to Active' : `Show Cleared (${adminClearedGiftHistory.length})`}
                    </button>
                  )}
                  {visibleIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleSelectAll(visibleIds)}
                      className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                    >
                      {allGhPicked ? <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" /> : <Square className="w-3.5 h-3.5" />}
                      {allGhPicked ? 'Deselect' : `Select All (${visibleIds.length})`}
                    </button>
                  )}
                  {selectedGhIds.length > 0 && !ghShowCleared && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Clear ${selectedGhIds.length} entr${selectedGhIds.length === 1 ? 'y' : 'ies'} from Admin Gift History?`,
                          description:
                            'Clears these entries from Admin Console Gift History only. Gifts displayed on users\' profiles, profile gift counts, sender/recipient history, wallets, and Star transactions remain completely untouched.',
                          confirmLabel: `Clear Selected (${selectedGhIds.length})`,
                          onConfirm: async () => {
                            setBulkBusy(true);
                            try {
                              await batchSetGiftAdminHistoryVisibility(selectedGhIds, true);
                              setSelectedIds(new Set());
                              setConfirmState(null);
                              showToast(`Cleared ${selectedGhIds.length} entry(s) from Admin Gift History.`, 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setBulkBusy(false);
                            }
                          },
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      Clear Selected ({selectedGhIds.length})
                    </button>
                  )}
                  {selectedGhIds.length > 0 && ghShowCleared && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={async () => {
                        setBulkBusy(true);
                        try {
                          await batchSetGiftAdminHistoryVisibility(selectedGhIds, false);
                          setSelectedIds(new Set());
                          showToast(`Restored ${selectedGhIds.length} entry(s) to Admin Gift History.`, 'success');
                          void loadAll();
                        } catch (err) {
                          showToast(extractErrorMessage(err), 'error');
                        } finally {
                          setBulkBusy(false);
                        }
                      }}
                      className="px-3 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Restore Selected ({selectedGhIds.length})
                    </button>
                  )}
                  {!ghShowCleared && adminVisibleGiftHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Clear ${adminVisibleGiftHistory.length} Admin Gift History entr${adminVisibleGiftHistory.length === 1 ? 'y' : 'ies'}?`,
                          description:
                            'Clears these entries from Admin Console Gift History only. Gifts displayed on users\' profiles, profile gift counts, sender/recipient history, wallets, and Star transactions remain completely untouched.',
                          confirmLabel: 'Clear History',
                          onConfirm: async () => {
                            setBulkBusy(true);
                            try {
                              await batchSetGiftAdminHistoryVisibility(
                                adminVisibleGiftHistory.map((g) => g.id),
                                true
                              );
                              setSelectedIds(new Set());
                              setConfirmState(null);
                              showToast(`Cleared ${adminVisibleGiftHistory.length} entry(s) from Admin Gift History.`, 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setBulkBusy(false);
                            }
                          },
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 ml-auto"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      Clear History
                    </button>
                  )}
                </div>

                {!ghShowCleared && (
                  <p className="text-xs text-zinc-500">
                    Clearing Admin Gift History only hides entries from this console — it never removes gifts from user profiles or changes profile gift counts.
                  </p>
                )}

                <div className="bg-[#0d132b] border border-white/8 rounded-2xl overflow-hidden divide-y divide-white/8">
                  {ghSlice.length === 0 ? (
                    <p className="p-8 text-center text-sm text-zinc-400">
                      {ghShowCleared
                        ? 'No cleared Admin Gift History entries.'
                        : 'No gift history records to show.'}
                    </p>
                  ) : (
                    ghSlice.map((g) => {
                      const isPicked = selectedIds.has(g.id);
                      return (
                        <div key={g.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleSelected(g.id)}
                              className="text-zinc-400 hover:text-white shrink-0"
                              aria-label={isPicked ? 'Deselect gift record' : 'Select gift record'}
                            >
                              {isPicked ? (
                                <CheckSquare className="w-4 h-4 text-[#8B5CF6]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                            <GiftVisual
                              imageKey={g.imageKey}
                              imageUrl={g.imageUrl}
                              name={g.giftName}
                              className="w-10 h-10 rounded-lg shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-white truncate">
                                {g.giftName}
                                {g.hiddenFromProfile && (
                                  <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-zinc-400 font-normal">
                                    Hidden on profile
                                  </span>
                                )}
                                {g.hiddenByAdmin && (
                                  <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 font-normal">
                                    Cleared from admin history
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-zinc-500 truncate">
                                {g.isAnonymous ? 'Anonymous' : `@${userMap.get(g.senderId)?.username || g.senderUsername}`} → @{userMap.get(g.recipientId)?.username || g.recipientUsername} ·{' '}
                                {formatRelativeTime(g.createdAt)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-semibold text-yellow-400 tabular-nums mr-1">
                              {g.price.toLocaleString()} ★
                            </span>
                            {ghShowCleared ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await setGiftAdminHistoryVisibility(g.id, false);
                                    showToast('Restored entry to Admin Gift History.', 'success');
                                    void loadAll();
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 text-xs font-medium text-purple-200 inline-flex items-center gap-1"
                                title="Restore to Admin Gift History"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Restore
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await setGiftAdminHistoryVisibility(g.id, true);
                                    showToast('Cleared from Admin Gift History only. User profile gift kept intact.', 'success');
                                    void loadAll();
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  }
                                }}
                                className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-zinc-300"
                                title="Clear from Admin History only (keeps gift on user profile)"
                                aria-label="Clear from Admin History only"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: 'Permanently delete gift everywhere?',
                                  description: `PERMANENT ACTION: Deletes "${g.giftName}" (${g.isAnonymous ? 'Anonymous' : `@${g.senderUsername}`} → @${g.recipientUsername}) from Firestore, removes it from the recipient's profile showcase, and updates their visible gift count. Financial Star transaction logs and wallet balances are preserved.`,
                                  confirmLabel: 'Delete Permanently',
                                  onConfirm: async () => {
                                    setConfirmState(null);
                                    try {
                                      await permanentlyDeleteGift(g);
                                      showToast('Gift permanently deleted and recipient count updated.', 'success');
                                      void loadAll();
                                    } catch (err) {
                                      showToast(extractErrorMessage(err), 'error');
                                    }
                                  },
                                })
                              }
                              className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300"
                              title="Permanently delete gift from database & user profile"
                              aria-label="Permanently delete gift"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {ghTotalPages > 1 && (
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Page {ghPage} of {ghTotalPages}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={ghPage <= 1}
                        onClick={() => setGhPage((p) => p - 1)}
                        className="px-3 py-1.5 rounded-lg bg-white/8 disabled:opacity-40 text-white"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={ghPage >= ghTotalPages}
                        onClick={() => setGhPage((p) => p + 1)}
                        className="px-3 py-1.5 rounded-lg bg-white/8 disabled:opacity-40 text-white"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* STAR TRANSACTIONS */}
          {tab === 'transactions' && (() => {
            const visibleTxIds = filteredTxs.map((t) => t.id);
            const selectedTxIds = visibleTxIds.filter((id) => selectedIds.has(id));
            const allTxPicked =
              visibleTxIds.length > 0 && visibleTxIds.every((id) => selectedIds.has(id));

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search user, UID, or gift..."
                      className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-sm text-white"
                    />
                  </div>
                  <select
                    value={txTypeFilter}
                    onChange={(e) => setTxTypeFilter(e.target.value as typeof txTypeFilter)}
                    className="px-3 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-xs text-white"
                  >
                    <option value="all">All types</option>
                    <option value="star_purchase">Star Purchase</option>
                    <option value="gift_sent">Gift Sent</option>
                    <option value="gift_received">Gift Received</option>
                    <option value="admin_adjust">Admin Adjust</option>
                    <option value="demo_grant">Legacy Grant</option>
                  </select>
                  <select
                    value={txDirFilter}
                    onChange={(e) => setTxDirFilter(e.target.value as typeof txDirFilter)}
                    className="px-3 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-xs text-white"
                  >
                    <option value="all">All directions</option>
                    <option value="credit">Credits (+)</option>
                    <option value="debit">Debits (-)</option>
                  </select>
                  <select
                    value={txSort}
                    onChange={(e) => setTxSort(e.target.value as typeof txSort)}
                    className="px-3 py-2 rounded-xl bg-[#0d132b] border border-white/10 text-xs text-white"
                  >
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="amount_desc">Highest amount</option>
                  </select>
                  {visibleTxIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleSelectAll(visibleTxIds)}
                      className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                    >
                      {allTxPicked ? <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" /> : <Square className="w-3.5 h-3.5" />}
                      {allTxPicked ? 'Deselect' : `Select All (${visibleTxIds.length})`}
                    </button>
                  )}
                  {selectedTxIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Permanently delete ${selectedTxIds.length} transaction record${selectedTxIds.length === 1 ? '' : 's'}?`,
                          description:
                            'Permanently deletes the selected Star transaction log entries. User wallets, Star balances, and gifts remain completely untouched.',
                          confirmLabel: `Delete (${selectedTxIds.length})`,
                          onConfirm: async () => {
                            setBulkBusy(true);
                            try {
                              await batchDeleteDocs('starTransactions', selectedTxIds);
                              setSelectedIds(new Set());
                              setConfirmState(null);
                              showToast(`Deleted ${selectedTxIds.length} transaction record(s).`, 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setBulkBusy(false);
                            }
                          },
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Selected ({selectedTxIds.length})
                    </button>
                  )}
                  {txs.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: `Clear ${txs.length} transaction history record${txs.length === 1 ? '' : 's'}?`,
                          description:
                            'Permanently deletes all loaded Star transaction logs only. User wallets, Star balances, and gifts remain completely untouched.',
                          confirmLabel: 'Clear History',
                          onConfirm: async () => {
                            setBulkBusy(true);
                            try {
                              await batchDeleteDocs(
                                'starTransactions',
                                txs.map((t) => t.id)
                              );
                              setSelectedIds(new Set());
                              setConfirmState(null);
                              showToast(`Cleared ${txs.length} transaction record(s).`, 'success');
                              void loadAll();
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setBulkBusy(false);
                            }
                          },
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear History
                    </button>
                  )}
                </div>

                <div className="bg-[#0d132b] border border-white/8 rounded-2xl overflow-hidden divide-y divide-white/8">
                  {txSlice.length === 0 ? (
                    <p className="p-8 text-center text-sm text-zinc-400">No transactions match filters.</p>
                  ) : (
                    txSlice.map((t) => {
                      const usr = userMap.get(t.userId);
                      const isPicked = selectedIds.has(t.id);
                      return (
                        <div key={t.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleSelected(t.id)}
                              className="text-zinc-400 hover:text-white shrink-0"
                              aria-label={isPicked ? 'Deselect transaction' : 'Select transaction'}
                            >
                              {isPicked ? (
                                <CheckSquare className="w-4 h-4 text-[#8B5CF6]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                            <div className="min-w-0">
                              <p className="font-medium text-white truncate">{t.giftName || t.type}</p>
                              <p className="text-xs text-zinc-500 truncate">
                                {usr ? `@${usr.username}` : t.userId.slice(0, 14)} ·{' '}
                                <span className="capitalize">{t.type.replace(/_/g, ' ')}</span>
                                {t.type === 'admin_adjust' && t.counterpartyId ? ` · Admin ID: ${t.counterpartyId}` : ''} ·{' '}
                                {formatRelativeTime(t.createdAt)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span
                              className={`font-mono font-semibold tabular-nums ${
                                t.direction === 'credit' ? 'text-emerald-400' : 'text-yellow-400'
                              }`}
                            >
                              {t.direction === 'credit' ? '+' : '-'}{t.amount.toLocaleString()} ★
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: 'Permanently delete transaction record?',
                                  description:
                                    'Removes this log entry from transaction history. User wallet balances are NOT changed.',
                                  confirmLabel: 'Delete',
                                  onConfirm: async () => {
                                    setConfirmState(null);
                                    try {
                                      await deleteDoc(doc(db, 'starTransactions', t.id));
                                      showToast('Transaction record deleted.', 'success');
                                      void loadAll();
                                    } catch (err) {
                                      showToast(extractErrorMessage(err), 'error');
                                    }
                                  },
                                })
                              }
                              className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300"
                              title="Delete transaction record"
                              aria-label="Delete transaction record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {txTotalPages > 1 && (
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Page {txPage} of {txTotalPages}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={txPage <= 1}
                        onClick={() => setTxPage((p) => p - 1)}
                        className="px-3 py-1.5 rounded-lg bg-white/8 disabled:opacity-40 text-white"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={txPage >= txTotalPages}
                        onClick={() => setTxPage((p) => p + 1)}
                        className="px-3 py-1.5 rounded-lg bg-white/8 disabled:opacity-40 text-white"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ADMIN ACTIVITY & NOTIFICATIONS */}
          {tab === 'activity' && (() => {
            const allNotifIds = adminNotifs.map((n) => n.id);
            const selectedNotifIds = allNotifIds.filter((id) => selectedIds.has(id));
            const allNotifsPicked =
              allNotifIds.length > 0 && allNotifIds.every((id) => selectedIds.has(id));
            const unreadCount = adminNotifs.filter((n) => !n.read).length;

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm text-zinc-300">
                    <Bell className="w-4 h-4 text-[#8B5CF6]" />
                    <span>Admin Notifications & Activity ({adminNotifs.length})</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {unreadCount > 0 && profile?.uid && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await markAllNotificationsRead(profile.uid);
                            showToast('All notifications marked as read.', 'success');
                          } catch (err) {
                            showToast(extractErrorMessage(err), 'error');
                          }
                        }}
                        className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Mark all read
                      </button>
                    )}
                    {allNotifIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleSelectAll(allNotifIds)}
                        className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        {allNotifsPicked ? <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" /> : <Square className="w-3.5 h-3.5" />}
                        {allNotifsPicked ? 'Deselect' : `Select All (${allNotifIds.length})`}
                      </button>
                    )}
                    {selectedNotifIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: `Permanently delete ${selectedNotifIds.length} notification${selectedNotifIds.length === 1 ? '' : 's'}?`,
                            description:
                              'Removes the selected notifications from your admin activity log. Related user records are untouched.',
                            confirmLabel: `Delete (${selectedNotifIds.length})`,
                            onConfirm: async () => {
                              setBulkBusy(true);
                              try {
                                await deleteNotificationsBatch(selectedNotifIds);
                                setSelectedIds(new Set());
                                setConfirmState(null);
                                showToast(`Deleted ${selectedNotifIds.length} notification(s).`, 'success');
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setBulkBusy(false);
                              }
                            },
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Selected ({selectedNotifIds.length})
                      </button>
                    )}
                    {adminNotifs.length > 0 && profile?.uid && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: `Clear all ${adminNotifs.length} admin notifications?`,
                            description:
                              'Permanently deletes your admin notification and activity history. User accounts, requests, and transactions are untouched.',
                            confirmLabel: 'Clear All',
                            onConfirm: async () => {
                              setBulkBusy(true);
                              try {
                                await clearAllNotifications(profile.uid);
                                setSelectedIds(new Set());
                                setConfirmState(null);
                                showToast('Admin activity history cleared.', 'success');
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setBulkBusy(false);
                              }
                            },
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear All
                      </button>
                    )}
                  </div>
                </div>

                {adminNotifs.length === 0 ? (
                  <p className="text-sm text-zinc-400 bg-[#0d132b] border border-white/8 rounded-2xl p-8 text-center">
                    No admin notifications or activity records yet.
                  </p>
                ) : (
                  <div className="bg-[#0d132b] border border-white/8 rounded-2xl overflow-hidden divide-y divide-white/8">
                    {adminNotifs.map((n) => {
                      const isPicked = selectedIds.has(n.id);
                      return (
                        <div
                          key={n.id}
                          className={`p-4 flex items-start justify-between gap-3 ${
                            !n.read ? 'bg-[#8B5CF6]/5' : ''
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleSelected(n.id)}
                              className="mt-0.5 text-zinc-400 hover:text-white shrink-0"
                              aria-label={isPicked ? 'Deselect notification' : 'Select notification'}
                            >
                              {isPicked ? (
                                <CheckSquare className="w-4 h-4 text-[#8B5CF6]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-semibold text-white">{n.title}</p>
                                {!n.read && (
                                  <span className="w-2 h-2 rounded-full bg-[#8B5CF6]" aria-label="Unread" />
                                )}
                              </div>
                              <p className="text-xs text-zinc-400 mt-0.5">{n.body}</p>
                              <p className="text-[11px] text-zinc-500 mt-1">
                                @{userMap.get(n.actorId)?.username || n.actorUsername} · {formatRelativeTime(n.createdAt)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: 'Delete notification?',
                                description: `Permanently delete "${n.title}" from your admin activity log.`,
                                confirmLabel: 'Delete',
                                onConfirm: async () => {
                                  setConfirmState(null);
                                  try {
                                    await deleteNotification(n.id);
                                    showToast('Notification deleted.', 'success');
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  }
                                },
                              })
                            }
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 shrink-0"
                            title="Delete notification"
                            aria-label="Delete notification"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </>
      )}

      {/* ADD / EDIT GIFT MODAL */}
      {giftModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveGift}
            className="w-full max-w-lg bg-[#0f1632] border border-white/10 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">
                {editingGift ? `Edit Gift: ${editingGift.name}` : 'Add New Gift'}
              </h2>
              <button type="button" onClick={() => setGiftModalOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-4 p-3 rounded-xl bg-[#080d1e] border border-white/8">
              {giftImagePreviewUrl ? (
                <img
                  src={giftImagePreviewUrl}
                  alt={giftName || 'Selected gift preview'}
                  className="w-16 h-16 rounded-xl object-cover shrink-0 border border-[#8B5CF6]/60"
                />
              ) : (
                <GiftVisual
                  imageKey={giftImageKey}
                  imageUrl={giftImageUrl}
                  name={giftName || 'Preview'}
                  className="w-16 h-16 rounded-xl shrink-0"
                />
              )}
              <div className="text-xs text-zinc-400 min-w-0">
                <p className="font-medium text-white truncate">{giftName || 'Gift preview'}</p>
                <p className="text-yellow-400 font-mono font-semibold">{Number(giftPrice || 0).toLocaleString()} ★</p>
                {giftImageFile && (
                  <p className="text-emerald-400 mt-0.5 truncate">
                    Ready to upload: {giftImageFile.name} ({formatBytes(giftImageFile.size)})
                  </p>
                )}
              </div>
            </div>

            {giftUploadProgress !== null && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Uploading gift image...</span>
                  <span className="font-mono tabular-nums text-[#8B5CF6]">{giftUploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full ember-gradient transition-all duration-200"
                    style={{ width: `${giftUploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {giftFormError && (
              <div className="rounded-xl bg-[#FF3030]/10 border border-[#FF3030]/35 px-3.5 py-2.5 text-xs text-[#FF8A8A] leading-relaxed">
                {giftFormError}
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">Gift Name</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={giftName}
                  onChange={(e) => setGiftName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">Star Price</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={1000000}
                  value={giftPrice}
                  onChange={(e) => setGiftPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-zinc-300">Description</label>
              <textarea
                rows={2}
                maxLength={240}
                value={giftDesc}
                onChange={(e) => setGiftDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white resize-none"
              />
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">Category</label>
                <select
                  value={giftCategory}
                  onChange={(e) => setGiftCategory(e.target.value as GiftCategory)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-xs text-white"
                >
                  <option value="classic">Classic</option>
                  <option value="luxury">Luxury</option>
                  <option value="chill_flames">Chill Flames</option>
                  <option value="exclusive">Exclusive</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">Rarity</label>
                <select
                  value={giftRarity}
                  onChange={(e) => setGiftRarity(e.target.value as GiftRarity)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-xs text-white"
                >
                  <option value="common">Common</option>
                  <option value="rare">Rare</option>
                  <option value="epic">Epic</option>
                  <option value="legendary">Legendary</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-300">Fallback Artwork</label>
                <select
                  value={giftImageKey}
                  onChange={(e) => setGiftImageKey(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-xs text-white"
                >
                  {IMAGE_KEY_OPTIONS.map((k) => (
                    <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-zinc-300 block">Custom Image Upload or URL</label>
              <input
                ref={giftFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif"
                onChange={handleGiftFileSelect}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingGift}
                  onClick={() => giftFileRef.current?.click()}
                  className="flex-1 px-3 py-2.5 rounded-xl border border-dashed border-white/20 hover:border-[#8B5CF6]/60 bg-[#080d1e] text-xs text-zinc-300 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Upload className="w-4 h-4 text-[#8B5CF6]" />
                  {giftImageFile ? giftImageFile.name : 'Upload gift image (JPG, PNG, WebP, GIF, max 5 MB)'}
                </button>
                {giftImageFile && (
                  <button
                    type="button"
                    disabled={savingGift}
                    onClick={() => {
                      setGiftImageFile(null);
                      setGiftFormError('');
                      if (giftFileRef.current) giftFileRef.current.value = '';
                    }}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-zinc-300"
                    title="Clear selected file"
                    aria-label="Clear selected file"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <input
                type="url"
                value={giftImageUrl}
                onChange={(e) => setGiftImageUrl(e.target.value)}
                placeholder="Or paste image URL (https://...)"
                className="w-full px-3 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-xs text-white placeholder-zinc-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-1">
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={giftActive}
                  onChange={(e) => setGiftActive(e.target.checked)}
                  className="accent-[#8B5CF6]"
                />
                Enabled in Marketplace
              </label>
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={giftPremiumOnly}
                  onChange={(e) => setGiftPremiumOnly(e.target.checked)}
                  className="accent-[#8B5CF6]"
                />
                Premium Members Only
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={savingGift}
                onClick={() => {
                  setGiftImageFile(null);
                  setGiftUploadProgress(null);
                  setGiftFormError('');
                  setGiftModalOpen(false);
                }}
                className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingGift}
                className="px-5 py-2 rounded-xl ember-gradient text-sm font-semibold text-white disabled:opacity-50"
              >
                {savingGift
                  ? giftUploadProgress !== null && giftUploadProgress < 100
                    ? `Uploading ${giftUploadProgress}%...`
                    : 'Saving...'
                  : editingGift
                  ? 'Save Changes'
                  : 'Add Gift'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REMOVE USER FROM WEBSITE REASON MODAL */}
      {suspendReasonTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const target = suspendReasonTarget;
              const reason = suspendReason;
              setSuspendReasonTarget(null);
              await setAccountSuspended(target, true, reason);
            }}
            className="w-full max-w-md bg-[#0f1632] border border-[#FF3030]/35 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">
                Remove @{suspendReasonTarget.username}
              </h2>
              <button
                type="button"
                onClick={() => setSuspendReasonTarget(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              This removes the account from discovery, search, New Chat, and blocks protected actions. Their profile and history remain intact so you can restore them anytime.
            </p>
            <div className="space-y-1.5">
              <label htmlFor="susp-reason" className="text-xs text-zinc-300">
                Reason (optional)
              </label>
              <textarea
                id="susp-reason"
                rows={2}
                maxLength={300}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Reason shown to the user..."
                className="w-full px-3 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white resize-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSuspendReasonTarget(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FF3030] text-sm font-semibold text-white"
              >
                Remove from Website
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PAYMENT PROOF IMAGE PREVIEW MODAL */}
      {previewProof && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-2xl w-full bg-[#0f1632] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-white">{previewProof.title}</p>
              <button
                type="button"
                onClick={() => setPreviewProof(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={previewProof.url}
              alt={previewProof.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-[70vh] object-contain rounded-xl bg-black"
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        loading={bulkBusy}
        onCancel={() => {
          if (!bulkBusy) setConfirmState(null);
        }}
        onConfirm={() => {
          if (confirmState) void confirmState.onConfirm();
        }}
      />
    </div>
  );
}
