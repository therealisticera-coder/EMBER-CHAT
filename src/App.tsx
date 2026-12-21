import { useEffect, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebase/config';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CallOverlay } from './components/CallOverlay';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CallProvider } from './contexts/CallContext';
import { ToastProvider } from './contexts/ToastContext';
import { AppShell } from './layouts/AppShell';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { ChatsPage } from './pages/ChatsPage';
import { FriendsPage } from './pages/FriendsPage';
import { GroupsPage } from './pages/GroupsPage';
import { ChannelsPage } from './pages/ChannelsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { StarsGiftsPage } from './pages/StarsGiftsPage';
import { PremiumPage } from './pages/PremiumPage';
import { VerifiedPage } from './pages/VerifiedPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import type { NavSection, NotificationRecord, UserProfile } from './types';
import { tsToMs } from './utils/format';

function EmberApp() {
  const { firebaseUser, profile, authReady, needsEmailVerification, needsOnboarding, logout } = useAuth();
  const [section, setSection] = useState<NavSection>('home');
  const [pendingChatId, setPendingChatId] = useState<string | null>(null);
  const [pendingPeerUid, setPendingPeerUid] = useState<string | null>(null);
  const [viewingUser, setViewingUser] = useState<UserProfile | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  useEffect(() => {
    if (!authReady || !profile?.uid) {
      setNotifications([]);
      return;
    }
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', profile.uid),
      limit(60)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as NotificationRecord)
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        setNotifications(list);
      },
      () => {}
    );
  }, [authReady, profile?.uid]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#050711] flex flex-col items-center justify-center gap-4">
        <div className="w-10 h-10 rounded-full border-2 border-[#8B5CF6]/25 border-t-[#8B5CF6] animate-spin" />
        <p className="text-xs text-zinc-500 tracking-wide">Loading EMBER CHAT...</p>
      </div>
    );
  }

  if (!firebaseUser || needsEmailVerification || needsOnboarding || !profile) {
    return <AuthPage />;
  }

  if (profile.isSuspended) {
    return (
      <div className="min-h-screen bg-[#050711] flex items-center justify-center p-6 text-center">
        <div className="max-w-md bg-[#0d132b] border border-[#FF3030]/35 rounded-2xl p-8 space-y-4">
          <h1 className="text-xl font-bold text-white">Account Removed</h1>
          <p className="text-sm text-zinc-400">
            This account has been temporarily removed from EMBER CHAT by @TEAMEMBER.
            {profile.suspensionReason ? ` Reason: ${profile.suspensionReason}` : ' Contact the owner for support.'}
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium text-white transition-colors"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const unreadChats = notifications.filter((n) => !n.read && n.type === 'message').length;

  const handleNavigate = (next: NavSection) => {
    if (next === 'profile') setViewingUser(null);
    setSection(next);
  };

  const handleOpenChat = (chatId: string, peerUid: string) => {
    setPendingChatId(chatId);
    setPendingPeerUid(peerUid);
    setSection('chats');
  };

  const handleViewProfile = (user: UserProfile) => {
    setViewingUser(user);
    setSection('profile');
  };

  return (
    <AppShell
      active={section}
      onNavigate={handleNavigate}
      unreadNotifications={unreadNotifications}
      unreadChats={unreadChats}
    >
      {section === 'home' && (
        <HomePage
          onNavigate={handleNavigate}
          onOpenChat={handleOpenChat}
          onViewProfile={handleViewProfile}
        />
      )}
      {section === 'chats' && (
        <ChatsPage
          initialChatId={pendingChatId}
          initialPeerUid={pendingPeerUid}
          onClearInitial={() => {
            setPendingChatId(null);
            setPendingPeerUid(null);
          }}
          onViewProfile={handleViewProfile}
        />
      )}
      {section === 'friends' && (
        <FriendsPage onOpenChat={handleOpenChat} onViewProfile={handleViewProfile} />
      )}
      {section === 'groups' && <GroupsPage />}
      {section === 'channels' && <ChannelsPage />}
      {section === 'notifications' && (
        <NotificationsPage notifications={notifications} onNavigate={handleNavigate} />
      )}
      {section === 'stars' && <StarsGiftsPage />}
      {section === 'premium' && <PremiumPage />}
      {section === 'verified' && <VerifiedPage />}
      {section === 'profile' && (
        <ProfilePage
          viewingUser={viewingUser}
          onClearViewing={() => setViewingUser(null)}
          onOpenChat={handleOpenChat}
        />
      )}
      {section === 'settings' && <SettingsPage />}
      {section === 'admin' && <AdminDashboardPage />}
      <CallOverlay />
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <CallProvider>
            <EmberApp />
          </CallProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
