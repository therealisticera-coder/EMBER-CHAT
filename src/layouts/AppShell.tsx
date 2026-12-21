import { type ReactNode, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Flame,
  Gift,
  Home,
  Megaphone,
  Menu,
  MessageCircle,
  Settings,
  Shield,
  Star,
  User,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { Avatar, UserBadges } from '../components/Avatar';
import { useAuth } from '../contexts/AuthContext';
import type { NavSection } from '../types';
import { isPresenceActive } from '../utils/presence';

interface AppShellProps {
  active: NavSection;
  onNavigate: (section: NavSection) => void;
  unreadNotifications: number;
  unreadChats: number;
  children: ReactNode;
}

interface NavItem {
  id: NavSection;
  label: string;
  icon: typeof Home;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chats', label: 'Chats', icon: MessageCircle },
  { id: 'friends', label: 'Friends', icon: Users },
  { id: 'groups', label: 'Groups', icon: UsersRound },
  { id: 'channels', label: 'Channels', icon: Megaphone },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'stars', label: 'Stars & Gifts', icon: Gift },
  { id: 'premium', label: 'Premium', icon: Flame },
  { id: 'verified', label: 'Verified', icon: BadgeCheck },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_BOTTOM: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chats', label: 'Chats', icon: MessageCircle },
  { id: 'friends', label: 'Friends', icon: Users },
  { id: 'stars', label: 'Gifts', icon: Gift },
  { id: 'profile', label: 'Profile', icon: User },
];

export function AppShell({
  active,
  onNavigate,
  unreadNotifications,
  unreadChats,
  children,
}: AppShellProps) {
  const { profile, myPresence, wallet, isAdmin } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navItems: NavItem[] = isAdmin
    ? [...PRIMARY_NAV, { id: 'admin', label: 'Admin Console', icon: Shield }]
    : PRIMARY_NAV;

  const handleNav = (id: NavSection) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#050711] text-zinc-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 border-r border-white/8 bg-[#080c1d] h-screen sticky top-0">
        <div className="px-5 h-16 flex items-center border-b border-white/8">
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="focus-visible:outline-none"
          >
            <BrandMark size="md" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            const count =
              item.id === 'notifications'
                ? unreadNotifications
                : item.id === 'chats'
                ? unreadChats
                : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#8B5CF6]/14 text-white border border-[#8B5CF6]/30'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#8B5CF6]' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {count > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-md ember-gradient text-[11px] font-semibold text-white flex items-center justify-center tabular-nums">
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Balance & Profile Card */}
        <div className="p-3 border-t border-white/8 space-y-2">
          <button
            type="button"
            onClick={() => handleNav('stars')}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#101734] hover:bg-[#19244d] border border-white/8 transition-colors"
          >
            <span className="flex items-center gap-2 text-xs text-yellow-300/90">
              <Star className="w-3.5 h-3.5 text-yellow-400 fill-yellow-400" />
              Demo Stars
            </span>
            <span className="text-xs font-semibold text-yellow-400 font-mono tabular-nums">
              {(wallet?.starsBalance ?? 0).toLocaleString()}
            </span>
          </button>

          {profile && (
            <button
              type="button"
              onClick={() => handleNav('profile')}
              className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/5 transition-colors text-left"
            >
              <Avatar src={profile.photoURL} name={profile.displayName} size="sm" online={isPresenceActive(myPresence)} showOnline />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="text-sm font-medium text-white truncate">{profile.displayName}</span>
                  <UserBadges isVerified={profile.isVerified} isPremium={profile.isPremium} size="sm" />
                </div>
                <p className="text-xs text-zinc-500 truncate">@{profile.username}</p>
              </div>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <aside className="relative w-72 max-w-[82vw] bg-[#090f24] border-r border-white/10 flex flex-col h-full z-10">
            <div className="px-4 h-14 flex items-center justify-between border-b border-white/8">
              <BrandMark size="sm" />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 text-zinc-400 hover:text-white rounded-lg"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = active === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium min-h-[44px] ${
                      isActive ? 'bg-[#8B5CF6]/15 text-white' : 'text-zinc-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={`w-4 h-4 ${isActive ? 'text-[#8B5CF6]' : ''}`} />
                      {item.label}
                    </span>
                    {item.id === 'notifications' && unreadNotifications > 0 && (
                      <span className="text-xs font-semibold text-[#8B5CF6] tabular-nums">{unreadNotifications}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Mobile Top Bar (compact <= 52px) */}
        <header className="lg:hidden sticky top-0 z-30 h-13 px-3 bg-[#080d1e]/95 backdrop-blur-md border-b border-white/8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="w-10 h-10 flex items-center justify-center rounded-xl text-zinc-300 hover:bg-white/5"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <BrandMark size="sm" />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleNav('stars')}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#111938] text-xs font-mono font-semibold text-white tabular-nums"
            >
              <Star className="w-3.5 h-3.5 text-yellow-400 fill-yellow-400" />
              <span className="text-yellow-400">{(wallet?.starsBalance ?? 0).toLocaleString()}</span>
            </button>
            <button
              type="button"
              onClick={() => handleNav('notifications')}
              className="relative w-10 h-10 flex items-center justify-center rounded-xl text-zinc-300 hover:bg-white/5"
              aria-label="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#8B5CF6]" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 pb-20 lg:pb-0">{children}</main>

        {/* Mobile Bottom Navigation Bar (56px height) */}
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-15 bg-[#080d1e]/95 backdrop-blur-md border-t border-white/8 grid grid-cols-5 items-center pb-safe"
          aria-label="Mobile navigation"
        >
          {MOBILE_BOTTOM.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative flex flex-col items-center justify-center h-full gap-0.5 text-[10px] font-medium transition-colors ${
                  isActive ? 'text-[#8B5CF6]' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
                {item.id === 'chats' && unreadChats > 0 && (
                  <span className="absolute top-1.5 right-1/4 w-2 h-2 rounded-full bg-[#FF3030]" />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
