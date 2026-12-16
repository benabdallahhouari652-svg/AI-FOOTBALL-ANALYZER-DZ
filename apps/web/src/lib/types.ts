export type Locale = "ar" | "fr" | "en";

export type VideoFormat = "MP4" | "MOV" | "AVI";

export type TeamSide = "team_one" | "team_two";

export type AnalysisType =
  | "comprehensive"
  | "defensive"
  | "offensive"
  | "tactical"
  | "goalkeeper"
  | "individual";

export type TargetScope = "all_players" | "single_player";

export type MatchStatus =
  | "uploading"
  | "uploaded"
  | "queued"
  | "processing"
  | "completed"
  | "failed";

export type JobStatus =
  | "queued_stage1"
  | "queued_worker"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export type TrackerEngine = "bytetrack" | "botsort";

export type TrackTeamSide = "team_one" | "team_two" | "uncertain";

export interface TrackingPoint {
  t: number;
  x: number;
  y: number;
}

export interface BallPoint {
  t: number;
  x: number;
  y: number;
  confidence: number;
}

export interface TrackingTrackRecord {
  trackId: number;
  teamSide: TrackTeamSide;
  teamConfidence: number;
  avgJerseyHex: string;
  framesSeen: number;
  firstSeenSec: number;
  lastSeenSec: number;
  samplePoints: TrackingPoint[];
  bestFrameFilename: string | null;
}

export interface TrackingKeyframe {
  filename: string;
  timestampSec: number;
  timestampLabel: string;
  playersCount: number;
  ballDetected: boolean;
}

export interface TrackingResultRecord {
  jobId: string;
  trackerEngine: TrackerEngine;
  modelName: string;
  sampleFps: number;
  videoResolution: {
    width: number;
    height: number;
    nativeFps: number;
  };
  framesProcessed: number;
  totalPlayerTracks: number;
  teamOneTracks: number;
  teamTwoTracks: number;
  uncertainTracks: number;
  ballDetectionsCount: number;
  ballDetectionRate: number;
  keyframes: TrackingKeyframe[];
  tracks: TrackingTrackRecord[];
  ballPoints: BallPoint[];
  calibrationNote: string;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  clubName: string;
  preferredLocale: Locale;
  authMode: "local" | "supabase";
  createdAt: string;
}

export interface MatchRecord {
  id: string;
  ownerId: string;
  title: string;
  competition: string;
  matchDate: string | null;
  notes: string;
  teamOneName: string;
  teamOneColor: string;
  teamOneSecondaryColor: string;
  teamTwoName: string;
  teamTwoColor: string;
  teamTwoSecondaryColor: string;
  selectedTeam: TeamSide;
  videoFilename: string;
  videoMimeType: string;
  videoFormat: VideoFormat;
  videoSizeBytes: number;
  videoStoragePath: string;
  videoDurationSec: number;
  status: MatchStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AnalysisJobRecord {
  id: string;
  matchId: string;
  ownerId: string;
  selectedTeam: TeamSide;
  startTimeSec: number;
  endTimeSec: number;
  analysisType: AnalysisType;
  targetScope: TargetScope;
  targetPlayerId: string | null;
  targetPlayerLabel: string;
  status: JobStatus;
  progress: number;
  stageNote: string;
  externalJobId: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerRecord {
  id: string;
  matchId: string;
  ownerId: string;
  teamSide: TeamSide;
  playerName: string;
  jerseyNumber: number | null;
  position: string;
  trackerIds: number[];
  ocrConfidence: number | null;
  verifiedByCoach: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UploadSessionRecord {
  id: string;
  ownerId: string;
  filename: string;
  mimeType: string;
  videoFormat: VideoFormat;
  totalSizeBytes: number;
  chunkSizeBytes: number;
  totalChunks: number;
  receivedChunks: number[];
  status: "active" | "completed" | "failed";
  finalPath: string | null;
  createdAt: string;
}

export interface MatchWithJobs extends MatchRecord {
  jobs: AnalysisJobRecord[];
  playersCount: number;
}

export interface DashboardMetrics {
  totalMatches: number;
  totalVideosBytes: number;
  totalAnalyzedWindowSec: number;
  totalJobs: number;
  queuedJobs: number;
  completedJobs: number;
  registeredPlayers: number;
}

export interface SystemHealth {
  storageMode: "local" | "supabase";
  authMode: "local" | "supabase";
  supabaseConfigured: boolean;
  videoServiceUrl: string;
  videoServiceOnline: boolean;
  videoServiceCapabilities: {
    stage: string;
    ffmpegAvailable: boolean;
    opencvAvailable: boolean;
    yoloAvailable: boolean;
    easyocrAvailable: boolean;
  } | null;
}
