import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { updateProfile } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Camera,
  Check,
  CheckSquare,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Gift,
  Megaphone,
  MessageCircle,
  Phone,
  Save,
  Square,
  Trash2,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { auth, db } from '../firebase/config';
import { Avatar, UserBadges } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useCall } from '../contexts/CallContext';
import { useToast } from '../contexts/ToastContext';
import { useNow, usePresenceMap, useUserProfilesByIds } from '../hooks/usePresence';
import { ensureDirectChat } from '../services/chat';
import {
  batchSetGiftProfileVisibility,
  setGiftProfileVisibility,
} from '../services/history';
import { uploadProfileImage } from '../services/profile';
import {
  acceptFollowRequest,
  followUser,
  submitReport,
  unfollowUser,
} from '../services/social';
import type { ChannelRecord, FollowEdge, ThemeId, UserGift, UserProfile } from '../types';
import { extractErrorMessage, formatBytes, makeEdgeId, makePairId } from '../utils/format';
import { canViewPresence, formatLastSeenStatus, isPresenceActive } from '../utils/presence';
import { validateImageFile } from '../utils/storageUpload';

interface ProfilePageProps {
  viewingUser?: UserProfile | null;
  onClearViewing?: () => void;
  onOpenChat: (chatId: string, peerUid: string) => void;
}

const THEME_OPTIONS: { id: ThemeId; label: string; className: string }[] = [
  { id: 'obsidian', label: 'Obsidian', className: 'from-zinc-900 to-[#0d0d0d]' },
  { id: 'ember', label: 'Ember Glow', className: 'from-[#8B5CF6]/30 via-[#1a0f0a] to-[#0d0d0d]' },
  { id: 'crimson', label: 'Crimson Pulse', className: 'from-[#FF3030]/28 via-[#190909] to-[#0d0d0d]' },
  { id: 'midnight', label: 'Midnight Blue', className: 'from-[#3B9EFF]/25 via-[#09131e] to-[#0d0d0d]' },
  { id: 'solar', label: 'Solar Amber', className: 'from-amber-500/25 via-[#1c1408] to-[#0d0d0d]' },
];

