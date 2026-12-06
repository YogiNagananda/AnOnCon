'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Home,
  Search,
  MessageCircle,
  User,
  Settings,
  LogOut,
  Users,
  Compass,
  ShieldCheck,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  Plus,
  Inbox,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useEffect, useMemo, useState, Suspense } from 'react';
import type { Profile } from '@/lib/supabase/types';
import Link from 'next/link';
import { CallProvider } from '@/components/calls/call-provider';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { useRealtimeCounts } from '@/hooks/use-realtime-counts';

const CORE_ITEMS = [
  { href: '/dashboard/feed', icon: MessageCircle, label: 'For you' },
  { href: '/dashboard', icon: Home, label: 'Home' },
  { href: '/dashboard/discover', icon: Search, label: 'Discover' },
  { href: '/dashboard/nearby', icon: Compass, label: 'Nearby' },
];

const CHANNEL_ITEMS = [
  { href: '/dashboard/chat', icon: MessageCircle, label: 'Messages', badgeKey: 'unreadMessages' as const },
  { href: '/dashboard/groups', icon: Users, label: 'Groups' },
  { href: '/dashboard/discover?tab=requests', icon: Inbox, label: 'Requests', badgeKey: 'pendingRequests' as const },
];

const ACCOUNT_ITEMS = [
  { href: '/dashboard/profile', icon: User, label: 'Profile' },
  { href: '/dashboard/safety', icon: ShieldCheck, label: 'Safety Center' },
  { href: '/settings', icon: Settings, label: 'Settings' },
];

const AVATARS: Record<string, string> = {
  fox: '??', wolf: '??', cat: '??', panda: '??',
  owl: '??', dragon: '??', unicorn: '??', alien: '??',
  robot: '??', ghost: '??', ninja: '??', astronaut: '?????',
};

function DashboardLayoutContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestsOpen = searchParams.get('tab') === 'requests';
  function isNavActive(href: string) {
    if (href.includes('?tab=requests')) return pathname === '/dashboard/discover' && requestsOpen;
    if (href === '/dashboard/discover' && requestsOpen) return false;
    return href === '/dashboard' ? pathname === href : pathname === href || pathname.startsWith(href + '/');
  }
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const { counts: unreadCounts } = useRealtimeCounts(userId);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  useEffect(() => {
    // Check local storage for preference
    try {
      const saved = localStorage.getItem('ac_sidebar_collapsed');
      if (saved !== null) {
        setIsCollapsed(saved === 'true');
      }
    } catch {}
  }, []);

  function toggleSidebar() {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ac_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  }

  useEffect(() => {
    async function loadProfile() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);
      const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single();
      if (data) setProfile(data as Profile);
    }
    loadProfile();
  }, [supabase]);

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.push('/');
  }

  return (
    <div className="app-shell min-h-screen bg-[var(--color-bg)] text-[var(--color-text)] flex flex-col md:flex-row antialiased selection:bg-[var(--color-primary)] selection:text-[var(--color-primary-foreground)]">
      {/* Desktop Untitled UI Sidebar */}
      <aside
        className={`app-sidebar hidden md:flex flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)] h-screen sticky top-0 shrink-0 select-none ${
          isCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {/* Window controls / Traffic dots header */}
        <div className="px-4 pt-3.5 pb-2 flex items-center justify-between">
          <span className="text-xs text-[var(--color-muted)]">Navigation</span>
          <button
            type="button"
            onClick={toggleSidebar}
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="text-[var(--color-muted)] hover:text-[var(--color-text)] p-1 rounded-md hover:bg-[var(--color-surface-raised)] transition-colors"
          >
            {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Brand Squircle & App Info */}
        <div className={`px-3 py-2 border-b border-[var(--color-border)] ${isCollapsed ? 'flex justify-center' : ''}`}>
          <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'} gap-3`}>
            <Link
              href="/dashboard"
              className="flex items-center gap-3 group"
              title="Anon Connect"
            >
              {/* Modern geometric squircle logo */}
              <div className="w-10 h-10 rounded-xl bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-medium text-sm shadow-sm shrink-0 transition-transform">
                <MessageCircle className="w-5 h-5" strokeWidth={2.2} />
              </div>

              {!isCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-medium tracking-tight text-[var(--color-text)] truncate">
                      Anon Connect
                    </p>
                  </div>
                  <p className="text-xs font-sans text-[var(--color-muted)] truncate flex items-center gap-1">
                    <span>Campus conversations</span>
                    <span className="inline-block w-1 h-1 rounded-full bg-emerald-500" />
                  </p>
                </div>
              )}
            </Link>


          </div>
        </div>

        {/* Navigation list */}
        <nav className="flex-1 px-3 py-3 overflow-y-auto space-y-4">
          {/* CORE SECTION */}
          <div>
            {!isCollapsed && (
              <p className="px-2 pb-1 text-xs font-sans normal-case tracking-normal text-[var(--color-muted)] font-medium">
                Explore
              </p>
            )}
            <div className="space-y-0.5">
              {CORE_ITEMS.map((item) => {
                const isActive = isNavActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    title={isCollapsed ? item.label : undefined}
                    className={`flex items-center ${
                      isCollapsed ? 'justify-center w-10 h-10 mx-auto' : 'justify-between px-3 py-2'
                    } rounded-lg text-sm transition-colors ${
                      isActive
                        ? 'bg-[var(--color-surface-raised)] text-[var(--color-text)] font-semibold shadow-xs'
                        : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]/60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <item.icon className="h-4 w-4 shrink-0" />
                      {!isCollapsed && <span className="font-medium">{item.label}</span>}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>

          {/* CHANNELS SECTION */}
          <div>
            {!isCollapsed && (
              <div className="flex items-center justify-between px-2 pb-1">
                <span className="text-xs font-sans normal-case tracking-normal text-[var(--color-muted)] font-medium">
                  Conversations
                </span>
                <Link
                  href="/dashboard/groups"
                  className="text-[var(--color-muted)] hover:text-[var(--color-text)] p-0.5 rounded"
                  title="Create Group"
                >
                  <Plus className="h-3 w-3" />
                </Link>
              </div>
            )}
            <div className="space-y-0.5">
              {CHANNEL_ITEMS.map((item) => {
                const isActive = isNavActive(item.href);
                const badgeCount = item.badgeKey ? unreadCounts[item.badgeKey] : 0;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    title={isCollapsed ? item.label : undefined}
                    className={`relative flex items-center ${
                      isCollapsed ? 'justify-center w-10 h-10 mx-auto' : 'justify-between px-3 py-2'
                    } rounded-lg text-xs transition-colors ${
                      isActive
                        ? 'bg-[var(--color-surface-raised)] text-[var(--color-text)] font-semibold shadow-xs'
                        : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]/60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <item.icon className="h-4 w-4 shrink-0" />
                      {!isCollapsed && <span className="font-medium">{item.label}</span>}
                    </div>

                    {badgeCount > 0 && (
                      isCollapsed ? (
                        <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-500" />
                      ) : (
                        <span className="px-1.5 py-0.5 rounded font-sans text-xs bg-[var(--color-surface-raised)] border border-[var(--color-border)] text-[var(--color-text)] font-semibold">
                          {badgeCount}
                        </span>
                      )
                    )}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* IDENTITY & SYSTEM SECTION */}
          <div>
            {!isCollapsed && (
              <p className="px-2 pb-1 text-xs font-sans normal-case tracking-normal text-[var(--color-muted)] font-medium">
                Account
              </p>
            )}
            <div className="space-y-0.5">
              {ACCOUNT_ITEMS.map((item) => {
                const isActive = isNavActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    title={isCollapsed ? item.label : undefined}
                    className={`flex items-center ${
                      isCollapsed ? 'justify-center w-10 h-10 mx-auto' : 'justify-between px-3 py-2'
                    } rounded-lg text-xs transition-colors ${
                      isActive
                        ? 'bg-[var(--color-surface-raised)] text-[var(--color-text)] font-semibold shadow-xs'
                        : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]/60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <item.icon className="h-4 w-4 shrink-0" />
                      {!isCollapsed && <span className="font-medium">{item.label}</span>}
                    </div>
                  </Link>
                );
              })}

              {profile?.role === 'admin' && (
                <Link
                  href="/admin"
                  title={isCollapsed ? 'Admin Console' : undefined}
                  className={`flex items-center ${
                    isCollapsed ? 'justify-center w-10 h-10 mx-auto' : 'justify-between px-3 py-2'
                  } rounded-lg text-xs text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors`}
                >
                  <div className="flex items-center gap-3">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-500" />
                    {!isCollapsed && <span className="font-medium">Admin Console</span>}
                  </div>
                </Link>
              )}
            </div>
          </div>
        </nav>

        {/* User Card & Footer */}
        <div className="p-3 border-t border-[var(--color-border)] space-y-2">
          {profile && (
            <div
              className={`flex items-center ${
                isCollapsed ? 'justify-center' : 'gap-2.5 px-2 py-1.5'
              } rounded-lg bg-[var(--color-surface-raised)]/70 border border-[var(--color-border)]`}
            >
              <div className="w-7 h-7 rounded-md bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-center text-xs shrink-0 select-none">
                {AVATARS[profile.avatar_url || ''] || '??'}
              </div>

              {!isCollapsed && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                    {profile.display_name}
                  </p>
                  <p className="text-xs font-sans text-emerald-500 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    <span>Signed in</span>
                  </p>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            title={isCollapsed ? 'Sign Out' : undefined}
            className={`flex items-center ${
              isCollapsed ? 'justify-center w-10 h-8 mx-auto' : 'gap-2 w-full px-2.5 py-1.5'
            } text-xs font-sans text-[var(--color-muted)] hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors`}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!isCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main content area */}
      <main className="app-content flex-1 pb-20 md:pb-0 overflow-y-auto">
        {/* Mobile header */}
        <header className="md:hidden sticky top-0 z-20 bg-[var(--color-surface)] border-b border-[var(--color-border)]">
          <div className="flex items-center justify-between px-4 py-2.5">
            <Link href="/dashboard" className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-black text-white dark:bg-white dark:text-black flex items-center justify-center font-medium text-xs shadow-xs">
                <MessageCircle className="w-4 h-4" strokeWidth={2.2} />
              </div>
              <span className="font-sans text-sm font-medium tracking-tight text-[var(--color-text)]">
                Anon Connect
              </span>
            </Link>

            <div className="flex items-center gap-1 font-sans text-xs">
              <Link
                href="/settings"
                className="p-1.5 rounded text-[var(--color-muted)] hover:text-[var(--color-text)]"
                aria-label="Settings"
              >
                <Settings className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </header>

        <ErrorBoundary>{children}</ErrorBoundary>
      </main>

      {/* Mobile bottom navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-[var(--color-surface)] border-t border-[var(--color-border)] z-20 safe-area-bottom font-sans">
        <div className="flex items-center justify-around py-1.5">
          {[
            { href: '/dashboard', icon: Home, label: 'Feed' },
            { href: '/dashboard/discover', icon: Search, label: 'Discover', badgeKey: 'pendingRequests' as const },
            { href: '/dashboard/nearby', icon: Compass, label: 'Nearby' },
            { href: '/dashboard/groups', icon: Users, label: 'Groups' },
            { href: '/dashboard/chat', icon: MessageCircle, label: 'Messages', badgeKey: 'unreadMessages' as const },
            { href: '/dashboard/profile', icon: User, label: 'Profile' },
          ].map((item) => {
            const isActive = isNavActive(item.href);
            const badgeCount = item.badgeKey ? unreadCounts[item.badgeKey] : 0;

            return (
              <Link
                key={item.href}
                    href={item.href}
                aria-current={isActive ? "page" : undefined}
                aria-label={badgeCount > 0 ? `${item.label}, ${badgeCount} ${item.badgeKey === 'pendingRequests' ? 'pending requests' : 'unread messages'}` : undefined}
                className={`relative flex flex-col items-center gap-0.5 py-1 px-2.5 rounded transition-colors ${
                  isActive
                    ? 'text-[var(--color-primary)] font-medium'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                <item.icon className="h-4 w-4" />
                <span className="text-xs normal-case tracking-normal">{item.label}</span>
                {badgeCount > 0 && (
                  <span className="absolute top-0.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--color-bg)]" />}>
      <CallProvider>
        <DashboardLayoutContent>{children}</DashboardLayoutContent>
      </CallProvider>
    </Suspense>
  );
}

