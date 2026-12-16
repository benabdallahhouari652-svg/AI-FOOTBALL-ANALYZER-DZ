-- =========================================================
-- AI FOOTBALL ANALYZER DZ - Stage 2 Tracking & Detection Schema
-- =========================================================

CREATE TABLE IF NOT EXISTS public.tracking_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.analysis_jobs(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tracker_engine TEXT NOT NULL DEFAULT 'bytetrack',
  model_name TEXT NOT NULL DEFAULT 'yolov8n',
  sample_fps DOUBLE PRECISION NOT NULL,
  frames_processed INTEGER NOT NULL DEFAULT 0,
  total_player_tracks INTEGER NOT NULL DEFAULT 0,
  team_one_tracks INTEGER NOT NULL DEFAULT 0,
  team_two_tracks INTEGER NOT NULL DEFAULT 0,
  uncertain_tracks INTEGER NOT NULL DEFAULT 0,
  ball_detections_count INTEGER NOT NULL DEFAULT 0,
  ball_detection_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  keyframes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  tracks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ball_points_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  calibration_note TEXT NOT NULL DEFAULT 'الإحداثيات معيارية [0-1]؛ لا يتم ادعاء مسافات أو سرعات حقيقية بدون معايرة الملعب.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.tracking_results ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own tracking results" ON public.tracking_results
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
