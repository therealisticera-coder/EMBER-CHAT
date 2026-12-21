import {
  BadgeCheck,
  Bell,
  CheckCheck,
  Flame,
  Gift,
  MessageCircle,
  PhoneMissed,
  ShieldCheck,
  ShieldOff,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  clearAllNotifications,
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notifications';
import type { NavSection, NotificationRecord } from '../types';
import { formatRelativeTime } from '../utils/format';

interface NotificationsPageProps {
  notifications: NotificationRecord[];
  onNavigate: (section: NavSection) => void;
}

export function NotificationsPage({ notifications, onNavigate }: NotificationsPageProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [confirmClear, setConfirmClear] = useState(false);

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
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void markAllNotificationsRead(profile.uid);
                showToast('All notifications marked read.', 'success');
              }}
              className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-3 py-2 rounded-xl bg-white/5 hover:bg-[#FF3030]/15 text-xs font-medium text-zinc-300 hover:text-[#FF5555] inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear all
            </button>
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
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`rounded-2xl border p-4 flex items-start justify-between gap-4 transition-colors ${
                n.read ? 'bg-[#0c132c] border-white/6' : 'bg-[#16110e] border-[#8B5CF6]/30'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (!n.read) void markNotificationRead(n.id);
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
                  <p className="text-xs text-zinc-400 mt-0.5">{n.body}</p>
                  <p className="text-[11px] text-zinc-500 mt-1">{formatRelativeTime(n.createdAt)}</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => void deleteNotification(n.id)}
                className="p-1.5 text-zinc-500 hover:text-[#FF4D4D] shrink-0"
                aria-label="Delete notification"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="Clear all notifications?"
        description="This removes every alert from your notifications feed."
        confirmLabel="Clear all"
        onCancel={() => setConfirmClear(false)}
        onConfirm={async () => {
          setConfirmClear(false);
          if (profile) {
            await clearAllNotifications(profile.uid);
            showToast('Notifications cleared.', 'success');
          }
        }}
      />
    </div>
  );
}
