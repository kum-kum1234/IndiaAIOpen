import type { BallMessage } from "@krikbuzz/shared";

export interface CommentaryInput {
  matchId: string;
  seq: number;
  ball: BallMessage;
}

export interface MatchQuestionInput {
  matchId: string;
  question: string;
  /** Retrieved facts only — the model must not use outside knowledge. */
  evidence: Record<string, unknown>;
}

export interface ModerationInput {
  text: string;
}

export interface ModerationResult {
  approved: boolean;
  reason?: string;
}

export interface AiProvider {
  name: string;
  generateCommentary(input: CommentaryInput): Promise<string>;
  answerMatchQuestion(input: MatchQuestionInput): Promise<string>;
  moderateMessage(input: ModerationInput): Promise<ModerationResult>;
}
