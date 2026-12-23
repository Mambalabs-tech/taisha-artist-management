BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'owner-a@ci.test'),
  ('b0000000-0000-4000-8000-000000000002', 'owner-b@ci.test'),
  ('c0000000-0000-4000-8000-000000000003', 'collaborator-c@ci.test'),
  ('d0000000-0000-4000-8000-000000000004', 'producer-a@ci.test');

DO $$
DECLARE
  v_a UUID;
  v_b UUID;
  v_c UUID;
  v_d UUID;
BEGIN
  SELECT account_id INTO v_a FROM profiles WHERE user_id = 'a0000000-0000-4000-8000-000000000001';
  SELECT account_id INTO v_b FROM profiles WHERE user_id = 'b0000000-0000-4000-8000-000000000002';
  SELECT account_id INTO v_c FROM profiles WHERE user_id = 'c0000000-0000-4000-8000-000000000003';
  SELECT account_id INTO v_d FROM profiles WHERE user_id = 'd0000000-0000-4000-8000-000000000004';
  IF v_a IS NULL OR v_b IS NULL OR v_c IS NULL OR v_d IS NULL THEN
    RAISE EXCEPTION 'signup trigger did not create the test accounts';
  END IF;
  PERFORM set_config('ci.account_a', v_a::text, true);
  PERFORM set_config('ci.account_b', v_b::text, true);
  PERFORM set_config('ci.account_c', v_c::text, true);

  UPDATE profiles
  SET account_id = v_a, account_role = 'agent'
  WHERE user_id = 'd0000000-0000-4000-8000-000000000004';

  INSERT INTO contacts (id, user_id, account_id, phone)
  VALUES ('c0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, '15550000001'),
         ('c0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000002', v_b, '15550000002');
  INSERT INTO conversations (id, user_id, account_id, contact_id)
  VALUES ('d0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, 'c0000000-0000-4000-8000-00000000000a');
  INSERT INTO conversations (id, user_id, account_id, contact_id)
  VALUES ('d0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000002', v_b, 'c0000000-0000-4000-8000-00000000000b');
  INSERT INTO messages (id, conversation_id, sender_type, content_text)
  VALUES ('e0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a', 'customer', 'original');
  INSERT INTO pipelines (id, user_id, account_id, name)
  VALUES ('f0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', v_a, 'A pipeline'),
         ('f0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000002', v_b, 'B pipeline');
  INSERT INTO artist_projects (id, account_id, title, manager_user_id, created_by_user_id)
  VALUES ('a1000000-0000-4000-8000-000000000001', v_a, 'Account A project',
          'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001'),
         ('b1000000-0000-4000-8000-000000000002', v_b, 'Account B project',
          'b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002');
  INSERT INTO artist_project_shares (
    id, account_id, project_id, token_hash, label, created_by_user_id, expires_at
  )
  VALUES (
    'c6000000-0000-4000-8000-000000000003',
    v_a,
    'a1000000-0000-4000-8000-000000000001',
    'ci-pending-project-share',
    'CI external collaborator',
    'a0000000-0000-4000-8000-000000000001',
    NOW() + interval '1 day'
  ),
  (
    'c6000000-0000-4000-8000-000000000004',
    v_a,
    'a1000000-0000-4000-8000-000000000001',
    'ci-archived-project-share',
    'CI archived project invitation',
    'a0000000-0000-4000-8000-000000000001',
    NOW() + interval '1 day'
  );
  INSERT INTO artist_milestones (id, account_id, project_id, title, created_by_user_id)
  VALUES ('a2000000-0000-4000-8000-000000000001', v_a, 'a1000000-0000-4000-8000-000000000001',
          'Account A milestone', 'a0000000-0000-4000-8000-000000000001'),
         ('b2000000-0000-4000-8000-000000000002', v_b, 'b1000000-0000-4000-8000-000000000002',
          'Account B milestone', 'b0000000-0000-4000-8000-000000000002');
  INSERT INTO artist_tasks (id, account_id, project_id, milestone_id, title, assignee_user_id, created_by_user_id)
  VALUES ('a3000000-0000-4000-8000-000000000001', v_a, 'a1000000-0000-4000-8000-000000000001',
          'a2000000-0000-4000-8000-000000000001', 'Account A task',
          'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001'),
         ('b3000000-0000-4000-8000-000000000002', v_b, 'b1000000-0000-4000-8000-000000000002',
          'b2000000-0000-4000-8000-000000000002', 'Account B task',
          'b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002');
  INSERT INTO artist_task_comments (account_id, task_id, author_user_id, body)
  VALUES (v_a, 'a3000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000001', 'Account A comment'),
         (v_b, 'b3000000-0000-4000-8000-000000000002',
          'b0000000-0000-4000-8000-000000000002', 'Account B comment');
  INSERT INTO whatsapp_config (user_id, account_id, phone_number_id, access_token)
  VALUES ('a0000000-0000-4000-8000-000000000001', v_a, '100000000000001', 'enc');
  INSERT INTO pipeline_stages (id, pipeline_id, name)
  VALUES ('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-00000000000a', 'A stage'),
         ('f1000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-00000000000b', 'B stage');

  ALTER TABLE deals DISABLE TRIGGER deals_enforce_pipeline_account;
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES ('b0000000-0000-4000-8000-000000000002', v_b, 'f0000000-0000-4000-8000-00000000000a',
          'f1000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-00000000000b', 'planted', 999999, 'open');
  ALTER TABLE deals ENABLE TRIGGER deals_enforce_pipeline_account;

  INSERT INTO deals (id, user_id, account_id, pipeline_id, stage_id, contact_id, conversation_id, title, value, status)
  VALUES ('f2000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001',
          v_a, 'f0000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-00000000000a',
          'c0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a',
          'Account A opportunity', 0, 'open'),
         ('f2000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-000000000002',
          v_b, 'f0000000-0000-4000-8000-00000000000b', 'f1000000-0000-4000-8000-00000000000b',
          'c0000000-0000-4000-8000-00000000000b', 'd0000000-0000-4000-8000-00000000000b',
          'Account B opportunity', 0, 'open');

  INSERT INTO artist_correspondence (
    account_id, contact_id, conversation_id, deal_id, channel, direction,
    summary, created_by_user_id
  )
  VALUES
    (v_a, 'c0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a',
     (SELECT id FROM deals WHERE title = 'Account A opportunity'), 'email', 'outbound',
     'Account A interaction', 'a0000000-0000-4000-8000-000000000001'),
    (v_b, 'c0000000-0000-4000-8000-00000000000b', 'd0000000-0000-4000-8000-00000000000b',
     (SELECT id FROM deals WHERE title = 'Account B opportunity'), 'call', 'inbound',
     'Account B interaction', 'b0000000-0000-4000-8000-000000000002');

  INSERT INTO artist_follow_ups (
    account_id, contact_id, conversation_id, deal_id, title, due_at, created_by_user_id
  )
  VALUES
    (v_a, 'c0000000-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-00000000000a',
     (SELECT id FROM deals WHERE title = 'Account A opportunity'), 'Account A follow-up',
     NOW() + interval '1 day', 'a0000000-0000-4000-8000-000000000001'),
    (v_b, 'c0000000-0000-4000-8000-00000000000b', 'd0000000-0000-4000-8000-00000000000b',
     (SELECT id FROM deals WHERE title = 'Account B opportunity'), 'Account B follow-up',
     NOW() + interval '1 day', 'b0000000-0000-4000-8000-000000000002');

  INSERT INTO artist_calendar_events (
    id, account_id, title, event_type, starts_at, ends_at,
    contact_id, project_id, deal_id, created_by_user_id
  )
  VALUES
    ('f3000000-0000-4000-8000-00000000000a', v_a, 'Account A event', 'meeting',
     NOW() + interval '10 days', NOW() + interval '10 days 1 hour',
     'c0000000-0000-4000-8000-00000000000a',
     'a1000000-0000-4000-8000-000000000001',
     'f2000000-0000-4000-8000-00000000000a',
     'a0000000-0000-4000-8000-000000000001'),
    ('f3000000-0000-4000-8000-00000000000b', v_b, 'Account B event', 'performance',
     NOW() + interval '10 days', NOW() + interval '10 days 1 hour',
     'c0000000-0000-4000-8000-00000000000b',
     'b1000000-0000-4000-8000-000000000002',
     'f2000000-0000-4000-8000-00000000000b',
     'b0000000-0000-4000-8000-000000000002');

  INSERT INTO artist_recording_songs (
    id, account_id, project_id, title, created_by_user_id
  )
  VALUES
    ('a4000000-0000-4000-8000-000000000001', v_a,
     'a1000000-0000-4000-8000-000000000001', 'Account A song',
     'a0000000-0000-4000-8000-000000000001'),
    ('b4000000-0000-4000-8000-000000000002', v_b,
     'b1000000-0000-4000-8000-000000000002', 'Account B song',
     'b0000000-0000-4000-8000-000000000002');
  INSERT INTO artist_recording_sessions (
    id, account_id, song_id, title, session_type, created_by_user_id
  )
  VALUES
    ('a4100000-0000-4000-8000-000000000001', v_a,
     'a4000000-0000-4000-8000-000000000001', 'Account A session', 'recording',
     'a0000000-0000-4000-8000-000000000001'),
    ('b4100000-0000-4000-8000-000000000002', v_b,
     'b4000000-0000-4000-8000-000000000002', 'Account B session', 'recording',
     'b0000000-0000-4000-8000-000000000002');
  INSERT INTO artist_recording_versions (
    id, account_id, song_id, session_id, label, status, created_by_user_id
  )
  VALUES
    ('a4200000-0000-4000-8000-000000000001', v_a,
     'a4000000-0000-4000-8000-000000000001',
     'a4100000-0000-4000-8000-000000000001', 'Account A submitted', 'submitted',
     'a0000000-0000-4000-8000-000000000001'),
    ('b4200000-0000-4000-8000-000000000002', v_b,
     'b4000000-0000-4000-8000-000000000002',
     'b4100000-0000-4000-8000-000000000002', 'Account B submitted', 'submitted',
     'b0000000-0000-4000-8000-000000000002'),
    ('b4200000-0000-4000-8000-000000000003', v_b,
     'b4000000-0000-4000-8000-000000000002',
     'b4100000-0000-4000-8000-000000000002', 'Account B draft', 'draft',
     'b0000000-0000-4000-8000-000000000002');

  INSERT INTO storage.objects (bucket_id, name, metadata)
  VALUES
    ('artist-documents',
     'account-' || v_a::text || '/a5000000-0000-4000-8000-000000000001/agreement.pdf',
     '{"mimetype":"application/pdf","size":12}'::jsonb),
    ('artist-documents',
     'account-' || v_b::text || '/b5000000-0000-4000-8000-000000000002/agreement.pdf',
     '{"mimetype":"application/pdf","size":12}'::jsonb),
    ('artist-documents',
     'account-' || v_a::text || '/a5100000-0000-4000-8000-000000000001/cross-account.pdf',
     '{"mimetype":"application/pdf","size":12}'::jsonb);

  INSERT INTO artist_documents (
    id, account_id, contact_id, project_id, original_name,
    content_type, file_size, storage_path, created_by_user_id
  )
  VALUES
    ('a5200000-0000-4000-8000-000000000001', v_a,
     'c0000000-0000-4000-8000-00000000000a',
     'a1000000-0000-4000-8000-000000000001',
     'Account A agreement.pdf', 'application/pdf', 12,
     'account-' || v_a::text || '/a5000000-0000-4000-8000-000000000001/agreement.pdf',
     'a0000000-0000-4000-8000-000000000001'),
    ('b5200000-0000-4000-8000-000000000002', v_b,
     'c0000000-0000-4000-8000-00000000000b',
     'b1000000-0000-4000-8000-000000000002',
     'Account B agreement.pdf', 'application/pdf', 12,
     'account-' || v_b::text || '/b5000000-0000-4000-8000-000000000002/agreement.pdf',
     'b0000000-0000-4000-8000-000000000002');
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_count INTEGER;
  v_pipeline JSONB;
  v_version_id UUID;
  v_version_status TEXT;
BEGIN
  IF public.current_artist_workspace_role(current_setting('ci.account_a')::uuid) <> 'manager' THEN
    RAISE EXCEPTION 'account owner did not map to artist manager';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_projects;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'project RLS did not isolate account A';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_tasks;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'task RLS did not isolate account A';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_milestones;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'milestone RLS did not isolate account A';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_task_comments;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'task comment RLS did not isolate account A';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_correspondence;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'correspondence RLS did not isolate account A';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_follow_ups;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'follow-up RLS did not isolate account A';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_calendar_events;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'calendar event RLS did not isolate account A';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_recording_songs;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'recording song RLS did not isolate account A';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_sessions;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'recording session RLS did not isolate account A';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_versions;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'recording version RLS did not isolate account A';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_reviews;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'recording review RLS exposed another account review';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_documents;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'document metadata RLS did not isolate account A';
  END IF;
  SELECT COUNT(*) INTO v_count FROM storage.objects
  WHERE bucket_id = 'artist-documents';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'private document Storage RLS did not isolate account A';
  END IF;

  INSERT INTO storage.objects (bucket_id, name, metadata)
  VALUES (
    'artist-documents',
    'account-' || current_setting('ci.account_a')
      || '/a5300000-0000-4000-8000-000000000001/manager-upload.pdf',
    '{"mimetype":"application/pdf","size":12}'::jsonb
  );
  INSERT INTO artist_documents (
    account_id, contact_id, project_id, original_name,
    content_type, file_size, storage_path, created_by_user_id
  )
  VALUES (
    current_setting('ci.account_a')::uuid,
    'c0000000-0000-4000-8000-00000000000a',
    'a1000000-0000-4000-8000-000000000001',
    'Manager upload.pdf', 'application/pdf', 12,
    'account-' || current_setting('ci.account_a')
      || '/a5300000-0000-4000-8000-000000000001/manager-upload.pdf',
    'a0000000-0000-4000-8000-000000000001'
  );

  BEGIN
    INSERT INTO artist_task_comments (account_id, task_id, author_user_id, body)
    VALUES (current_setting('ci.account_a')::uuid, 'b3000000-0000-4000-8000-000000000002',
            'a0000000-0000-4000-8000-000000000001', 'cross-account comment');
    RAISE EXCEPTION 'an account A user inserted a comment on account B task';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_correspondence (
      account_id, contact_id, conversation_id, channel, summary, created_by_user_id
    )
    VALUES (current_setting('ci.account_a')::uuid, 'c0000000-0000-4000-8000-00000000000a',
            'd0000000-0000-4000-8000-00000000000b', 'email', 'cross-account conversation',
            'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'correspondence linked to another account conversation';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_follow_ups (
      account_id, contact_id, deal_id, title, due_at, created_by_user_id
    )
    VALUES (current_setting('ci.account_a')::uuid, 'c0000000-0000-4000-8000-00000000000a',
            'f2000000-0000-4000-8000-00000000000b',
            'cross-account deal', NOW() + interval '1 day',
            'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'follow-up linked to another account deal';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_calendar_events (
      account_id, title, event_type, starts_at, ends_at, project_id,
      created_by_user_id
    )
    VALUES (current_setting('ci.account_a')::uuid, 'cross-account project',
            'meeting', NOW() + interval '2 days', NOW() + interval '2 days 1 hour',
            'b1000000-0000-4000-8000-000000000002',
            'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'calendar event linked to a project in another account';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_recording_songs (
      account_id, project_id, title, created_by_user_id
    )
    VALUES (current_setting('ci.account_a')::uuid,
            'b1000000-0000-4000-8000-000000000002', 'cross-account project',
            'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'recording song linked to a project in another account';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_documents (
      account_id, contact_id, original_name, content_type, file_size,
      storage_path, created_by_user_id
    )
    VALUES (
      current_setting('ci.account_a')::uuid,
      'c0000000-0000-4000-8000-00000000000b',
      'foreign-contact.pdf', 'application/pdf', 12,
      'account-' || current_setting('ci.account_a')
        || '/a5100000-0000-4000-8000-000000000001/cross-account.pdf',
      'a0000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'document linked to a contact from another account';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_recording_sessions (
      account_id, song_id, title, session_type, created_by_user_id
    )
    VALUES (current_setting('ci.account_a')::uuid,
            'b4000000-0000-4000-8000-000000000002', 'cross-account session',
            'recording', 'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'recording session linked to a song in another account';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_recording_versions (
      account_id, song_id, session_id, label, created_by_user_id
    )
    VALUES (current_setting('ci.account_a')::uuid,
            'a4000000-0000-4000-8000-000000000001',
            'b4100000-0000-4000-8000-000000000002', 'cross-account session',
            'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'recording version linked to another account session';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO artist_projects (account_id, title, status, created_by_user_id)
  VALUES (current_setting('ci.account_a')::uuid, 'Manager-created project', 'active',
          'a0000000-0000-4000-8000-000000000001');
  UPDATE artist_projects
  SET status = 'on_hold'
  WHERE id = 'a1000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'a manager could not update a project';
  END IF;

  INSERT INTO artist_milestones (id, account_id, project_id, title, created_by_user_id)
  VALUES ('a2100000-0000-4000-8000-000000000001',
          current_setting('ci.account_a')::uuid, 'a1000000-0000-4000-8000-000000000001',
          'Manager-created milestone', 'a0000000-0000-4000-8000-000000000001');

  INSERT INTO artist_task_comments (account_id, task_id, author_user_id, body)
  VALUES (current_setting('ci.account_a')::uuid, 'a3000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000001', 'Manager comment');
  UPDATE artist_task_comments
  SET body = 'Manager comment edited'
  WHERE body = 'Manager comment';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'a manager could not edit their task comment';
  END IF;

  INSERT INTO artist_correspondence (
    account_id, contact_id, channel, direction, summary, created_by_user_id
  )
  VALUES (current_setting('ci.account_a')::uuid, 'c0000000-0000-4000-8000-00000000000a',
          'meeting', 'not_applicable', 'Manager interaction',
          'a0000000-0000-4000-8000-000000000001');

  INSERT INTO artist_follow_ups (
    account_id, contact_id, title, due_at, created_by_user_id
  )
  VALUES (current_setting('ci.account_a')::uuid, 'c0000000-0000-4000-8000-00000000000a',
          'Manager follow-up', NOW() + interval '1 day',
          'a0000000-0000-4000-8000-000000000001');
  UPDATE artist_follow_ups
  SET status = 'completed', completed_at = NOW()
  WHERE title = 'Manager follow-up';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'a manager could not update a follow-up status';
  END IF;

  UPDATE artist_calendar_events
  SET status = 'cancelled', cancelled_at = NOW()
  WHERE id = 'f3000000-0000-4000-8000-00000000000a';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'a manager could not cancel a calendar event';
  END IF;
  UPDATE artist_calendar_events
  SET status = 'scheduled', cancelled_at = NULL
  WHERE id = 'f3000000-0000-4000-8000-00000000000a';
  IF NOT EXISTS (
    SELECT 1 FROM artist_calendar_events
    WHERE id = 'f3000000-0000-4000-8000-00000000000a'
      AND status = 'scheduled'
  ) THEN
    RAISE EXCEPTION 'a manager could not restore a calendar event';
  END IF;

  INSERT INTO artist_recording_songs (
    account_id, title, created_by_user_id
  )
  VALUES (current_setting('ci.account_a')::uuid, 'Manager-created song',
          'a0000000-0000-4000-8000-000000000001');

  INSERT INTO artist_recording_sessions (
    account_id, song_id, title, session_type, created_by_user_id
  )
  VALUES (current_setting('ci.account_a')::uuid,
          'a4000000-0000-4000-8000-000000000001',
          'Manager-created session', 'mixing',
          'a0000000-0000-4000-8000-000000000001');

  INSERT INTO artist_recording_versions (
    account_id, song_id, session_id, label, created_by_user_id
  )
  VALUES (current_setting('ci.account_a')::uuid,
          'a4000000-0000-4000-8000-000000000001',
          'a4100000-0000-4000-8000-000000000001',
          'Manager-created version',
          'a0000000-0000-4000-8000-000000000001')
  RETURNING id INTO v_version_id;
  SELECT status INTO v_version_status
  FROM public.transition_artist_recording_version(v_version_id, 'submit', NULL);
  IF v_version_status <> 'submitted' THEN
    RAISE EXCEPTION 'a manager could not submit a recording version';
  END IF;

  SELECT status INTO v_version_status
  FROM public.transition_artist_recording_version(
    'a4200000-0000-4000-8000-000000000001', 'approve', 'Manager review'
  );
  IF v_version_status <> 'approved' THEN
    RAISE EXCEPTION 'a manager could not approve a submitted version';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_reviews;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'a recording approval was not recorded in the audit history';
  END IF;

  BEGIN
    INSERT INTO artist_recording_reviews (
      account_id, version_id, decision, reviewed_by_user_id
    )
    VALUES (current_setting('ci.account_a')::uuid,
            'a4200000-0000-4000-8000-000000000001', 'approved',
            'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'an authenticated user inserted a review outside the review RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE artist_recording_versions
    SET status = 'approved'
    WHERE id = 'a4200000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'an authenticated user changed version approval status directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE artist_calendar_events
    SET reminder_sent_at = NOW()
    WHERE id = 'f3000000-0000-4000-8000-00000000000a';
    RAISE EXCEPTION 'an authenticated user changed server-managed reminder state';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  INSERT INTO artist_tasks (id, account_id, project_id, title, created_by_user_id)
  VALUES ('a3100000-0000-4000-8000-000000000001', current_setting('ci.account_a')::uuid,
          'a1000000-0000-4000-8000-000000000001', 'Parent task',
          'a0000000-0000-4000-8000-000000000001');
  INSERT INTO artist_tasks (id, account_id, project_id, parent_task_id, title, created_by_user_id)
  VALUES ('a3110000-0000-4000-8000-000000000001', current_setting('ci.account_a')::uuid,
          'a1000000-0000-4000-8000-000000000001', 'a3100000-0000-4000-8000-000000000001',
          'Child task', 'a0000000-0000-4000-8000-000000000001');
  DELETE FROM artist_tasks WHERE id = 'a3100000-0000-4000-8000-000000000001';
  IF NOT EXISTS (
    SELECT 1 FROM artist_tasks
    WHERE id = 'a3110000-0000-4000-8000-000000000001'
      AND parent_task_id IS NULL
  ) THEN
    RAISE EXCEPTION 'deleting a parent task did not detach its child';
  END IF;

  DELETE FROM artist_milestones WHERE id = 'a2000000-0000-4000-8000-000000000001';
  IF NOT EXISTS (
    SELECT 1 FROM artist_tasks
    WHERE id = 'a3000000-0000-4000-8000-000000000001'
      AND milestone_id IS NULL
  ) THEN
    RAISE EXCEPTION 'deleting a milestone did not detach its tasks';
  END IF;

  BEGIN
    INSERT INTO artist_tasks (account_id, project_id, title, created_by_user_id)
    VALUES (current_setting('ci.account_b')::uuid, 'b1000000-0000-4000-8000-000000000002',
            'cross-account task', 'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'an account A user inserted a task into account B';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL;
  END;

  INSERT INTO messages (conversation_id, sender_type, sender_id, content_text)
  VALUES ('d0000000-0000-4000-8000-00000000000a', 'agent', 'a0000000-0000-4000-8000-000000000001', 'own reply');

  BEGIN
    INSERT INTO messages (conversation_id, sender_type, content_text)
    VALUES ('d0000000-0000-4000-8000-00000000000a', 'customer', 'forged');
    RAISE EXCEPTION 'an agent inserted a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO messages (conversation_id, sender_type, sender_id, content_text)
    VALUES ('d0000000-0000-4000-8000-00000000000a', 'agent', 'b0000000-0000-4000-8000-000000000002', 'impersonated');
    RAISE EXCEPTION 'an agent inserted a message as another user';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE messages SET content_text = 'rewritten' WHERE id = 'e0000000-0000-4000-8000-00000000000a';
    RAISE EXCEPTION 'an agent rewrote a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    DELETE FROM messages WHERE id = 'e0000000-0000-4000-8000-00000000000a';
    RAISE EXCEPTION 'an agent deleted a customer message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE whatsapp_config SET mirror_inbound_media = true WHERE account_id = current_setting('ci.account_a')::uuid;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'an admin could not change the media retention setting';
  END IF;

  BEGIN
    UPDATE whatsapp_config SET phone_number_id = '100000000000002' WHERE account_id = current_setting('ci.account_a')::uuid;
    RAISE EXCEPTION 'an admin changed phone_number_id without Meta verification';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO whatsapp_config (user_id, account_id, phone_number_id, access_token)
    VALUES ('a0000000-0000-4000-8000-000000000001', current_setting('ci.account_a')::uuid, '100000000000003', 'x');
    RAISE EXCEPTION 'an admin inserted a whatsapp_config row directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  v_pipeline := public.dashboard_overview(30, 'UTC') -> 'pipeline';
  IF (SELECT (s ->> 'dealCount')::int FROM jsonb_array_elements(v_pipeline -> 'stages') s
      WHERE s ->> 'id' = 'f1000000-0000-4000-8000-00000000000a') <> 1
     OR (SELECT (s ->> 'totalValue')::numeric FROM jsonb_array_elements(v_pipeline -> 'stages') s
      WHERE s ->> 'id' = 'f1000000-0000-4000-8000-00000000000a') <> 0 THEN
    RAISE EXCEPTION 'another account''s deal was counted on this account''s dashboard';
  END IF;
END;
$$;

DO $$
DECLARE
  v_count INTEGER;
  v_song_id UUID;
  v_session_id UUID;
  v_version_id UUID;
BEGIN
  PERFORM public.set_artist_workspace_role(
    current_setting('ci.account_a')::uuid,
    'd0000000-0000-4000-8000-000000000004',
    'producer'
  );
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"d0000000-0000-4000-8000-000000000004","role":"authenticated"}',
    true
  );

  IF public.current_artist_workspace_role(current_setting('ci.account_a')::uuid)
     <> 'producer' THEN
    RAISE EXCEPTION 'explicit producer workspace role was not resolved';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_workspace_roles;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'workspace role RLS did not expose only the caller''s assignment';
  END IF;

  INSERT INTO artist_recording_songs (
    account_id, project_id, title, created_by_user_id
  )
  VALUES (
    current_setting('ci.account_a')::uuid,
    'a1000000-0000-4000-8000-000000000001',
    'Producer-created song',
    'd0000000-0000-4000-8000-000000000004'
  )
  RETURNING id INTO v_song_id;
  INSERT INTO artist_recording_sessions (
    account_id, song_id, title, session_type, created_by_user_id
  )
  VALUES (
    current_setting('ci.account_a')::uuid,
    v_song_id,
    'Producer-created session',
    'recording',
    'd0000000-0000-4000-8000-000000000004'
  )
  RETURNING id INTO v_session_id;
  INSERT INTO artist_recording_versions (
    account_id, song_id, session_id, label, created_by_user_id
  )
  VALUES (
    current_setting('ci.account_a')::uuid,
    v_song_id,
    v_session_id,
    'Producer version',
    'd0000000-0000-4000-8000-000000000004'
  )
  RETURNING id INTO v_version_id;
  PERFORM public.transition_artist_recording_version(
    v_version_id,
    'submit',
    NULL
  );
  PERFORM public.transition_artist_recording_version(
    v_version_id,
    'approve',
    'Producer review'
  );
  IF (
    SELECT status
    FROM artist_recording_versions
    WHERE id = v_version_id
  ) <> 'approved' THEN
    RAISE EXCEPTION 'producer could not submit and review a recording version';
  END IF;

  BEGIN
    PERFORM public.set_artist_workspace_role(
      current_setting('ci.account_a')::uuid,
      'd0000000-0000-4000-8000-000000000004',
      'assistant'
    );
    RAISE EXCEPTION 'a non-manager assigned an artist workspace role';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}',
    true
  );
END;
$$;

RESET ROLE;
UPDATE profiles SET account_role = 'agent'
WHERE user_id = 'a0000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
  v_count INTEGER;
BEGIN
  IF public.current_artist_workspace_role(current_setting('ci.account_a')::uuid) <> 'assistant' THEN
    RAISE EXCEPTION 'account agent did not map to artist assistant';
  END IF;

  BEGIN
    INSERT INTO artist_projects (account_id, title, created_by_user_id)
    VALUES (current_setting('ci.account_a')::uuid, 'assistant project', 'a0000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'an assistant created a project';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  INSERT INTO artist_tasks (account_id, project_id, title, created_by_user_id)
  VALUES (current_setting('ci.account_a')::uuid, 'a1000000-0000-4000-8000-000000000001',
          'assistant task', 'a0000000-0000-4000-8000-000000000001');
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'an assistant could not create a task';
  END IF;

  UPDATE artist_tasks
  SET status = 'in_progress'
  WHERE id = 'a3000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'an assistant could not update a task';
  END IF;

  INSERT INTO artist_milestones (account_id, project_id, title, created_by_user_id)
  VALUES (current_setting('ci.account_a')::uuid, 'a1000000-0000-4000-8000-000000000001',
          'Assistant-created milestone', 'a0000000-0000-4000-8000-000000000001');

  UPDATE artist_projects
  SET status = 'completed'
  WHERE id = 'a1000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'an assistant updated project metadata';
  END IF;

  DELETE FROM artist_tasks WHERE id = 'a3000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'an assistant deleted a task';
  END IF;

  DELETE FROM artist_milestones
  WHERE id = 'a2100000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'an assistant deleted a milestone';
  END IF;

  INSERT INTO artist_task_comments (account_id, task_id, author_user_id, body)
  VALUES (current_setting('ci.account_a')::uuid, 'a3000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000001', 'Assistant comment');
  UPDATE artist_task_comments
  SET body = 'Assistant comment edited'
  WHERE body = 'Assistant comment';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'an assistant could not edit their task comment';
  END IF;

  INSERT INTO artist_correspondence (
    account_id, contact_id, channel, direction, summary, created_by_user_id
  )
  VALUES (current_setting('ci.account_a')::uuid, 'c0000000-0000-4000-8000-00000000000a',
          'call', 'outbound', 'Assistant interaction',
          'a0000000-0000-4000-8000-000000000001');

  INSERT INTO artist_follow_ups (
    account_id, contact_id, title, due_at, created_by_user_id
  )
  VALUES (current_setting('ci.account_a')::uuid, 'c0000000-0000-4000-8000-00000000000a',
          'Assistant follow-up', NOW() + interval '1 day',
          'a0000000-0000-4000-8000-000000000001');
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

DO $$
BEGIN
  BEGIN
    INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
    VALUES ('b0000000-0000-4000-8000-000000000002', current_setting('ci.account_b')::uuid,
            'f0000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-00000000000a',
            'c0000000-0000-4000-8000-00000000000b', 'cross-tenant', 1, 'open');
    RAISE EXCEPTION 'a deal was created on another account''s pipeline';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES ('b0000000-0000-4000-8000-000000000002', current_setting('ci.account_b')::uuid,
          'f0000000-0000-4000-8000-00000000000b', 'f1000000-0000-4000-8000-00000000000b',
          'c0000000-0000-4000-8000-00000000000b', 'own deal', 1, 'open');

  BEGIN
    UPDATE deals SET stage_id = 'f1000000-0000-4000-8000-00000000000a', pipeline_id = 'f0000000-0000-4000-8000-00000000000a'
    WHERE title = 'own deal';
    RAISE EXCEPTION 'a deal was moved onto another account''s stage';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  RAISE NOTICE 'tenant write checks passed';
END;
$$;

RESET ROLE;
UPDATE profiles SET account_role = 'viewer'
WHERE user_id = 'b0000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

DO $$
DECLARE
  v_count INTEGER;
  v_version_status TEXT;
BEGIN
  IF public.current_artist_workspace_role(current_setting('ci.account_b')::uuid) <> 'artist' THEN
    RAISE EXCEPTION 'account viewer did not map to artist';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_projects;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read its own project or saw another account project';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_milestones;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read its own milestone or saw another account milestone';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_tasks;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read its own task or saw another account task';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_task_comments;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read its own task comments or saw another account comment';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_correspondence;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read its own correspondence or saw another account record';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_follow_ups;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read its own follow-up or saw another account record';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_recording_songs;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read its own song or saw another account song';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_sessions;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read its own session or saw another account session';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_versions;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'artist role could not read its own versions or saw another account version';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_reviews;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'artist role could read another account review';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_documents;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read only its own document metadata';
  END IF;
  SELECT COUNT(*) INTO v_count FROM storage.objects
  WHERE bucket_id = 'artist-documents';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'artist role could not read only its own private document object';
  END IF;

  BEGIN
    INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES (
      'artist-documents',
      'account-' || current_setting('ci.account_b')
        || '/b5400000-0000-4000-8000-000000000002/artist-upload.pdf',
      '{"mimetype":"application/pdf","size":12}'::jsonb
    );
    RAISE EXCEPTION 'an artist uploaded a private document';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  DELETE FROM storage.objects
  WHERE bucket_id = 'artist-documents'
    AND name = 'account-' || current_setting('ci.account_b')
      || '/b5000000-0000-4000-8000-000000000002/agreement.pdf';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'an artist deleted a private document object';
  END IF;

  SELECT status INTO v_version_status
  FROM public.transition_artist_recording_version(
    'b4200000-0000-4000-8000-000000000002', 'approve', 'Artist approved'
  );
  IF v_version_status <> 'approved' THEN
    RAISE EXCEPTION 'an artist could not approve a submitted recording version';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_reviews;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'the artist approval was not recorded in the review history';
  END IF;

  BEGIN
    PERFORM public.transition_artist_recording_version(
      'b4200000-0000-4000-8000-000000000003', 'submit', NULL
    );
    RAISE EXCEPTION 'an artist submitted a version for review';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM public.transition_artist_recording_version(
      'a4200000-0000-4000-8000-000000000001', 'approve', NULL
    );
    RAISE EXCEPTION 'an artist reviewed a version from another account';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_recording_songs (
      account_id, title, created_by_user_id
    )
    VALUES (current_setting('ci.account_b')::uuid, 'Artist-created song',
            'b0000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'an artist created a recording song';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_recording_reviews (
      account_id, version_id, decision, reviewed_by_user_id
    )
    VALUES (current_setting('ci.account_b')::uuid,
            'b4200000-0000-4000-8000-000000000002', 'approved',
            'b0000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'an artist inserted a review outside the review RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE artist_recording_versions
    SET status = 'approved'
    WHERE id = 'b4200000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'an artist changed approval status directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_milestones (account_id, project_id, title, created_by_user_id)
    VALUES (current_setting('ci.account_b')::uuid, 'b1000000-0000-4000-8000-000000000002',
            'Artist milestone', 'b0000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'an artist created a milestone';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_tasks (account_id, project_id, title, created_by_user_id)
    VALUES (current_setting('ci.account_b')::uuid, 'b1000000-0000-4000-8000-000000000002',
            'artist task', 'b0000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'an artist created a task';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE artist_tasks
  SET status = 'completed'
  WHERE id = 'b3000000-0000-4000-8000-000000000002';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'an artist updated a task';
  END IF;

  BEGIN
    INSERT INTO artist_task_comments (account_id, task_id, author_user_id, body)
    VALUES (current_setting('ci.account_b')::uuid, 'b3000000-0000-4000-8000-000000000002',
            'b0000000-0000-4000-8000-000000000002', 'artist comment');
    RAISE EXCEPTION 'an artist created a task comment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_correspondence (
      account_id, contact_id, channel, summary, created_by_user_id
    )
    VALUES (current_setting('ci.account_b')::uuid, 'c0000000-0000-4000-8000-00000000000b',
            'note', 'artist interaction', 'b0000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'an artist created correspondence';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO artist_follow_ups (
      account_id, contact_id, title, due_at, created_by_user_id
    )
    VALUES (current_setting('ci.account_b')::uuid, 'c0000000-0000-4000-8000-00000000000b',
            'artist follow-up', NOW() + interval '1 day',
            'b0000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'an artist created a follow-up';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE artist_follow_ups
  SET status = 'completed', completed_at = NOW()
  WHERE title = 'Account B follow-up';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'an artist updated a follow-up';
  END IF;
END;
$$;

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"c0000000-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);

DO $$
DECLARE
  v_count INTEGER;
  v_project_id UUID;
BEGIN
  v_project_id := public.accept_artist_project_share('ci-pending-project-share');
  IF v_project_id <> 'a1000000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'external collaborator accepted the wrong project invitation';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_projects;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'external collaborator could not read only the shared project';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_milestones
  WHERE project_id IS DISTINCT FROM v_project_id
     OR account_id IS DISTINCT FROM current_setting('ci.account_a')::uuid;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'external collaborator read milestones outside the shared project';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM artist_milestones WHERE project_id = v_project_id) THEN
    RAISE EXCEPTION 'external collaborator could not read shared project milestones';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_tasks
  WHERE project_id IS DISTINCT FROM v_project_id
     OR account_id IS DISTINCT FROM current_setting('ci.account_a')::uuid;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'external collaborator read tasks outside the shared project';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM artist_tasks WHERE project_id = v_project_id) THEN
    RAISE EXCEPTION 'external collaborator could not read shared project tasks';
  END IF;

  SELECT COUNT(*) INTO v_count FROM artist_task_comments;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'external collaborator received task-comment access';
  END IF;
  SELECT COUNT(*) INTO v_count FROM contacts;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'external collaborator received account-wide contact access';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_correspondence;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'external collaborator received account-wide correspondence access';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_recording_songs;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'external collaborator received recording access';
  END IF;
  SELECT COUNT(*) INTO v_count FROM artist_documents;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'external collaborator received file access';
  END IF;

  UPDATE artist_projects
  SET status = 'completed'
  WHERE id = v_project_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'external collaborator modified the shared project';
  END IF;

  BEGIN
    INSERT INTO artist_tasks (
      account_id, project_id, title, created_by_user_id
    )
    VALUES (
      current_setting('ci.account_a')::uuid,
      v_project_id,
      'External collaborator task',
      'c0000000-0000-4000-8000-000000000003'
    );
    RAISE EXCEPTION 'external collaborator created a task';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL;
  END;
END;
$$;

RESET ROLE;
UPDATE artist_projects
SET archived_at = NOW()
WHERE id = 'a1000000-0000-4000-8000-000000000001';

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"c0000000-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
SET LOCAL ROLE authenticated;

DO $$
BEGIN
  BEGIN
    PERFORM public.accept_artist_project_share('ci-archived-project-share');
    RAISE EXCEPTION 'external collaborator accepted an archived project invitation';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END;
$$;

RESET ROLE;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM artist_project_shares
    WHERE token_hash = 'ci-archived-project-share'
      AND accepted_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'archived project invitation was marked as accepted';
  END IF;
END;
$$;

UPDATE profiles
SET account_id = current_setting('ci.account_b')::uuid
WHERE user_id = 'a0000000-0000-4000-8000-000000000001';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM artist_projects
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND (manager_user_id = 'a0000000-0000-4000-8000-000000000001'
        OR created_by_user_id = 'a0000000-0000-4000-8000-000000000001')
  ) OR EXISTS (
    SELECT 1 FROM artist_milestones
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND created_by_user_id = 'a0000000-0000-4000-8000-000000000001'
  ) OR EXISTS (
    SELECT 1 FROM artist_tasks
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND (assignee_user_id = 'a0000000-0000-4000-8000-000000000001'
        OR created_by_user_id = 'a0000000-0000-4000-8000-000000000001')
  ) OR EXISTS (
    SELECT 1 FROM artist_task_comments
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND author_user_id = 'a0000000-0000-4000-8000-000000000001'
  ) OR EXISTS (
    SELECT 1 FROM artist_recording_songs
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND created_by_user_id = 'a0000000-0000-4000-8000-000000000001'
  ) OR EXISTS (
    SELECT 1 FROM artist_recording_sessions
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND created_by_user_id = 'a0000000-0000-4000-8000-000000000001'
  ) OR EXISTS (
    SELECT 1 FROM artist_recording_versions
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND created_by_user_id = 'a0000000-0000-4000-8000-000000000001'
  ) OR EXISTS (
    SELECT 1 FROM artist_recording_reviews
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND reviewed_by_user_id = 'a0000000-0000-4000-8000-000000000001'
  ) OR EXISTS (
    SELECT 1 FROM artist_documents
    WHERE account_id = current_setting('ci.account_a')::uuid
      AND created_by_user_id = 'a0000000-0000-4000-8000-000000000001'
  ) THEN
    RAISE EXCEPTION 'leaving an account left an artist workspace user reference behind';
  END IF;
END;
$$;

DELETE FROM profiles
WHERE user_id = 'b0000000-0000-4000-8000-000000000002';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM artist_projects
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND (manager_user_id = 'b0000000-0000-4000-8000-000000000002'
        OR created_by_user_id = 'b0000000-0000-4000-8000-000000000002')
  ) OR EXISTS (
    SELECT 1 FROM artist_milestones
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND created_by_user_id = 'b0000000-0000-4000-8000-000000000002'
  ) OR EXISTS (
    SELECT 1 FROM artist_tasks
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND (assignee_user_id = 'b0000000-0000-4000-8000-000000000002'
        OR created_by_user_id = 'b0000000-0000-4000-8000-000000000002')
  ) OR EXISTS (
    SELECT 1 FROM artist_task_comments
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND author_user_id = 'b0000000-0000-4000-8000-000000000002'
  ) OR EXISTS (
    SELECT 1 FROM artist_recording_songs
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND created_by_user_id = 'b0000000-0000-4000-8000-000000000002'
  ) OR EXISTS (
    SELECT 1 FROM artist_recording_sessions
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND created_by_user_id = 'b0000000-0000-4000-8000-000000000002'
  ) OR EXISTS (
    SELECT 1 FROM artist_recording_versions
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND created_by_user_id = 'b0000000-0000-4000-8000-000000000002'
  ) OR EXISTS (
    SELECT 1 FROM artist_recording_reviews
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND reviewed_by_user_id = 'b0000000-0000-4000-8000-000000000002'
  ) OR EXISTS (
    SELECT 1 FROM artist_documents
    WHERE account_id = current_setting('ci.account_b')::uuid
      AND created_by_user_id = 'b0000000-0000-4000-8000-000000000002'
  ) THEN
    RAISE EXCEPTION 'deleting a profile left an artist workspace user reference behind';
  END IF;
END;
$$;

DO $$
BEGIN
  BEGIN
    DELETE FROM accounts
    WHERE id = current_setting('ci.account_a')::uuid;
    RAISE EXCEPTION 'an account with private artist documents was deleted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END;
$$;

-- Slack integration: server-only secrets, account isolation, and
-- least-privilege client grants.
UPDATE profiles SET account_role = 'admin'
WHERE user_id = 'd0000000-0000-4000-8000-000000000004';
INSERT INTO slack_connections (account_id, team_id, bot_token)
VALUES (current_setting('ci.account_a')::uuid, 'T_ACCOUNT_A', 'encrypted-a'),
       (current_setting('ci.account_b')::uuid, 'T_ACCOUNT_B', 'encrypted-b');
INSERT INTO slack_channel_mappings (account_id, channel_id, event_types)
VALUES (current_setting('ci.account_a')::uuid, 'C_ACCOUNT_A', ARRAY['task_created']),
       (current_setting('ci.account_b')::uuid, 'C_ACCOUNT_B', ARRAY['task_created']);
INSERT INTO slack_event_deliveries (account_id, event_key, event_type, status)
VALUES (current_setting('ci.account_a')::uuid, 'key-a', 'task_created', 'sent'),
       (current_setting('ci.account_b')::uuid, 'key-b', 'task_created', 'sent');
INSERT INTO slack_inbound_events (team_id, event_id, event_type, account_id)
VALUES ('T_ACCOUNT_A', 'EvA', 'app_mention', current_setting('ci.account_a')::uuid),
       ('T_ACCOUNT_B', 'EvB', 'app_mention', current_setting('ci.account_b')::uuid);
INSERT INTO slack_oauth_states (state, account_id, user_id, expires_at)
VALUES ('state-a', current_setting('ci.account_a')::uuid,
        'd0000000-0000-4000-8000-000000000004', NOW() + interval '10 minutes'),
       ('state-b', current_setting('ci.account_b')::uuid,
        'a0000000-0000-4000-8000-000000000001', NOW() + interval '10 minutes');

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"d0000000-0000-4000-8000-000000000004","role":"authenticated"}',
  true
);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_count INTEGER;
  v_token TEXT;
