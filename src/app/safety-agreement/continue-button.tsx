'use client';

import { useFormStatus } from 'react-dom';

export function ContinueButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending}
      className="min-h-11 w-full rounded-lg bg-[var(--color-primary)] px-4 font-semibold text-[var(--color-primary-foreground)] disabled:opacity-70">
      {pending ? 'Opening Anon Connect…' : 'Continue to Anon Connect'}
    </button>
  );
}
