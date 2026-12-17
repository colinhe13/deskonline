import type { StrengthTier } from "../handAnalyzer.js";

export interface AiRevealInput {
  personaSlug: string | null;
  strengthTier?: StrengthTier;
  wasBluff: boolean;
  potBB: number;
}

// Voluntary reveal on a fold win: AI winners hide by default like humans, and
// only occasionally flash cards for table image / needle value.
export function aiRevealProbability(input: AiRevealInput): number {
  const slug = input.personaSlug;
  if (input.wasBluff && input.potBB >= 8) {
    switch (slug) {
      case "maniac":
        return 0.4;
      case "loose-aggressive":
        return 0.25;
      case "balanced":
        return 0.12;
      case "tight-aggressive":
        return 0.08;
      default:
        return 0.05;
    }
  }
  if (input.strengthTier === "monster" && input.potBB >= 10) {
    switch (slug) {
      case "nit-rock":
        return 0.22;
      case "tight-aggressive":
        return 0.18;
      case "balanced":
        return 0.1;
      default:
        return 0.08;
    }
  }
  return slug === "maniac" ? 0.08 : 0.03;
}

export function shouldAiRevealOnFoldWin(
  input: AiRevealInput,
  rng: () => number = Math.random,
): boolean {
  return rng() < aiRevealProbability(input);
}
