-- Combined artist-workspace migration bundle.

-- Replaces draft migrations 071–076. Apply this file once, in section order, after migration 070.

-- Section 071: Projects and tasks

CREATE OR REPLACE FUNCTION public.current_artist_workspace_role(p_account_id UUID)
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE p.account_role::text
    WHEN 'owner' THEN 'manager'
    WHEN 'admin' THEN 'manager'
    WHEN 'agent' THEN 'assistant'
    WHEN 'viewer' THEN 'artist'
  END
  FROM public.profiles p
  WHERE p.user_id = auth.uid()
    AND p.account_id = p_account_id
  LIMIT 1;
$$;

ALTER FUNCTION public.current_artist_workspace_role(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.current_artist_workspace_role(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_artist_workspace_role(UUID) TO authenticated, service_role;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_account_user_key
  ON public.profiles(account_id, user_id);

CREATE TABLE IF NOT EXISTS public.artist_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  description TEXT,
  project_type TEXT NOT NULL DEFAULT 'other'
    CHECK (project_type IN ('album', 'ep', 'single', 'music_video', 'tour', 'campaign', 'partnership', 'other')),
  status TEXT NOT NULL DEFAULT 'planning'
    CHECK (status IN ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  start_date DATE,
  target_date DATE,
  budget_amount NUMERIC(12, 2) CHECK (budget_amount IS NULL OR budget_amount >= 0),
  budget_currency TEXT CHECK (budget_currency IS NULL OR budget_currency ~ '^[A-Z]{3}$'),
  manager_user_id UUID,
  created_by_user_id UUID,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_projects_dates_check
    CHECK (start_date IS NULL OR target_date IS NULL OR target_date >= start_date),
  CONSTRAINT artist_projects_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_projects_manager_account_fkey
    FOREIGN KEY (account_id, manager_user_id)
    REFERENCES public.profiles(account_id, user_id),
  CONSTRAINT artist_projects_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.artist_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  description TEXT,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed', 'blocked')),
  completed_at TIMESTAMPTZ,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_milestones_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_milestones_project_account_id_id_key UNIQUE (account_id, project_id, id),
  CONSTRAINT artist_milestones_project_account_fkey
    FOREIGN KEY (account_id, project_id)
    REFERENCES public.artist_projects(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_milestones_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.artist_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id UUID NOT NULL,
  parent_task_id UUID,
  milestone_id UUID,
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'todo'
    CHECK (status IN ('backlog', 'todo', 'in_progress', 'under_review', 'completed', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  assignee_user_id UUID,
  start_at TIMESTAMPTZ,
  due_at TIMESTAMPTZ,
  estimate_minutes INTEGER CHECK (estimate_minutes IS NULL OR estimate_minutes > 0),
  completed_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_tasks_dates_check
    CHECK (start_at IS NULL OR due_at IS NULL OR due_at >= start_at),
  CONSTRAINT artist_tasks_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_tasks_project_parent_id_key UNIQUE (account_id, project_id, id),
  CONSTRAINT artist_tasks_project_account_fkey
    FOREIGN KEY (account_id, project_id)
    REFERENCES public.artist_projects(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_tasks_parent_project_fkey
    FOREIGN KEY (account_id, project_id, parent_task_id)
    REFERENCES public.artist_tasks(account_id, project_id, id),
  CONSTRAINT artist_tasks_milestone_project_fkey
    FOREIGN KEY (account_id, project_id, milestone_id)
    REFERENCES public.artist_milestones(account_id, project_id, id),
  CONSTRAINT artist_tasks_assignee_account_fkey
    FOREIGN KEY (account_id, assignee_user_id)
    REFERENCES public.profiles(account_id, user_id),
  CONSTRAINT artist_tasks_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.artist_task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  task_id UUID NOT NULL,
  author_user_id UUID,
  body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_task_comments_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_task_comments_task_account_fkey
    FOREIGN KEY (account_id, task_id)
    REFERENCES public.artist_tasks(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_task_comments_author_account_fkey
    FOREIGN KEY (account_id, author_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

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
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.clear_artist_workspace_user_refs() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.clear_artist_workspace_user_refs() FROM PUBLIC;

DROP TRIGGER IF EXISTS profiles_clear_artist_workspace_refs_on_account_change ON public.profiles;
CREATE TRIGGER profiles_clear_artist_workspace_refs_on_account_change
  BEFORE UPDATE OF account_id ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_artist_workspace_user_refs();

DROP TRIGGER IF EXISTS profiles_clear_artist_workspace_refs_on_delete ON public.profiles;
CREATE TRIGGER profiles_clear_artist_workspace_refs_on_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_artist_workspace_user_refs();

CREATE OR REPLACE FUNCTION public.clear_artist_task_relationships_before_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'artist_milestones' THEN
    UPDATE public.artist_tasks
    SET milestone_id = NULL
    WHERE account_id = OLD.account_id
      AND project_id = OLD.project_id
      AND milestone_id = OLD.id;
  ELSIF TG_TABLE_NAME = 'artist_tasks' THEN
    UPDATE public.artist_tasks
    SET parent_task_id = NULL
    WHERE account_id = OLD.account_id
      AND project_id = OLD.project_id
      AND parent_task_id = OLD.id;
  END IF;

  RETURN OLD;
END;
$$;

ALTER FUNCTION public.clear_artist_task_relationships_before_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.clear_artist_task_relationships_before_delete() FROM PUBLIC;

DROP TRIGGER IF EXISTS artist_milestones_clear_task_refs ON public.artist_milestones;
CREATE TRIGGER artist_milestones_clear_task_refs
  BEFORE DELETE ON public.artist_milestones
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_artist_task_relationships_before_delete();

DROP TRIGGER IF EXISTS artist_tasks_clear_parent_refs ON public.artist_tasks;
CREATE TRIGGER artist_tasks_clear_parent_refs
  BEFORE DELETE ON public.artist_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_artist_task_relationships_before_delete();

CREATE INDEX IF NOT EXISTS artist_projects_account_status_idx
  ON public.artist_projects(account_id, status, target_date)
  WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS artist_milestones_account_project_due_idx
  ON public.artist_milestones(account_id, project_id, due_date);
CREATE INDEX IF NOT EXISTS artist_tasks_account_project_status_idx
  ON public.artist_tasks(account_id, project_id, status, due_at)
  WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS artist_tasks_account_assignee_due_idx
  ON public.artist_tasks(account_id, assignee_user_id, due_at)
  WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS artist_task_comments_account_task_idx
  ON public.artist_task_comments(account_id, task_id, created_at);

DROP TRIGGER IF EXISTS artist_projects_set_updated_at ON public.artist_projects;
CREATE TRIGGER artist_projects_set_updated_at
  BEFORE UPDATE ON public.artist_projects
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS artist_milestones_set_updated_at ON public.artist_milestones;
CREATE TRIGGER artist_milestones_set_updated_at
  BEFORE UPDATE ON public.artist_milestones
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS artist_tasks_set_updated_at ON public.artist_tasks;
CREATE TRIGGER artist_tasks_set_updated_at
  BEFORE UPDATE ON public.artist_tasks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS artist_task_comments_set_updated_at ON public.artist_task_comments;
CREATE TRIGGER artist_task_comments_set_updated_at
  BEFORE UPDATE ON public.artist_task_comments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.artist_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_task_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS artist_projects_select ON public.artist_projects;
CREATE POLICY artist_projects_select ON public.artist_projects
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
DROP POLICY IF EXISTS artist_projects_insert ON public.artist_projects;
CREATE POLICY artist_projects_insert ON public.artist_projects
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) = 'manager'
    AND created_by_user_id = auth.uid()
  );
DROP POLICY IF EXISTS artist_projects_update ON public.artist_projects;
CREATE POLICY artist_projects_update ON public.artist_projects
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) = 'manager')
  WITH CHECK (public.current_artist_workspace_role(account_id) = 'manager');
DROP POLICY IF EXISTS artist_projects_delete ON public.artist_projects;
CREATE POLICY artist_projects_delete ON public.artist_projects
  FOR DELETE TO authenticated
  USING (public.current_artist_workspace_role(account_id) = 'manager');

DROP POLICY IF EXISTS artist_milestones_select ON public.artist_milestones;
CREATE POLICY artist_milestones_select ON public.artist_milestones
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
DROP POLICY IF EXISTS artist_milestones_insert ON public.artist_milestones;
CREATE POLICY artist_milestones_insert ON public.artist_milestones
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );
DROP POLICY IF EXISTS artist_milestones_update ON public.artist_milestones;
CREATE POLICY artist_milestones_update ON public.artist_milestones
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'))
  WITH CHECK (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));
DROP POLICY IF EXISTS artist_milestones_delete ON public.artist_milestones;
CREATE POLICY artist_milestones_delete ON public.artist_milestones
  FOR DELETE TO authenticated
  USING (public.current_artist_workspace_role(account_id) = 'manager');

DROP POLICY IF EXISTS artist_tasks_select ON public.artist_tasks;
CREATE POLICY artist_tasks_select ON public.artist_tasks
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
DROP POLICY IF EXISTS artist_tasks_insert ON public.artist_tasks;
CREATE POLICY artist_tasks_insert ON public.artist_tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );
DROP POLICY IF EXISTS artist_tasks_update ON public.artist_tasks;
CREATE POLICY artist_tasks_update ON public.artist_tasks
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'))
  WITH CHECK (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));
DROP POLICY IF EXISTS artist_tasks_delete ON public.artist_tasks;
CREATE POLICY artist_tasks_delete ON public.artist_tasks
  FOR DELETE TO authenticated
  USING (public.current_artist_workspace_role(account_id) = 'manager');

DROP POLICY IF EXISTS artist_task_comments_select ON public.artist_task_comments;
CREATE POLICY artist_task_comments_select ON public.artist_task_comments
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
DROP POLICY IF EXISTS artist_task_comments_insert ON public.artist_task_comments;
CREATE POLICY artist_task_comments_insert ON public.artist_task_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND author_user_id = auth.uid()
  );
