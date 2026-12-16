-- =========================================================
-- AI FOOTBALL ANALYZER DZ - Stage 3 (OCR) & Stage 4/5 (Reports) Schema
-- =========================================================

-- Stage 3: OCR engine provenance + uncertain cases on tracking results
ALTER TABLE public.tracking_results
  ADD COLUMN IF NOT EXISTS ocr_engine TEXT,
  ADD COLUMN IF NOT EXISTS uncertain_cases_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Stage 4/5: persisted analysis reports (team / tactical / individual / goalkeeper).
-- The web layer upserts one row per (match, job, report_type, target_player).
CREATE TABLE IF NOT EXISTS public.analysis_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES public.analysis_jobs(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  report_type TEXT NOT NULL CHECK (report_type IN ('team', 'tactical', 'individual', 'goalkeeper')),
  target_player_id UUID NULL REFERENCES public.players(id) ON DELETE SET NULL,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analysis_reports_match_job
  ON public.analysis_reports (match_id, job_id, report_type);

ALTER TABLE public.analysis_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own analysis reports" ON public.analysis_reports
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
