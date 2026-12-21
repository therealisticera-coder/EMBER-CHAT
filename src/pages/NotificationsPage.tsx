import { useMemo, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Check,
  CheckCheck,
  CheckSquare,
  Flame,
  Gift,
  MessageCircle,
  PhoneMissed,
  ShieldCheck,
  ShieldOff,
  Square,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useUserProfilesByIds } from '../hooks/usePresence';
import {
  clearAllNotifications,
  deleteNotification,
  deleteNotificationsBatch,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notifications';
import type { NavSection, NotificationRecord } from '../types';
import { extractErrorMessage, formatRelativeTime } from '../utils/format';

interface NotificationsPageProps {
  notifications: NotificationRecord[];
  onNavigate: (section: NavSection) => void;
}

export function NotificationsPage({ notifications, onNavigate }: NotificationsPageProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const actorIds = useMemo(
    () =>
      notifications
        .map((n) => n.actorId)
        .filter((id) => Boolean(id) && id !== 'anonymous' && id !== 'owner'),
    [notifications]
  );
  const actorMap = useUserProfilesByIds(actorIds, Boolean(profile?.uid) && actorIds.length > 0);

  const formatNotifBody = (n: NotificationRecord): string => {
    const live = n.actorId ? actorMap.get(n.actorId) : undefined;
    if (
      !live ||
      !n.actorUsername ||
      n.actorUsername.toLowerCase() === 'anonymous' ||
      n.actorUsername === 'TEAMEMBER' ||
      live.username === n.actorUsername
    ) {
      return n.body;
    }
    return n.body.replaceAll(`@${n.actorUsername}`, `@${live.username}`);
  };

  const iconFor = (type: NotificationRecord['type']) => {
    switch (type) {
      case 'gift_received': return <Gift className="w-4 h-4 text-[#8B5CF6]" />;
      case 'friend_request': return <UserPlus className="w-4 h-4 text-[#8B5CF6]" />;
      case 'friend_accepted': return <UserCheck className="w-4 h-4 text-emerald-400" />;
      case 'follow': return <UserPlus className="w-4 h-4 text-zinc-300" />;
      case 'group_invite': return <UsersRound className="w-4 h-4 text-[#8B5CF6]" />;
      case 'missed_call': return <PhoneMissed className="w-4 h-4 text-[#FF3030]" />;
      case 'premium_approved':
      case 'premium_rejected': return <Flame className="w-4 h-4 text-[#8B5CF6]" />;
      case 'verified_approved':
      case 'verified_rejected': return <BadgeCheck className="w-4 h-4 text-[#3B9EFF]" />;
      case 'star_request':
      case 'star_approved': return <Star className="w-4 h-4 text-yellow-400 fill-yellow-400" />;
      case 'star_rejected': return <Star className="w-4 h-4 text-[#FF3030]" />;
      case 'account_suspended': return <ShieldOff className="w-4 h-4 text-[#FF3030]" />;
      case 'account_restored': return <ShieldCheck className="w-4 h-4 text-emerald-400" />;
      case 'message': return <MessageCircle className="w-4 h-4 text-[#8B5CF6]" />;
      default: return <Bell className="w-4 h-4 text-zinc-400" />;
    }
  };

  const allSelected =
    notifications.length > 0 && notifications.every((n) => selectedIds.has(n.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Notifications</h1>
          <p className="text-sm text-zinc-400">
            Messages, friend requests, follows, calls, gifts, and account approvals.
          </p>
        </div>
        {notifications.length > 0 && profile && (
          <div className="flex flex-wrap items-center gap-2">
            {selectMode ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (allSelected) setSelectedIds(new Set());
                    else setSelectedIds(new Set(notifications.map((n) => n.id)));
                  }}
                  className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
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
                  disabled={selectedIds.size === 0 || busy}
                  onClick={() => {
                    const ids = Array.from(selectedIds);
                    setConfirmState({
                      title: `Delete ${ids.length} selected notification${ids.length === 1 ? '' : 's'}?`,
                      description: 'This permanently deletes the selected alerts from your notifications feed.',
                      confirmLabel: 'Delete Selected',
                      onConfirm: async () => {
                        setConfirmState(null);
                        setBusy(true);
                        try {
                          await deleteNotificationsBatch(ids);
                          setSelectedIds(new Set());
                          setSelectMode(false);
                          showToast(`Deleted ${ids.length} notification${ids.length === 1 ? '' : 's'}.`, 'success');
                        } catch (err) {
                          showToast(extractErrorMessage(err), 'error');
                        } finally {
                          setBusy(false);
                        }
                      },
                    });
                  }}
                  className="px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-xs font-medium text-rose-200 inline-flex items-center gap-1.5 disabled:opacity-40"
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
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-zinc-300"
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
                  className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  Select
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await markAllNotificationsRead(profile.uid);
                      showToast('All notifications marked read.', 'success');
                    } catch (err) {
                      showToast(extractErrorMessage(err), 'error');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark all read
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setConfirmState({
                      title: 'Clear all notifications?',
                      description: 'This permanently removes every alert from your notifications feed.',
                      confirmLabel: 'Clear all',
                      onConfirm: async () => {
                        setConfirmState(null);
                        setBusy(true);
                        try {
                          await clearAllNotifications(profile.uid);
                          setSelectedIds(new Set());
                          showToast('Notifications cleared.', 'success');
                        } catch (err) {
                          showToast(extractErrorMessage(err), 'error');
                        } finally {
                          setBusy(false);
                        }
                      },
                    })
                  }
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-[#FF3030]/15 text-xs font-medium text-zinc-300 hover:text-[#FF5555] inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear all
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="bg-[#0d132b] border border-white/8 rounded-2xl p-12 text-center space-y-2">
          <Bell className="w-9 h-9 text-zinc-600 mx-auto" />
          <p className="text-sm font-medium text-zinc-300">All caught up</p>
          <p className="text-xs text-zinc-500">New alerts will appear here in real time.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {notifications.map((n) => {
            const selected = selectedIds.has(n.id);
            return (
              <div
                key={n.id}
                className={`rounded-2xl border p-4 flex items-start justify-between gap-4 transition-colors ${
                  selected
                    ? 'bg-[#171230] border-[#8B5CF6]'
                    : n.read
                    ? 'bg-[#0c132c] border-white/6'
                    : 'bg-[#16110e] border-[#8B5CF6]/30'
                }`}
              >
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  {selectMode && (
                    <button
                      type="button"
                      onClick={() => toggleSelect(n.id)}
                      className="mt-2.5 w-5 h-5 rounded-md border border-white/25 bg-black/40 flex items-center justify-center shrink-0"
                      aria-label={selected ? 'Deselect notification' : 'Select notification'}
                    >
                      {selected && <Check className="w-3.5 h-3.5 text-[#8B5CF6]" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (selectMode) {
                        toggleSelect(n.id);
                        return;
                      }
                      if (!n.read) void markNotificationRead(n.id).catch(() => {});
                      if (n.targetPath.startsWith('chats')) onNavigate('chats');
                      else if (n.targetPath === 'friends') onNavigate('friends');
                      else if (n.targetPath === 'groups') onNavigate('groups');
                      else if (n.targetPath === 'stars') onNavigate('stars');
                      else if (n.targetPath === 'admin') onNavigate('admin');
                      else if (n.targetPath === 'profile') onNavigate('profile');
                    }}
                    className="flex items-start gap-3 text-left flex-1 min-w-0"
                  >
                    <div className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center shrink-0 mt-0.5">
                      {iconFor(n.type)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">{n.title}</p>
                      <p className="text-xs text-zinc-400 mt-0.5">{formatNotifBody(n)}</p>
                      <p className="text-[11px] text-zinc-500 mt-1">{formatRelativeTime(n.createdAt)}</p>
                    </div>
                  </button>
                </div>
                {!selectMode && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await deleteNotification(n.id);
                        showToast('Notification deleted.', 'success');
                      } catch (err) {
                        showToast(extractErrorMessage(err), 'error');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="p-1.5 text-zinc-500 hover:text-[#FF4D4D] shrink-0 disabled:opacity-40"
                    aria-label="Delete notification"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        loading={busy}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState) void confirmState.onConfirm();
        }}
      />
    </div>
  );
}
