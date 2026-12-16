export type TelemetryEventType =
  | "game_answer"
  | "vast_request"
  | "vast_impression"
  | "vast_start"
  | "vast_quartile_25"
  | "vast_quartile_50"
  | "vast_quartile_75"
  | "vast_complete"
  | "vast_skip"
  | "vast_viewable"
  | "vast_click"
  | "vast_error"
  | "vast_watch_summary"
  | "popunder_armed"
  | "popunder_click_detected"
  | "social_bar_loaded"
  | "banner_loaded"
  | "adblock_detected";

export interface TelemetryEventPayload {
  type: TelemetryEventType;
  sessionId: string;
  isDemo?: boolean;
  watchTimeMs?: number;
  adDurationMs?: number;
  visibleRatio?: number;
  tabVisible?: boolean;
  isCorrect?: boolean;
  pointsEarned?: number;
  bonusPointsEarned?: number;
  responseTimeMs?: number;
  errorMessage?: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface StoredTelemetryEvent extends TelemetryEventPayload {
  id: string;
  timestamp: string;
}

export interface TelemetryKPIs {
  totalCalculations: number;
  correctCalculations: number;
  accuracyPercent: number;
  avgSolveTimeMs: number;
  totalPointsAwarded: number;
  totalBonusPointsAwarded: number;
  vastRequests: number;
  vastImpressions: number;
  vastStarts: number;
  vastQuartile25: number;
  vastQuartile50: number;
  vastQuartile75: number;
  vastCompletes: number;
  vastSkips: number;
  vastClicks: number;
  vastErrors: number;
  vastViewableImpressions: number;
  completionRatePercent: number;
  viewabilityRatePercent: number;
  avgActiveWatchTimeSec: number;
  popundersArmed: number;
  popunderClickSignals: number;
  socialBarsLoaded: number;
  adBlockDetections: number;
  recentEvents: StoredTelemetryEvent[];
}
