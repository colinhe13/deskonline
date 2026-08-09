import { z } from "zod";
import type { HoldingPattern } from "./range.js";

export type AdviceRejectReason =
  "not-seated" | "no-hand" | "not-your-turn" | "in-flight";

// Snapshot of the decision point the advice was generated for. The client
// compares it against live state to mark stale advice.
export interface AdviceDecisionPoint {
  phase: string;
  handNumber: number;
  actionLogLength: number;
  pot: number;
  toCall: number;
  generatedAt: number;
}

export interface AdvicePotOdds {
  toCall: number;
  requiredEquity: number;
}

export interface AdviceMetrics {
  // Null before the flop (fewer than 5 known cards to evaluate).
  madeHandName: string | null;
  // Monte-Carlo share against the LLM-estimated opponent ranges; null when
  // no iteration produced a result.
  equity: number | null;
  equityIterations: number;
  potOdds: AdvicePotOdds | null;
}

export interface AdviceOpponentRange {
  userId: string;
  username: string;
  seatIndex: number;
  rangeText: string;
  holdings: HoldingPattern[];
}

// Prose fields default to "" because the model occasionally omits one;
// salvaging the rest beats degrading the whole advice to metrics-only.
// gto.action stays required — advice without a recommended action is useless.
export const adviceLlmSchema = z.object({
  handStrength: z.string().min(1).max(500),
  gto: z.object({
    action: z.enum(["fold", "check", "call", "raise", "allin"]),
    frequency: z.string().max(200).default(""),
    reason: z.string().max(500).default(""),
  }),
  exploits: z
    .array(
      z.object({
        opponent: z.string().max(64),
        note: z.string().max(300),
      }),
    )
    .max(9)
    .default([]),
  opponentRanges: z
    .array(
      z.object({
        seatIndex: z.number().int(),
        rangeText: z.string().max(300),
        holdings: z
          .array(
            z.object({
              pattern: z.string().max(8),
              weight: z.number().positive().max(10).default(1),
            }),
          )
          .max(30),
      }),
    )
    .max(9)
    .default([]),
  boardAnalysis: z.string().max(500).default(""),
  blockerNotes: z.string().max(300).default(""),
});

export type AdviceLlmOutput = z.infer<typeof adviceLlmSchema>;

export interface AdviceResult {
  status: "full" | "metrics-only";
  metrics: AdviceMetrics;
  llm?: AdviceLlmOutput;
  opponentRanges: AdviceOpponentRange[];
  decisionPoint: AdviceDecisionPoint;
}

export type AdvicePushPayload =
  | { ok: true; advice: AdviceResult }
  | { ok: false; reason: AdviceRejectReason };

// Everything the LLM sees for one advice request. Built exclusively from
// the requesting player's isolated view; see context.ts.
export interface AdviceContext {
  phase: string;
  handNumber: number;
  blinds: { sb: number; bb: number };
  hero: {
    username: string;
    position: string;
    holeCards: string[];
    chips: number;
    betThisRound: number;
    totalInvested: number;
    folded: boolean;
  };
  toCall: number;
  pot: number;
  currentBet: number;
  communityCards: string[];
  opponents: {
    userId: string;
    username: string;
    seatIndex: number;
    position: string;
    chips: number;
    betThisRound: number;
    totalInvested: number;
    status: "active" | "folded" | "allin";
  }[];
  history: string[];
  opponentProfiles: { name: string; stats: unknown; note?: string }[];
  recentShowdowns: unknown[];
}
