-- Scheduled Terminated/Resigned dates for VAs. Run once in Supabase's SQL editor.
--
-- When a VA is set to Terminated or Resigned with a date in the future, the
-- dashboard keeps their Retention as it is (usually Active) and saves the
-- change here instead. On that date it is made automatically (api/_retention.js:
-- the daily 6:00 AM Philippine-time cron, or whenever someone opens the
-- dashboard). Until this column exists, choosing a future date shows a message
-- asking for this setup, and today's or past dates still work as before.

ALTER TABLE agency_vas ADD COLUMN IF NOT EXISTS "pendingRetention" text;