export function ProfilePage({ viewingUser, onClearViewing, onOpenChat }: ProfilePageProps) {
  const { profile: myProfile, isAdmin } = useAuth();
  const { startCall } = useCall();
  const { showToast } = useToast();
  const nowMs = useNow(30_000);

  const target = viewingUser || myProfile;
  const isMe = Boolean(target && myProfile && target.uid === myProfile.uid);
  const [isFriend, setIsFriend] = useState(false);
  const [liveTarget, setLiveTarget] = useState<UserProfile | null>(null);
  const [outgoingFollow, setOutgoingFollow] = useState<FollowEdge | null>(null);
  const [incomingFollow, setIncomingFollow] = useState<FollowEdge | null>(null);
  const [followBusy, setFollowBusy] = useState(false);

  const activeTarget = !isMe && liveTarget && target && liveTarget.uid === target.uid ? liveTarget : target;

  const presenceIds = activeTarget?.uid ? [activeTarget.uid] : [];
  const presenceMap = usePresenceMap(presenceIds, Boolean(activeTarget?.uid));
  const targetPresence = activeTarget?.uid ? presenceMap[activeTarget.uid] : null;
  const canShowStatus = canViewPresence({
    viewerUid: myProfile?.uid,
    isAdmin,
    targetUid: activeTarget?.uid,
    presence: targetPresence,
    isFriend,
  });
  const statusText = canShowStatus ? formatLastSeenStatus(targetPresence, nowMs) : '';

  const [gifts, setGifts] = useState<UserGift[]>([]);
  const [giftsLoaded, setGiftsLoaded] = useState(false);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const giftSenderIds = useMemo(
    () => gifts.filter((g) => !g.isAnonymous && g.senderId).map((g) => g.senderId),
    [gifts]
  );
  const giftSenderMap = useUserProfilesByIds(giftSenderIds, giftSenderIds.length > 0);
  const [giftSelectMode, setGiftSelectMode] = useState(false);
  const [selectedGiftIds, setSelectedGiftIds] = useState<Set<string>>(new Set());
  const [showHiddenGifts, setShowHiddenGifts] = useState(false);
  const [giftActionBusy, setGiftActionBusy] = useState(false);
  const [giftConfirm, setGiftConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [theme, setTheme] = useState<ThemeId>('ember');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarMime, setAvatarMime] = useState<string>('');
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string>('');
  const [removeCurrentAvatar, setRemoveCurrentAvatar] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [avatarError, setAvatarError] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const lastReconciledCountRef = useRef<string>('');

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or abuse');
  const [reportDetails, setReportDetails] = useState('');

  useEffect(() => {
    if (!myProfile?.uid || !target?.uid || isMe) {
      setIsFriend(false);
      setLiveTarget(null);
      setOutgoingFollow(null);
      setIncomingFollow(null);
      return;
    }
    let active = true;
    getDoc(doc(db, 'friendships', makePairId(myProfile.uid, target.uid)))
      .then((snap) => {
        if (active) setIsFriend(snap.exists());
      })
      .catch(() => {
        if (active) setIsFriend(false);
      });

    const unsubUser = onSnapshot(
      doc(db, 'users', target.uid),
      (snap) => {
        if (snap.exists()) {
          setLiveTarget(snap.data() as UserProfile);
        }
      },
      () => {
        // Keep existing snapshot if live subscription fails
      }
    );

    const unsubOut = onSnapshot(
      doc(db, 'follows', makeEdgeId(myProfile.uid, target.uid)),
      (snap) => {
        if (snap.exists()) {
          setOutgoingFollow({ id: snap.id, ...(snap.data() as Omit<FollowEdge, 'id'>) });
        } else {
          setOutgoingFollow(null);
        }
      },
      () => {
        setOutgoingFollow(null);
      }
    );

    const unsubIn = onSnapshot(
      doc(db, 'follows', makeEdgeId(target.uid, myProfile.uid)),
      (snap) => {
        if (snap.exists()) {
          setIncomingFollow({ id: snap.id, ...(snap.data() as Omit<FollowEdge, 'id'>) });
        } else {
          setIncomingFollow(null);
        }
      },
      () => {
        setIncomingFollow(null);
      }
    );

    return () => {
      active = false;
      unsubUser();
      unsubOut();
      unsubIn();
    };
  }, [myProfile?.uid, target?.uid, isMe]);

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(avatarFile);
    setAvatarPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [avatarFile]);

  useEffect(() => {
    if (!target) return;
    setDisplayName(target.displayName);
    setBio(target.bio);
    setTheme(target.theme);
    setAvatarFile(null);
    setAvatarMime('');
    setRemoveCurrentAvatar(false);
    setUploadProgress(null);
    setAvatarError('');
    setGiftSelectMode(false);
    setSelectedGiftIds(new Set());
    setShowHiddenGifts(false);

    setGiftsLoaded(false);
    setGifts([]);

    const canViewGiftDocs = isMe || isAdmin;
    const unsubGifts = canViewGiftDocs
      ? onSnapshot(
          query(
            collection(db, 'userGifts'),
            where('recipientId', '==', target.uid),
            orderBy('createdAt', 'desc'),
            limit(200)
          ),
          (snap) => {
            const unique = new Map<string, UserGift>();
            snap.docs.forEach((d) => {
              const data = d.data() as UserGift;
              const id = data.id || d.id;
              unique.set(id, { ...data, id });
            });
            setGifts(Array.from(unique.values()));
            setGiftsLoaded(true);
          },
          (err) => {
            console.warn('Profile gifts stream warning:', err);
          }
        )
      : () => {};

    let active = true;
    getDocs(
      query(
        collection(db, 'channels'),
        where('creatorId', '==', target.uid),
        where('isPrivate', '==', false),
        limit(12)
      )
    )
      .then((cSnap) => {
        if (!active) return;
        setChannels(cSnap.docs.map((d) => d.data() as ChannelRecord));
      })
      .catch((err) => {
        console.warn('Profile channels load warning:', err);
      });

    return () => {
      active = false;
      unsubGifts();
    };
  }, [target?.uid, isMe, isAdmin]);

  const visibleGiftCount = useMemo(
    () => gifts.filter((g) => g.hiddenFromProfile !== true).length,
    [gifts]
  );

  // Keep own stored giftsReceivedCount reconciled with actual visible gifts (skip no-op writes)
  useEffect(() => {
    if (!isMe || !myProfile?.uid || !giftsLoaded || gifts.length >= 200) return;
    if (myProfile.isSuspended) return;
    const key = `${myProfile.uid}:${visibleGiftCount}`;
    if (myProfile.giftsReceivedCount === visibleGiftCount) {
      lastReconciledCountRef.current = key;
      return;
    }
    if (lastReconciledCountRef.current === key) return;
    lastReconciledCountRef.current = key;
    void updateDoc(doc(db, 'users', myProfile.uid), {
      giftsReceivedCount: visibleGiftCount,
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // Allow retry on next snapshot/refresh if offline or transient error
      lastReconciledCountRef.current = '';
    });
  }, [isMe, myProfile?.uid, myProfile?.isSuspended, myProfile?.giftsReceivedCount, giftsLoaded, gifts.length, visibleGiftCount]);

  if (!activeTarget) return null;

  const activeTheme = THEME_OPTIONS.find((t) => t.id === activeTarget.theme) || THEME_OPTIONS[1];

  const resetAvatarPicker = () => {
    setAvatarFile(null);
    setAvatarMime('');
    setAvatarError('');
    setUploadProgress(null);
    if (avatarInputRef.current) avatarInputRef.current.value = '';
  };

  const handleAvatarFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setAvatarError('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const mime = validateImageFile(file, {
        allowGif: false,
        maxBytes: 5 * 1024 * 1024,
        label: 'Profile picture',
      });
      setAvatarFile(file);
      setAvatarMime(mime);
      setRemoveCurrentAvatar(false);
    } catch (err) {
      setAvatarFile(null);
      setAvatarMime('');
      setAvatarError(extractErrorMessage(err));
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!myProfile) return;
    setSaving(true);
    setAvatarError('');
    setUploadProgress(null);
    try {
      let nextPhotoURL = removeCurrentAvatar ? '' : myProfile.photoURL || '';
      if (avatarFile) {
        validateImageFile(avatarFile, {
          allowGif: false,
          maxBytes: 5 * 1024 * 1024,
          label: 'Profile picture',
        });
        setUploadProgress(0);
        try {
          nextPhotoURL = await uploadProfileImage(avatarFile, (pct) => {
            setUploadProgress(pct);
          });
        } catch (uploadErr) {
          const friendly = extractErrorMessage(uploadErr);
          setAvatarError(friendly);
          throw new Error(friendly);
        }
      }

      await updateDoc(doc(db, 'users', myProfile.uid), {
        displayName: displayName.trim().slice(0, 60) || myProfile.displayName,
        bio: bio.trim().slice(0, 300),
        photoURL: nextPhotoURL,
        theme,
        updatedAt: serverTimestamp(),
      });

      if (auth.currentUser && (avatarFile || removeCurrentAvatar)) {
        try {
          await updateProfile(auth.currentUser, { photoURL: nextPhotoURL || null });
        } catch {
          // Firestore profile already updated; auth metadata sync is best-effort
        }
      }

      resetAvatarPicker();
      setRemoveCurrentAvatar(false);
      setEditing(false);
      showToast('Profile updated.', 'success');
    } catch (err) {
      setUploadProgress(null);
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMessage = async () => {
    if (!myProfile || isMe) return;
    try {
      const chatId = await ensureDirectChat(myProfile, activeTarget);
      onOpenChat(chatId, activeTarget.uid);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleFollowToggle = async () => {
    if (!myProfile || isMe || followBusy) return;
    setFollowBusy(true);
    try {
      if (!outgoingFollow) {
        const status = await followUser(myProfile, activeTarget);
        showToast(
          status === 'pending' ? 'Follow request sent.' : `Following @${activeTarget.username}.`,
          'success'
        );
      } else {
        const wasActive = outgoingFollow.status === 'active';
        await unfollowUser(myProfile.uid, activeTarget.uid, wasActive);
        showToast(
          wasActive ? `Unfollowed @${activeTarget.username}.` : 'Follow request canceled.',
          'success'
        );
      }
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleAcceptIncomingFollow = async () => {
    if (!myProfile || isMe || followBusy) return;
    setFollowBusy(true);
    try {
      await acceptFollowRequest(myProfile, activeTarget.uid);
      showToast('Follow request accepted.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleRejectIncomingFollow = async () => {
    if (!myProfile || isMe || followBusy) return;
    setFollowBusy(true);
    try {
      await unfollowUser(activeTarget.uid, myProfile.uid, false);
      showToast('Follow request rejected.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!myProfile || isMe) return;
    try {
      await submitReport({
        reporter: myProfile,
        target: activeTarget,
        reason: reportReason,
        details: reportDetails,
      });
      setReportOpen(false);
      setReportDetails('');
      showToast('Report submitted to @TEAMEMBER.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {viewingUser && onClearViewing && (
        <button
          type="button"
          onClick={onClearViewing}
          className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to my profile
        </button>
      )}

      {/* Profile Hero Card */}
      <section className={`rounded-2xl border border-white/10 bg-gradient-to-br ${activeTheme.className} p-6 sm:p-8 space-y-6`}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
            <Avatar
              src={activeTarget.photoURL}
              name={activeTarget.displayName}
              size="xl"
              online={canShowStatus && isPresenceActive(targetPresence, nowMs)}
              showOnline={canShowStatus}
            />
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-bold text-white">{activeTarget.displayName}</h1>
                <UserBadges isVerified={activeTarget.isVerified} isPremium={activeTarget.isPremium} size="md" />
              </div>
              <p className="text-sm text-zinc-300">
                @{activeTarget.username}
                {statusText ? ` · ${statusText}` : ''}
              </p>
              <div className="flex items-center gap-3 text-xs text-zinc-400 pt-1 flex-wrap">
                {activeTarget.isVerified && (
                  <span className="inline-flex items-center gap-1 text-[#3B9EFF]">
                    <BadgeCheck className="w-3.5 h-3.5" />
                    TEAM EMBER Verified
                  </span>
                )}
                {activeTarget.isPremium && (
                  <span className="inline-flex items-center gap-1 text-[#8B5CF6]">
                    <Flame className="w-3.5 h-3.5" />
                    EMBER PREMIUM
                  </span>
                )}
                {activeTarget.profilePrivacy === 'private' && <span>Private Account</span>}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isMe ? (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium text-white inline-flex items-center gap-2"
              >
                <Edit3 className="w-4 h-4" />
                {editing ? 'Close Editor' : 'Edit Profile'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={() => void handleFollowToggle()}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 transition-colors ${
                    !outgoingFollow
                      ? 'bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 text-[#8B5CF6]'
                      : outgoingFollow.status === 'pending'
                      ? 'bg-white/10 hover:bg-white/15 text-zinc-200'
                      : 'bg-white/10 hover:bg-white/15 text-white'
                  }`}
                >
                  {!outgoingFollow ? (
                    <>
                      <UserPlus className="w-4 h-4" />
                      Follow
                    </>
                  ) : outgoingFollow.status === 'pending' ? (
                    <>
                      <Check className="w-4 h-4" />
                      Requested
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-4 h-4" />
                      Following
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleMessage()}
                  className="px-4 py-2 rounded-xl ember-gradient text-sm font-semibold text-white inline-flex items-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  Message
                </button>
                <button
                  type="button"
                  onClick={() => void startCall(activeTarget, 'audio')}
                  className="p-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white"
                  title="Audio call"
                  aria-label="Audio call"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void startCall(activeTarget, 'video')}
                  className="p-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white"
                  title="Video call"
                  aria-label="Video call"
                >
                  <Video className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  className="p-2.5 rounded-xl bg-white/5 hover:bg-[#FF3030]/20 text-zinc-400 hover:text-[#FF5555]"
                  title="Report user"
                  aria-label="Report user"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {!isMe && incomingFollow?.status === 'pending' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-black/35 border border-white/10 px-4 py-3">
            <p className="text-xs sm:text-sm text-zinc-200">
              <span className="font-semibold text-white">@{activeTarget.username}</span> requested to follow you
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={followBusy}
                onClick={() => void handleAcceptIncomingFollow()}
                className="px-3.5 py-1.5 rounded-lg ember-gradient text-xs font-semibold text-white inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                Accept
              </button>
              <button
                type="button"
                disabled={followBusy}
                onClick={() => void handleRejectIncomingFollow()}
                className="px-3.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-200 inline-flex items-center gap-1 disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
                Reject
              </button>
            </div>
          </div>
        )}

        {activeTarget.bio && <p className="text-sm text-zinc-200 leading-relaxed max-w-2xl">{activeTarget.bio}</p>}

        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-white/10">
          <div>
            <p className="text-xl font-bold text-white font-mono tabular-nums">{activeTarget.followersCount}</p>
            <p className="text-xs text-zinc-400">Followers</p>
          </div>
          <div>
            <p className="text-xl font-bold text-white font-mono tabular-nums">{activeTarget.followingCount}</p>
            <p className="text-xs text-zinc-400">Following</p>
          </div>
          <div>
            <p className="text-xl font-bold text-white font-mono tabular-nums">{activeTarget.friendsCount}</p>
            <p className="text-xs text-zinc-400">Friends</p>
          </div>
          <div>
            <p className="text-xl font-bold text-white font-mono tabular-nums">
              {giftsLoaded ? visibleGiftCount : activeTarget.giftsReceivedCount}
            </p>
            <p className="text-xs text-zinc-400">Gifts Received</p>
          </div>
        </div>
      </section>

      {/* Edit Profile Form */}
      {isMe && editing && (
        <form
          onSubmit={handleSave}
          className="bg-[#0d132b] border border-white/10 rounded-2xl p-6 space-y-5"
        >
          <h2 className="text-lg font-semibold text-white">Edit Profile</h2>

          {/* Profile Picture Gallery Upload */}
          <div className="p-4 rounded-xl bg-[#080d1e] border border-white/10 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="relative shrink-0">
                {avatarPreviewUrl ? (
                  <img
                    src={avatarPreviewUrl}
                    alt="Selected profile preview"
                    className="w-20 h-20 rounded-full object-cover border-2 border-[#8B5CF6]"
                  />
                ) : removeCurrentAvatar ? (
                  <Avatar src="" name={displayName || myProfile?.displayName || 'User'} size="xl" />
                ) : (
                  <Avatar
                    src={myProfile?.photoURL || ''}
                    name={displayName || myProfile?.displayName || 'User'}
                    size="xl"
                  />
                )}
              </div>

              <div className="space-y-2 flex-1 min-w-0">
                <div>
                  <p className="text-xs font-medium text-zinc-200">Profile Picture</p>
                  <p className="text-[11px] text-zinc-500">
                    Choose a photo from your gallery or device (JPG, JPEG, PNG, WebP · max 5 MB).
                  </p>
                </div>

                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  onChange={handleAvatarFileChange}
                  className="hidden"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => avatarInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#8B5CF6]" />
                    {avatarFile
                      ? 'Choose Different Photo'
                      : myProfile?.photoURL && !removeCurrentAvatar
                      ? 'Replace Profile Picture'
                      : 'Upload Profile Picture'}
                  </button>

                  {avatarFile && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={resetAvatarPicker}
                      className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-zinc-300 inline-flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      Undo Selection
                    </button>
                  )}

                  {!avatarFile && myProfile?.photoURL && !removeCurrentAvatar && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setRemoveCurrentAvatar(true);
                        setAvatarError('');
                      }}
                      className="px-3 py-2 rounded-xl bg-[#FF3030]/10 hover:bg-[#FF3030]/20 text-xs text-[#FF6666] inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}

                  {removeCurrentAvatar && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setRemoveCurrentAvatar(false)}
                      className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-zinc-300"
                    >
                      Keep Current Photo
                    </button>
                  )}
                </div>

                {avatarFile && (
                  <p className="text-[11px] text-emerald-400 truncate">
                    Ready to upload: {avatarFile.name} ({formatBytes(avatarFile.size)})
                  </p>
                )}
              </div>
            </div>

            {uploadProgress !== null && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Uploading profile picture...</span>
                  <span className="font-mono tabular-nums text-[#8B5CF6]">{uploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full ember-gradient transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {avatarError && (
              <div className="rounded-xl bg-[#FF3030]/10 border border-[#FF3030]/30 px-3 py-2 text-xs text-[#FF8A8A] leading-relaxed">
                {avatarError}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="prof-name" className="text-xs font-medium text-zinc-300">
              Display Name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="prof-bio" className="text-xs font-medium text-zinc-300">
              Bio
            </label>
            <textarea
              id="prof-bio"
              rows={3}
              maxLength={300}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white resize-none"
            />
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-zinc-300">Profile Theme</span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  className={`p-2.5 rounded-xl border text-xs font-medium transition-colors bg-gradient-to-br ${t.className} ${
                    theme === t.id ? 'border-[#8B5CF6] text-white' : 'border-white/10 text-zinc-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                resetAvatarPicker();
                setRemoveCurrentAvatar(false);
                setDisplayName(myProfile?.displayName || '');
                setBio(myProfile?.bio || '');
                setTheme(myProfile?.theme || 'ember');
                setEditing(false);
              }}
              className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300 hover:bg-white/10 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl ember-gradient text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving
                ? uploadProgress !== null && uploadProgress < 100
                  ? `Uploading ${uploadProgress}%...`
                  : 'Saving...'
                : 'Save Changes'}
            </button>
          </div>
        </form>
      )}

      {/* Received Gifts Showcase */}
      {(() => {
        const displayedGifts = gifts.filter((g) => g.hiddenFromProfile !== true);
        const hiddenGifts = gifts.filter((g) => g.hiddenFromProfile === true);
        const allDisplayedSelected =
          displayedGifts.length > 0 && displayedGifts.every((g) => selectedGiftIds.has(g.id));

        const toggleSelectGift = (giftId: string) => {
          setSelectedGiftIds((prev) => {
            const next = new Set(prev);
            if (next.has(giftId)) next.delete(giftId);
            else next.add(giftId);
            return next;
          });
        };

        return (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-lg font-semibold text-white">
                  Received Gifts Showcase
                  {displayedGifts.length > 0 && (
                    <span className="ml-2 text-xs font-normal text-zinc-400">
                      ({displayedGifts.length})
                    </span>
                  )}
                </h2>
                {isMe && hiddenGifts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowHiddenGifts((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-medium text-zinc-300 inline-flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3 text-[#8B5CF6]" />
                    {showHiddenGifts ? 'Hide' : 'Show'} Hidden ({hiddenGifts.length})
                  </button>
                )}
              </div>

              {isMe && displayedGifts.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {giftSelectMode ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (allDisplayedSelected) {
                            setSelectedGiftIds(new Set());
                          } else {
                            setSelectedGiftIds(new Set(displayedGifts.map((g) => g.id)));
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        {allDisplayedSelected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[#8B5CF6]" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                        {allDisplayedSelected ? 'Deselect All' : 'Select All'}
                      </button>
                      <button
                        type="button"
                        disabled={selectedGiftIds.size === 0 || giftActionBusy}
                        onClick={() => {
                          const ids = Array.from(selectedGiftIds);
                          setGiftConfirm({
                            title: `Remove ${ids.length} gift${ids.length === 1 ? '' : 's'} from profile?`,
                            description:
                              'These gifts will be hidden from your profile showcase only. Your gift history, sender records, and Star transactions remain intact and you can restore them anytime.',
                            confirmLabel: 'Remove from Profile',
                            onConfirm: async () => {
                              setGiftConfirm(null);
                              setGiftActionBusy(true);
                              try {
                                await batchSetGiftProfileVisibility(ids, true, activeTarget.uid);
                                setSelectedGiftIds(new Set());
                                setGiftSelectMode(false);
                                showToast(
                                  `Removed ${ids.length} gift${ids.length === 1 ? '' : 's'} from your profile.`,
                                  'success'
                                );
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setGiftActionBusy(false);
                              }
                            },
                          });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-xs font-medium text-rose-200 inline-flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        Remove Selected ({selectedGiftIds.size})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setGiftSelectMode(false);
                          setSelectedGiftIds(new Set());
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
                          setGiftSelectMode(true);
                          setSelectedGiftIds(new Set());
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                        Select
                      </button>
                      <button
                        type="button"
                        disabled={giftActionBusy}
                        onClick={() => {
                          const ids = displayedGifts.map((g) => g.id);
                          setGiftConfirm({
                            title: `Clear all ${ids.length} gifts from profile?`,
                            description:
                              'Removes all displayed gifts from your profile showcase only. This does NOT delete your gift transaction history, sender records, or Star balances. You can restore hidden gifts anytime.',
                            confirmLabel: 'Clear Gifts',
                            onConfirm: async () => {
                              setGiftConfirm(null);
                              setGiftActionBusy(true);
                              try {
                                await batchSetGiftProfileVisibility(ids, true, activeTarget.uid);
                                setSelectedGiftIds(new Set());
                                showToast('All gifts removed from profile showcase.', 'success');
                              } catch (err) {
                                showToast(extractErrorMessage(err), 'error');
                              } finally {
                                setGiftActionBusy(false);
                              }
                            },
                          });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear Gifts
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {!isMe && !isAdmin ? (
              <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-8 text-center space-y-2">
                <Gift className="w-8 h-8 text-zinc-600 mx-auto" />
                <p className="text-sm text-zinc-300">Received gifts are private</p>
                <p className="text-xs text-zinc-500">
                  Only the recipient can view their received gift details.
                </p>
              </div>
            ) : displayedGifts.length === 0 ? (
              <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-8 text-center space-y-2">
                <Gift className="w-8 h-8 text-zinc-600 mx-auto" />
                <p className="text-sm text-zinc-300">
                  {hiddenGifts.length > 0 && isMe
                    ? 'All received gifts are currently hidden from your profile'
                    : 'No gifts showcased yet'}
                </p>
                <p className="text-xs text-zinc-500">
                  {hiddenGifts.length > 0 && isMe
                    ? 'Click "Show Hidden" above or manage your gift history in Stars & Gifts.'
                    : 'Collectible gifts sent via Stars & Gifts appear here.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {displayedGifts.map((g) => {
                  const selected = selectedGiftIds.has(g.id);
                  return (
                    <div
                      key={g.id}
                      onClick={giftSelectMode && isMe ? () => toggleSelectGift(g.id) : undefined}
                      className={`group relative bg-[#0d132b] border rounded-2xl overflow-hidden flex flex-col transition-colors ${
                        giftSelectMode && isMe ? 'cursor-pointer' : ''
                      } ${
                        selected
                          ? 'border-[#8B5CF6] ring-1 ring-[#8B5CF6]/50'
                          : 'border-white/8'
                      }`}
                    >
                      {isMe && giftSelectMode && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectGift(g.id);
                          }}
                          className="absolute top-2.5 left-2.5 z-10 w-6 h-6 rounded-md bg-black/75 border border-white/20 flex items-center justify-center text-white"
                          aria-label={selected ? `Deselect ${g.giftName}` : `Select ${g.giftName}`}
                        >
                          {selected ? (
                            <Check className="w-3.5 h-3.5 text-[#8B5CF6]" />
                          ) : null}
                        </button>
                      )}
                      <GiftVisual
                        imageKey={g.imageKey}
                        imageUrl={g.imageUrl}
                        name={g.giftName}
                        className="aspect-square w-full"
                      />
                      <div className="p-3 space-y-1 flex-1 flex flex-col">
                        <p className="text-sm font-semibold text-white truncate">{g.giftName}</p>
                        <p className="text-xs text-zinc-500 truncate">
                          From {g.isAnonymous ? 'Anonymous' : `@${giftSenderMap.get(g.senderId)?.username || g.senderUsername}`}
                        </p>
                        {g.message && <p className="text-xs text-zinc-300 line-clamp-2 italic">"{g.message}"</p>}
                        {isMe && !giftSelectMode && (
                          <button
                            type="button"
                            disabled={giftActionBusy}
                            onClick={() =>
                              setGiftConfirm({
                                title: `Remove "${g.giftName}" from profile?`,
                                description:
                                  'This removes the gift from your profile showcase only. Your gift history, sender records, and Star transactions are NOT deleted.',
                                confirmLabel: 'Remove from Profile',
                                onConfirm: async () => {
                                  setGiftConfirm(null);
                                  setGiftActionBusy(true);
                                  try {
                                    await setGiftProfileVisibility(g.id, true, activeTarget.uid);
                                    showToast(`Removed "${g.giftName}" from profile.`, 'success');
                                  } catch (err) {
                                    showToast(extractErrorMessage(err), 'error');
                                  } finally {
                                    setGiftActionBusy(false);
                                  }
                                },
                              })
                            }
                            className="mt-auto pt-2 text-[11px] font-medium text-zinc-400 hover:text-rose-300 inline-flex items-center gap-1 self-start disabled:opacity-40"
                          >
                            <EyeOff className="w-3 h-3" />
                            Remove from Profile
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Hidden Gifts Restore Drawer (Own Profile Only) */}
            {isMe && showHiddenGifts && hiddenGifts.length > 0 && (
              <div className="bg-[#080d1e] border border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Hidden from Profile ({hiddenGifts.length})
                    </h3>
                    <p className="text-xs text-zinc-500">
                      These gifts are still saved in your history and can be restored to your showcase anytime.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={giftActionBusy}
                    onClick={async () => {
                      setGiftActionBusy(true);
                      try {
                        await batchSetGiftProfileVisibility(
                          hiddenGifts.map((g) => g.id),
                          false,
                          activeTarget.uid
                        );
                        setShowHiddenGifts(false);
                        showToast('All hidden gifts restored to your profile.', 'success');
                      } catch (err) {
                        showToast(extractErrorMessage(err), 'error');
                      } finally {
                        setGiftActionBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#8B5CF6]/20 hover:bg-[#8B5CF6]/30 text-xs font-medium text-purple-200 inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Restore All
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {hiddenGifts.map((g) => (
                    <div
                      key={g.id}
                      className="bg-[#0d132b] border border-white/8 rounded-xl p-2.5 flex items-center gap-2.5"
                    >
                      <GiftVisual
                        imageKey={g.imageKey}
                        imageUrl={g.imageUrl}
                        name={g.giftName}
                        className="w-10 h-10 rounded-lg shrink-0 opacity-70"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-zinc-200 truncate">{g.giftName}</p>
                        <button
                          type="button"
                          disabled={giftActionBusy}
                          onClick={async () => {
                            setGiftActionBusy(true);
                            try {
                              await setGiftProfileVisibility(g.id, false, activeTarget.uid);
                              showToast(`Restored "${g.giftName}" to profile.`, 'success');
                            } catch (err) {
                              showToast(extractErrorMessage(err), 'error');
                            } finally {
                              setGiftActionBusy(false);
                            }
                          }}
                          className="text-[11px] text-[#8B5CF6] hover:underline disabled:opacity-40"
                        >
                          Restore
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        );
      })()}

      {/* User Public Channels */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Public Channels</h2>
        {channels.length === 0 ? (
          <p className="text-xs text-zinc-500 bg-[#0d132b] border border-white/8 rounded-xl p-5">
            No public channels published by @{activeTarget.username}.
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {channels.map((c) => (
              <div
                key={c.id}
                className="bg-[#0d132b] border border-white/8 rounded-xl p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{c.name}</p>
                  <p className="text-xs text-zinc-500">
                    @{c.username} · {c.subscriberCount} subscribers
                  </p>
                </div>
                <Megaphone className="w-4 h-4 text-[#8B5CF6] shrink-0" />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Report Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleReport}
            className="w-full max-w-md bg-[#0f1632] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Report @{activeTarget.username}</h3>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="rep-reason" className="text-xs font-medium text-zinc-300">
                Reason
              </label>
              <select
                id="rep-reason"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
              >
                <option>Harassment or abuse</option>
                <option>Spam or scam</option>
                <option>Impersonation</option>
                <option>Inappropriate content</option>
                <option>Privacy violation</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="rep-details" className="text-xs font-medium text-zinc-300">
                Details
              </label>
              <textarea
                id="rep-details"
                rows={3}
                maxLength={600}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Describe what happened..."
                className="w-full px-3 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white resize-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FF3030] text-sm font-semibold text-white"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(giftConfirm)}
        title={giftConfirm?.title || ''}
        description={giftConfirm?.description || ''}
        confirmLabel={giftConfirm?.confirmLabel || 'Confirm'}
        danger={giftConfirm?.danger ?? true}
        loading={giftActionBusy}
        onCancel={() => setGiftConfirm(null)}
        onConfirm={() => {
          if (giftConfirm) void giftConfirm.onConfirm();
        }}
      />
    </div>
  );
}
