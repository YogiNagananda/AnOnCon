'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { CHAT_INBOX_REFRESH, CHAT_INCOMING_FALLBACK, CONNECTION_REQUESTS_REFRESH, recentSignalStart } from '@/lib/chat/messages';
import type { IncomingMessage, IncomingRequest } from '@/lib/chat/messages';
import { browserAlertsEnabled, showBrowserAlert } from '@/lib/chat/browser-alerts';
import { connectionRequestAlertCopy, type ConnectionRequestAlert } from '@/lib/chat/request-alerts';

export interface UnreadCounts {
  pendingRequests: number;
  unreadMessages: number;
}

export function useRealtimeCounts(userId: string | null) {
  const supabase = useMemo(() => createClient(), []);
  const [counts, setCounts] = useState<UnreadCounts>({ pendingRequests: 0, unreadMessages: 0 });

  const fetchCounts = useCallback(async (signal?: AbortSignal) => {
    if (!userId) return;
    try {
      const res = await fetch('/api/notifications/counts', { cache: 'no-store', signal });
      if (!res.ok) return;
      const data = await res.json();
      if (!signal?.aborted) setCounts({
        pendingRequests: Number(data.pendingRequests) || 0,
        unreadMessages: Number(data.unreadMessages) || 0,
      });
    } catch {
      // A transient disconnect does not clear the existing badge.
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    let badgeTimer: ReturnType<typeof setTimeout> | undefined;
    let signalTimer: ReturnType<typeof setTimeout> | undefined;
    let checking = false;
    let since: string | undefined;
    let startedAt: string | undefined;
    let authExpired = false;
    let channelReady = false;
    let claiming = false;
    let claimAgain = false;
    let claimRetryAfter = 0;
    const closedRequests = new Set<string>();
    const seen = new Set<string>();
    const signaled = new Set<string>();

    function remember(set: Set<string>, id: string) {
      if (set.has(id)) return false;
      set.add(id);
      if (set.size > 500) {
        const oldest = set.values().next().value;
        if (oldest) set.delete(oldest);
      }
      return true;
    }

    function scheduleRefresh(inbox = true) {
      if (controller.signal.aborted) return;
      if (inbox) window.dispatchEvent(new Event(CHAT_INBOX_REFRESH));
      if (badgeTimer) return;
      badgeTimer = setTimeout(() => {
        badgeTimer = undefined;
        void fetchCounts(controller.signal);
      }, 200);
    }

    function notify(message: IncomingMessage) {
      if (!remember(seen, message.id) || message.read_at) return;
      const href = `/dashboard/chat/${message.chat_id}`;
      if (document.visibilityState === 'visible') {
        if (window.location.pathname === href) return;
        toast('New message', {
          id: `incoming:${message.chat_id}`,
          action: { label: 'Open chat', onClick: () => window.location.assign(href) },
        });
      } else {
        void showBrowserAlert(userId!, message.id, href).catch(() => {});
      }
    }

    function refreshRequests() {
      window.dispatchEvent(new Event(CONNECTION_REQUESTS_REFRESH));
      scheduleRefresh(false);
    }

    const requestsHref = '/dashboard/discover?tab=requests';

    function canShowRequestAlert() {
      if (document.visibilityState !== 'visible') {
        try {
          return browserAlertsEnabled(userId!);
        } catch {
          return false;
        }
      }
      return window.location.pathname !== '/dashboard/discover' ||
        new URLSearchParams(window.location.search).get('tab') !== 'requests';
    }

    function notifyRequest(alert: ConnectionRequestAlert) {
      if (closedRequests.has(alert.request_id) || !canShowRequestAlert()) return;
      const copy = connectionRequestAlertCopy(alert);
      if (!copy || !remember(seen, copy.id)) return;
      if (document.visibilityState === 'visible') {
        toast(copy.title, {
          id: copy.id,
          action: { label: 'View requests', onClick: () => window.location.assign(requestsHref) },
        });
      } else {
        void showBrowserAlert(userId!, copy.id, requestsHref, copy.body).catch(() => {});
      }
    }

    async function claimRequestAlerts() {
      if (controller.signal.aborted || !navigator.onLine || authExpired ||
          performance.now() < claimRetryAfter || !canShowRequestAlert()) return;
      if (claiming) {
        claimAgain = true;
        return;
      }
      claiming = true;
      try {
        const res = await fetch('/api/notifications/request-alerts', {
          method: 'POST', cache: 'no-store', signal: controller.signal,
        });
        if (res.status === 401) authExpired = true;
        if (!res.ok) {
          claimRetryAfter = performance.now() + 60_000;
          return;
        }
        const data = await res.json() as { alerts: ConnectionRequestAlert[] };
        if (!controller.signal.aborted) data.alerts.forEach(notifyRequest);
      } catch {
        claimRetryAfter = performance.now() + 60_000;
      } finally {
        claiming = false;
        if (claimAgain) {
          claimAgain = false;
          void claimRequestAlerts();
        }
      }
    }

    async function poll() {
      if (controller.signal.aborted || checking || !navigator.onLine || authExpired) return;
      checking = true;
      try {
        const suffix = since ? `?since=${encodeURIComponent(recentSignalStart(since))}` : '';
        const res = await fetch(`/api/notifications/incoming${suffix}`, {
          cache: 'no-store', signal: controller.signal,
        });
        if (res.status === 401) authExpired = true;
        if (!res.ok) return;
        const data = await res.json() as { checkedAt: string; messages: IncomingMessage[]; requests: IncomingRequest[] };
        if (controller.signal.aborted) return;
        since = data.checkedAt;
        startedAt ??= since;
        const cutoff = Date.parse(startedAt);
        const incoming = data.messages.filter((message) => remember(signaled, message.id));
        const requests = data.requests.filter((request) => remember(signaled, `request:${request.id}`));
        if (requests.length) {
          refreshRequests();
          void claimRequestAlerts();
        }
        if (incoming.length) {
          window.dispatchEvent(new CustomEvent(CHAT_INCOMING_FALLBACK, { detail: incoming }));
          scheduleRefresh();
          incoming.filter((message) => Date.parse(message.created_at) >= cutoff).forEach(notify);
        }
      } catch {
        // Realtime still works independently of the fallback.
      } finally {
        checking = false;
      }
    }

    async function tick() {
      await poll();
      if (!controller.signal.aborted && !authExpired) {
        signalTimer = setTimeout(tick, document.visibilityState === 'visible'
          ? (channelReady ? 4000 : 2500) : 15000);
      }
    }

    void fetchCounts(controller.signal);
    void tick();
    void claimRequestAlerts();
    const requestAlertTimer = setInterval(claimRequestAlerts, 30_000);
    const channel = supabase.channel(`realtime_counts_${userId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'connection_requests', filter: `receiver_id=eq.${userId}`,
      }, ({ new: row }) => {
        if (controller.signal.aborted) return;
        refreshRequests();
        if (row.receiver_id === userId && row.sender_id !== userId && row.status === 'pending') {
          void claimRequestAlerts();
        }
      })
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'connection_requests', filter: `receiver_id=eq.${userId}`,
      }, ({ new: row }) => {
        if (controller.signal.aborted) return;
        if (row.id && row.status !== 'pending') {
          remember(closedRequests, row.id);
          for (const number of [1, 2, 3]) {
            toast.dismiss(`incoming-request:${row.id}:${number}`);
          }
        }
        refreshRequests();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: row }) => {
        if (controller.signal.aborted) return;
        scheduleRefresh();
        if (row.sender_id !== userId && !row.is_deleted && !row.deleted_by_users?.includes(userId)) {
          notify(row as IncomingMessage);
        }
      })
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'messages',
      }, () => scheduleRefresh())
      .subscribe((status) => {
        if (controller.signal.aborted) return;
        channelReady = status === 'SUBSCRIBED';
      });

    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      if (!checking) {
        if (signalTimer) clearTimeout(signalTimer);
        void tick();
      }
      scheduleRefresh();
      void claimRequestAlerts();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);

    return () => {
      controller.abort();
      clearInterval(requestAlertTimer);
      if (badgeTimer) clearTimeout(badgeTimer);
      if (signalTimer) clearTimeout(signalTimer);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      void supabase.removeChannel(channel);
    };
  }, [userId, supabase, fetchCounts]);

  return { counts, refreshCounts: fetchCounts };
}
