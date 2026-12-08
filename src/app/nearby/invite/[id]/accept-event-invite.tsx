'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { hasAcknowledgedSafety } from '@/lib/auth/safety-agreement';
import { clearEventInvite, parseEventInvite, pendingEventInvite, rememberEventInvite } from '@/lib/location/event-invite';

type InviteState = { kind: 'loading' } | { kind: 'failed'; message: string; canRetry?: boolean; needsSignIn?: boolean };

export function AcceptEventInvite({ zoneId }: { zoneId: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<InviteState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function accept() {
      let storage: Storage | undefined;
      try { storage = window.sessionStorage; } catch {}
      const linkInvite = parseEventInvite(zoneId, window.location.hash);
      const remembered = storage ? pendingEventInvite(storage) : null;
      const invite = linkInvite ?? (remembered?.zoneId === zoneId ? remembered : null);
      if (!invite) {
        setState({ kind: 'failed', message: 'This invitation is missing its private link code. Open the full link or scan the QR code again.' });
        return;
      }
      const persisted = !!storage && (linkInvite ? rememberEventInvite(storage, linkInvite) : Boolean(remembered));
      if (persisted && linkInvite) window.history.replaceState(window.history.state, '', window.location.pathname);

      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (cancelled) return;
        if (!user) {
          if (persisted) router.replace('/auth/login');
          else setState({ kind: 'failed', needsSignIn: true, message: 'Sign in first, then reopen the invitation in this browser.' });
          return;
        }
        const { data: profile, error: profileError } = await supabase.from('profiles')
          .select('display_name, dob').eq('id', user.id).maybeSingle();
        if (cancelled) return;
        if (profileError) throw profileError;
        const needsProfile = !profile?.dob || !profile.display_name;
        if (!hasAcknowledgedSafety(user.app_metadata) || needsProfile) {
          if (persisted) router.replace('/dashboard');
          else setState({ kind: 'failed', needsSignIn: true, message: 'Finish setting up your account, then reopen the invitation.' });
          return;
        }

        const response = await fetch(`/api/nearby/zones/${encodeURIComponent(zoneId)}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ invite_token: invite.token }),
        });
        const result = await response.json().catch(() => null);
        if (cancelled) return;
        if (response.ok && result?.status === 'joined') {
          if (storage) clearEventInvite(storage);
          router.replace(`/dashboard/nearby/zones/${encodeURIComponent(zoneId)}`);
          return;
        }
        const canRetry = response.status >= 500;
        if (!canRetry && storage) clearEventInvite(storage);
        setState({ kind: 'failed', message: typeof result?.error === 'string' ? result.error : 'Could not open this event invitation.', canRetry });
      } catch {
        if (!cancelled) setState({ kind: 'failed', message: 'Could not open this event invitation. Try again when you’re back online.', canRetry: true });
      }
    }

    void accept();
    return () => { cancelled = true; };
  }, [attempt, router, supabase, zoneId]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md items-center px-4">
      <section className="w-full space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <h1 className="text-xl font-semibold">Event invitation</h1>
        {state.kind === 'loading' ? (
          <p role="status" className="text-sm text-[var(--color-muted)]">Opening your invitation…</p>
        ) : (
          <>
            <p role="alert" className="text-sm text-[var(--color-muted)]">{state.message}</p>
            {state.canRetry && <button type="button" className="min-h-11 font-medium underline" onClick={() => {
              setState({ kind: 'loading' });
              setAttempt((value) => value + 1);
            }}>Try again</button>}
            <Link className="block min-h-11 font-medium underline" href={state.needsSignIn ? '/auth/login' : '/dashboard/nearby?tab=zones'}>
              {state.needsSignIn ? 'Open sign-in' : 'Go to Nearby'}
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
