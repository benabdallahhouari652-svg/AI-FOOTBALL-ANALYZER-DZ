-- =========================================================
-- AI FOOTBALL ANALYZER DZ - Stage 6 (Visual Analysis) Schema
-- =========================================================

-- Per-frame normalized snapshots (player bboxes + ball) that feed the
-- annotation engine: overlay boxes, trails, arrows, pressure maps.
ALTER TABLE public.tracking_results
  ADD COLUMN IF NOT EXISTS frame_snapshots_json JSONB NOT NULL DEFAULT '[]'::jsonb;
