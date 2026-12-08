-- Supabase Realtime can apply the existing user_id filter to DELETE events only
-- when replica identity is FULL.
-- Keep the table's RLS policies unchanged; with RLS enabled, clients receive
-- only the primary key in DELETE payload.old.
ALTER TABLE public.entries REPLICA IDENTITY FULL;
