import { describe, expect, it } from "vitest";
import {
  AI_PLEDGE_PROB_BY_PERSONA,
  selectAiPledgeItems,
  type AiPledgeInput,
} from "../ai/pledge.js";
import type { AiOwnedItem } from "../economy/economy.service.js";

function trophy(
  instanceId: string,
  price: number,
  originalOwnerId: string | null,
  originalOwnerName?: string,
): AiOwnedItem {
  return {
    instanceId,
    itemId: "item-" + instanceId,
    name: "战利品 " + instanceId,
    icon: "💎",
    slot: "wrist",
    purchasePrice: price,
    originalOwnerId,
    ...(originalOwnerName ? { originalOwnerName } : {}),
  };
}

function baseInput(overrides: Partial<AiPledgeInput> = {}): AiPledgeInput {
  return {
    aiUserId: "ai1",
    personaSlug: "maniac",
    action: "raise",
    amount: 18_000,
    toCall: 1_000,
    aiChips: 500_000,
    pot: 3_000,
    seatedHumanIds: new Set(["h1"]),
    ownedItems: [trophy("t1", 18_000, "h1", "Alice")],
    rng: () => 0,
    ...overrides,
  };
}

describe("selectAiPledgeItems", () => {
  it("never pledges on fold or check", () => {
    expect(
      selectAiPledgeItems(baseInput({ action: "fold" })),
    ).toBeNull();
    expect(
      selectAiPledgeItems(baseInput({ action: "check" })),
    ).toBeNull();
  });

  it("triggers revenge_taunt for a maniac when rng hits and returns null when it misses", () => {
    expect(AI_PLEDGE_PROB_BY_PERSONA.maniac).toBe(0.65);
    const hit = selectAiPledgeItems(
      baseInput({ rng: () => 0.64 }),
    );
    expect(hit).toMatchObject({
      reason: "revenge_taunt",
      instanceIds: ["t1"],
    });

    expect(
      selectAiPledgeItems(baseInput({ rng: () => 0.66 })),
    ).toBeNull();
  });

  it("does not shove an ultra-expensive watch into a tiny pot", () => {
    const input = baseInput({
      action: "call",
      amount: undefined,
      toCall: 1_000,
      pot: 2_000,
      ownedItems: [trophy("watch", 250_000, "h1", "Alice")],
      rng: () => 0,
    });
    expect(selectAiPledgeItems(input)).toBeNull();
  });

  it("combines multiple small trophies to match the target raise size", () => {
    const input = baseInput({
      action: "raise",
      amount: 20_000,
      pot: 5_000,
      ownedItems: [
        trophy("small-a", 6_000, "h1", "Alice"),
        trophy("small-b", 8_000, "h1", "Alice"),
        trophy("small-c", 7_000, "h1", "Alice"),
      ],
      rng: () => 0,
    });
    const result = selectAiPledgeItems(input);
    expect(result).not.toBeNull();
    expect(result!.reason).toBe("revenge_taunt");
    expect(result!.instanceIds).toEqual(["small-b", "small-c"]);
    expect(result!.items.reduce((sum, item) => sum + item.purchasePrice, 0)).toBe(
      15_000,
    );
  });

  it("prioritizes table trophies on a short-stack all-in", () => {
    const input = baseInput({
      action: "allin",
      amount: undefined,
      toCall: 0,
      aiChips: 5_000,
      pot: 12_000,
      ownedItems: [
        trophy("bag-item", 20_000, null),
        trophy("trophy", 6_000, "h1", "Alice"),
      ],
      rng: () => 0,
    });
    const result = selectAiPledgeItems(input);
    expect(result).not.toBeNull();
    expect(result!.reason).toBe("short_stack");
    expect(result!.instanceIds).toEqual(["trophy"]);
    expect(result!.instanceIds).not.toContain("bag-item");
  });

  it("does not taunt with trophies whose original owner is not seated at this table", () => {
    const input = baseInput({
      ownedItems: [trophy("far", 18_000, "stranger", "Bob")],
      seatedHumanIds: new Set(["h1"]),
      rng: () => 0,
    });
    expect(selectAiPledgeItems(input)).toBeNull();
  });
});
