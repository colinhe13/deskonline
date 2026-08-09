import { config } from "../config.js";

export interface LlmDecision {
  action: string;
  amount?: number;
}

// Strips optional markdown code fences some models add despite instructions.
function stripFences(text: string): string {
  const trimmed = text.trim();
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return fence ? fence[1].trim() : trimmed;
}

// The model occasionally emits unescaped quotes inside string values. On a parse
// error, escape the quote just before the reported position and retry.
export function parseJsonLoose(text: string): Record<string, unknown> | null {
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch (err) {
      const match = /position (\d+)/.exec((err as Error).message);
      if (!match) return null;
      const pos = parseInt(match[1], 10);
      const quote = text.lastIndexOf('"', pos - 1);
      if (quote < 0) return null;
      text = text.slice(0, quote) + '\\"' + text.slice(quote + 1);
    }
  }
  return null;
}

// Calls an OpenAI-compatible chat/completions endpoint. Returns the parsed
// decision object, or null on any failure (network, timeout, bad output);
// callers must fall back to a rule-based action.
export async function callLlm(
  systemPrompt: string,
  userContent: string,
  opts?: { maxTokens?: number; timeoutMs?: number; temperature?: number },
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timeoutMs = opts?.timeoutMs ?? config.aiTimeoutMs;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const response = await fetch(`${config.aiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.aiApiKey}`,
      },
      body: JSON.stringify({
        model: config.aiModel,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
        temperature: opts?.temperature ?? 0.3,
        max_tokens: opts?.maxTokens ?? 200,
        // deepseek-v4-flash is a reasoning model: its thinking tokens would
        // consume the whole max_tokens budget and leave content empty.
        thinking: { type: "disabled" },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.error(`[ai] LLM request failed: HTTP ${response.status}`);
      return null;
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;

    const stripped = stripFences(content);
    const parsed = parseJsonLoose(stripped);
    if (parsed) {
      console.info(`[ai] LLM decision in ${Date.now() - startedAt}ms`);
      return parsed;
    }
    console.error(
      `[ai] LLM output was not valid JSON after ${Date.now() - startedAt}ms: ${stripped.slice(0, 200).replace(/\s+/g, " ")}`,
    );
    return null;
  } catch (err) {
    const reason =
      err instanceof Error && err.name === "AbortError" ? "timeout" : "error";
    console.error(`[ai] LLM call ${reason} after ${Date.now() - startedAt}ms`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
