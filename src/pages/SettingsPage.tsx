import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  Ban,
  Bell,
  Check,
  KeyRound,
  Loader2,
  LogOut,
  Palette,
  Pencil,
  Save,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../firebase/config';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { unblockUser } from '../services/social';
import {
  changeUsername,
  checkUsernameAvailability,
  normalizeUsernameInput,
  validateUsername,
  type UsernameAvailabilityStatus,
} from '../services/username';
import type { BlockEdge, PrivacyLevel, ProfilePrivacy, ThemeId, WallpaperId } from '../types';
import { extractErrorMessage } from '../utils/format';
import { getEffectiveShowLastSeen, getEffectiveVisibility } from '../utils/presence';

export function SettingsPage() {
  const {
    firebaseUser,
    profile,
    privateSettings,
    resetPassword,
    logout,
    deleteAccount,
  } = useAuth();
  const { showToast } = useToast();

  const [profilePrivacy, setProfilePrivacy] = useState<ProfilePrivacy>('public');
  const [lastSeenPrivacy, setLastSeenPrivacy] = useState<PrivacyLevel>('everyone');
  const [showLastSeen, setShowLastSeen] = useState(true);
  const [messagePrivacy, setMessagePrivacy] = useState<PrivacyLevel>('everyone');
  const [theme, setTheme] = useState<ThemeId>('ember');
  const [notificationSound, setNotificationSound] = useState(true);
  const [pushNotifications, setPushNotifications] = useState(true);
  const [readReceipts, setReadReceipts] = useState(true);
  const [profileVisitorsPrivacy, setProfileVisitorsPrivacy] = useState(false);
  const [chatWallpaper, setChatWallpaper] = useState<WallpaperId>('ember-grid');
  const [blocks, setBlocks] = useState<BlockEdge[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmClearBlocks, setConfirmClearBlocks] = useState(false);

  // Username editing state
  const [editingUsername, setEditingUsername] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<UsernameAvailabilityStatus>('idle');
  const [usernameFeedback, setUsernameFeedback] = useState('');
  const [savingUsername, setSavingUsername] = useState(false);

  useEffect(() => {
    if (profile) {
      setProfilePrivacy(profile.profilePrivacy);
      setLastSeenPrivacy(profile.lastSeenPrivacy);
      setShowLastSeen(getEffectiveShowLastSeen(profile));
      setMessagePrivacy(profile.messagePrivacy);
      setTheme(profile.theme);
    }
  }, [profile]);

  useEffect(() => {
    if (privateSettings) {
      setNotificationSound(privateSettings.notificationSound);
      setPushNotifications(privateSettings.pushNotifications);
      setReadReceipts(privateSettings.readReceipts);
      setProfileVisitorsPrivacy(privateSettings.profileVisitorsPrivacy);
      setChatWallpaper(privateSettings.chatWallpaper);
    }
  }, [privateSettings]);

  useEffect(() => {
    if (!profile?.uid) return;
    return onSnapshot(
      query(collection(db, 'blocks'), where('blockerId', '==', profile.uid)),
      (snap) => setBlocks(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BlockEdge, 'id'>) })))
    );
  }, [profile?.uid]);

  useEffect(() => {
    if (!editingUsername || !profile) return;
    const cleaned = normalizeUsernameInput(newUsername);
    if (!cleaned) {
      setUsernameStatus('invalid');
      setUsernameFeedback('Username is required.');
      return;
    }
    const validation = validateUsername(cleaned, profile.username);
    if (!validation.valid) {
      setUsernameStatus('invalid');
      setUsernameFeedback(validation.error || 'Invalid username format.');
      return;
    }
    if (cleaned === profile.username) {
      setUsernameStatus('current');
      setUsernameFeedback('This is your current username.');
      return;
    }
    if (cleaned.toLowerCase() === profile.username.toLowerCase()) {
      setUsernameStatus('case_only');
      setUsernameFeedback(`Update capitalization to @${cleaned}.`);
      return;
    }

    let cancelled = false;
    setUsernameStatus('checking');
    setUsernameFeedback('Checking availability...');
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(cleaned, profile.uid, profile.username).then((res) => {
        if (cancelled) return;
        setUsernameStatus(res.status);
        if (res.status === 'available') {
          setUsernameFeedback(`@${res.normalized} is available.`);
        } else if (res.status === 'case_only') {
          setUsernameFeedback(`Update capitalization to @${res.normalized}.`);
        } else if (res.status === 'current') {
          setUsernameFeedback('This is your current username.');
        } else {
          setUsernameFeedback(res.error || 'Unable to use this username.');
        }
      });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editingUsername, newUsername, profile]);

  const handleOpenUsernameEdit = () => {
    if (!profile) return;
    setNewUsername(profile.username);
    setUsernameStatus('current');
    setUsernameFeedback('This is your current username.');
    setEditingUsername(true);
  };

  const handleCancelUsernameEdit = () => {
    setEditingUsername(false);
    setNewUsername('');
    setUsernameStatus('idle');
    setUsernameFeedback('');
  };

  const handleSaveUsername = async () => {
    if (!profile) return;
    const validation = validateUsername(newUsername, profile.username);
    if (!validation.valid) {
      setUsernameStatus('invalid');
      setUsernameFeedback(validation.error || 'Invalid username.');
      return;
    }
    if (validation.normalized === profile.username) {
      handleCancelUsernameEdit();
      return;
    }
    if (usernameStatus === 'taken') {
      return;
    }
    setSavingUsername(true);
    try {
      const updated = await changeUsername({
        uid: profile.uid,
        currentUsername: profile.username,
        newRawUsername: validation.normalized,
      });
      setEditingUsername(false);
      setNewUsername('');
      setUsernameStatus('idle');
      setUsernameFeedback('');
      showToast(`Username updated to @${updated.username}.`, 'success');
    } catch (err) {
      const msg = extractErrorMessage(err);
      setUsernameStatus(msg.toLowerCase().includes('taken') ? 'taken' : 'error');
      setUsernameFeedback(msg);
      showToast(msg, 'error');
    } finally {
      setSavingUsername(false);
    }
  };

  const handleSave = async () => {
    if (!profile) return;
    setSaving(true);
    try {
      const effectiveVisibility = getEffectiveVisibility(showLastSeen, lastSeenPrivacy);
      await Promise.all([
        updateDoc(doc(db, 'users', profile.uid), {
          profilePrivacy,
          lastSeenPrivacy: effectiveVisibility,
          showLastSeen,
          ...(showLastSeen ? {} : { online: false }),
          messagePrivacy,
          theme,
          updatedAt: serverTimestamp(),
        }),
        setDoc(doc(db, 'presence', profile.uid), {
          uid: profile.uid,
          online: document.visibilityState === 'visible',
          showLastSeen,
          visibility: effectiveVisibility,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        updateDoc(doc(db, 'usersPrivate', profile.uid), {
          notificationSound,
          pushNotifications,
          readReceipts,
          profileVisitorsPrivacy,
          chatWallpaper,
          updatedAt: serverTimestamp(),
        }),
      ]);
      showToast('Settings saved.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Settings</h1>
          <p className="text-sm text-zinc-400">Account security, privacy, notifications, and chat defaults.</p>
        </div>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="px-4 py-2 rounded-xl ember-gradient text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>

      {/* Account */}
      <section className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#8B5CF6]" />
          Account
        </h2>
        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs text-zinc-500">Username</p>
            {editingUsername ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveUsername();
                }}
                className="mt-1.5 space-y-2"
              >
                <div className="flex items-center rounded-xl bg-[#080d1e] border border-white/15 focus-within:border-[#8B5CF6] transition-colors px-3">
                  <span className="text-zinc-500 select-none mr-1">@</span>
                  <input
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value.replace(/\s+/g, '').replace(/^@+/, ''))}
                    maxLength={24}
                    autoFocus
                    disabled={savingUsername}
                    placeholder="new_username"
                    aria-label="New username"
                    className="w-full py-2 bg-transparent text-sm text-white outline-none disabled:opacity-60"
                  />
                  {usernameStatus === 'checking' && (
                    <Loader2 className="w-4 h-4 text-zinc-400 animate-spin shrink-0" />
                  )}
                  {(usernameStatus === 'available' || usernameStatus === 'case_only') && (
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                  {(usernameStatus === 'taken' || usernameStatus === 'invalid' || usernameStatus === 'error') && (
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-zinc-500">
                  3–24 characters. Letters, numbers, and underscores only.
                </p>
                {usernameFeedback && (
                  <p
                    className={`text-xs ${
                      usernameStatus === 'available' || usernameStatus === 'case_only'
                        ? 'text-emerald-400'
                        : usernameStatus === 'taken' || usernameStatus === 'invalid' || usernameStatus === 'error'
                        ? 'text-rose-400'
                        : 'text-zinc-400'
                    }`}
                  >
                    {usernameFeedback}
                  </p>
                )}
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="submit"
                    disabled={
                      savingUsername ||
                      usernameStatus === 'checking' ||
                      usernameStatus === 'taken' ||
                      usernameStatus === 'invalid' ||
                      usernameStatus === 'current' ||
                      usernameStatus === 'idle' ||
                      usernameStatus === 'error'
                    }
                    className="px-3 py-1.5 rounded-lg ember-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-45"
                  >
                    {savingUsername ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        Save Changes
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelUsernameEdit}
                    disabled={savingUsername}
                    className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-300 inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <p className="text-white font-medium">@{profile?.username}</p>
                <button
                  type="button"
                  onClick={handleOpenUsernameEdit}
                  disabled={!profile || profile.isSuspended}
                  className="px-2 py-1 rounded-lg bg-white/8 hover:bg-white/14 text-xs text-zinc-200 inline-flex items-center gap-1 transition-colors disabled:opacity-40"
                  title="Edit Username"
                  aria-label="Edit Username"
                >
                  <Pencil className="w-3 h-3 text-[#8B5CF6]" />
                  Edit Username
                </button>
              </div>
            )}
          </div>
          <div>
            <p className="text-xs text-zinc-500">Email</p>
            <p className="text-white font-medium mt-0.5 truncate">{firebaseUser?.email}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={async () => {
            if (!firebaseUser?.email) return;
            try {
              await resetPassword(firebaseUser.email);
              showToast('Password reset email sent.', 'success');
            } catch (err) {
              showToast(extractErrorMessage(err), 'error');
            }
          }}
          className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white"
        >
          Send Password Reset Email
        </button>
      </section>

      {/* Privacy */}
      <section className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#8B5CF6]" />
          Privacy Controls
        </h2>
        <div className="grid sm:grid-cols-3 gap-4">
          <label className="space-y-1.5 text-xs">
            <span className="text-zinc-400">Profile Visibility</span>
            <select
              value={profilePrivacy}
              onChange={(e) => setProfilePrivacy(e.target.value as ProfilePrivacy)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            >
              <option value="public">Public</option>
              <option value="private">Private (approve followers)</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs">
            <span className="text-zinc-400">Who can message me</span>
            <select
              value={messagePrivacy}
              onChange={(e) => setMessagePrivacy(e.target.value as PrivacyLevel)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            >
              <option value="everyone">Everyone</option>
              <option value="friends">Friends only</option>
              <option value="nobody">Nobody</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs">
            <span className="text-zinc-400">Last seen visibility</span>
            <select
              value={lastSeenPrivacy}
              onChange={(e) => {
                const next = e.target.value as PrivacyLevel;
                setLastSeenPrivacy(next);
                setShowLastSeen(next !== 'nobody');
              }}
              className="w-full px-3 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            >
              <option value="everyone">Everyone</option>
              <option value="friends">Friends only</option>
              <option value="nobody">Nobody</option>
            </select>
          </label>
        </div>

        <label className="flex items-center justify-between text-sm text-zinc-200 pt-1 cursor-pointer">
          <span>Show Last Seen</span>
          <input
            type="checkbox"
            checked={showLastSeen}
            onChange={(e) => {
              const checked = e.target.checked;
              setShowLastSeen(checked);
              if (!checked) {
                setLastSeenPrivacy('nobody');
              } else if (lastSeenPrivacy === 'nobody') {
                setLastSeenPrivacy('everyone');
              }
            }}
            className="w-4 h-4 accent-[#8B5CF6]"
          />
        </label>

        <label className="flex items-center justify-between text-sm text-zinc-200 pt-1 cursor-pointer">
          <span>Hide profile visitor activity</span>
          <input
            type="checkbox"
            checked={profileVisitorsPrivacy}
            onChange={(e) => setProfileVisitorsPrivacy(e.target.checked)}
            className="w-4 h-4 accent-[#8B5CF6]"
          />
        </label>
      </section>

      {/* Notifications & Chat */}
      <section className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#8B5CF6]" />
          Notifications &amp; Chat
        </h2>
        <div className="space-y-3 text-sm">
          <label className="flex items-center justify-between text-zinc-200 cursor-pointer">
            <span>Custom notification sounds</span>
            <input
              type="checkbox"
              checked={notificationSound}
              onChange={(e) => setNotificationSound(e.target.checked)}
              className="w-4 h-4 accent-[#8B5CF6]"
            />
          </label>
          <label className="flex items-center justify-between text-zinc-200 cursor-pointer">
            <span>Push notifications (FCM ready)</span>
            <input
              type="checkbox"
              checked={pushNotifications}
              onChange={(e) => setPushNotifications(e.target.checked)}
              className="w-4 h-4 accent-[#8B5CF6]"
            />
          </label>
          <label className="flex items-center justify-between text-zinc-200 cursor-pointer">
            <span>Send read receipts</span>
            <input
              type="checkbox"
              checked={readReceipts}
              onChange={(e) => setReadReceipts(e.target.checked)}
              className="w-4 h-4 accent-[#8B5CF6]"
            />
          </label>
        </div>
      </section>

      {/* Appearance */}
      <section className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <Palette className="w-4 h-4 text-[#8B5CF6]" />
          Theme &amp; Wallpaper
        </h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 text-xs">
            <span className="text-zinc-400">Profile Theme</span>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as ThemeId)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            >
              <option value="obsidian">Obsidian</option>
              <option value="ember">Ember Glow</option>
              <option value="crimson">Crimson Pulse</option>
              <option value="midnight">Midnight Blue</option>
              <option value="solar">Solar Amber</option>
            </select>
          </label>
          <label className="space-y-1.5 text-xs">
            <span className="text-zinc-400">Default Chat Wallpaper</span>
            <select
              value={chatWallpaper}
              onChange={(e) => setChatWallpaper(e.target.value as WallpaperId)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white"
            >
              <option value="ember-grid">Ember Grid</option>
              <option value="obsidian">Pure Obsidian</option>
              <option value="carbon">Carbon Dots</option>
              <option value="crimson-mist">Crimson Mist</option>
            </select>
          </label>
        </div>
      </section>

      {/* Blocked Accounts */}
      <section className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Ban className="w-4 h-4 text-[#8B5CF6]" />
            Blocked Accounts ({blocks.length})
          </h2>
          {blocks.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearBlocks(true)}
              className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs inline-flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              Unblock All
            </button>
          )}
        </div>
        {blocks.length === 0 ? (
          <p className="text-xs text-zinc-500">You have not blocked any accounts.</p>
        ) : (
          <div className="space-y-2">
            {blocks.map((b) => (
              <div key={b.id} className="flex items-center justify-between text-sm bg-[#080c1d] rounded-xl px-3.5 py-2.5">
                <span className="font-mono text-xs text-zinc-300 truncate">{b.blockedId}</span>
                <button
                  type="button"
                  onClick={async () => {
                    if (!profile) return;
                    try {
                      await unblockUser(profile.uid, b.blockedId);
                      showToast('Account unblocked.', 'success');
                    } catch (err) {
                      showToast(extractErrorMessage(err), 'error');
                    }
                  }}
                  className="text-xs text-[#8B5CF6] hover:underline"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Session & Danger Zone */}
      <section className="bg-[#0d132b] border border-[#FF3030]/25 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setConfirmLogout(true)}
          className="px-4 py-2.5 rounded-xl bg-white/8 hover:bg-white/12 text-sm font-medium text-white inline-flex items-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          Log out
        </button>
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="px-4 py-2.5 rounded-xl bg-[#FF3030]/15 hover:bg-[#FF3030]/25 text-sm font-semibold text-[#FF5A5A] inline-flex items-center gap-2"
        >
          <Trash2 className="w-4 h-4" />
          Delete account
        </button>
      </section>

      <ConfirmDialog
        open={confirmLogout}
        title="Log out of EMBER CHAT?"
        description="You can sign back in anytime with your account credentials."
        confirmLabel="Log out"
        danger={false}
        onCancel={() => setConfirmLogout(false)}
        onConfirm={async () => {
          setConfirmLogout(false);
          await logout();
        }}
      />

      <ConfirmDialog
        open={confirmClearBlocks}
        title={`Unblock all ${blocks.length} account${blocks.length === 1 ? '' : 's'}?`}
        description="Removes every account from your blocked list so they can interact with you again."
        confirmLabel="Unblock All"
        onCancel={() => setConfirmClearBlocks(false)}
        onConfirm={async () => {
          setConfirmClearBlocks(false);
          if (!profile) return;
          try {
            await Promise.all(blocks.map((b) => unblockUser(profile.uid, b.blockedId)));
            showToast('Blocked accounts cleared.', 'success');
          } catch (err) {
            showToast(extractErrorMessage(err), 'error');
          }
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete your account permanently?"
        description="This removes your public profile, private settings, username handle, and authentication login. This action cannot be undone."
        confirmLabel="Delete permanently"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          try {
            await deleteAccount();
            showToast('Account deleted.', 'info');
          } catch (err) {
            showToast(extractErrorMessage(err), 'error');
          }
        }}
      />
    </div>
  );
}
