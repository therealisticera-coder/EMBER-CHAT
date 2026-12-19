import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Edit3,
  Flag,
  Flame,
  Gift,
  Megaphone,
  MessageCircle,
  Phone,
  Save,
  Video,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { Avatar, UserBadges } from '../components/Avatar';
import { GiftVisual } from '../components/GiftVisual';
import { useAuth } from '../contexts/AuthContext';
import { useCall } from '../contexts/CallContext';
import { useToast } from '../contexts/ToastContext';
import { ensureDirectChat } from '../services/chat';
import { submitReport } from '../services/social';
import type { ChannelRecord, ThemeId, UserGift, UserProfile } from '../types';
import { extractErrorMessage, formatRelativeTime, safeUrl } from '../utils/format';

interface ProfilePageProps {
  viewingUser?: UserProfile | null;
  onClearViewing?: () => void;
  onOpenChat: (chatId: string, peerUid: string) => void;
}

const THEME_OPTIONS: { id: ThemeId; label: string; className: string }[] = [
  { id: 'obsidian', label: 'Obsidian', className: 'from-zinc-900 to-[#0d0d0d]' },
  { id: 'ember', label: 'Ember Glow', className: 'from-[#FF6A00]/30 via-[#1a0f0a] to-[#0d0d0d]' },
  { id: 'crimson', label: 'Crimson Pulse', className: 'from-[#FF3030]/28 via-[#190909] to-[#0d0d0d]' },
  { id: 'midnight', label: 'Midnight Blue', className: 'from-[#3B9EFF]/25 via-[#09131e] to-[#0d0d0d]' },
  { id: 'solar', label: 'Solar Amber', className: 'from-amber-500/25 via-[#1c1408] to-[#0d0d0d]' },
];

