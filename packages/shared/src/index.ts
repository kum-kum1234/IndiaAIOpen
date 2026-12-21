export type UserRole = "fan" | "admin";

export type MatchStatus = "upcoming" | "live" | "completed";

export type ExtraType =
  | "none"
  | "wide"
  | "no_ball"
  | "bye"
  | "leg_bye"
  | "penalty";

export type PredictionBucket = "0-5" | "6-10" | "11+";

export const PREDICTION_BUCKETS: PredictionBucket[] = ["0-5", "6-10", "11+"];

export const BUCKET_ORDER: PredictionBucket[] = ["0-5", "6-10", "11+"];

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export function bucketIndex(bucket: PredictionBucket): number {
  return BUCKET_ORDER.indexOf(bucket);
}

export function pointsForPrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket
): number {
  const d = Math.abs(bucketIndex(predicted) - bucketIndex(actual));
  if (d === 0) return 10;
  if (d === 1) return 3;
  return 0;
}

export interface BallMessage {
  type: "ball";
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  ball: number;
  runsOffBat: number;
  extras: number;
  totalRuns: number;
  wicket: boolean;
  legal: boolean;
  score: number;
  wickets: number;
  legalBalls: number;
  runRate: number | null;
  extraType?: ExtraType;
  wicketType?: string | null;
  strikerId?: string | null;
  nonStrikerId?: string | null;
  bowlerId?: string | null;
  createdAt: string;
}

export interface CommentaryMessage {
  type: "commentary";
  seq: number;
  matchId: string;
  text: string;
}

export interface ChatMessageEvent {
  type: "chat";
  message: {
    id: string;
    matchId: string;
    userId: string;
    name: string;
    text: string;
    createdAt: string;
  };
}

export interface MatchStatusMessage {
  type: "match_status";
  matchId: string;
  status: MatchStatus;
}

export interface HeartbeatMessage {
  type: "heartbeat";
  ts: number;
}

export interface WsErrorMessage {
  type: "error";
  code: string;
  message: string;
}

export type WsServerMessage =
  | BallMessage
  | CommentaryMessage
  | ChatMessageEvent
  | MatchStatusMessage
  | HeartbeatMessage
  | WsErrorMessage;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface MatchSummary {
  id: string;
  title: string;
  status: MatchStatus;
  teamA: string;
  teamB: string;
  currentInnings: number;
  score: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number | null;
}

export interface BallHistoryItem {
  type: "ball";
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  ball: number;
  runsOffBat: number;
  extras: number;
  totalRuns: number;
  wicket: boolean;
  legal: boolean;
  score: number;
  wickets: number;
  legalBalls: number;
  runRate: number | null;
  extraType?: ExtraType;
  wicketType?: string | null;
  createdAt?: string;
}

export interface BallHistoryResponse {
  balls: BallHistoryItem[];
  nextSince?: number;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictionsCount: number;
  exactMatches: number;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}

export const MATCH_DEMO_ID = "demo";
export const MAX_CHAT_LENGTH = 500;
export const CHAT_RATE_LIMIT_COUNT = 5;
export const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;
export const MAX_QUESTION_LENGTH = 500;
export const MIN_PASSWORD_LENGTH = 8;
