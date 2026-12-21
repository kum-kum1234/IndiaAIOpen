import { env } from "../config/env.js";
import { MockAiProvider } from "./mock.js";
import { GeminiAiProvider } from "./gemini.js";
import type { AiProvider } from "./provider.js";

let provider: AiProvider | null = null;

export function getAiProvider(): AiProvider {
  if (!provider) {
    provider =
      env.aiProvider === "gemini" && env.geminiApiKey
        ? new GeminiAiProvider(env.geminiApiKey)
        : new MockAiProvider();
  }
  return provider;
}

/** Test hook. */
export function setAiProvider(p: AiProvider | null) {
  provider = p;
}
