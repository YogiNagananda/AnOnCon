'use client';

import { useRef, type ReactNode, type TouchEvent } from 'react';
import { onboardingSwipe } from '@/lib/auth/onboarding-swipe';

export function SwipeChoicePad({ children, label, onLeft, onRight }: {
  children: ReactNode; label: string; onLeft: () => void; onRight: () => void;
}) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  function begin(event: TouchEvent) {
    start.current = null;
    if (event.touches.length !== 1) return;
    const t = event.touches[0];
    if (t.clientX < 18 || t.clientX > window.innerWidth - 18) return;
    start.current = { x: t.clientX, y: t.clientY, id: t.identifier };
  }
  function finish(event: TouchEvent) {
    const s = start.current;
    start.current = null;
    if (!s || event.touches.length) return;
    const t = Array.from(event.changedTouches).find((touch) => touch.identifier === s.id);
    if (!t) return;
    const direction = onboardingSwipe(s.x, s.y, t.clientX, t.clientY);
    if (direction === 'left') onLeft();
    if (direction === 'right') onRight();
  }
  return <div className="touch-pan-y select-none" role="group" aria-label={label}
    onTouchStart={begin} onTouchEnd={finish} onTouchCancel={() => { start.current = null; }}>{children}</div>;
}
