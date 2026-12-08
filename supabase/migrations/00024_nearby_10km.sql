-- Extend Nearby without retaining exact coordinates or requesting them on every visit.
ALTER TABLE public.nearby_presence DROP CONSTRAINT IF EXISTS nearby_presence_radius_preference_check;
ALTER TABLE public.nearby_presence ADD CONSTRAINT nearby_presence_radius_preference_check
  CHECK (radius_preference IN (100, 250, 500, 1000, 10000));

CREATE OR REPLACE FUNCTION public.search_nearby_presence(p_user_id uuid, p_radius_meters int DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
  v_origin geography;
  v_radius int;
  v_users jsonb;
BEGIN
  DELETE FROM public.nearby_presence WHERE expires_at <= now() OR NOT is_active;

  SELECT np.fuzzed_location, COALESCE(p_radius_meters, np.radius_preference, 500)
    INTO v_origin, v_radius
  FROM public.nearby_presence np
  WHERE np.user_id = p_user_id AND np.is_active AND np.expires_at > now();

  IF v_origin IS NULL THEN
    RETURN jsonb_build_object('users', '[]'::jsonb, 'nearby_active', false);
  END IF;

  IF v_radius NOT IN (100, 250, 500, 1000, 10000) THEN
    RAISE EXCEPTION 'Unsupported Nearby radius' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(result.card) ORDER BY result.distance), '[]'::jsonb)
    INTO v_users
  FROM (
    SELECT
      jsonb_build_object(
        'user_id', p.id, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
        'age_range', p.age_range, 'gender', p.gender, 'bio', p.bio,
        'interests', p.interests, 'languages', p.languages,
        'distance_band', CASE
          WHEN d.meters <= 100 THEN 'within 100 m'
          WHEN d.meters <= 500 THEN 'within 500 m'
          WHEN d.meters <= 1000 THEN 'within 1 km'
          ELSE 'within 10 km'
        END,
        'last_seen_at', np.last_updated_at
      ) AS card,
      d.meters AS distance
    FROM public.nearby_presence np
    JOIN public.public_profiles p ON p.id = np.user_id
    CROSS JOIN LATERAL (SELECT ST_Distance(np.fuzzed_location, v_origin) AS meters) d
    WHERE np.user_id <> p_user_id
      AND np.is_active AND np.expires_at > now()
      AND p.is_visible AND NOT p.is_banned AND NOT p.is_suspended
      AND ST_DWithin(np.fuzzed_location, v_origin, v_radius)
      AND NOT EXISTS (
        SELECT 1 FROM public.blocks b
        WHERE (b.blocker_id = p_user_id AND b.blocked_id = np.user_id)
           OR (b.blocker_id = np.user_id AND b.blocked_id = p_user_id)
      )
    ORDER BY d.meters, p.id
    LIMIT 50
  ) AS result;

  RETURN jsonb_build_object('users', v_users, 'nearby_active', true, 'radius', v_radius);
END;
$$;

-- Only the authenticated Next.js endpoint may pick the user ID.
REVOKE ALL ON FUNCTION public.search_nearby_presence(uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_nearby_presence(uuid, int) TO service_role;