DROP POLICY IF EXISTS artist_task_comments_update ON public.artist_task_comments;
CREATE POLICY artist_task_comments_update ON public.artist_task_comments
  FOR UPDATE TO authenticated
  USING (
    author_user_id = auth.uid()
    AND public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
  )
  WITH CHECK (
    author_user_id = auth.uid()
    AND public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
  );
DROP POLICY IF EXISTS artist_task_comments_delete ON public.artist_task_comments;
CREATE POLICY artist_task_comments_delete ON public.artist_task_comments
  FOR DELETE TO authenticated
  USING (
    author_user_id = auth.uid()
    AND public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
  );

GRANT SELECT, INSERT, DELETE
  ON public.artist_projects, public.artist_milestones, public.artist_tasks, public.artist_task_comments
  TO authenticated;
REVOKE UPDATE
  ON public.artist_projects, public.artist_milestones, public.artist_tasks, public.artist_task_comments
  FROM authenticated;
GRANT UPDATE (
  title, description, project_type, status, priority, start_date, target_date,
  budget_amount, budget_currency, manager_user_id, archived_at
) ON public.artist_projects TO authenticated;
GRANT UPDATE (
  project_id, title, description, due_date, status, completed_at
) ON public.artist_milestones TO authenticated;
GRANT UPDATE (
  project_id, parent_task_id, milestone_id, title, description, status, priority,
  assignee_user_id, start_at, due_at, estimate_minutes, completed_at, archived_at
) ON public.artist_tasks TO authenticated;
GRANT UPDATE (body) ON public.artist_task_comments TO authenticated;
GRANT ALL
  ON public.artist_projects, public.artist_milestones, public.artist_tasks, public.artist_task_comments
  TO service_role;
REVOKE ALL
  ON public.artist_projects, public.artist_milestones, public.artist_tasks, public.artist_task_comments
  FROM anon;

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

-- Section 072: Outreach

CREATE UNIQUE INDEX IF NOT EXISTS contacts_account_id_id_key
  ON public.contacts(account_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_account_id_id_key
  ON public.conversations(account_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS deals_account_id_id_key
  ON public.deals(account_id, id);

CREATE TABLE IF NOT EXISTS public.artist_correspondence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  channel TEXT NOT NULL
    CHECK (channel IN ('email', 'call', 'meeting', 'in_person', 'note', 'other')),
  direction TEXT NOT NULL DEFAULT 'not_applicable'
    CHECK (direction IN ('inbound', 'outbound', 'internal', 'not_applicable')),
  subject TEXT CHECK (subject IS NULL OR length(subject) <= 200),
  summary TEXT NOT NULL CHECK (length(btrim(summary)) BETWEEN 1 AND 5000),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_correspondence_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_correspondence_contact_account_fkey
    FOREIGN KEY (account_id, contact_id)
    REFERENCES public.contacts(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_correspondence_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.artist_follow_ups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 5000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  due_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  assigned_user_id UUID,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_follow_ups_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_follow_ups_contact_account_fkey
    FOREIGN KEY (account_id, contact_id)
    REFERENCES public.contacts(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_follow_ups_assignee_account_fkey
    FOREIGN KEY (account_id, assigned_user_id)
    REFERENCES public.profiles(account_id, user_id),
  CONSTRAINT artist_follow_ups_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id),
  CONSTRAINT artist_follow_ups_completion_check
    CHECK (status <> 'completed' OR completed_at IS NOT NULL)
);

CREATE OR REPLACE FUNCTION public.enforce_artist_outreach_relationships()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.conversation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.conversations c
    WHERE c.id = NEW.conversation_id
      AND c.account_id = NEW.account_id
      AND c.contact_id = NEW.contact_id
  ) THEN
    RAISE EXCEPTION 'conversation must belong to the same account and contact'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.deal_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.deals d
    WHERE d.id = NEW.deal_id
      AND d.account_id = NEW.account_id
      AND d.contact_id = NEW.contact_id
  ) THEN
    RAISE EXCEPTION 'deal must belong to the same account and contact'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_artist_outreach_relationships() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_artist_outreach_relationships() FROM PUBLIC;

