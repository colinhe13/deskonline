import type { AiOwnedItem } from "../economy/economy.service.js";
import type { PlayerActionType } from "../poker/types.js";
import type { StrengthTier } from "./handAnalyzer.js";

export interface AiPledgeInput {
  aiUserId: string;
  personaSlug: string | null;
  action: PlayerActionType;
  amount?: number;
  toCall: number;
  aiChips: number;
  pot: number;
  seatedHumanIds: ReadonlySet<string>;
  ownedItems: AiOwnedItem[];
  // Deterministic hand-strength tier; calling with pure air must never
  // stake trophies on the table.
  strengthTier?: StrengthTier;
  rng?: () => number;
}

export interface AiPledgeSelection {
  instanceIds: string[];
  items: AiOwnedItem[];
  reason: "revenge_taunt" | "short_stack";
}

export const AI_PLEDGE_PROB_BY_PERSONA: Readonly<Record<string, number>> = {
  maniac: 0.65,
  "loose-aggressive": 0.45,
  "tight-aggressive": 0.3,
  balanced: 0.25,
  "calling-station": 0.2,
  "nit-rock": 0.15,
};

function selectionOf(
  items: AiOwnedItem[],
  reason: AiPledgeSelection["reason"],
): AiPledgeSelection {
  return {
    instanceIds: items.map((item) => item.instanceId),
    items,
    reason,
  };
}

function pickShortStackItems(
  candidates: AiOwnedItem[],
  target: number,
): AiOwnedItem[] {
  if (candidates.length === 0) return [];
  let first = candidates[0];
  let bestDiff = Math.abs(first.purchasePrice - target);
  for (const item of candidates.slice(1)) {
    const diff = Math.abs(item.purchasePrice - target);
    if (
      diff < bestDiff ||
      (diff === bestDiff && item.purchasePrice > first.purchasePrice)
    ) {
      first = item;
      bestDiff = diff;
    }
  }

  const picked = [first];
  let total = first.purchasePrice;
  const rest = candidates
    .filter((item) => item.instanceId !== first.instanceId)
    .sort((a, b) => b.purchasePrice - a.purchasePrice);
  for (const item of rest) {
    if (total >= target) break;
    picked.push(item);
    total += item.purchasePrice;
  }
  return picked;
}

function pickRevengeTauntItems(
  tableTrophies: AiOwnedItem[],
  targetAmount: number,
  upper: number,
): AiOwnedItem[] | null {
  const lower = 0.5 * targetAmount;
  const sorted = [...tableTrophies].sort(
    (a, b) => b.purchasePrice - a.purchasePrice,
  );

  let single: AiOwnedItem | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const item of sorted) {
    if (item.purchasePrice < lower || item.purchasePrice > upper) continue;
    const diff = Math.abs(item.purchasePrice - targetAmount);
    if (
      diff < bestDiff ||
      (diff === bestDiff &&
        single !== null &&
        item.purchasePrice > single.purchasePrice)
    ) {
      single = item;
      bestDiff = diff;
    }
  }
  if (single) return [single];

  // Only stack multiple small trophies when every single one is below the
  // lower bound; a single item above the upper bound must not be padded.
  if (sorted.some((item) => item.purchasePrice >= lower)) return null;

  const picked: AiOwnedItem[] = [];
  let total = 0;
  for (const item of sorted) {
    picked.push(item);
    total += item.purchasePrice;
    if (total > upper) return null;
    if (total >= lower) return picked;
  }
  return null;
}

export function selectAiPledgeItems(
  input: AiPledgeInput,
): AiPledgeSelection | null {
  if (input.action === "fold" || input.action === "check") return null;
  if (input.action === "call" && input.toCall <= 0) return null;
  if (input.ownedItems.length === 0) return null;

  const allItems = [...input.ownedItems].sort(
    (a, b) => b.purchasePrice - a.purchasePrice,
  );
  const tableTrophies = allItems.filter(
    (item) =>
      item.originalOwnerId !== null &&
      item.originalOwnerId !== undefined &&
      input.seatedHumanIds.has(item.originalOwnerId),
  );

  const roll = (input.rng ?? Math.random)();

  const isShortStack =
    input.action === "allin" ||
    (input.toCall > 0 && input.aiChips <= input.toCall);
  if (isShortStack) {
    const candidates = tableTrophies.length > 0 ? tableTrophies : allItems;
    const prob = tableTrophies.length > 0 ? 0.75 : 0.4;
    if (roll < prob) {
      const target = Math.max(input.toCall, input.amount ?? input.aiChips, 1);
      return selectionOf(pickShortStackItems(candidates, target), "short_stack");
    }
  }

  if (
    !(input.action === "call" && input.strengthTier === "air") &&
    tableTrophies.length > 0 &&
    (input.action === "raise" ||
      input.action === "call" ||
      input.action === "allin")
  ) {
    let targetAmount =
      input.action === "raise" ? (input.amount ?? input.toCall) : input.toCall;
    if (targetAmount <= 0) targetAmount = Math.max(input.pot, 1);
    // Calling a bet with a trophy must not accidentally turn into a huge
    // raise by over-valued items: cap at 1.25x the target amount.
    const upper =
      input.action === "call"
        ? Math.max(Math.round(1.25 * targetAmount), targetAmount)
        : Math.max(2 * targetAmount, input.pot);
    const picked = pickRevengeTauntItems(
      tableTrophies,
      targetAmount,
      upper,
    );
    if (!picked) return null;
    const prob = AI_PLEDGE_PROB_BY_PERSONA[input.personaSlug ?? ""] ?? 0.3;
    if (roll < prob) {
      return selectionOf(picked, "revenge_taunt");
    }
  }

  return null;
}
