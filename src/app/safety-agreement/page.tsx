import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { hasAcknowledgedSafety, SAFETY_AGREEMENT_VERSION } from '@/lib/auth/safety-agreement';

async function acknowledge(formData: FormData) {
  'use server';
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/auth/login');
  if (hasAcknowledgedSafety(user.app_metadata)) redirect('/dashboard');
  if (formData.get('acknowledge_safety') !== 'yes') redirect('/safety-agreement?error=required');
  const admin = await createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: {
      ...user.app_metadata,
      safety_agreement_version: SAFETY_AGREEMENT_VERSION,
      safety_acknowledged_at: new Date().toISOString(),
    },
  });
  if (error) redirect('/safety-agreement?error=save');
  redirect('/dashboard');
}

async function signOut() {
  'use server';
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) redirect('/safety-agreement?error=signout');
  redirect('/');
}

export default async function SafetyAgreementPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/auth/login');
  if (hasAcknowledgedSafety(user.app_metadata)) redirect('/dashboard');
  const { error } = await searchParams;

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg items-center px-4 py-8">
      <section aria-labelledby="safety-agreement-heading" className="w-full space-y-5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 sm:p-7">
        <div className="space-y-2">
          <ShieldCheck className="h-7 w-7 text-[var(--color-primary)]" aria-hidden="true" />
          <h1 id="safety-agreement-heading" className="text-2xl font-semibold">Before you enter Anon Connect</h1>
          <p className="text-sm text-[var(--color-muted)]">Read these safety rules once. Your acknowledgment is saved to your account.</p>
        </div>
        <ul className="list-disc space-y-2 pl-5 text-sm">
          <li>Keep your real name, contact details, and address private.</li>
          <li>The app is for adults 18 and older. Harassment, hate speech, and scams aren’t allowed.</li>
          <li>New chats limit sharing links and contact details for the first 24 hours.</li>
          <li>You can block or report anyone from a chat.</li>
        </ul>
        <div className="flex flex-wrap gap-3 text-sm underline underline-offset-2">
          <Link href="/guidelines" target="_blank" rel="noopener">Community Guidelines</Link>
          <Link href="/safety" target="_blank" rel="noopener">Safety Center</Link>
        </div>
        {error && <p role="alert" className="text-sm text-red-500">{error === 'required' ? 'Check the box to continue.' : error === 'signout' ? 'Could not sign out. Try again.' : 'Could not save your acknowledgment. Try again.'}</p>}
        <form action={acknowledge} className="space-y-4">
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" name="acknowledge_safety" value="yes" required className="h-5 w-5 shrink-0" />
            I’ve read and understand the safety rules.
          </label>
          <button className="min-h-11 w-full rounded-lg bg-[var(--color-primary)] px-4 font-semibold text-[var(--color-primary-foreground)]">Continue to Anon Connect</button>
        </form>
        <form action={signOut}><button className="min-h-11 text-sm underline underline-offset-2">Sign out</button></form>
      </section>
    </main>
  );
}
