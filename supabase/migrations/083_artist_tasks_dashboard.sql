-- Real-time operational dashboard + full task management.
--
-- Adds task attachments (private storage), task activity history, task
-- review/approval workflow records, calendar "interview" event type,
-- deadline reminder processing, realtime publication entries, and keeps
-- the latest invitation/cleanup functions in sync.

-- ---------------------------------------------------------------------------
-- Calendar: add "interview" event type
-- ---------------------------------------------------------------------------

ALTER TABLE public.artist_calendar_events
  DROP CONSTRAINT IF EXISTS artist_calendar_events_event_type_check;
ALTER TABLE public.artist_calendar_events
  ADD CONSTRAINT artist_calendar_events_event_type_check
  CHECK (event_type IN (
    'meeting', 'rehearsal', 'recording', 'interview',
    'performance', 'release', 'travel', 'deadline', 'other'
  ));

-- ---------------------------------------------------------------------------
-- Tasks: deadline reminder tracking
-- ---------------------------------------------------------------------------

ALTER TABLE public.artist_tasks
  ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS artist_tasks_due_reminder_idx
  ON public.artist_tasks(due_at)
  WHERE archived_at IS NULL
    AND reminder_sent_at IS NULL
    AND due_at IS NOT NULL
    AND status IN ('backlog', 'todo', 'in_progress', 'under_review');

CREATE OR REPLACE FUNCTION public.reset_artist_task_reminder_on_reschedule()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.due_at IS DISTINCT FROM OLD.due_at
     OR NEW.status IN ('backlog', 'todo', 'in_progress', 'under_review') THEN
    IF NEW.due_at IS DISTINCT FROM OLD.due_at
       OR NEW.status IS DISTINCT FROM OLD.status THEN
      NEW.reminder_sent_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.reset_artist_task_reminder_on_reschedule() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reset_artist_task_reminder_on_reschedule() FROM PUBLIC;

DROP TRIGGER IF EXISTS artist_tasks_reset_reminder_on_reschedule ON public.artist_tasks;
CREATE TRIGGER artist_tasks_reset_reminder_on_reschedule
  BEFORE UPDATE OF due_at, status ON public.artist_tasks
  FOR EACH ROW EXECUTE FUNCTION public.reset_artist_task_reminder_on_reschedule();

-- ---------------------------------------------------------------------------
-- Task attachments
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.artist_task_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  task_id UUID NOT NULL,
  original_name TEXT NOT NULL CHECK (length(btrim(original_name)) BETWEEN 1 AND 255),
  content_type TEXT NOT NULL CHECK (content_type IN (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/rtf',
    'text/rtf',
    'text/plain',
    'text/csv',
    'image/jpeg',
    'image/png',
    'image/webp'
  )),
  file_size BIGINT NOT NULL CHECK (file_size > 0 AND file_size <= 16777216),
  storage_path TEXT NOT NULL,
  uploaded_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_task_attachments_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_task_attachments_account_path_key UNIQUE (account_id, storage_path),
  CONSTRAINT artist_task_attachments_task_account_fkey
    FOREIGN KEY (account_id, task_id)
    REFERENCES public.artist_tasks(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_task_attachments_uploader_account_fkey
    FOREIGN KEY (account_id, uploaded_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE INDEX IF NOT EXISTS artist_task_attachments_account_task_idx
  ON public.artist_task_attachments(account_id, task_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.enforce_artist_task_attachment_relationships()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.uploaded_by_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = NEW.uploaded_by_user_id
      AND p.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'uploader must belong to the same account'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' OR NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
    IF NEW.storage_path !~ (
      '^account-' || NEW.account_id::text
      || '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[A-Za-z0-9._-]+$'
    ) THEN
      RAISE EXCEPTION 'attachment storage path must be account scoped'
        USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'task-attachments'
        AND o.name = NEW.storage_path
    ) THEN
      RAISE EXCEPTION 'attachment storage object must exist before metadata is inserted'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_artist_task_attachment_relationships() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_artist_task_attachment_relationships() FROM PUBLIC;

DROP TRIGGER IF EXISTS artist_task_attachments_enforce_relationships
  ON public.artist_task_attachments;
CREATE TRIGGER artist_task_attachments_enforce_relationships
  BEFORE INSERT OR UPDATE OF account_id, task_id, storage_path, uploaded_by_user_id
  ON public.artist_task_attachments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_artist_task_attachment_relationships();

ALTER TABLE public.artist_task_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS artist_task_attachments_select ON public.artist_task_attachments;
CREATE POLICY artist_task_attachments_select ON public.artist_task_attachments
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));

