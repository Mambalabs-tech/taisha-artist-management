-- ============================================================
-- 078 — Slack recording review RPC
--
-- Additive. Allows a Slack-initiated recording review decision to be
-- recorded with an explicit acting user (the Taisha member mapped from
-- the Slack member who clicked the button), rather than relying on
-- auth.uid() which is unavailable to server-side service-role calls.
--
-- Depends on migration 074's artist_recording_versions,
-- artist_recording_reviews, and transition_artist_recording_version.
-- ============================================================

CREATE OR REPLACE FUNCTION public.review_artist_recording_version(
  p_version_id UUID,
  p_action TEXT,
  p_notes TEXT,
  p_acting_user_id UUID
)
RETURNS public.artist_recording_versions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := p_acting_user_id;
  v_account_id UUID;
  v_status TEXT;
  v_version public.artist_recording_versions%ROWTYPE;
  v_role TEXT;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 3000 THEN
    RAISE EXCEPTION 'Review notes are too long' USING ERRCODE = '22023';
  END IF;

  SELECT account_id, status
  INTO v_account_id, v_status
  FROM public.artist_recording_versions
  WHERE id = p_version_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recording version not found' USING ERRCODE = 'P0002';
  END IF;

  -- Resolve the acting user's workspace role from their profile + any
  -- explicit override, without relying on auth.uid().
  SELECT CASE
    WHEN p.account_role::text IN ('owner', 'admin') THEN 'manager'
    ELSE COALESCE(
      r.role,
      CASE p.account_role::text
        WHEN 'agent' THEN 'assistant'
        WHEN 'viewer' THEN 'artist'
      END
    )
  END
  INTO v_role
  FROM public.profiles p
  LEFT JOIN public.artist_workspace_roles r
    ON r.account_id = p.account_id
   AND r.user_id = p.user_id
  WHERE p.user_id = v_caller_id
    AND p.account_id = v_account_id
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('manager', 'assistant', 'artist') THEN
    RAISE EXCEPTION 'Not authorized to review this recording' USING ERRCODE = '42501';
  END IF;

  IF p_action IN ('approve', 'changes_requested') THEN
    IF v_status <> 'submitted' THEN
      RAISE EXCEPTION 'Only submitted versions can be reviewed' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.artist_recording_reviews (
      account_id, version_id, decision, notes, reviewed_by_user_id
    )
    VALUES (
      v_account_id, p_version_id,
      CASE WHEN p_action = 'approve' THEN 'approved' ELSE 'changes_requested' END,
      NULLIF(btrim(p_notes), ''),
      v_caller_id
    );
    UPDATE public.artist_recording_versions
    SET status = CASE WHEN p_action = 'approve' THEN 'approved' ELSE 'changes_requested' END,
        updated_at = NOW()
    WHERE id = p_version_id
    RETURNING * INTO v_version;
  ELSE
    RAISE EXCEPTION 'Invalid recording review action' USING ERRCODE = '22023';
  END IF;

  RETURN v_version;
END;
$$;

ALTER FUNCTION public.review_artist_recording_version(UUID, TEXT, TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.review_artist_recording_version(UUID, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_artist_recording_version(UUID, TEXT, TEXT, UUID) TO authenticated, service_role;