export function ProfilePage({ viewingUser, onClearViewing, onOpenChat }: ProfilePageProps) {
  const { profile: myProfile } = useAuth();
  const { startCall } = useCall();
  const { showToast } = useToast();

  const target = viewingUser || myProfile;
  const isMe = Boolean(target && myProfile && target.uid === myProfile.uid);

  const [gifts, setGifts] = useState<UserGift[]>([]);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [photoURL, setPhotoURL] = useState('');
  const [theme, setTheme] = useState<ThemeId>('ember');
  const [saving, setSaving] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or abuse');
  const [reportDetails, setReportDetails] = useState('');

  useEffect(() => {
    if (!target) return;
    setDisplayName(target.displayName);
    setBio(target.bio);
    setPhotoURL(target.photoURL);
    setTheme(target.theme);

    let active = true;
    const load = async () => {
      try {
        const [gSnap, cSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'userGifts'),
              where('recipientId', '==', target.uid),
              orderBy('createdAt', 'desc'),
              limit(24)
            )
          ),
          getDocs(
            query(
              collection(db, 'channels'),
              where('creatorId', '==', target.uid),
              where('isPrivate', '==', false),
              limit(12)
            )
          ),
        ]);
        if (!active) return;
        setGifts(gSnap.docs.map((d) => d.data() as UserGift));
        setChannels(cSnap.docs.map((d) => d.data() as ChannelRecord));
      } catch (err) {
        console.warn('Profile extras load warning:', err);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [target?.uid]);

  if (!target) return null;

  const activeTheme = THEME_OPTIONS.find((t) => t.id === target.theme) || THEME_OPTIONS[1];

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!myProfile) return;
    setSaving(true);
    try {
      const cleanUrl = photoURL.trim() ? safeUrl(photoURL.trim()) : '';
      if (photoURL.trim() && !cleanUrl) {
        throw new Error('Avatar URL must start with https:// or http://');
      }
      await updateDoc(doc(db, 'users', myProfile.uid), {
        displayName: displayName.trim().slice(0, 60) || myProfile.displayName,
        bio: bio.trim().slice(0, 300),
        photoURL: cleanUrl,
        theme,
        updatedAt: serverTimestamp(),
      });
      setEditing(false);
      showToast('Profile updated.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMessage = async () => {
    if (!myProfile || isMe) return;
    try {
      const chatId = await ensureDirectChat(myProfile, target);
      onOpenChat(chatId, target.uid);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!myProfile || isMe) return;
    try {
      await submitReport({
        reporter: myProfile,
        target,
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
            <Avatar src={target.photoURL} name={target.displayName} size="xl" online={target.online} showOnline />
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-bold text-white">{target.displayName}</h1>
                <UserBadges isVerified={target.isVerified} isPremium={target.isPremium} size="md" />
              </div>
              <p className="text-sm text-zinc-300">
                @{target.username} · {target.online ? 'Online' : `Last seen ${formatRelativeTime(target.lastSeen)}`}
              </p>
              <div className="flex items-center gap-3 text-xs text-zinc-400 pt-1 flex-wrap">
                {target.isVerified && (
                  <span className="inline-flex items-center gap-1 text-[#3B9EFF]">
                    <BadgeCheck className="w-3.5 h-3.5" />
                    TEAM EMBER Verified
                  </span>
                )}
                {target.isPremium && (
                  <span className="inline-flex items-center gap-1 text-[#FF6A00]">
                    <Flame className="w-3.5 h-3.5" />
                    EMBER PREMIUM
                  </span>
                )}
                {target.profilePrivacy === 'private' && <span>Private Account</span>}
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
                  onClick={() => void handleMessage()}
                  className="px-4 py-2 rounded-xl ember-gradient text-sm font-semibold text-white inline-flex items-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  Message
                </button>
                <button
                  type="button"
                  onClick={() => void startCall(target, 'audio')}
                  className="p-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white"
                  title="Audio call"
                  aria-label="Audio call"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void startCall(target, 'video')}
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

        {target.bio && <p className="text-sm text-zinc-200 leading-relaxed max-w-2xl">{target.bio}</p>}

        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-white/10">
          <div>
            <p className="text-xl font-bold text-white font-mono tabular-nums">{target.followersCount}</p>
            <p className="text-xs text-zinc-400">Followers</p>
          </div>
          <div>
            <p className="text-xl font-bold text-white font-mono tabular-nums">{target.followingCount}</p>
            <p className="text-xs text-zinc-400">Following</p>
          </div>
          <div>
            <p className="text-xl font-bold text-white font-mono tabular-nums">{target.friendsCount}</p>
            <p className="text-xs text-zinc-400">Friends</p>
          </div>
          <div>
            <p className="text-xl font-bold text-white font-mono tabular-nums">{target.giftsReceivedCount}</p>
            <p className="text-xs text-zinc-400">Gifts Received</p>
          </div>
        </div>
      </section>

      {/* Edit Profile Form */}
      {isMe && editing && (
        <form
          onSubmit={handleSave}
          className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4"
        >
          <h2 className="text-lg font-semibold text-white">Edit Profile</h2>
          <div className="grid sm:grid-cols-2 gap-4">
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="prof-photo" className="text-xs font-medium text-zinc-300">
                Profile Picture URL (https://)
              </label>
              <input
                id="prof-photo"
                type="url"
                value={photoURL}
                onChange={(e) => setPhotoURL(e.target.value)}
                placeholder="https://example.com/avatar.jpg"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white"
              />
            </div>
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
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white resize-none"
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
                    theme === t.id ? 'border-[#FF6A00] text-white' : 'border-white/10 text-zinc-300'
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
              onClick={() => setEditing(false)}
              className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300 hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl ember-gradient text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}

      {/* Received Gifts Showcase */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Received Gifts Showcase</h2>
        {gifts.length === 0 ? (
          <div className="bg-[#111111] border border-white/8 rounded-2xl p-8 text-center space-y-2">
            <Gift className="w-8 h-8 text-zinc-600 mx-auto" />
            <p className="text-sm text-zinc-300">No gifts showcased yet</p>
            <p className="text-xs text-zinc-500">Collectible gifts sent via Stars &amp; Gifts appear here.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {gifts.map((g) => (
              <div
                key={g.id}
                className="group bg-[#111111] border border-white/8 rounded-2xl overflow-hidden flex flex-col"
              >
                <GiftVisual
                  imageKey={g.imageKey}
                  imageUrl={g.imageUrl}
                  name={g.giftName}
                  className="aspect-square w-full"
                />
                <div className="p-3 space-y-1">
                  <p className="text-sm font-semibold text-white truncate">{g.giftName}</p>
                  <p className="text-xs text-zinc-500 truncate">
                    From {g.isAnonymous ? 'Anonymous' : `@${g.senderUsername}`}
                  </p>
                  {g.message && <p className="text-xs text-zinc-300 line-clamp-2 italic">"{g.message}"</p>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* User Public Channels */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Public Channels</h2>
        {channels.length === 0 ? (
          <p className="text-xs text-zinc-500 bg-[#111111] border border-white/8 rounded-xl p-5">
            No public channels published by @{target.username}.
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {channels.map((c) => (
              <div
                key={c.id}
                className="bg-[#111111] border border-white/8 rounded-xl p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{c.name}</p>
                  <p className="text-xs text-zinc-500">
                    @{c.username} · {c.subscriberCount} subscribers
                  </p>
                </div>
                <Megaphone className="w-4 h-4 text-[#FF6A00] shrink-0" />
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
            className="w-full max-w-md bg-[#121212] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Report @{target.username}</h3>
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
                className="w-full px-3 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white"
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
                className="w-full px-3 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white resize-none"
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
    </div>
  );
}
