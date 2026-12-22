-- Migration: 004_chats
-- Description: Notebooks of signed-in users. The browser reads and writes this table directly, so the policies are what
-- keep one user's notebooks from another.

CREATE TABLE IF NOT EXISTS public.chats (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chats_user_updated ON public.chats (user_id, updated_at DESC);

ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage their own notebooks" ON public.chats;
CREATE POLICY "Users manage their own notebooks" ON public.chats
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