CREATE TRIGGER artist_correspondence_enforce_relationships
  BEFORE INSERT OR UPDATE OF account_id, contact_id, conversation_id, deal_id
  ON public.artist_correspondence
  FOR EACH ROW EXECUTE FUNCTION public.enforce_artist_outreach_relationships();
CREATE TRIGGER artist_follow_ups_enforce_relationships
  BEFORE INSERT OR UPDATE OF account_id, contact_id, conversation_id, deal_id
  ON public.artist_follow_ups
  FOR EACH ROW EXECUTE FUNCTION public.enforce_artist_outreach_relationships();

CREATE INDEX IF NOT EXISTS artist_correspondence_account_contact_occurred_idx
  ON public.artist_correspondence(account_id, contact_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS artist_correspondence_account_conversation_idx
  ON public.artist_correspondence(account_id, conversation_id)
  WHERE conversation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS artist_follow_ups_account_status_due_idx
  ON public.artist_follow_ups(account_id, status, due_at);
CREATE INDEX IF NOT EXISTS artist_follow_ups_account_contact_idx
  ON public.artist_follow_ups(account_id, contact_id, due_at);
CREATE INDEX IF NOT EXISTS artist_follow_ups_account_assignee_idx
  ON public.artist_follow_ups(account_id, assigned_user_id, due_at)
  WHERE assigned_user_id IS NOT NULL;

DROP TRIGGER IF EXISTS artist_correspondence_set_updated_at ON public.artist_correspondence;
CREATE TRIGGER artist_correspondence_set_updated_at
  BEFORE UPDATE ON public.artist_correspondence
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS artist_follow_ups_set_updated_at ON public.artist_follow_ups;
CREATE TRIGGER artist_follow_ups_set_updated_at
  BEFORE UPDATE ON public.artist_follow_ups
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.artist_correspondence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_follow_ups ENABLE ROW LEVEL SECURITY;

CREATE POLICY artist_correspondence_select ON public.artist_correspondence
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
CREATE POLICY artist_correspondence_insert ON public.artist_correspondence
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY artist_follow_ups_select ON public.artist_follow_ups
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
CREATE POLICY artist_follow_ups_insert ON public.artist_follow_ups
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY artist_follow_ups_update ON public.artist_follow_ups
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'))
  WITH CHECK (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));

GRANT SELECT, INSERT
  ON public.artist_correspondence, public.artist_follow_ups
  TO authenticated;
REVOKE UPDATE, DELETE
  ON public.artist_correspondence, public.artist_follow_ups
  FROM authenticated;
GRANT UPDATE (status, completed_at)
  ON public.artist_follow_ups TO authenticated;
GRANT ALL
  ON public.artist_correspondence, public.artist_follow_ups
  TO service_role;
REVOKE ALL
  ON public.artist_correspondence, public.artist_follow_ups
  FROM anon;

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
    UNION ALL SELECT 1 FROM artist_correspondence WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_follow_ups WHERE account_id = v_old_account_id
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

-- Section 073: Calendar

CREATE TABLE IF NOT EXISTS public.artist_calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  description TEXT CHECK (description IS NULL OR length(description) <= 5000),
  event_type TEXT NOT NULL
    CHECK (event_type IN ('meeting', 'rehearsal', 'recording', 'performance', 'release', 'travel', 'deadline', 'other')),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  location TEXT CHECK (location IS NULL OR length(location) <= 200),
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  project_id UUID REFERENCES public.artist_projects(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  reminder_minutes SMALLINT
    CHECK (reminder_minutes IS NULL OR reminder_minutes IN (5, 15, 30, 60, 1440)),
  reminder_sent_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'cancelled')),
  cancelled_at TIMESTAMPTZ,
  created_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_calendar_events_dates_check CHECK (ends_at > starts_at),
  CONSTRAINT artist_calendar_events_account_id_id_key UNIQUE (account_id, id)
);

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
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.clear_artist_workspace_user_refs() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.clear_artist_workspace_user_refs() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.enforce_artist_calendar_event_relationships()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.contacts c
    WHERE c.id = NEW.contact_id AND c.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'contact must belong to the same account'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.artist_projects p
    WHERE p.id = NEW.project_id AND p.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'project must belong to the same account'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.deal_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.deals d
    WHERE d.id = NEW.deal_id
      AND d.account_id = NEW.account_id
      AND (NEW.contact_id IS NULL OR d.contact_id = NEW.contact_id)
  ) THEN
    RAISE EXCEPTION 'opportunity must belong to the same account and contact'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.created_by_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = NEW.created_by_user_id
      AND p.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'creator must belong to the same account'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_artist_calendar_event_relationships() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_artist_calendar_event_relationships() FROM PUBLIC;

CREATE TRIGGER artist_calendar_events_enforce_relationships
  BEFORE INSERT OR UPDATE OF account_id, contact_id, project_id, deal_id, created_by_user_id
  ON public.artist_calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.enforce_artist_calendar_event_relationships();

CREATE OR REPLACE FUNCTION public.reset_artist_calendar_reminder_on_restore()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'scheduled' AND OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.reminder_sent_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.reset_artist_calendar_reminder_on_restore() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reset_artist_calendar_reminder_on_restore() FROM PUBLIC;

CREATE TRIGGER artist_calendar_events_reset_reminder_on_restore
  BEFORE UPDATE OF status ON public.artist_calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.reset_artist_calendar_reminder_on_restore();

DROP TRIGGER IF EXISTS artist_calendar_events_set_updated_at ON public.artist_calendar_events;
CREATE TRIGGER artist_calendar_events_set_updated_at
  BEFORE UPDATE ON public.artist_calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS artist_calendar_events_account_start_idx
  ON public.artist_calendar_events(account_id, starts_at, ends_at)
  WHERE status = 'scheduled';
CREATE INDEX IF NOT EXISTS artist_calendar_events_reminder_due_idx
  ON public.artist_calendar_events(starts_at)
  WHERE status = 'scheduled'
    AND reminder_minutes IS NOT NULL
    AND reminder_sent_at IS NULL;

ALTER TABLE public.artist_calendar_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY artist_calendar_events_select ON public.artist_calendar_events
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
CREATE POLICY artist_calendar_events_insert ON public.artist_calendar_events
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY artist_calendar_events_update ON public.artist_calendar_events
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'))
  WITH CHECK (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));

