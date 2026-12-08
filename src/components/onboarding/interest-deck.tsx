'use client';

import { useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { SwipeChoicePad } from './swipe-choice-pad';

export function InterestDeck({ choices, selected, onAdd }: {
  choices: readonly string[]; selected: readonly string[]; onAdd: (topic: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const topic = choices[index];
  if (!topic) return (
    <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-4">
      <p role="status" className="text-sm">You’ve seen all the cards. You can still edit your choices in the list.</p>
      <button type="button" onClick={() => setIndex(0)} className="min-h-11 text-sm font-semibold underline">Start over</button>
    </div>
  );
  const already = selected.includes(topic);
  const canAdd = selected.length < 10 || already;
  function pass() { setIndex(index + 1); }
  function add() {
    if (!canAdd) return;
    if (!already) onAdd(topic);
    setIndex(index + 1);
  }
  return (
    <div className="space-y-3">
      <SwipeChoicePad label="Swipe to choose an interest" onLeft={pass} onRight={add}>
        <div className="grid min-h-36 place-content-center rounded-2xl border border-[var(--color-border)] bg-[var(--color-accent-subtle)] px-4 text-center">
          <p className="text-xs text-[var(--color-muted)]">{index + 1} of {choices.length}</p>
          <p aria-live="polite" className="mt-2 text-2xl font-semibold">{topic}</p>
          {already && <p className="mt-1 text-xs">Already selected</p>}
        </div>
      </SwipeChoicePad>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--color-border)] text-sm" onClick={pass}><ArrowLeft aria-hidden className="h-4 w-4" /> Pass</button>
        <button type="button" disabled={!canAdd} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--color-primary)] text-sm text-[var(--color-primary-foreground)] disabled:opacity-50" onClick={add}>Interested <ArrowRight aria-hidden className="h-4 w-4" /></button>
      </div>
      <p className="text-xs text-[var(--color-muted)]">{canAdd ? 'Swipe left to pass, right if interested.' : 'You’ve selected 10. Remove a topic in the list to add another.'}</p>
    </div>
  );
}
