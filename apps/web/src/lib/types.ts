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

export type JerseyOcrState = "read" | "uncertain" | "failed" | "unavailable";

export interface JerseyOcrRecord {
  state: JerseyOcrState;
  number: number | null;
  confidence: number;
  samples: number;
  readSamples: number;
  engine: string;
  cropFilename?: string | null;
}

export interface UncertainCaseRecord {
  trackId: number;
  reasons: string[];
  teamSide: TrackTeamSide;
  jerseyOcrState: JerseyOcrState;
}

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
  jerseyOcr?: JerseyOcrRecord | null;
}

export interface TrackingKeyframe {
  filename: string;
  timestampSec: number;
  timestampLabel: string;
  playersCount: number;
  ballDetected: boolean;
}

// ---------- Stage 6: Visual annotation snapshots (per sampled frame) ----------
// p rows: [trackId, x1, y1, x2, y2, kitConfidence] — normalized [0-1] camera frame.
// b: [x1, y1, x2, y2, ballConfidence] | null.
export type FrameSnapshotPlayerRow = [number, number, number, number, number, number];
export type FrameSnapshotBallRow = [number, number, number, number, number];

export interface FrameSnapshot {
  t: number;
  p: FrameSnapshotPlayerRow[];
  b: FrameSnapshotBallRow | null;
}

/** One visual evidence still attached to a Stage-4/5 report. */
export interface ReportVisualEvidence {
  t: number;
  label: string;
  imageDataUrl: string;
}

export interface TrackingResultRecord {
  jobId: string;
  trackerEngine: TrackerEngine;
  modelName: string;
  ocrEngine?: string;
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
  uncertainCases?: UncertainCaseRecord[];
  ballPoints: BallPoint[];
  frameSnapshots?: FrameSnapshot[];
  calibrationNote: string;
  createdAt: string;
}

// ---------- Stage 4: Analysis engine reports ----------

export type ReportType = "team" | "tactical" | "individual" | "goalkeeper";

export interface AnalysisFinding {
  id: string;
  severity: "info" | "positive" | "attention";
  title: string;
  detail: string;
  metricLabel: string;
  metricValue: string;
  evidence: Array<{ t: number; label: string }>;
}

export interface ZoneOccupancy {
  zone: string;
  teamOnePct: number;
  teamTwoPct: number;
}

export interface BallInvolvementRow {
  trackId: number;
  teamSide: TrackTeamSide;
  jerseyNumber: number | null;
  playerName: string | null;
  proximityEvents: number;
  sharePct: number;
  evidenceTimes: number[];
}

export interface AnalysisReportRecord {
  id: string;
  matchId: string;
  jobId: string;
  ownerId: string;
  reportType: ReportType;
  targetPlayerId: string | null;
  payload: AnalysisReportPayload;
  createdAt: string;
  updatedAt: string;
}

export interface AnalysisReportPayload {
  engineVersion: string;
  windowStartSec: number;
  windowEndSec: number;
  selectedTeam: TeamSide;
  analysisType: AnalysisType;
  summary: string;
  metrics: Array<{ label: string; value: string; hint?: string }>;
  findings: AnalysisFinding[];
  involvement: BallInvolvementRow[];
  zones: ZoneOccupancy[];
  caveats: string[];
  generatedFrom: {
    framesProcessed: number;
    totalTracks: number;
    trackerEngine: string;
    ocrEngine?: string;
    keyframeCount: number;
  };
  /** Stage 6: annotated stills captured from the visual engine (optional). */
  visualEvidence?: ReportVisualEvidence[];
}

// ---------- Stage 5: Assistant & reports ----------

export interface AssistantCitation {
  t?: number;
  label: string;
}

export interface AssistantResponse {
  answer: string;
  citations: AssistantCitation[];
  source: "local" | "llm";
  insufficientData?: boolean;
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