GRANT SELECT, INSERT ON public.artist_calendar_events TO authenticated;
REVOKE UPDATE, DELETE ON public.artist_calendar_events FROM authenticated;
GRANT UPDATE (status, cancelled_at) ON public.artist_calendar_events TO authenticated;
GRANT ALL ON public.artist_calendar_events TO service_role;
REVOKE ALL ON public.artist_calendar_events FROM anon;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS artist_calendar_event_id UUID
    REFERENCES public.artist_calendar_events(id) ON DELETE SET NULL;
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'artist_calendar_reminder'));
CREATE INDEX IF NOT EXISTS notifications_calendar_event_idx
  ON public.notifications(artist_calendar_event_id)
  WHERE artist_calendar_event_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.process_artist_calendar_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_notification_count INTEGER;
BEGIN
  WITH due_events AS (
    SELECT id, account_id, title
    FROM public.artist_calendar_events
    WHERE status = 'scheduled'
      AND reminder_minutes IS NOT NULL
      AND reminder_sent_at IS NULL
      AND ends_at > NOW()
      AND starts_at - make_interval(mins => reminder_minutes) <= NOW()
    ORDER BY starts_at
    FOR UPDATE SKIP LOCKED
    LIMIT 50
  ),
  marked_events AS (
    UPDATE public.artist_calendar_events e
    SET reminder_sent_at = NOW()
    FROM due_events d
    WHERE e.id = d.id
    RETURNING e.id, e.account_id, e.title
  ),
  inserted_notifications AS (
    INSERT INTO public.notifications (
      account_id,
      user_id,
      type,
      artist_calendar_event_id,
      title,
      body
    )
    SELECT
      e.account_id,
      p.user_id,
      'artist_calendar_reminder',
      e.id,
      'Calendar reminder',
      e.title
    FROM marked_events e
    JOIN public.profiles p ON p.account_id = e.account_id
    RETURNING id
  )
  SELECT COUNT(*) INTO v_notification_count FROM inserted_notifications;

  RETURN v_notification_count;
END;
$$;

ALTER FUNCTION public.process_artist_calendar_reminders() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.process_artist_calendar_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_artist_calendar_reminders() TO service_role;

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
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining this one'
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
    UNION ALL SELECT 1 FROM artist_correspondence WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_follow_ups WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_calendar_events WHERE account_id = v_old_account_id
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

-- Section 074: Recordings

CREATE TABLE IF NOT EXISTS public.artist_recording_songs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.artist_projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  description TEXT CHECK (description IS NULL OR length(description) <= 5000),
  status TEXT NOT NULL DEFAULT 'writing'
    CHECK (status IN ('writing', 'preproduction', 'recording', 'mixing', 'mastering', 'completed', 'archived')),
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_recording_songs_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_recording_songs_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.artist_recording_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  song_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  session_type TEXT NOT NULL
    CHECK (session_type IN ('writing', 'rehearsal', 'recording', 'mixing', 'mastering', 'other')),
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'in_progress', 'completed', 'cancelled')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  location TEXT CHECK (location IS NULL OR length(location) <= 200),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 5000),
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_recording_sessions_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_recording_sessions_song_account_fkey
    FOREIGN KEY (account_id, song_id)
    REFERENCES public.artist_recording_songs(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_recording_sessions_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id),
  CONSTRAINT artist_recording_sessions_dates_check
    CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS public.artist_recording_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  song_id UUID NOT NULL,
  session_id UUID,
  label TEXT NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 5000),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'approved', 'changes_requested')),
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_recording_versions_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_recording_versions_account_song_label_key
    UNIQUE (account_id, song_id, label),
  CONSTRAINT artist_recording_versions_song_account_fkey
    FOREIGN KEY (account_id, song_id)
    REFERENCES public.artist_recording_songs(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_recording_versions_session_fkey
    FOREIGN KEY (session_id)
    REFERENCES public.artist_recording_sessions(id)
    ON DELETE SET NULL,
  CONSTRAINT artist_recording_versions_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.artist_recording_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  version_id UUID NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'changes_requested')),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 3000),
  reviewed_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_recording_reviews_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_recording_reviews_version_account_fkey
    FOREIGN KEY (account_id, version_id)
    REFERENCES public.artist_recording_versions(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_recording_reviews_reviewer_account_fkey
    FOREIGN KEY (account_id, reviewed_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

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

CREATE OR REPLACE FUNCTION public.enforce_artist_recording_relationships()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'artist_recording_songs' THEN
    IF NEW.project_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.artist_projects p
      WHERE p.id = NEW.project_id
        AND p.account_id = NEW.account_id
    ) THEN
      RAISE EXCEPTION 'project must belong to the same account'
        USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'artist_recording_sessions' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.artist_recording_songs s
      WHERE s.id = NEW.song_id
        AND s.account_id = NEW.account_id
    ) THEN
      RAISE EXCEPTION 'song must belong to the same account'
        USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'artist_recording_versions' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.artist_recording_songs s
      WHERE s.id = NEW.song_id
        AND s.account_id = NEW.account_id
    ) THEN
      RAISE EXCEPTION 'song must belong to the same account'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.session_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.artist_recording_sessions s
      WHERE s.id = NEW.session_id
        AND s.song_id = NEW.song_id
        AND s.account_id = NEW.account_id
    ) THEN
      RAISE EXCEPTION 'session must belong to the same account and song'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.created_by_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = NEW.created_by_user_id
      AND p.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'creator must belong to the same account'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_artist_recording_relationships() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_artist_recording_relationships() FROM PUBLIC;

CREATE TRIGGER artist_recording_songs_enforce_relationships
  BEFORE INSERT OR UPDATE OF account_id, project_id, created_by_user_id
  ON public.artist_recording_songs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_artist_recording_relationships();
CREATE TRIGGER artist_recording_sessions_enforce_relationships
  BEFORE INSERT OR UPDATE OF account_id, song_id, created_by_user_id
  ON public.artist_recording_sessions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_artist_recording_relationships();
CREATE TRIGGER artist_recording_versions_enforce_relationships
  BEFORE INSERT OR UPDATE OF account_id, song_id, session_id, created_by_user_id
  ON public.artist_recording_versions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_artist_recording_relationships();

