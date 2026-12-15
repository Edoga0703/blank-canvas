-- Add draft_config support to agent_config for safe Draft -> Test -> Publish workflow
ALTER TABLE public.agent_config
  ADD COLUMN IF NOT EXISTS draft_config jsonb DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS draft_updated_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS draft_updated_by uuid DEFAULT NULL;

NOTIFY pgrst, 'reload schema';
