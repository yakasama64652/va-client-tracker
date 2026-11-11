-- VA Dashboard post comments. Run once in Supabase's SQL editor.
-- Until this runs, api/va-session.js reports commentsEnabled:false and
-- VADashboard.html simply hides the comment button.

CREATE TABLE IF NOT EXISTS va_post_comments (
  id           text PRIMARY KEY,
  post_id      text NOT NULL,
  author_email text NOT NULL,
  author_name  text,
  author_photo text,
  body         text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS va_post_comments_post_idx ON va_post_comments (post_id, created_at);

-- Service role only (api/va-session.js), same posture as the other va_* tables:
-- RLS on with no policies means the public anon key can't read or write it.
ALTER TABLE va_post_comments ENABLE ROW LEVEL SECURITY;

-- New 'comment' notification type. Only needed if va_notifications.type has a
-- CHECK constraint limiting it to 'reaction'/'follow'; harmless otherwise.
ALTER TABLE va_notifications DROP CONSTRAINT IF EXISTS va_notifications_type_check;