CREATE OR REPLACE FUNCTION public.transition_artist_recording_version(
  p_version_id UUID,
  p_action TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS SETOF public.artist_recording_versions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_account_id UUID;
  v_role TEXT;
  v_status TEXT;
  v_version public.artist_recording_versions%ROWTYPE;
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

  v_role := public.current_artist_workspace_role(v_account_id);
  IF v_role IS NULL OR v_role NOT IN ('manager', 'assistant', 'artist') THEN
    RAISE EXCEPTION 'Not authorized to review this recording' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'submit' THEN
    IF v_role NOT IN ('manager', 'assistant') THEN
      RAISE EXCEPTION 'Only managers and assistants can submit versions'
        USING ERRCODE = '42501';
    END IF;
    IF v_status NOT IN ('draft', 'changes_requested') THEN
      RAISE EXCEPTION 'Only draft or returned versions can be submitted'
        USING ERRCODE = '22023';
    END IF;
    UPDATE public.artist_recording_versions
    SET status = 'submitted', updated_at = NOW()
    WHERE id = p_version_id
    RETURNING * INTO v_version;
  ELSIF p_action IN ('approve', 'changes_requested') THEN
    IF v_status <> 'submitted' THEN
      RAISE EXCEPTION 'Only submitted versions can be reviewed'
        USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.artist_recording_reviews (
      account_id,
      version_id,
      decision,
      notes,
      reviewed_by_user_id
    )
    VALUES (
      v_account_id,
      p_version_id,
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
    RAISE EXCEPTION 'Invalid recording version action' USING ERRCODE = '22023';
  END IF;

  RETURN NEXT v_version;
  RETURN;
END;
$$;

ALTER FUNCTION public.transition_artist_recording_version(UUID, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transition_artist_recording_version(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_artist_recording_version(UUID, TEXT, TEXT) TO authenticated;

CREATE INDEX IF NOT EXISTS artist_recording_songs_account_status_idx
  ON public.artist_recording_songs(account_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS artist_recording_songs_project_idx
  ON public.artist_recording_songs(account_id, project_id)
  WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS artist_recording_sessions_account_song_start_idx
  ON public.artist_recording_sessions(account_id, song_id, starts_at);
CREATE INDEX IF NOT EXISTS artist_recording_versions_account_song_idx
  ON public.artist_recording_versions(account_id, song_id, created_at DESC);
CREATE INDEX IF NOT EXISTS artist_recording_reviews_account_version_idx
  ON public.artist_recording_reviews(account_id, version_id, created_at DESC);

DROP TRIGGER IF EXISTS artist_recording_songs_set_updated_at ON public.artist_recording_songs;
CREATE TRIGGER artist_recording_songs_set_updated_at
  BEFORE UPDATE ON public.artist_recording_songs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS artist_recording_sessions_set_updated_at ON public.artist_recording_sessions;
CREATE TRIGGER artist_recording_sessions_set_updated_at
  BEFORE UPDATE ON public.artist_recording_sessions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS artist_recording_versions_set_updated_at ON public.artist_recording_versions;
CREATE TRIGGER artist_recording_versions_set_updated_at
  BEFORE UPDATE ON public.artist_recording_versions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.artist_recording_songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_recording_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_recording_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_recording_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY artist_recording_songs_select ON public.artist_recording_songs
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
CREATE POLICY artist_recording_songs_insert ON public.artist_recording_songs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY artist_recording_songs_update ON public.artist_recording_songs
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'))
  WITH CHECK (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));

CREATE POLICY artist_recording_sessions_select ON public.artist_recording_sessions
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
CREATE POLICY artist_recording_sessions_insert ON public.artist_recording_sessions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY artist_recording_sessions_update ON public.artist_recording_sessions
  FOR UPDATE TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'))
  WITH CHECK (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant'));

CREATE POLICY artist_recording_versions_select ON public.artist_recording_versions
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));
CREATE POLICY artist_recording_versions_insert ON public.artist_recording_versions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
    AND status = 'draft'
  );

CREATE POLICY artist_recording_reviews_select ON public.artist_recording_reviews
  FOR SELECT TO authenticated
  USING (public.current_artist_workspace_role(account_id) IN ('manager', 'assistant', 'artist'));

GRANT SELECT ON
  public.artist_recording_songs,
  public.artist_recording_sessions,
  public.artist_recording_versions,
  public.artist_recording_reviews
TO authenticated;
GRANT INSERT (account_id, project_id, title, description, created_by_user_id)
  ON public.artist_recording_songs TO authenticated;
GRANT UPDATE (project_id, title, description, status)
  ON public.artist_recording_songs TO authenticated;
GRANT INSERT (account_id, song_id, title, session_type, starts_at, ends_at, location, notes, created_by_user_id)
  ON public.artist_recording_sessions TO authenticated;
GRANT UPDATE (title, session_type, status, starts_at, ends_at, location, notes)
  ON public.artist_recording_sessions TO authenticated;
GRANT INSERT (account_id, song_id, session_id, label, notes, created_by_user_id)
  ON public.artist_recording_versions TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON
  public.artist_recording_versions,
  public.artist_recording_reviews
FROM authenticated;
REVOKE DELETE ON
  public.artist_recording_songs,
  public.artist_recording_sessions
FROM authenticated;
GRANT ALL ON
  public.artist_recording_songs,
  public.artist_recording_sessions,
  public.artist_recording_versions,
  public.artist_recording_reviews
TO service_role;
REVOKE ALL ON
  public.artist_recording_songs,
  public.artist_recording_sessions,
  public.artist_recording_versions,
  public.artist_recording_reviews
FROM anon;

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
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining this one'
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
    UNION ALL SELECT 1 FROM artist_correspondence WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_follow_ups WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_calendar_events WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_recording_songs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_recording_sessions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_recording_versions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM artist_recording_reviews WHERE account_id = v_old_account_id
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

-- Section 075: Private documents

CREATE TABLE IF NOT EXISTS public.artist_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  project_id UUID REFERENCES public.artist_projects(id) ON DELETE SET NULL,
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
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT artist_documents_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT artist_documents_account_path_key UNIQUE (account_id, storage_path),
  CONSTRAINT artist_documents_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
);

CREATE INDEX IF NOT EXISTS artist_documents_account_created_idx
  ON public.artist_documents(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS artist_documents_contact_idx
  ON public.artist_documents(account_id, contact_id, created_at DESC)
  WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS artist_documents_project_idx
  ON public.artist_documents(account_id, project_id, created_at DESC)
  WHERE project_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.enforce_artist_document_relationships()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.contacts c
    WHERE c.id = NEW.contact_id
      AND c.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'contact must belong to the same account'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.artist_projects p
    WHERE p.id = NEW.project_id
      AND p.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'project must belong to the same account'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.created_by_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = NEW.created_by_user_id
      AND p.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'creator must belong to the same account'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' OR NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
    IF NEW.storage_path !~ (
      '^account-' || NEW.account_id::text
      || '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[A-Za-z0-9._-]+$'
    ) THEN
      RAISE EXCEPTION 'document storage path must be account scoped'
        USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'artist-documents'
        AND o.name = NEW.storage_path
    ) THEN
      RAISE EXCEPTION 'document storage object must exist before metadata is inserted'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_artist_document_relationships() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_artist_document_relationships() FROM PUBLIC;

CREATE TRIGGER artist_documents_enforce_relationships
  BEFORE INSERT OR UPDATE OF account_id, contact_id, project_id, storage_path, created_by_user_id
  ON public.artist_documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_artist_document_relationships();

CREATE OR REPLACE FUNCTION public.clear_artist_document_user_ref()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.account_id IS DISTINCT FROM OLD.account_id THEN
    UPDATE public.artist_documents
    SET created_by_user_id = NULL
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.clear_artist_document_user_ref() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.clear_artist_document_user_ref() FROM PUBLIC;

DROP TRIGGER IF EXISTS profiles_clear_artist_document_refs_on_account_change
  ON public.profiles;
CREATE TRIGGER profiles_clear_artist_document_refs_on_account_change
  BEFORE UPDATE OF account_id ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.clear_artist_document_user_ref();
DROP TRIGGER IF EXISTS profiles_clear_artist_document_refs_on_delete
  ON public.profiles;
CREATE TRIGGER profiles_clear_artist_document_refs_on_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.clear_artist_document_user_ref();

CREATE OR REPLACE FUNCTION public.prevent_account_delete_with_artist_documents()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.artist_documents d
    WHERE d.account_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'account contains artist documents'
      USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END;
$$;

ALTER FUNCTION public.prevent_account_delete_with_artist_documents() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prevent_account_delete_with_artist_documents() FROM PUBLIC;
DROP TRIGGER IF EXISTS accounts_prevent_delete_with_artist_documents
  ON public.accounts;
CREATE TRIGGER accounts_prevent_delete_with_artist_documents
  BEFORE DELETE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.prevent_account_delete_with_artist_documents();

ALTER TABLE public.artist_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY artist_documents_select ON public.artist_documents
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'artist')
  );
