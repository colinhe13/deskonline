// One-shot diagnosis: reproduce the "[advice] LLM call error" failure by
// calling the production advice prompt and reporting raw output length,
// finish_reason, and JSON/schema parse results.
//
// Usage: cd server && npx tsx scripts/advice-diagnosis.ts
import { config } from "../src/config.js";
import { ADVICE_SYSTEM_PROMPT } from "../src/ai/advice/prompt.js";
import { adviceLlmSchema } from "../src/ai/advice/types.js";

const USER = JSON.stringify({
  phase: "flop",
  handNumber: 3,
  blinds: { sb: 1, bb: 2 },
  hero: {
    username: "colin",
    position: "BTN",
    holeCards: ["Ah", "Kd"],
    chips: 140,
    betThisRound: 4,
    totalInvested: 4,
    folded: false,
  },
  toCall: 4,
  pot: 13,
  currentBet: 8,
  communityCards: ["Qs", "7d", "2c"],
  opponents: [
    {
      userId: "u2",
      username: "human2",
      seatIndex: 0,
      position: "SB",
      chips: 120,
      betThisRound: 8,
      totalInvested: 9,
      status: "active",
    },
    {
      userId: "u3",
      username: "human3",
      seatIndex: 1,
      position: "BB",
      chips: 130,
      betThisRound: 0,
      totalInvested: 2,
      status: "folded",
    },
  ],
  history: ["SB posts 1", "BB posts 2", "colin raises to 4", "SB calls", "BB folds", "--- flop ---", "SB bets 8"],
  opponentProfiles: [],
  recentShowdowns: [],
});

function stripFences(text: string): string {
  const trimmed = text.trim();
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return fence ? fence[1].trim() : trimmed;
}

async function one(maxTokens: number) {
  const startedAt = Date.now();
  const response = await fetch(`${config.aiBaseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.aiApiKey}`,
    },
    body: JSON.stringify({
      model: config.aiModel,
      messages: [
        { role: "system", content: ADVICE_SYSTEM_PROMPT },
        { role: "user", content: USER },
      ],
      temperature: 0.3,
      max_tokens: maxTokens,
      thinking: { type: "disabled" },
    }),
  });
  const data = (await response.json()) as {
    choices?: { message?: { content?: string }; finish_reason?: string }[];
  };
  const content = data.choices?.[0]?.message?.content ?? "";
  const finish = data.choices?.[0]?.finish_reason;
  const ms = Date.now() - startedAt;
  let parse: string;
  try {
    const obj = JSON.parse(stripFences(content));
    const schema = adviceLlmSchema.safeParse(obj);
    parse = schema.success
      ? "schema-ok"
      : `schema-fail(${schema.error.issues[0]?.path.join(".")}: ${schema.error.issues[0]?.message})`;
  } catch (err) {
    parse = `json-parse-fail(${err instanceof Error ? err.message.slice(0, 60) : "?"})`;
  }
  console.info(
    `maxTokens=${maxTokens} finish=${finish} chars=${content.length} ms=${ms} -> ${parse}`,
  );
  if (parse !== "schema-ok") {
    console.info(`  tail: ...${content.slice(-120).replace(/\n/g, " ")}`);
  }
}

async function main() {
  console.info(`model=${config.aiModel} current advice maxTokens=${config.aiAdviceMaxTokens}`);
  for (const mt of [config.aiAdviceMaxTokens, 1200]) {
    for (let rep = 0; rep < 3; rep++) await one(mt);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