DROP POLICY IF EXISTS artist_task_attachments_insert ON public.artist_task_attachments;
CREATE POLICY artist_task_attachments_insert ON public.artist_task_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND uploaded_by_user_id = auth.uid()
  );

DROP POLICY IF EXISTS artist_task_attachments_delete ON public.artist_task_attachments;
CREATE POLICY artist_task_attachments_delete ON public.artist_task_attachments
  FOR DELETE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));

REVOKE ALL ON public.artist_task_attachments FROM anon, authenticated;
GRANT SELECT ON public.artist_task_attachments TO authenticated;
GRANT INSERT (
  id,
  account_id,
  task_id,
  original_name,
  content_type,
  file_size,
  storage_path,
  uploaded_by_user_id
) ON public.artist_task_attachments TO authenticated;
GRANT DELETE ON public.artist_task_attachments TO authenticated;
GRANT ALL ON public.artist_task_attachments TO service_role;

-- ---------------------------------------------------------------------------
-- Task activity history
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.artist_task_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  task_id UUID NOT NULL,
  actor_user_id UUID,
  action TEXT NOT NULL CHECK (length(btrim(action)) BETWEEN 1 AND 80),
  field TEXT CHECK (field IS NULL OR length(field) <= 80),
  old_value TEXT CHECK (old_value IS NULL OR length(old_value) <= 1000),
  new_value TEXT CHECK (new_value IS NULL OR length(new_value) <= 1000),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_task_activities_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_task_activities_task_account_fkey
    FOREIGN KEY (account_id, task_id)
    REFERENCES public.artist_tasks(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_task_activities_actor_account_fkey
    FOREIGN KEY (account_id, actor_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE INDEX IF NOT EXISTS artist_task_activities_account_task_created_idx
  ON public.artist_task_activities(account_id, task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS artist_task_activities_account_created_idx
  ON public.artist_task_activities(account_id, created_at DESC);

ALTER TABLE public.artist_task_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS artist_task_activities_select ON public.artist_task_activities;
CREATE POLICY artist_task_activities_select ON public.artist_task_activities
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));

DROP POLICY IF EXISTS artist_task_activities_insert ON public.artist_task_activities;
CREATE POLICY artist_task_activities_insert ON public.artist_task_activities
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND (actor_user_id IS NULL OR actor_user_id = auth.uid())
  );

REVOKE ALL ON public.artist_task_activities FROM anon, authenticated;
GRANT SELECT ON public.artist_task_activities TO authenticated;
GRANT INSERT (
  id,
  account_id,
  task_id,
  actor_user_id,
  action,
  field,
  old_value,
  new_value,
  metadata
) ON public.artist_task_activities TO authenticated;
GRANT ALL ON public.artist_task_activities TO service_role;