CREATE POLICY artist_documents_insert ON public.artist_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant')
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY artist_documents_delete ON public.artist_documents
  FOR DELETE TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant')
  );

GRANT SELECT ON public.artist_documents TO authenticated;
GRANT INSERT (
  account_id,
  contact_id,
  project_id,
  original_name,
  content_type,
  file_size,
  storage_path,
  created_by_user_id
) ON public.artist_documents TO authenticated;
GRANT DELETE ON public.artist_documents TO authenticated;
GRANT ALL ON public.artist_documents TO service_role;
REVOKE ALL ON public.artist_documents FROM anon;

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'artist-documents',
  'artist-documents',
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

DROP POLICY IF EXISTS "Artist documents are readable by workspace members"
  ON storage.objects;
CREATE POLICY "Artist documents are readable by workspace members"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'artist-documents'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id)
          IN ('manager', 'assistant', 'artist')
        AND EXISTS (
          SELECT 1 FROM public.artist_documents d
          WHERE d.account_id = p.account_id
            AND d.storage_path = storage.objects.name
        )
    )
  );

DROP POLICY IF EXISTS "Managers and assistants upload artist documents"
  ON storage.objects;
CREATE POLICY "Managers and assistants upload artist documents"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'artist-documents'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id)
          IN ('manager', 'assistant')
    )
  );

DROP POLICY IF EXISTS "Managers and assistants delete artist documents"
  ON storage.objects;
CREATE POLICY "Managers and assistants delete artist documents"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'artist-documents'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
        AND public.current_artist_workspace_role(p.account_id)
          IN ('manager', 'assistant')
    )
  );

-- Section 076: Team and project sharing

CREATE TABLE IF NOT EXISTS public.artist_workspace_roles (
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (
    role IN ('artist', 'assistant', 'producer', 'recording_engineer')
  ),
  updated_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, user_id),
  CONSTRAINT artist_workspace_roles_member_fkey
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.profiles(account_id, user_id)
    ON DELETE CASCADE
);

ALTER TABLE public.artist_workspace_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY artist_workspace_roles_select ON public.artist_workspace_roles
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'viewer'));

GRANT SELECT ON public.artist_workspace_roles TO authenticated;
GRANT ALL ON public.artist_workspace_roles TO service_role;
REVOKE ALL ON public.artist_workspace_roles FROM anon;

CREATE OR REPLACE FUNCTION public.current_artist_workspace_role(p_account_id UUID)
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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
  FROM public.profiles p
  LEFT JOIN public.artist_workspace_roles r
    ON r.account_id = p.account_id
    AND r.user_id = p.user_id
  WHERE p.user_id = auth.uid()
    AND p.account_id = p_account_id
  LIMIT 1;
$$;

ALTER FUNCTION public.current_artist_workspace_role(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.current_artist_workspace_role(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_artist_workspace_role(UUID)
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_artist_workspace_role(
  p_account_id UUID,
  p_user_id UUID,
  p_role TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_account_role TEXT;
BEGIN
  IF auth.uid() IS NULL
     OR NOT public.is_account_member(p_account_id, 'admin') THEN
    RAISE EXCEPTION 'Only account managers can assign artist workspace roles'
      USING ERRCODE = '42501';
  END IF;

  SELECT account_role::text
  INTO v_account_role
  FROM public.profiles
  WHERE account_id = p_account_id
    AND user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workspace member not found'
      USING ERRCODE = 'P0002';
  END IF;
  IF v_account_role IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Manager roles are determined by account membership'
      USING ERRCODE = '42501';
  END IF;
  IF p_role IS NOT NULL
     AND p_role NOT IN ('artist', 'assistant', 'producer', 'recording_engineer') THEN
    RAISE EXCEPTION 'Invalid artist workspace role'
      USING ERRCODE = '22023';
  END IF;

  IF p_role IS NULL THEN
    DELETE FROM public.artist_workspace_roles
    WHERE account_id = p_account_id
      AND user_id = p_user_id;
  ELSE
    INSERT INTO public.artist_workspace_roles (
      account_id,
      user_id,
      role,
      updated_by_user_id
    )
    VALUES (p_account_id, p_user_id, p_role, auth.uid())
    ON CONFLICT (account_id, user_id) DO UPDATE
      SET role = EXCLUDED.role,
          updated_by_user_id = EXCLUDED.updated_by_user_id,
          updated_at = NOW();
  END IF;
END;
$$;

ALTER FUNCTION public.set_artist_workspace_role(UUID, UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_artist_workspace_role(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_artist_workspace_role(UUID, UUID, TEXT)
  TO authenticated;

CREATE TABLE IF NOT EXISTS public.artist_project_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  project_id UUID NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
  created_by_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT artist_project_shares_project_account_fkey
    FOREIGN KEY (account_id, project_id)
    REFERENCES public.artist_projects(account_id, id)
    ON DELETE CASCADE,
  CONSTRAINT artist_project_shares_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS artist_project_shares_project_active_idx
  ON public.artist_project_shares(account_id, project_id, created_at DESC)
  WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS artist_project_shares_active_user_project_key
  ON public.artist_project_shares(project_id, accepted_by_user_id)
  WHERE accepted_by_user_id IS NOT NULL AND revoked_at IS NULL;

ALTER TABLE public.artist_project_shares ENABLE ROW LEVEL SECURITY;

CREATE POLICY artist_project_shares_select ON public.artist_project_shares
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id) = 'manager'
  );
CREATE POLICY artist_project_shares_insert ON public.artist_project_shares
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id) = 'manager'
    AND created_by_user_id = auth.uid()
  );
CREATE POLICY artist_project_shares_update ON public.artist_project_shares
  FOR UPDATE TO authenticated
  USING (
    public.current_artist_workspace_role(account_id) = 'manager'
  )
  WITH CHECK (
    public.current_artist_workspace_role(account_id) = 'manager'
  );

GRANT SELECT ON public.artist_project_shares TO authenticated;
GRANT INSERT (
  account_id,
  project_id,
  token_hash,
  label,
  created_by_user_id,
  expires_at
) ON public.artist_project_shares TO authenticated;
GRANT UPDATE (revoked_at) ON public.artist_project_shares TO authenticated;
GRANT ALL ON public.artist_project_shares TO service_role;
REVOKE ALL ON public.artist_project_shares FROM anon;

CREATE OR REPLACE FUNCTION public.clear_artist_team_user_refs()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.account_id IS DISTINCT FROM OLD.account_id THEN
    DELETE FROM public.artist_workspace_roles
    WHERE account_id = OLD.account_id
      AND user_id = OLD.user_id;

    DELETE FROM public.artist_project_shares
    WHERE account_id = OLD.account_id
      AND created_by_user_id = OLD.user_id;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.clear_artist_team_user_refs() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.clear_artist_team_user_refs() FROM PUBLIC;

DROP TRIGGER IF EXISTS profiles_clear_artist_team_refs_on_account_change
  ON public.profiles;
CREATE TRIGGER profiles_clear_artist_team_refs_on_account_change
  BEFORE UPDATE OF account_id ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.clear_artist_team_user_refs();
DROP TRIGGER IF EXISTS profiles_clear_artist_team_refs_on_delete
  ON public.profiles;
CREATE TRIGGER profiles_clear_artist_team_refs_on_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.clear_artist_team_user_refs();

CREATE OR REPLACE FUNCTION public.is_artist_project_shared(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.artist_project_shares s
    JOIN public.artist_projects p
      ON p.account_id = s.account_id
      AND p.id = s.project_id
    WHERE s.project_id = p_project_id
      AND s.accepted_by_user_id = auth.uid()
      AND s.accepted_at IS NOT NULL
      AND s.revoked_at IS NULL
      AND p.archived_at IS NULL
  );
$$;

ALTER FUNCTION public.is_artist_project_shared(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_artist_project_shared(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_artist_project_shared(UUID)
  TO authenticated, service_role;

DROP POLICY IF EXISTS artist_projects_select ON public.artist_projects;
CREATE POLICY artist_projects_select ON public.artist_projects
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'artist')
    OR public.is_artist_project_shared(id)
  );

DROP POLICY IF EXISTS artist_milestones_select ON public.artist_milestones;
CREATE POLICY artist_milestones_select ON public.artist_milestones
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'artist')
    OR public.is_artist_project_shared(project_id)
  );

