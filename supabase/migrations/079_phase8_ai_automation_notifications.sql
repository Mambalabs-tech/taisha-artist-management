-- ============================================================
-- 079 — Phase 8 AI & automation: new notification types
--
-- Additive. Extends the notifications type check so Phase 8 can
-- persist task-due reminders, recording-review reminders, and
-- daily briefings alongside the existing conversation_assigned and
-- artist_calendar_reminder types.
--
-- Depends on migration 071 (notifications table, type check).
-- ============================================================

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'conversation_assigned',
    'artist_calendar_reminder',
    'task_due_reminder',
    'recording_review_reminder',
    'artist_daily_briefing'
  ));

CREATE INDEX IF NOT EXISTS notifications_type_created_idx
  ON public.notifications(type, created_at DESC);
