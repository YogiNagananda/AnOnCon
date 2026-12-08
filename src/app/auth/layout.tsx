import Link from 'next/link';
import { MessageCircle } from 'lucide-react';

export const metadata = {
  title: 'Account - Anon Connect',
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-[var(--color-bg)] px-4 py-6 text-[var(--color-text)] sm:py-12">
      <div className="w-full max-w-md">
        <header className="mb-5 flex items-center justify-between gap-3 px-1">
          <Link href="/" className="inline-flex items-center gap-2.5 text-base font-semibold tracking-tight">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--color-primary)] text-[var(--color-primary-foreground)]">
              <MessageCircle aria-hidden="true" className="h-[18px] w-[18px]" />
            </span>
            Anon Connect
          </Link>
          <span className="text-sm text-[var(--color-muted)]">18 and over</span>
        </header>

        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 sm:p-8">
          {children}
        </div>

        <footer className="mt-5 space-y-2 px-1 text-sm leading-relaxed text-[var(--color-muted)]">
          <p>By continuing, you confirm you’re 18 or older and agree to our Terms and Privacy Policy.</p>
          <nav aria-label="Account help" className="flex flex-wrap gap-x-5 gap-y-2 text-[var(--color-text-secondary)]">
            <Link href="/terms" className="underline underline-offset-4">Terms</Link>
            <Link href="/privacy" className="underline underline-offset-4">Privacy Policy</Link>
            <Link href="/safety" className="underline underline-offset-4">Safety Center</Link>
          </nav>
        </footer>
      </div>
    </div>
  );
}
