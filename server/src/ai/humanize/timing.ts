import type { GamePhase, PlayerActionType } from "../../poker/types.js";
import type { StrengthTier } from "../handAnalyzer.js";

export interface ThinkDelayInput {
  phase: GamePhase;
  action: PlayerActionType;
  toCall: number;
  pot: number;
  chips: number;
  bigBlind: number;
  strengthTier?: StrengthTier;
  personaSlug?: string | null;
  elapsedMs: number;
}

function paceForPersona(personaSlug?: string | null): number {
  switch (personaSlug) {
    case "maniac":
      return 0.85;
    case "loose-aggressive":
      return 0.95;
    case "nit-rock":
      return 1.15;
    default:
      return 1.0;
  }
}

// Human-like thinking time: obvious spots resolve quickly, high-tension spots
// take a beat, and time already spent on the LLM call is deducted so total
// response latency feels natural rather than artificially doubled.
export function computeThinkDelayMs(
  input: ThinkDelayInput,
  rng: () => number = Math.random,
): number {
  let minMs: number;
  let maxMs: number;

  const obvious =
    (input.phase === "preflop" &&
      input.action === "fold" &&
      input.strengthTier === "air") ||
    (input.toCall === 0 &&
      input.action === "check" &&
      input.phase === "preflop");
  const highTension =
    input.action === "allin" ||
    (input.phase === "river" &&
      input.toCall >= Math.max(input.bigBlind * 2, input.pot * 0.4)) ||
    (input.pot >= input.bigBlind * 25 && input.toCall > 0) ||
    (input.phase !== "preflop" &&
      input.action === "raise" &&
      (input.strengthTier === "air" || input.strengthTier === "weak"));

  if (obvious) {
    minMs = 650;
    maxMs = 1350;
  } else if (highTension) {
    minMs = 2200;
    maxMs = 4400;
  } else {
    minMs = 1100;
    maxMs = 2300;
  }

  const pace = paceForPersona(input.personaSlug);
  const rawTarget = (minMs + rng() * (maxMs - minMs)) * pace;
  return Math.max(
    0,
    Math.round(rawTarget - Math.max(0, input.elapsedMs)),
  );
}
