-- Share alert claims across a recipient's browsers without exposing a new writable table.
CREATE TABLE IF NOT EXISTS public.connection_request_alert_state (
  request_id uuid PRIMARY KEY REFERENCES public.connection_requests(id) ON DELETE CASCADE,
  alert_count smallint NOT NULL CHECK (alert_count BETWEEN 1 AND 3),
  last_alert_at timestamptz NOT NULL
);

ALTER TABLE public.connection_request_alert_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.connection_request_alert_state FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_connection_requests_pending_recipient
  ON public.connection_requests (receiver_id, created_at)
  WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.claim_connection_request_alerts()
RETURNS TABLE (request_id uuid, alert_number smallint)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH eligible AS MATERIALIZED (
    SELECT request.id, (COALESCE(state.alert_count, 0) + 1)::smallint AS next_alert
    FROM public.connection_requests AS request
    LEFT JOIN public.connection_request_alert_state AS state ON state.request_id = request.id
    WHERE request.receiver_id = (SELECT auth.uid())
      AND request.sender_id <> request.receiver_id
      AND request.status = 'pending'
      AND request.expires_at > now()
      AND NOT public.is_blocked(request.receiver_id, request.sender_id)
      AND (
        state.alert_count IS NULL
        OR (state.alert_count = 1 AND state.last_alert_at <= now() - interval '10 minutes')
        OR (state.alert_count = 2 AND state.last_alert_at <= now() - interval '23 hours 50 minutes')
      )
    ORDER BY COALESCE(state.last_alert_at, request.created_at), request.id
    LIMIT 3
    FOR UPDATE OF request SKIP LOCKED
  )
  INSERT INTO public.connection_request_alert_state AS state (request_id, alert_count, last_alert_at)
  SELECT eligible.id, eligible.next_alert, now()
  FROM eligible
  ON CONFLICT ON CONSTRAINT connection_request_alert_state_pkey DO UPDATE
    SET alert_count = EXCLUDED.alert_count, last_alert_at = EXCLUDED.last_alert_at
    -- A concurrent old snapshot cannot consume the same ordinal again.
    WHERE state.alert_count = EXCLUDED.alert_count - 1
  RETURNING state.request_id, state.alert_count;
$$;

REVOKE ALL ON FUNCTION public.claim_connection_request_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_connection_request_alerts() TO authenticated;
