'use client';

import { eventInvitePath, pendingEventInvite } from '@/lib/location/event-invite';
import { AvatarArt } from '@/components/ui/avatar-art';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Search, MessageCircle, Shield, X, Loader2, Radio, Compass, Users } from 'lucide-react';
import type { Profile } from '@/lib/supabase/types';
import Link from 'next/link';

export default function DashboardPage() {
  const router = useRouter();
  const supabase = createClient();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [showSafetyTips, setShowSafetyTips] = useState(true);
  const [stats, setStats] = useState<{ connections: number | null; pending: number | null } | null>(null);

  useEffect(() => {
    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push('/auth/login');
        return;
      }

      const { data: profileRaw } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      const profileData = profileRaw as Profile | null;

      if (!profileData || !profileData.display_name) {
        router.push(profileData?.dob ? '/onboarding' : '/onboarding?needs_dob=true');
        return;
      }

      try {
        const invite = pendingEventInvite(window.sessionStorage);
        if (invite) {
          router.replace(eventInvitePath(invite.zoneId));
          return;
        }
      } catch {
        // Private sessions may restrict storage; ordinary dashboard use still works.
      }
      setProfile(profileData);
      setLoading(false);

      const [{ count: acceptedCount }, { count: pendingCount }] = await Promise.all([
        supabase.from('connection_requests')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'accepted')
          .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`),
        supabase.from('connection_requests')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pending')
          .eq('receiver_id', user.id),
      ]);
      setStats({ connections: acceptedCount, pending: pendingCount });
    }
    load();
  }, [supabase, router]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] font-sans text-xs text-[var(--color-muted)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary)] mb-2" />
        <p>Loading your account.</p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-6 antialiased selection:bg-[var(--color-primary)] selection:text-[var(--color-primary-foreground)]">
      {/* Profile banner */}
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-5 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-2xl shrink-0 select-none">
            <AvatarArt id={profile?.avatar_url} />
          </div>
          <div className="min-w-0">
            <span className="font-sans text-xs text-[var(--color-primary)] normal-case tracking-normal block">
              Your profile
            </span>
            <h2 className="text-base font-medium text-[var(--color-text)] truncate">
              {profile?.display_name}
            </h2>
            <p className="text-xs font-sans text-[var(--color-muted)] mt-0.5">
              This is how other members see you
            </p>
          </div>
        </div>
      </div>

      {/* Network Stats */}
      <div className="grid grid-cols-2 gap-3 font-sans">
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 text-center">
          <p className="text-2xl font-medium text-[var(--color-text)]">{stats ? (stats.connections ?? '—') : '…'}</p>
          <p className="text-xs text-[var(--color-muted)] normal-case tracking-normal mt-0.5">
            Connections
          </p>
        </div>
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 text-center">
          <p className="text-2xl font-medium text-[var(--color-primary)]">{stats ? (stats.pending ?? '—') : '…'}</p>
          <p className="text-xs text-[var(--color-muted)] normal-case tracking-normal mt-0.5">
            Incoming requests
          </p>
        </div>
      </div>

      {/* Quick Navigation Cards */}
      <div className="space-y-2.5">
        <h3 className="font-sans text-xs normal-case tracking-normal text-[var(--color-muted)] font-semibold">
          Explore
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-sans text-xs">
          <Link
            href="/dashboard/discover"
            className="flex flex-col items-center gap-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 hover:border-[var(--color-primary)] transition-colors group text-center"
          >
            <Search className="h-5 w-5 text-[var(--color-muted)] group-hover:text-[var(--color-primary)] transition-colors" />
            <span className="font-semibold text-[var(--color-text)]">Discover</span>
            <span className="text-xs text-[var(--color-muted)]">People with shared interests</span>
          </Link>

          <Link
            href="/dashboard/nearby"
            className="flex flex-col items-center gap-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 hover:border-[var(--color-primary)] transition-colors group text-center"
          >
            <Compass className="h-5 w-5 text-[var(--color-muted)] group-hover:text-[var(--color-primary)] transition-colors" />
            <span className="font-semibold text-[var(--color-text)]">Nearby</span>
            <span className="text-xs text-[var(--color-muted)]">People nearby</span>
          </Link>

          <Link
            href="/dashboard/groups"
            className="flex flex-col items-center gap-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 hover:border-[var(--color-primary)] transition-colors group text-center"
          >
            <Users className="h-5 w-5 text-[var(--color-muted)] group-hover:text-[var(--color-primary)] transition-colors" />
            <span className="font-semibold text-[var(--color-text)]">Groups</span>
            <span className="text-xs text-[var(--color-muted)]">Campus circles</span>
          </Link>

          <Link
            href="/dashboard/chat"
            className="flex flex-col items-center gap-2 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 hover:border-[var(--color-primary)] transition-colors group text-center"
          >
            <MessageCircle className="h-5 w-5 text-[var(--color-muted)] group-hover:text-[var(--color-primary)] transition-colors" />
            <span className="font-semibold text-[var(--color-text)]">Messages</span>
            <span className="text-xs text-[var(--color-muted)]">Your conversations</span>
          </Link>
        </div>
      </div>

      {/* Safety Notice Banner */}
      {showSafetyTips && (
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 relative font-sans text-xs text-amber-500">
          <button
            type="button"
            onClick={() => setShowSafetyTips(false)}
            className="absolute top-3 right-3 text-amber-500/60 hover:text-amber-500"
            aria-label="Dismiss tips"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex items-start gap-3">
            <Shield className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <h4 className="font-semibold normal-case tracking-normal text-xs">
                Keep personal details private
              </h4>
              <ul className="space-y-1 text-xs text-[var(--color-text-secondary)] font-sans">
                <li> Never share personal contact info, phone, address, or student IDs.</li>
                <li> Never transfer money, deposits, or financial details.</li>
                <li> Report any unsolicited harassment or suspicious behavior immediately.</li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