BEGIN
  SELECT COUNT(*) INTO v_count FROM slack_connections;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Slack connection RLS did not isolate account A';
  END IF;
  SELECT COUNT(*) INTO v_count FROM slack_channel_mappings;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Slack channel mapping RLS did not isolate account A';
  END IF;
  SELECT COUNT(*) INTO v_count FROM slack_event_deliveries;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Slack delivery RLS did not isolate account A';
  END IF;

  BEGIN
    SELECT bot_token INTO v_token FROM slack_connections;
    RAISE EXCEPTION 'a client could read the encrypted Slack bot token';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO slack_event_deliveries (account_id, event_key, event_type)
    VALUES (current_setting('ci.account_a')::uuid, 'client-forged', 'task_created');
    RAISE EXCEPTION 'a client forged a Slack delivery row';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    SELECT COUNT(*) INTO v_count FROM slack_inbound_events;
    RAISE EXCEPTION 'a client read the Slack inbound event log';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    SELECT COUNT(*) INTO v_count FROM slack_oauth_states;
    RAISE EXCEPTION 'a client read Slack OAuth states';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE slack_channel_mappings
  SET event_types = ARRAY['task_created', 'recording_submitted']
  WHERE channel_id = 'C_ACCOUNT_A';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'an admin could not update Slack channel mappings';
  END IF;
END;
$$;

RESET ROLE;

ROLLBACK;