DROP POLICY IF EXISTS artist_tasks_select ON public.artist_tasks;
CREATE POLICY artist_tasks_select ON public.artist_tasks
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'artist')
    OR public.is_artist_project_shared(project_id)
  );

CREATE OR REPLACE FUNCTION public.peek_artist_project_share(
  p_token_hash TEXT
) RETURNS JSON
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_share public.artist_project_shares%ROWTYPE;
  v_project_title TEXT;
BEGIN
  SELECT * INTO v_share
  FROM public.artist_project_shares
  WHERE token_hash = p_token_hash;

  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_share.accepted_at IS NOT NULL THEN
    RETURN json_build_object('ok', false, 'reason', 'used');
  END IF;
  IF v_share.revoked_at IS NOT NULL THEN
    RETURN json_build_object('ok', false, 'reason', 'revoked');
  END IF;
  IF v_share.expires_at <= NOW() THEN
    RETURN json_build_object('ok', false, 'reason', 'expired');
  END IF;

  SELECT title INTO v_project_title
  FROM public.artist_projects
  WHERE account_id = v_share.account_id
    AND id = v_share.project_id
    AND archived_at IS NULL;

  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'reason', 'not_found');
  END IF;

  RETURN json_build_object(
    'ok', true,
    'project_title', v_project_title,
    'label', v_share.label,
    'expires_at', v_share.expires_at
  );
END;
$$;

ALTER FUNCTION public.peek_artist_project_share(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.peek_artist_project_share(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.peek_artist_project_share(TEXT)
  TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.accept_artist_project_share(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_share public.artist_project_shares%ROWTYPE;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_share
  FROM public.artist_project_shares
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project share invitation not found'
      USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.artist_projects p
    WHERE p.account_id = v_share.account_id
      AND p.id = v_share.project_id
      AND p.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Project share invitation is no longer available'
      USING ERRCODE = '22023';
  END IF;
  IF v_share.accepted_by_user_id = v_caller_id
     AND v_share.accepted_at IS NOT NULL
     AND v_share.revoked_at IS NULL THEN
    RETURN v_share.project_id;
  END IF;
  IF v_share.accepted_at IS NOT NULL OR v_share.revoked_at IS NOT NULL
     OR v_share.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Project share invitation is no longer available'
      USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = v_caller_id
      AND p.account_id = v_share.account_id
  ) THEN
    RAISE EXCEPTION 'You already belong to this workspace'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.artist_project_shares
  SET accepted_by_user_id = v_caller_id,
      accepted_at = NOW()
  WHERE id = v_share.id;

  RETURN v_share.project_id;
END;
$$;

ALTER FUNCTION public.accept_artist_project_share(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.accept_artist_project_share(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_artist_project_share(TEXT)
  TO authenticated;

DROP POLICY IF EXISTS artist_recording_songs_select
  ON public.artist_recording_songs;
CREATE POLICY artist_recording_songs_select
  ON public.artist_recording_songs
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'artist', 'producer', 'recording_engineer')
  );
DROP POLICY IF EXISTS artist_recording_songs_insert
  ON public.artist_recording_songs;
CREATE POLICY artist_recording_songs_insert
  ON public.artist_recording_songs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'producer')
    AND created_by_user_id = auth.uid()
  );
DROP POLICY IF EXISTS artist_recording_songs_update
  ON public.artist_recording_songs;
CREATE POLICY artist_recording_songs_update
  ON public.artist_recording_songs
  FOR UPDATE TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'producer', 'recording_engineer')
  )
  WITH CHECK (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'producer', 'recording_engineer')
  );

DROP POLICY IF EXISTS artist_recording_sessions_select
  ON public.artist_recording_sessions;
CREATE POLICY artist_recording_sessions_select
  ON public.artist_recording_sessions
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'artist', 'producer', 'recording_engineer')
  );
DROP POLICY IF EXISTS artist_recording_sessions_insert
  ON public.artist_recording_sessions;
CREATE POLICY artist_recording_sessions_insert
  ON public.artist_recording_sessions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'producer', 'recording_engineer')
    AND created_by_user_id = auth.uid()
  );
DROP POLICY IF EXISTS artist_recording_sessions_update
  ON public.artist_recording_sessions;
CREATE POLICY artist_recording_sessions_update
  ON public.artist_recording_sessions
  FOR UPDATE TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'producer', 'recording_engineer')
  )
  WITH CHECK (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'producer', 'recording_engineer')
  );

