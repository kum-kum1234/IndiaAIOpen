import type {
  AiProvider,
  CommentaryInput,
  MatchQuestionInput,
  ModerationInput,
  ModerationResult,
} from "./provider.js";

const BLOCKED =
  /\b(kill yourself|kys|go die|stab you|rape|nazi|hitler|terrorist attack|i will hurt|i'll hurt|bomb threat)\b/i;

/**
 * Deterministic mock provider used for local development and tests.
 * Produces factual commentary strictly from the supplied ball event.
 */
export class MockAiProvider implements AiProvider {
  name = "mock";

  async generateCommentary(input: CommentaryInput): Promise<string> {
    const b = input.ball;
    const label = `${b.over}.${b.ball}`;
    if (b.wicket) {
      return `${label}: WICKET! ${b.wicketType ?? "dismissal"} — the bowlers strike back.`;
    }
    if (b.extraType === "wide") return `${label}: Wide called — extra run to the batting side.`;
    if (b.extraType === "no_ball") return `${label}: No-ball! ${b.runsOffBat} off the bat plus the extra.`;
    if (b.extraType === "bye" || b.extraType === "leg_bye")
      return `${label}: ${b.extras} ${b.extraType === "bye" ? "bye" : "leg-bye"} — batters cross.`;
    if (b.runsOffBat === 4) return `${label}: FOUR! Crunched through the line.`;
    if (b.runsOffBat === 6) return `${label}: SIX! Maximum!`;
    if (b.runsOffBat === 0) return `${label}: Dot ball — tight bowling.`;
    return `${label}: ${b.runsOffBat} run${b.runsOffBat === 1 ? "" : "s"}.`;
  }

  async answerMatchQuestion(input: MatchQuestionInput): Promise<string> {
    const facts = input.evidence as { answerable?: boolean };
    if (facts.answerable === false) {
      return "I don't have enough match data to answer that.";
    }
    return "I don't have enough match data to answer that.";
  }

  async moderateMessage(input: ModerationInput): Promise<ModerationResult> {
    if (BLOCKED.test(input.text)) {
      return { approved: false, reason: "Content violates community guidelines" };
    }
    return { approved: true };
  }
}
