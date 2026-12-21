import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import type {
  AiProvider,
  CommentaryInput,
  MatchQuestionInput,
  ModerationInput,
  ModerationResult,
} from "./provider.js";

const TIMEOUT_MS = 8000;

/**
 * Gemini provider. Uses the REST generateContent endpoint.
 * All calls are bounded by a timeout; callers must handle failures.
 */
export class GeminiAiProvider implements AiProvider {
  name = "gemini";
  private model: string;

  constructor(
    private apiKey: string,
    model = "gemini-2.0-flash"
  ) {
    this.model = model;
  }

  private async generate(prompt: string, system?: string): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 256 },
      }),
    });
    if (!res.ok) {
      throw new Error(`Gemini HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text) throw new Error("Gemini returned empty response");
    return text.trim();
  }

  async generateCommentary(input: CommentaryInput): Promise<string> {
    const b = input.ball;
    return this.generate(
      `Ball facts (JSON): ${JSON.stringify(b)}. Write ONE concise cricket commentary line describing only this delivery. Do not invent shots, field placements, speed, or emotions. Do not change the score.`,
      "You are a cricket commentator. Use only the supplied facts. One short line."
    );
  }

  async answerMatchQuestion(input: MatchQuestionInput): Promise<string> {
    const evidence = input.evidence as { answerable?: boolean };
    if (evidence.answerable === false) {
      return "I don't have enough match data to answer that.";
    }
    return this.generate(
      `Question: ${input.question}\nEvidence (JSON, the ONLY facts you may use): ${JSON.stringify(input.evidence)}\nAnswer using only the evidence. If the evidence cannot answer it, say so.`,
      "You answer questions about a cricket match using ONLY the provided evidence JSON. Never use outside knowledge or invent statistics."
    );
  }

  async moderateMessage(input: ModerationInput): Promise<ModerationResult> {
    try {
      const text = await this.generate(
        `Moderate this chat message. Reply with exactly APPROVED or REJECTED followed by a short reason.\nMessage: ${JSON.stringify(input.text)}`,
        "You are a content moderator for a cricket fan chat. Block abuse, threats, harassment, hate speech and illegal content. Allow harmless cricket banter."
      );
      const approved = /^APPROVED/i.test(text.trim());
      return { approved, reason: text.trim().slice(0, 200) };
    } catch (e) {
      logger.warn("gemini_moderation_failed", { error: String(e) });
      throw e;
    }
  }
}

export { MockAiProvider } from "./mock.js";
