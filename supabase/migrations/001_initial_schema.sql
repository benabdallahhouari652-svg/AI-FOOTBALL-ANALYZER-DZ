-- =========================================================
-- AI FOOTBALL ANALYZER DZ - Initial Supabase / PostgreSQL Schema
-- =========================================================
-- Run this migration in Supabase SQL Editor or via Supabase CLI
-- when connecting the platform to a Supabase project.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Coach / Analyst Profiles (linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT 'Coach',
  club_name TEXT DEFAULT '',
  preferred_locale TEXT NOT NULL DEFAULT 'ar' CHECK (preferred_locale IN ('ar', 'fr', 'en')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Matches
CREATE TABLE IF NOT EXISTS public.matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  competition TEXT DEFAULT '',
  match_date DATE,
  notes TEXT DEFAULT '',
  team_one_name TEXT NOT NULL,
  team_one_color TEXT NOT NULL DEFAULT '#10b981',
  team_one_secondary_color TEXT DEFAULT '#ffffff',
  team_two_name TEXT NOT NULL,
  team_two_color TEXT NOT NULL DEFAULT '#ef4444',
  team_two_secondary_color TEXT DEFAULT '#111827',
  selected_team TEXT NOT NULL CHECK (selected_team IN ('team_one', 'team_two')),
  video_filename TEXT NOT NULL,
  video_mime_type TEXT NOT NULL,
  video_format TEXT NOT NULL CHECK (video_format IN ('MP4', 'MOV', 'AVI')),
  video_size_bytes BIGINT NOT NULL CHECK (video_size_bytes > 0),
  video_storage_path TEXT NOT NULL,
  video_duration_sec DOUBLE PRECISION NOT NULL CHECK (video_duration_sec >= 0),
  status TEXT NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploading', 'uploaded', 'queued', 'processing', 'completed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Players Roster (Coach-managed & AI-linked in Stages 2-3)
CREATE TABLE IF NOT EXISTS public.players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  team_side TEXT NOT NULL CHECK (team_side IN ('team_one', 'team_two')),
  player_name TEXT NOT NULL,
  jersey_number INTEGER CHECK (jersey_number IS NULL OR (jersey_number >= 0 AND jersey_number <= 99)),
  position TEXT NOT NULL DEFAULT 'غير محدد',
  tracker_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ocr_confidence DOUBLE PRECISION CHECK (ocr_confidence IS NULL OR (ocr_confidence >= 0 AND ocr_confidence <= 1)),
  verified_by_coach BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Time-windowed Analysis Jobs
CREATE TABLE IF NOT EXISTS public.analysis_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  selected_team TEXT NOT NULL CHECK (selected_team IN ('team_one', 'team_two')),
  start_time_sec DOUBLE PRECISION NOT NULL CHECK (start_time_sec >= 0),
  end_time_sec DOUBLE PRECISION NOT NULL CHECK (end_time_sec > start_time_sec),
  analysis_type TEXT NOT NULL CHECK (analysis_type IN ('comprehensive', 'defensive', 'offensive', 'tactical', 'goalkeeper', 'individual')),
  target_scope TEXT NOT NULL DEFAULT 'all_players' CHECK (target_scope IN ('all_players', 'single_player')),
  target_player_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  target_player_label TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued_stage1' CHECK (status IN ('queued_stage1', 'queued_worker', 'processing', 'completed', 'failed')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  stage_note TEXT NOT NULL DEFAULT 'جاهز في المرحلة الأولى - بانتظار محرك الرؤية الحاسوبية في المرحلة الثانية',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analysis_jobs ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Users manage own profile" ON public.profiles
  FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "Users manage own matches" ON public.matches
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "Users manage own players" ON public.players
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "Users manage own analysis jobs" ON public.analysis_jobs
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Private Storage Bucket recommendation (run via dashboard or CLI):
-- INSERT INTO storage.buckets (id, name, public) VALUES ('match-videos', 'match-videos', false) ON CONFLICT DO NOTHING;
