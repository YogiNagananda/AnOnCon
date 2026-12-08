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
      <aside
        className={`app-sidebar sticky top-0 hidden h-dvh shrink-0 select-none flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)] md:flex ${
          isCollapsed ? 'w-[72px]' : 'w-60'
        }`}
      >
        <header className={`flex gap-2 border-b border-[var(--color-border)] p-3 ${
          isCollapsed ? 'flex-col-reverse items-center' : 'items-center justify-between'
        }`}>
          <Link href="/dashboard" className="inline-flex min-w-0 items-center gap-2.5 rounded-lg" aria-label="Anon Connect home">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--color-primary)] text-[var(--color-primary-foreground)]">
              <MessageCircle aria-hidden="true" className="h-[18px] w-[18px]" />
            </span>
            {!isCollapsed && <span className="truncate text-sm font-semibold tracking-tight">Anon Connect</span>}
          </Link>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-controls="desktop-navigation"
            aria-expanded={!isCollapsed}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text)]"
          >
            {isCollapsed ? <ChevronRight aria-hidden="true" className="h-4 w-4" /> : <ChevronLeft aria-hidden="true" className="h-4 w-4" />}
          </button>
        </header>

        <nav id="desktop-navigation" aria-label="Main navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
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
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={isCollapsed ? item.label : undefined}
                    title={isCollapsed ? item.label : undefined}
                    className={`flex items-center ${
                      isCollapsed ? 'justify-center w-10 h-10 mx-auto' : 'min-h-10 justify-between px-2.5 py-2'
                    } rounded-lg text-sm transition-colors ${
                      isActive
                        ? 'bg-[var(--color-surface-raised)] text-[var(--color-text)] font-semibold shadow-xs'
                        : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]/60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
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
                  className="grid h-7 w-7 place-items-center rounded text-[var(--color-muted)] hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text)]"
                  aria-label="Open groups"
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
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={isCollapsed ? item.label : undefined}
                    title={isCollapsed ? item.label : undefined}
                    className={`relative flex items-center ${
                      isCollapsed ? 'justify-center w-10 h-10 mx-auto' : 'min-h-10 justify-between px-2.5 py-2'
                    } rounded-lg text-sm transition-colors ${
                      isActive
                        ? 'bg-[var(--color-surface-raised)] text-[var(--color-text)] font-semibold shadow-xs'
                        : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]/60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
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
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={isCollapsed ? item.label : undefined}
                    title={isCollapsed ? item.label : undefined}
                    className={`flex items-center ${
                      isCollapsed ? 'justify-center w-10 h-10 mx-auto' : 'min-h-10 justify-between px-2.5 py-2'
                    } rounded-lg text-sm transition-colors ${
                      isActive
                        ? 'bg-[var(--color-surface-raised)] text-[var(--color-text)] font-semibold shadow-xs'
                        : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]/60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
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
                    isCollapsed ? 'justify-center w-10 h-10 mx-auto' : 'min-h-10 justify-between px-2.5 py-2'
                  } rounded-lg text-xs text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors`}
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-500" />
                    {!isCollapsed && <span className="font-medium">Admin Console</span>}
                  </div>
                </Link>
              )}
            </div>
          </div>
        </nav>

        {/* Profile and sign out */}
        <div className="p-3 border-t border-[var(--color-border)] space-y-2">
          {profile && (
            <div
              className={`flex items-center ${
                isCollapsed ? 'justify-center' : 'gap-2.5 px-2 py-1.5'
              }`}
            >
              <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--color-accent-subtle)] text-sm font-semibold text-[var(--color-accent-text)]">
                {profile.display_name?.trim().charAt(0).toLocaleUpperCase() || <User className="h-4 w-4" />}
              </span>

              {!isCollapsed && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                    {profile.display_name}
                  </p>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            aria-label={isCollapsed ? 'Sign out' : undefined}
            className={`flex items-center ${
              isCollapsed ? 'justify-center w-10 h-9 mx-auto' : 'min-h-9 gap-2 w-full px-2.5 py-1.5'
            } text-xs font-sans text-[var(--color-muted)] hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors`}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!isCollapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Main content area */}
      <main className="app-content flex-1 pb-20 md:pb-0 overflow-y-auto">
        {/* Mobile header */}
        <header className="md:hidden sticky top-0 z-20 bg-[var(--color-surface)] border-b border-[var(--color-border)]">
          <div className="flex min-h-14 items-center justify-between px-4">
            <Link href="/dashboard" className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--color-primary)] text-[var(--color-primary-foreground)]">
                <MessageCircle aria-hidden="true" className="h-4 w-4" />
              </span>
              <span className="font-sans text-sm font-medium tracking-tight text-[var(--color-text)]">
                Anon Connect
              </span>
            </Link>

            <div className="flex items-center gap-1 font-sans text-xs">
              <Link
                href="/settings"
                className="grid h-11 w-11 place-items-center rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text)]"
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
      <nav aria-label="Main navigation" className="md:hidden fixed bottom-0 left-0 right-0 bg-[var(--color-surface)] border-t border-[var(--color-border)] z-20 safe-area-bottom font-sans">
        <div className="grid grid-cols-6 items-stretch px-1 py-1">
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
                aria-current={isActive ? 'page' : undefined}
                aria-label={badgeCount > 0 ? `${item.label}, ${badgeCount} ${item.badgeKey === 'pendingRequests' ? 'pending requests' : 'unread messages'}` : undefined}
                className={`relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 transition-colors ${
                  isActive
                    ? 'bg-[var(--color-surface-raised)] text-[var(--color-text)] font-semibold'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                <item.icon aria-hidden="true" className="h-[18px] w-[18px]" />
                <span className="max-w-full truncate text-[10px] sm:text-xs">{item.label}</span>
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

