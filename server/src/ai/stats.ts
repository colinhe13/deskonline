import { PlayerActionType } from "../poker/types.js";

// no_response covers timeout, network, HTTP errors and unparseable output —
// the adjacent "[ai] LLM call ..." log lines carry the specific reason.
export type AiFailReason = "no_response" | "schema" | "illegal" | "error";

// Keep free text and private observations out of storage. All options here
// have passed schema validation and sizing tokens are allow-listed.
type Option = {
  action: PlayerActionType;
  weight: number;
  size?: string;
  amount?: number;
};
export type AiDecisionTrace = {
  version: "p2";
  source: "llm" | "fallback";
  failReason?: AiFailReason;
  personaSlug?: string;
  outputFormat?: "policy" | "single";
  inputOptions?: Option[];
  policy?: Option[];
  selected: PlayerActionType;
  amount?: number;
  equityPct?: number;
  basis?: string;
  callCost: number;
  effectivePot: number;
  netEV?: number;
  bluffBias: boolean;
  bluffIntent: boolean;
  bluffRoll: "new" | "reused" | "none";
  bluffRate?: number;
  opponentFactor: number;
  foldable: number;
  planReview?: string[];
};

export interface AiDecisionRecord {
  username: string;
  phase: string;
  handNo: number;
  toCall: number;
  source: "llm" | "fallback" | "watchdog";
  failReason?: AiFailReason;
  inputOptions?: Option[];
  bluffRoll?: AiDecisionTrace["bluffRoll"];
  finalAction: PlayerActionType;
  personaSlug?: string;
  bluffBias?: boolean;
  // Effective bluff-hint probability actually rolled against, with the three
  // modulation factors, so dynamic tuning is observable in the logs.
  bluffRate?: number;
  phaseFactor?: number;
  imageFactor?: number;
  opponentFactor?: number;
  // Mixed-policy output: which format the LLM answered in, the normalized
  // option weights (percent, 1 decimal) and the equity anchor fed to it.
  outputFormat?: "policy" | "single";
  policy?: { action: string; weight: number; size?: string }[];
  equityPct?: number;
  // Pot at decision time and the sampled amount (raise/allin) so sizing can
  // be audited as a fraction of the pot; sizeToken is the fixed-ladder token
  // the amount was resolved from.
  pot?: number;
  finalAmount?: number;
  sizeToken?: string;
}

export interface AiStats {
  decisions: number;
  bySource: Record<"llm" | "fallback" | "watchdog", number>;
  byFailReason: Record<AiFailReason, number>;
  finalActions: Partial<Record<PlayerActionType, number>>;
  llmFinalActions: Partial<Record<PlayerActionType, number>>;
  facingBet: number;
  facingBetFolded: number;
  facingBetFoldedByLlm: number;
  facingBetFoldedByFallback: number;
}

const stats: AiStats = {
  decisions: 0,
  bySource: { llm: 0, fallback: 0, watchdog: 0 },
  byFailReason: { no_response: 0, schema: 0, illegal: 0, error: 0 },
  finalActions: {},
  llmFinalActions: {},
  facingBet: 0,
  facingBetFolded: 0,
  facingBetFoldedByLlm: 0,
  facingBetFoldedByFallback: 0,
};

function bump(
  map: Partial<Record<PlayerActionType, number>>,
  key: PlayerActionType,
) {
  map[key] = (map[key] ?? 0) + 1;
}

function fmtActions(map: Partial<Record<PlayerActionType, number>>): string {
  const order: PlayerActionType[] = ["fold", "check", "call", "raise", "allin"];
  return order
    .filter((a) => map[a])
    .map((a) => `${a}=${map[a]}`)
    .join(" ");
}

export function recordAiDecision(rec: AiDecisionRecord): void {
  stats.decisions += 1;
  stats.bySource[rec.source] += 1;
  if (rec.failReason) stats.byFailReason[rec.failReason] += 1;
  bump(stats.finalActions, rec.finalAction);
  if (rec.source === "llm") bump(stats.llmFinalActions, rec.finalAction);

  const facingBet = rec.toCall > 0;
  if (facingBet) {
    stats.facingBet += 1;
    if (rec.finalAction === "fold") {
      stats.facingBetFolded += 1;
      if (rec.source === "llm") stats.facingBetFoldedByLlm += 1;
      else stats.facingBetFoldedByFallback += 1;
    }
  }

  const raw = rec.inputOptions
    ? ` raw=${JSON.stringify({ options: rec.inputOptions })}`
    : "";
  const reason = rec.failReason ? ` reason=${rec.failReason}` : "";
  const persona = rec.personaSlug ? ` persona=${rec.personaSlug}` : "";
  const hint =
    (rec.bluffBias ? " bluffBias" : "") +
    (rec.bluffRoll ? ` roll=${rec.bluffRoll}` : "");
  const bluff =
    rec.bluffRate !== undefined
      ? ` bluffRate=${rec.bluffRate}(pf=${rec.phaseFactor},if=${rec.imageFactor},of=${rec.opponentFactor})`
      : "";
  const fmt = rec.outputFormat ? ` fmt=${rec.outputFormat}` : "";
  const policy = rec.policy?.length
    ? ` policy[${rec.policy
        .map((p) => `${p.action}${p.size ? `:${p.size}` : ""}=${p.weight}`)
        .join(" ")}]`
    : "";
  const eq = rec.equityPct !== undefined ? ` eq=${rec.equityPct}%` : "";
  const pot = rec.pot !== undefined ? ` pot=${rec.pot}` : "";
  const amt = rec.finalAmount !== undefined ? ` amt=${rec.finalAmount}` : "";
  const size = rec.sizeToken ? ` size=${rec.sizeToken}` : "";
  console.info(
    `[ai][decision] ${rec.username} hand=${rec.handNo} phase=${rec.phase} toCall=${rec.toCall}${pot}${persona}${hint}${bluff}${fmt}${policy}${eq} src=${rec.source}${reason}${raw} -> ${rec.finalAction}${amt}${size}`,
  );

  const s = stats;
  const fail = Object.entries(s.byFailReason)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ");
  console.info(
    `[ai][stats] decisions=${s.decisions} src(llm=${s.bySource.llm} fallback=${s.bySource.fallback} watchdog=${s.bySource.watchdog})` +
      (fail ? ` fails(${fail})` : "") +
      ` final[${fmtActions(s.finalActions) || "none"}] llmOnly[${fmtActions(s.llmFinalActions) || "none"}]` +
      ` facingBet=${s.facingBet} folded=${s.facingBetFolded}(llm=${s.facingBetFoldedByLlm} fb/wd=${s.facingBetFoldedByFallback})`,
  );
}

export function getAiStats(): AiStats {
  return stats;
}

export function resetAiStats(): void {
  stats.decisions = 0;
  stats.bySource = { llm: 0, fallback: 0, watchdog: 0 };
  stats.byFailReason = { no_response: 0, schema: 0, illegal: 0, error: 0 };
  stats.finalActions = {};
  stats.llmFinalActions = {};
  stats.facingBet = 0;
  stats.facingBetFolded = 0;
  stats.facingBetFoldedByLlm = 0;
  stats.facingBetFoldedByFallback = 0;
}