-- ---------------------------------------------------------------------------
-- Task review / approval workflow
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.artist_task_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  task_id UUID NOT NULL,
  requested_by_user_id UUID,
  reviewer_user_id UUID,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'revision_requested')),
  note TEXT CHECK (note IS NULL OR length(note) <= 3000),
  decision_note TEXT CHECK (decision_note IS NULL OR length(decision_note) <= 3000),
  decided_by_user_id UUID,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_task_reviews_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_task_reviews_task_account_fkey
    FOREIGN KEY (account_id, task_id)
    REFERENCES public.artist_tasks(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_task_reviews_requester_account_fkey
    FOREIGN KEY (account_id, requested_by_user_id)
    REFERENCES public.profiles(account_id, user_id),
  CONSTRAINT artist_task_reviews_reviewer_account_fkey
    FOREIGN KEY (account_id, reviewer_user_id)
    REFERENCES public.profiles(account_id, user_id),
  CONSTRAINT artist_task_reviews_decider_account_fkey
    FOREIGN KEY (account_id, decided_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE INDEX IF NOT EXISTS artist_task_reviews_account_task_created_idx
  ON public.artist_task_reviews(account_id, task_id, created_at DESC);

DROP TRIGGER IF EXISTS artist_task_reviews_set_updated_at ON public.artist_task_reviews;
CREATE TRIGGER artist_task_reviews_set_updated_at
  BEFORE UPDATE ON public.artist_task_reviews
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.artist_task_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS artist_task_reviews_select ON public.artist_task_reviews;
CREATE POLICY artist_task_reviews_select ON public.artist_task_reviews
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));

DROP POLICY IF EXISTS artist_task_reviews_insert ON public.artist_task_reviews;
CREATE POLICY artist_task_reviews_insert ON public.artist_task_reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
  );

DROP POLICY IF EXISTS artist_task_reviews_update ON public.artist_task_reviews;
CREATE POLICY artist_task_reviews_update ON public.artist_task_reviews
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'))
  WITH CHECK (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));

REVOKE ALL ON public.artist_task_reviews FROM anon, authenticated;
GRANT SELECT ON public.artist_task_reviews TO authenticated;
GRANT INSERT (
  id,
  account_id,
  task_id,
  requested_by_user_id,
  reviewer_user_id,
  status,
  note,
  decision_note,
  decided_by_user_id,
  decided_at
) ON public.artist_task_reviews TO authenticated;
GRANT UPDATE (
  status,
  decision_note,
  reviewer_user_id,
  decided_by_user_id,
  decided_at
) ON public.artist_task_reviews TO authenticated;
GRANT ALL ON public.artist_task_reviews TO service_role;

-- ---------------------------------------------------------------------------
-- Task attachments private storage bucket + policies
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'task-attachments',
  'task-attachments',
  FALSE,
  16777216,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/rtf',
    'text/rtf',
    'text/plain',
    'text/csv',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Task attachments are readable by workspace members"
  ON storage.objects;
CREATE POLICY "Task attachments are readable by workspace members"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'task-attachments'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id)
          IN ('manager', 'assistant', 'artist')
        AND EXISTS (
          SELECT 1 FROM public.artist_task_attachments a
          WHERE a.account_id = p.account_id
            AND a.storage_path = storage.objects.name
        )
    )
  );

DROP POLICY IF EXISTS "Managers and assistants upload task attachments"
  ON storage.objects;
CREATE POLICY "Managers and assistants upload task attachments"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'task-attachments'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id)
          IN ('manager', 'assistant')
    )
  );

DROP POLICY IF EXISTS "Managers and assistants delete task attachments"
  ON storage.objects;
CREATE POLICY "Managers and assistants delete task attachments"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'task-attachments'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id)
          IN ('manager', 'assistant')
    )
  );

