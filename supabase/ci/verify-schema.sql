-- Post-migration assertions for the CI job in
-- `.github/workflows/migrations.yml`.
--
-- `supabase db reset` already fails on any statement Postgres rejects,
-- so this is not about syntax. It's about the quieter failure: a
-- migration that applies cleanly and does nothing. Every DDL statement
-- in this repo is guarded with IF NOT EXISTS / ON CONFLICT so the files
-- can be re-run safely, and that same guard turns a typo'd object name
-- into a silent no-op with a green checkmark.
--
-- Keep this thin. It is a smoke test for "did the migrations actually
-- build the schema", not a spec of it — asserting every column here
-- would just be the migrations restated in a second place, drifting.
DO $$
BEGIN
  -- The core tables, from 001.
  IF to_regclass('public.messages') IS NULL THEN
    RAISE EXCEPTION 'public.messages is missing — migrations did not apply';
  END IF;
  IF to_regclass('public.whatsapp_config') IS NULL THEN
    RAISE EXCEPTION 'public.whatsapp_config is missing — migrations did not apply';
  END IF;

  -- Supabase provides the storage schema; migrations 016/020/023 write
  -- to it. If it is absent the bucket migrations silently accomplish
  -- nothing, which is precisely the case a plain "no errors" run hides.
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION
      'storage.buckets is missing — the storage schema was not available when the bucket migrations ran';
  END IF;

  -- Buckets are UPSERTed, so their absence means the INSERT never ran.
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'chat-media') THEN
    RAISE EXCEPTION 'the chat-media bucket row was not created (migration 023)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'flow-media') THEN
    RAISE EXCEPTION 'the flow-media bucket row was not created (migration 016)';
  END IF;

  -- Account scoping (017) is load-bearing for every RLS policy.
  IF to_regclass('public.accounts') IS NULL THEN
    RAISE EXCEPTION 'public.accounts is missing — migration 017 did not apply';
  END IF;

  IF to_regprocedure('public.current_artist_workspace_role(uuid)') IS NULL THEN
    RAISE EXCEPTION 'public.current_artist_workspace_role(uuid) is missing — migration 071 did not apply';
  END IF;
  IF (
    SELECT COUNT(*) FROM pg_trigger
    WHERE tgname IN (
      'profiles_clear_artist_workspace_refs_on_account_change',
      'profiles_clear_artist_workspace_refs_on_delete'
    )
      AND tgrelid = 'public.profiles'::regclass
      AND NOT tgisinternal
  ) <> 2 THEN
    RAISE EXCEPTION 'artist workspace profile reference cleanup triggers are missing — migration 071 did not apply';
  END IF;
  IF (
    SELECT COUNT(*) FROM pg_trigger
    WHERE tgname IN (
      'artist_milestones_clear_task_refs',
      'artist_tasks_clear_parent_refs'
    )
      AND NOT tgisinternal
  ) <> 2 THEN
    RAISE EXCEPTION 'artist task relationship cleanup triggers are missing — migration 071 did not apply';
  END IF;
  IF (
    SELECT COUNT(*)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (
        'artist_projects',
        'artist_milestones',
        'artist_tasks',
        'artist_task_comments'
      )
      AND c.relrowsecurity
  ) <> 4 THEN
    RAISE EXCEPTION 'an artist project/task table is missing or does not have RLS enabled — migration 071 did not apply';
  END IF;
  IF has_column_privilege('authenticated', 'public.artist_projects', 'account_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_projects', 'created_by_user_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_tasks', 'account_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_tasks', 'created_by_user_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_task_comments', 'author_user_id', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated can change an artist workspace tenant or creator field — migration 071 grants are wrong';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.artist_projects', 'status', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.artist_tasks', 'status', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.artist_task_comments', 'body', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated is missing expected artist workspace update fields — migration 071 grants are wrong';
  END IF;
  IF (
    SELECT COUNT(*)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('artist_correspondence', 'artist_follow_ups')
      AND c.relrowsecurity
  ) <> 2 THEN
    RAISE EXCEPTION 'an outreach table is missing or does not have RLS enabled — migration 072 did not apply';
  END IF;
  IF to_regprocedure('public.enforce_artist_outreach_relationships()') IS NULL THEN
    RAISE EXCEPTION 'the outreach relationship guard is missing — migration 072 did not apply';
  END IF;
  IF has_table_privilege('authenticated', 'public.artist_correspondence', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_follow_ups', 'account_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_follow_ups', 'contact_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_follow_ups', 'created_by_user_id', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.artist_follow_ups', 'status', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated outreach update privileges are too broad or incomplete — migration 072 grants are wrong';
  END IF;
  IF (
    SELECT COUNT(*)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'artist_calendar_events'
      AND c.relrowsecurity
  ) <> 1 THEN
    RAISE EXCEPTION 'calendar events are missing or do not have RLS enabled — migration 073 did not apply';
  END IF;
  IF to_regprocedure('public.enforce_artist_calendar_event_relationships()') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM pg_trigger
       WHERE tgname = 'artist_calendar_events_enforce_relationships'
         AND tgrelid = 'public.artist_calendar_events'::regclass
         AND NOT tgisinternal
     ) THEN
    RAISE EXCEPTION 'calendar event relationship guard is missing — migration 073 did not apply';
  END IF;
  IF has_table_privilege('authenticated', 'public.artist_calendar_events', 'DELETE')
     OR has_column_privilege('authenticated', 'public.artist_calendar_events', 'account_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_calendar_events', 'created_by_user_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_calendar_events', 'reminder_sent_at', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.artist_calendar_events', 'status', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.artist_calendar_events', 'cancelled_at', 'UPDATE') THEN
    RAISE EXCEPTION 'calendar event update grants are too broad or incomplete — migration 073 grants are wrong';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'notifications'
      AND column_name = 'artist_calendar_event_id'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND conname = 'notifications_type_check'
      AND pg_get_constraintdef(oid) LIKE '%artist_calendar_reminder%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND conname = 'notifications_type_check'
      AND pg_get_constraintdef(oid) LIKE '%task_due_reminder%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND conname = 'notifications_type_check'
      AND pg_get_constraintdef(oid) LIKE '%recording_review_reminder%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND conname = 'notifications_type_check'
      AND pg_get_constraintdef(oid) LIKE '%artist_daily_briefing%'
  ) THEN
    RAISE EXCEPTION 'Phase 8 notification types are missing — migration 079 did not apply';
  END IF;
  IF to_regprocedure('public.process_artist_calendar_reminders()') IS NULL
     OR has_function_privilege('authenticated', 'public.process_artist_calendar_reminders()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.process_artist_calendar_reminders()', 'EXECUTE') THEN
    RAISE EXCEPTION 'calendar reminder processor is missing or has incorrect grants — migration 073 did not apply';
  END IF;
  IF (
    SELECT COUNT(*)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (
        'artist_recording_songs',
        'artist_recording_sessions',
        'artist_recording_versions',
        'artist_recording_reviews'
      )
      AND c.relrowsecurity
  ) <> 4 THEN
    RAISE EXCEPTION 'a recording table is missing or does not have RLS enabled — migration 074 did not apply';
  END IF;
  IF to_regprocedure('public.enforce_artist_recording_relationships()') IS NULL
     OR to_regprocedure('public.transition_artist_recording_version(uuid,text,text)') IS NULL THEN
    RAISE EXCEPTION 'recording relationship or approval functions are missing — migration 074 did not apply';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.transition_artist_recording_version(uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.transition_artist_recording_version(uuid,text,text)', 'EXECUTE')
     OR has_table_privilege('authenticated', 'public.artist_recording_versions', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.artist_recording_versions', 'DELETE')
     OR has_any_column_privilege('authenticated', 'public.artist_recording_reviews', 'INSERT')
     OR has_any_column_privilege('authenticated', 'public.artist_recording_reviews', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.artist_recording_reviews', 'DELETE')
     OR has_table_privilege('authenticated', 'public.artist_recording_songs', 'DELETE')
     OR has_table_privilege('authenticated', 'public.artist_recording_sessions', 'DELETE')
     OR has_column_privilege('authenticated', 'public.artist_recording_songs', 'account_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_recording_songs', 'created_by_user_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_recording_sessions', 'song_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_recording_sessions', 'created_by_user_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_recording_versions', 'status', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.artist_recording_reviews', 'reviewed_by_user_id', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.artist_recording_songs', 'status', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.artist_recording_sessions', 'status', 'UPDATE') THEN
    RAISE EXCEPTION 'recording table or review function grants are too broad or incomplete — migration 074 grants are wrong';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'artist_documents'
      AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'artist_documents is missing or does not have RLS enabled — migration 075 did not apply';
  END IF;
  IF to_regprocedure('public.enforce_artist_document_relationships()') IS NULL
     OR to_regprocedure('public.clear_artist_document_user_ref()') IS NULL
     OR to_regprocedure('public.prevent_account_delete_with_artist_documents()') IS NULL THEN
    RAISE EXCEPTION 'artist document relationship or cleanup guards are missing — migration 075 did not apply';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'artist-documents'
      AND public = FALSE
      AND file_size_limit = 16777216
  ) THEN
    RAISE EXCEPTION 'artist-documents bucket must be private and capped at 16 MiB — migration 075 did not apply';
  END IF;
  IF (
    SELECT COUNT(*)
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname IN (
        'Artist documents are readable by workspace members',
        'Managers and assistants upload artist documents',
        'Managers and assistants delete artist documents'
      )
  ) <> 3 THEN
    RAISE EXCEPTION 'artist document storage policies are incomplete — migration 075 did not apply';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.artist_documents', 'original_name', 'INSERT')
     OR has_table_privilege('authenticated', 'public.artist_documents', 'UPDATE')
     OR NOT has_table_privilege('authenticated', 'public.artist_documents', 'DELETE')
     OR has_any_column_privilege('anon', 'public.artist_documents', 'SELECT')
     OR has_table_privilege('anon', 'public.artist_documents', 'DELETE') THEN
    RAISE EXCEPTION 'artist document table grants are too broad or incomplete — migration 075 grants are wrong';
  END IF;
     IF (
       SELECT COUNT(*)
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relname IN ('artist_workspace_roles', 'artist_project_shares')
         AND c.relrowsecurity
     ) <> 2 THEN
       RAISE EXCEPTION 'artist team tables are missing or do not have RLS enabled — migration 076 did not apply';
     END IF;
     IF to_regprocedure('public.set_artist_workspace_role(uuid,uuid,text)') IS NULL
        OR to_regprocedure('public.is_artist_project_shared(uuid)') IS NULL
        OR to_regprocedure('public.peek_artist_project_share(text)') IS NULL
        OR to_regprocedure('public.accept_artist_project_share(text)') IS NULL
        OR to_regprocedure('public.clear_artist_team_user_refs()') IS NULL THEN
       RAISE EXCEPTION 'artist team authorization or cleanup functions are missing — migration 076 did not apply';
     END IF;
     IF has_table_privilege('authenticated', 'public.artist_workspace_roles', 'INSERT')
        OR has_table_privilege('authenticated', 'public.artist_workspace_roles', 'UPDATE')
        OR has_table_privilege('authenticated', 'public.artist_project_shares', 'DELETE')
        OR has_column_privilege('authenticated', 'public.artist_project_shares', 'accepted_by_user_id', 'UPDATE')
        OR has_column_privilege('authenticated', 'public.artist_project_shares', 'accepted_at', 'UPDATE')
        OR has_any_column_privilege('anon', 'public.artist_project_shares', 'SELECT')
        OR NOT has_function_privilege('anon', 'public.peek_artist_project_share(text)', 'EXECUTE')
        OR has_function_privilege('anon', 'public.accept_artist_project_share(text)', 'EXECUTE')
        OR has_function_privilege('authenticated', 'public.clear_artist_team_user_refs()', 'EXECUTE') THEN
       RAISE EXCEPTION 'artist team grants are too broad or incomplete — migration 076 grants are wrong';
     END IF;

  -- The BSUID index (040) is the only thing stopping a username-only
  -- WhatsApp sender from forking a new contact per inbound message. A
  -- typo in its name would apply cleanly and guarantee nothing.
  IF to_regclass('public.idx_contacts_account_wa_user_id') IS NULL THEN
    RAISE EXCEPTION
      'idx_contacts_account_wa_user_id is missing — migration 040 did not apply';
  END IF;

  -- 041 repairs create_broadcast_with_recipients, which 037/038 shipped
  -- with an ambiguous bare `RETURNING id, contact_id` (SQLSTATE 42702 on
  -- first call — plpgsql resolves names at execution, not CREATE, so a
  -- plain replay can't catch it). Assert the qualified form is what's
  -- actually installed.
  IF pg_get_functiondef(
       'public.create_broadcast_with_recipients(uuid,uuid,text,text,text,integer,uuid[],jsonb)'::regprocedure
     ) NOT LIKE '%RETURNING id, broadcast_recipients.contact_id%' THEN
    RAISE EXCEPTION
      'create_broadcast_with_recipients still has the ambiguous RETURNING — migration 041 did not apply';
  END IF;

  IF to_regprocedure(
       'public.create_broadcast_with_recipients(uuid,uuid,text,text,text,integer,uuid[],jsonb[])'
     ) IS NOT NULL THEN
    RAISE EXCEPTION
      'the JSONB[] overload of create_broadcast_with_recipients still exists — migration 049 did not apply';
  END IF;

  -- The failure-reason columns (042) are only ever written by the
  -- status webhook, which uses an untyped update — a missing column
  -- there is a runtime PostgREST error on every failed send, not a
  -- compile error.
  IF (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'messages'
      AND column_name IN ('error_code', 'error_title', 'error_details')
  ) <> 3 THEN
    RAISE EXCEPTION
      'messages.error_code/error_title/error_details are missing — migration 042 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd IN ('SELECT', 'ALL')
      AND (roles && ARRAY['public', 'anon']::name[])
      AND (qual LIKE '%avatars%' OR qual LIKE '%flow-media%' OR qual LIKE '%chat-media%')
  ) THEN
    RAISE EXCEPTION
      'a storage SELECT policy on avatars/flow-media/chat-media still applies to anon — migration 043 did not apply';
  END IF;
  IF (
    SELECT COUNT(*) FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND cmd = 'SELECT'
      AND roles = ARRAY['authenticated']::name[]
      AND policyname IN (
        'Users can read their own avatar',
        'Members can read flow media',
        'Members can read chat media'
      )
  ) <> 3 THEN
    RAISE EXCEPTION
      'the scoped storage SELECT policies are missing — migration 043 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(ARRAY[
      'public._bcast_bump(uuid,text,integer)',
      'public.recompute_broadcast_counts(uuid)',
      'public.claim_ai_reply_slot(uuid,integer)',
      'public.record_webhook_failure(uuid,integer)',
      'public.merge_duplicate_contacts()',
      'public.merge_duplicate_conversations()'
    ]::regprocedure[]) AS f(fn)
    WHERE has_function_privilege('anon', f.fn, 'EXECUTE')
       OR has_function_privilege('authenticated', f.fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', f.fn, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION
      'an internal SECURITY DEFINER function is still executable by anon/authenticated — migration 044 did not apply';
  END IF;

  -- 045 widens the automation_pending_executions status CHECK. It is a
  -- DROP + ADD by name, so a wrong constraint name would leave the old
  -- CHECK in place and every "wait for reply" park would be rejected at
  -- runtime, not at migration time.
  IF pg_get_constraintdef(
       (SELECT oid FROM pg_constraint
        WHERE conname = 'automation_pending_executions_status_check')
     ) NOT LIKE '%awaiting_reply%' THEN
    RAISE EXCEPTION
      'automation_pending_executions_status_check does not allow awaiting_reply — migration 045 did not apply';
  END IF;
  IF to_regclass('public.idx_automation_pending_awaiting_reply') IS NULL THEN
    RAISE EXCEPTION
      'idx_automation_pending_awaiting_reply is missing — migration 045 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND column_default LIKE '%uuid_generate_v%'
  ) THEN
    RAISE EXCEPTION
      'a public column default still calls uuid-ossp; use gen_random_uuid() so a fresh hosted db push does not hit 42883';
  END IF;

  IF to_regprocedure('public.dashboard_overview(integer,text)') IS NULL THEN
    RAISE EXCEPTION 'public.dashboard_overview(integer, text) is missing — migration 059 did not apply';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'messages_track_conversation_times') THEN
    RAISE EXCEPTION 'messages_track_conversation_times trigger is missing — migration 059 did not apply';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'conversations_stamp_closed_at')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'deals_stamp_closed_at') THEN
    RAISE EXCEPTION 'closed_at triggers are missing — migration 059 did not apply';
  END IF;
  IF has_function_privilege('anon', 'public.dashboard_overview(integer,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute dashboard_overview — migration 059 grants are wrong';
  END IF;

  IF to_regprocedure('public.leave_account()') IS NULL THEN
    RAISE EXCEPTION 'public.leave_account() is missing — migration 061 did not apply';
  END IF;
  IF has_function_privilege('anon', 'public.leave_account()', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute leave_account — migration 061 grants are wrong';
  END IF;
  IF has_function_privilege('authenticated', 'public.detach_member_to_personal_account(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can execute detach_member_to_personal_account — migration 061 grants are wrong';
  END IF;
  IF pg_get_functiondef('public.remove_account_member(uuid)'::regprocedure)
     NOT LIKE '%detach_member_to_personal_account%' THEN
    RAISE EXCEPTION 'remove_account_member does not use the shared detach helper — migration 061 did not apply';
  END IF;
  IF to_regprocedure('public.filter_contacts_by_tags(uuid[],text,integer,integer,text)') IS NULL THEN
    RAISE EXCEPTION 'public.filter_contacts_by_tags with p_phone_pattern is missing — migration 062 did not apply';
  END IF;
  IF to_regprocedure('public.filter_contacts_by_tags(uuid[],text,integer,integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'the four-argument filter_contacts_by_tags still exists — migration 062 did not drop it';
  END IF;
  IF (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'contacts'
      AND column_name IN ('referral_source', 'referral_received_at')
  ) <> 2 THEN
    RAISE EXCEPTION 'contacts referral columns are missing — migration 063 did not apply';
  END IF;
  IF to_regclass('public.uq_automation_pending_wait_per_contact_step') IS NULL THEN
    RAISE EXCEPTION 'uq_automation_pending_wait_per_contact_step is missing — migration 065 did not apply';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'messages' AND policyname = 'messages_modify') THEN
    RAISE EXCEPTION 'messages_modify still exists — migration 066 did not apply';
  END IF;
  IF has_table_privilege('authenticated', 'public.whatsapp_config', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.whatsapp_config', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated can still write whatsapp_config directly — migration 067 did not apply';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'whatsapp_config'
      AND column_name = 'app_secret_binding'
  ) THEN
    RAISE EXCEPTION 'whatsapp_config.app_secret_binding is missing — migration 070 did not apply';
  END IF;
  IF has_column_privilege('authenticated', 'public.whatsapp_config', 'app_secret_binding', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated can write whatsapp_config.app_secret_binding';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'deals_enforce_pipeline_account') THEN
    RAISE EXCEPTION 'deals_enforce_pipeline_account trigger is missing — migration 068 did not apply';
  END IF;
  IF (
    SELECT COUNT(*) FROM storage.buckets
    WHERE id IN ('avatars', 'flow-media', 'chat-media')
  ) <> 3 THEN
    RAISE EXCEPTION 'the avatars, flow-media and chat-media bucket rows are not all present';
  END IF;
  IF EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id IN ('avatars', 'flow-media', 'chat-media')
      AND public IS DISTINCT FROM FALSE
  ) THEN
    RAISE EXCEPTION 'a media bucket is still public — migration 069 did not apply';
  END IF;
  IF public.storage_media_proxy_url(
       'https://ci.example.supabase.co/storage/v1/object/public/chat-media/account-11111111-2222-3333-4444-555555555555/1700000000000-photo.png'
     ) IS DISTINCT FROM
       '/api/media/chat-media/account-11111111-2222-3333-4444-555555555555/1700000000000-photo.png'
     OR public.storage_media_proxy_url('https://cdn.example.com/photo.png')
       IS DISTINCT FROM 'https://cdn.example.com/photo.png' THEN
    RAISE EXCEPTION 'storage_media_proxy_url does not rewrite public bucket URLs — migration 069 did not apply';
  END IF;
  IF (
    SELECT COUNT(DISTINCT tgrelid) FROM pg_trigger
    WHERE tgname = 'normalize_storage_media_urls'
      AND tgrelid IN (
        'public.messages'::regclass,
        'public.profiles'::regclass,
        'public.message_templates'::regclass,
        'public.flow_nodes'::regclass
      )
  ) <> 4 THEN
    RAISE EXCEPTION 'normalize_storage_media_urls triggers are missing — migration 069 did not apply';
  END IF;

  IF (
    SELECT COUNT(*)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (
        'slack_connections',
        'slack_channel_mappings',
        'slack_event_deliveries',
        'slack_inbound_events',
        'slack_oauth_states',
        'slack_user_mappings'
      )
      AND c.relrowsecurity
  ) <> 6 THEN
    RAISE EXCEPTION 'a Slack integration table is missing or does not have RLS enabled — migration 077 did not apply';
  END IF;
  IF has_column_privilege('authenticated', 'public.slack_connections', 'bot_token', 'SELECT')
     OR has_column_privilege('authenticated', 'public.slack_connections', 'bot_token', 'INSERT')
     OR has_column_privilege('authenticated', 'public.slack_connections', 'bot_token', 'UPDATE')
     OR has_any_column_privilege('anon', 'public.slack_connections', 'SELECT')
     OR has_table_privilege('authenticated', 'public.slack_event_deliveries', 'INSERT')
     OR has_table_privilege('authenticated', 'public.slack_inbound_events', 'SELECT')
     OR has_table_privilege('authenticated', 'public.slack_oauth_states', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.slack_connections', 'team_id', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.slack_channel_mappings', 'event_types', 'UPDATE')
     OR NOT has_table_privilege('service_role', 'public.slack_event_deliveries', 'UPDATE') THEN
    RAISE EXCEPTION 'Slack integration grants are too broad or incomplete — migration 077 grants are wrong';
  END IF;
  IF to_regprocedure('public.review_artist_recording_version(uuid,text,text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Slack recording review RPC is missing — migration 078 did not apply';
  END IF;

  RAISE NOTICE 'schema verification passed';
END
$$;

-- Two things this file has already been burned by, both verified in CI
-- rather than assumed:
--
-- 1. It must contain EXACTLY ONE statement. `supabase db query --file`
--    sends the whole file as a prepared statement, and a second
--    top-level statement fails with the distinctly unhelpful "cannot
--    insert multiple commands into a prepared statement" (commit
--    f91a6c8). Add assertions INSIDE the DO block above; do not append
--    a second one.
--
-- 2. A RAISE in here really does fail the job. A deliberately false
--    assertion (commit 42c7db0, run 31579334056) surfaced as
--    `failed to execute query: error: ...` and exited 1. This is not a
--    decorative green tick.