DROP POLICY IF EXISTS artist_recording_versions_select
  ON public.artist_recording_versions;
CREATE POLICY artist_recording_versions_select
  ON public.artist_recording_versions
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'artist', 'producer', 'recording_engineer')
  );
DROP POLICY IF EXISTS artist_recording_versions_insert
  ON public.artist_recording_versions;
CREATE POLICY artist_recording_versions_insert
  ON public.artist_recording_versions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'producer', 'recording_engineer')
    AND created_by_user_id = auth.uid()
    AND status = 'draft'
  );

DROP POLICY IF EXISTS artist_recording_reviews_select
  ON public.artist_recording_reviews;
CREATE POLICY artist_recording_reviews_select
  ON public.artist_recording_reviews
  FOR SELECT TO authenticated
  USING (
    public.current_artist_workspace_role(account_id)
      IN ('manager', 'assistant', 'artist', 'producer', 'recording_engineer')
  );

CREATE OR REPLACE FUNCTION public.transition_artist_recording_version(
  p_version_id UUID,
  p_action TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS SETOF public.artist_recording_versions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_account_id UUID;
  v_role TEXT;
  v_status TEXT;
  v_version public.artist_recording_versions%ROWTYPE;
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

  v_role := public.current_artist_workspace_role(v_account_id);
  IF v_role IS NULL OR v_role NOT IN (
    'manager', 'assistant', 'artist', 'producer', 'recording_engineer'
  ) THEN
    RAISE EXCEPTION 'Not authorized to review this recording'
      USING ERRCODE = '42501';
  END IF;

  IF p_action = 'submit' THEN
    IF v_role NOT IN (
      'manager', 'assistant', 'producer', 'recording_engineer'
    ) THEN
      RAISE EXCEPTION 'Only recording team members can submit versions'
        USING ERRCODE = '42501';
    END IF;
    IF v_status NOT IN ('draft', 'changes_requested') THEN
      RAISE EXCEPTION 'Only draft or returned versions can be submitted'
        USING ERRCODE = '22023';
    END IF;
    UPDATE public.artist_recording_versions
    SET status = 'submitted', updated_at = NOW()
    WHERE id = p_version_id
    RETURNING * INTO v_version;
  ELSIF p_action IN ('approve', 'changes_requested') THEN
    IF v_status <> 'submitted' THEN
      RAISE EXCEPTION 'Only submitted versions can be reviewed'
        USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.artist_recording_reviews (
      account_id,
      version_id,
      decision,
      notes,
      reviewed_by_user_id
    )
    VALUES (
      v_account_id,
      p_version_id,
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
    RAISE EXCEPTION 'Invalid recording version action' USING ERRCODE = '22023';
  END IF;

  RETURN NEXT v_version;
  RETURN;
END;
$$;

ALTER FUNCTION public.transition_artist_recording_version(UUID, TEXT, TEXT)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transition_artist_recording_version(UUID, TEXT, TEXT)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_artist_recording_version(UUID, TEXT, TEXT)
  TO authenticated;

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
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining this one'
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

-- Final grant hardening: migration 064 grants broad table-level CRUD to
-- authenticated (plus default privileges for new tables). Column-level
-- grants alone cannot narrow an existing table-level grant, so revoke all
-- client privileges on every artist-workspace table and re-apply only the
-- intended least-privilege grants. service_role remains unrestricted.
REVOKE ALL ON
  public.artist_projects,
  public.artist_milestones,
  public.artist_tasks,
  public.artist_task_comments,
  public.artist_correspondence,
  public.artist_follow_ups,
  public.artist_calendar_events,
  public.artist_recording_songs,
  public.artist_recording_sessions,
  public.artist_recording_versions,
  public.artist_recording_reviews,
  public.artist_documents,
  public.artist_workspace_roles,
  public.artist_project_shares
FROM anon, authenticated;

GRANT SELECT, INSERT, DELETE
  ON public.artist_projects, public.artist_milestones,
     public.artist_tasks, public.artist_task_comments
  TO authenticated;
GRANT UPDATE (
  title, description, project_type, status, priority, start_date, target_date,
  budget_amount, budget_currency, manager_user_id, archived_at
) ON public.artist_projects TO authenticated;
GRANT UPDATE (
  project_id, title, description, due_date, status, completed_at
) ON public.artist_milestones TO authenticated;
GRANT UPDATE (
  project_id, parent_task_id, milestone_id, title, description, status, priority,
  assignee_user_id, start_at, due_at, estimate_minutes, completed_at, archived_at
) ON public.artist_tasks TO authenticated;
GRANT UPDATE (body) ON public.artist_task_comments TO authenticated;

GRANT SELECT, INSERT ON public.artist_correspondence, public.artist_follow_ups
  TO authenticated;
GRANT UPDATE (status, completed_at) ON public.artist_follow_ups TO authenticated;

GRANT SELECT, INSERT ON public.artist_calendar_events TO authenticated;
GRANT UPDATE (status, cancelled_at) ON public.artist_calendar_events TO authenticated;

GRANT SELECT ON public.artist_recording_songs, public.artist_recording_sessions,
  public.artist_recording_versions, public.artist_recording_reviews TO authenticated;
GRANT INSERT (account_id, project_id, title, description, created_by_user_id)
  ON public.artist_recording_songs TO authenticated;
GRANT UPDATE (project_id, title, description, status)
  ON public.artist_recording_songs TO authenticated;
GRANT INSERT (account_id, song_id, title, session_type, starts_at, ends_at,
  location, notes, created_by_user_id)
  ON public.artist_recording_sessions TO authenticated;
GRANT UPDATE (title, session_type, status, starts_at, ends_at, location, notes)
  ON public.artist_recording_sessions TO authenticated;
GRANT INSERT (account_id, song_id, session_id, label, notes, created_by_user_id)
  ON public.artist_recording_versions TO authenticated;

GRANT SELECT ON public.artist_documents TO authenticated;
GRANT INSERT (account_id, contact_id, project_id, original_name, content_type,
  file_size, storage_path, created_by_user_id)
  ON public.artist_documents TO authenticated;
GRANT DELETE ON public.artist_documents TO authenticated;

GRANT SELECT ON public.artist_workspace_roles TO authenticated;

GRANT SELECT ON public.artist_project_shares TO authenticated;
GRANT INSERT (account_id, project_id, token_hash, label, created_by_user_id,
  expires_at) ON public.artist_project_shares TO authenticated;
GRANT UPDATE (revoked_at) ON public.artist_project_shares TO authenticated;

GRANT ALL ON
  public.artist_projects,
  public.artist_milestones,
  public.artist_tasks,
  public.artist_task_comments,
  public.artist_correspondence,
  public.artist_follow_ups,
  public.artist_calendar_events,
  public.artist_recording_songs,
  public.artist_recording_sessions,
  public.artist_recording_versions,
  public.artist_recording_reviews,
  public.artist_documents,
  public.artist_workspace_roles,
  public.artist_project_shares
TO service_role;