-- ---------------------------------------------------------------------------
-- Deadline reminder processing
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.process_artist_task_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_notification_count INTEGER;
BEGIN
  WITH due_tasks AS (
    SELECT id, account_id, title, assignee_user_id, due_at
    FROM public.artist_tasks
    WHERE archived_at IS NULL
      AND status IN ('backlog', 'todo', 'in_progress', 'under_review')
      AND due_at IS NOT NULL
      AND due_at > NOW()
      AND due_at <= NOW() + INTERVAL '24 hours'
      AND reminder_sent_at IS NULL
    ORDER BY due_at
    FOR UPDATE SKIP LOCKED
    LIMIT 100
  ),
  marked_tasks AS (
    UPDATE public.artist_tasks t
    SET reminder_sent_at = NOW()
    FROM due_tasks d
    WHERE t.id = d.id
    RETURNING t.id, t.account_id, t.title, t.assignee_user_id, t.due_at
  ),
  recipients AS (
    SELECT m.id AS task_id, m.account_id, m.title, m.due_at, p.user_id
    FROM marked_tasks m
    JOIN public.profiles p
      ON p.account_id = m.account_id
     AND (m.assignee_user_id IS NULL OR p.user_id = m.assignee_user_id)
  ),
  inserted_notifications AS (
    INSERT INTO public.notifications (
      account_id,
      user_id,
      type,
      title,
      body
    )
    SELECT
      r.account_id,
      r.user_id,
      'task_due_reminder',
      'Task due soon',
      r.title || ' is due ' || to_char(r.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC'
    FROM recipients r
    RETURNING id
  )
  SELECT COUNT(*) INTO v_notification_count FROM inserted_notifications;

  RETURN v_notification_count;
END;
$$;

ALTER FUNCTION public.process_artist_task_reminders() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.process_artist_task_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_artist_task_reminders() TO service_role;

-- ---------------------------------------------------------------------------
-- Profile cleanup: clear new task user references
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.clear_artist_workspace_user_refs()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_account_changed BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_account_changed := TRUE;
  ELSE
    v_account_changed := NEW.account_id IS DISTINCT FROM OLD.account_id;
  END IF;

  IF v_account_changed THEN
    UPDATE public.artist_projects
    SET manager_user_id = NULL
    WHERE account_id = OLD.account_id
      AND manager_user_id = OLD.user_id;
    UPDATE public.artist_projects
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_milestones
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_tasks
    SET assignee_user_id = NULL
    WHERE account_id = OLD.account_id
      AND assignee_user_id = OLD.user_id;
    UPDATE public.artist_tasks
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_task_comments
    SET author_user_id = NULL
    WHERE account_id = OLD.account_id
      AND author_user_id = OLD.user_id;
    UPDATE public.artist_task_attachments
    SET uploaded_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND uploaded_by_user_id = OLD.user_id;
    UPDATE public.artist_task_activities
    SET actor_user_id = NULL
    WHERE account_id = OLD.account_id
      AND actor_user_id = OLD.user_id;
    UPDATE public.artist_task_reviews
    SET requested_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND requested_by_user_id = OLD.user_id;
    UPDATE public.artist_task_reviews
    SET reviewer_user_id = NULL
    WHERE account_id = OLD.account_id
      AND reviewer_user_id = OLD.user_id;
    UPDATE public.artist_task_reviews
    SET decided_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND decided_by_user_id = OLD.user_id;
    UPDATE public.artist_correspondence
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_follow_ups
    SET assigned_user_id = NULL
    WHERE account_id = OLD.account_id
      AND assigned_user_id = OLD.user_id;
    UPDATE public.artist_follow_ups
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_calendar_events
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_recording_songs
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_recording_sessions
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_recording_versions
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
    UPDATE public.artist_recording_reviews
    SET reviewed_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND reviewed_by_user_id = OLD.user_id;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.clear_artist_workspace_user_refs() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.clear_artist_workspace_user_refs() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Invitation redemption guard: include new account-scoped tables
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;
  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;
  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_projects WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_milestones WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_tasks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_task_comments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_task_attachments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_task_activities WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_task_reviews WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_correspondence WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_follow_ups WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_calendar_events WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_recording_songs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_recording_sessions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_recording_versions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_recording_reviews WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_workspace_roles WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_project_shares WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM shop_products WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;
  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- Realtime publication for operational dashboard/task views
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  tbl TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'artist_tasks',
      'artist_projects',
      'artist_task_comments',
      'artist_task_attachments',
      'artist_task_activities',
      'artist_task_reviews',
      'artist_calendar_events',
      'artist_correspondence',
      'artist_follow_ups',
      'artist_recording_sessions'
    ] LOOP
      BEGIN
        EXECUTE format(
          'ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',
          tbl
        );
      EXCEPTION WHEN duplicate_object THEN
        NULL;
      WHEN insufficient_privilege THEN
        NULL;
      END;
    END LOOP;
  END IF;
END;
$$;
