import { describe, it, expect, beforeEach } from "vitest";
import {
  getOrRollHandBluffIntent,
  getHandPlans,
  recordHandPlan,
  clearHandPlan,
  clearAllHandPlansForTests,
} from "../ai/handPlan.js";

describe("handPlan per-hand memory", () => {
  beforeEach(() => {
    clearAllHandPlansForTests();
  });

  it("rolls the bluff intent once per hand+user and reuses it", () => {
    let calls = 0;
    const rollTrue = () => {
      calls += 1;
      return true;
    };
    expect(getOrRollHandBluffIntent("h1", "ai1", rollTrue)).toBe(true);
    expect(getOrRollHandBluffIntent("h1", "ai1", rollTrue)).toBe(true);
    expect(calls).toBe(1);

    // A different user in the same hand rolls independently.
    expect(getOrRollHandBluffIntent("h1", "ai2", () => false)).toBe(false);
    // A different hand rolls independently.
    let callsH2 = 0;
    const rollFalse = () => {
      callsH2 += 1;
      return false;
    };
    expect(getOrRollHandBluffIntent("h2", "ai1", rollFalse)).toBe(false);
    expect(callsH2).toBe(1);
  });

  it("records and replays street plans in order, returning copies", () => {
    recordHandPlan("h1", "ai1", {
      street: "preflop",
      thought: "AK 强牌开池",
      plan: "开池后持续施压",
      action: "raise",
    });
    recordHandPlan("h1", "ai1", {
      street: "flop",
      thought: "顶对好踢脚",
      plan: "价值下注 2/3",
      action: "raise",
    });

    const plans = getHandPlans("h1", "ai1");
    expect(plans).toEqual([
      {
        street: "preflop",
        thought: "AK 强牌开池",
        plan: "开池后持续施压",
        action: "raise",
      },
      {
        street: "flop",
        thought: "顶对好踢脚",
        plan: "价值下注 2/3",
        action: "raise",
      },
    ]);
    // Mutating the returned copy must not corrupt stored memory.
    plans.push({ street: "turn", action: "check" });
    expect(getHandPlans("h1", "ai1")).toHaveLength(2);
    // Unknown hand/user returns an empty list.
    expect(getHandPlans("unknown", "ai1")).toEqual([]);
    expect(getHandPlans("h1", "ai2")).toEqual([]);
  });

  it("clears a single hand and clears everything for tests", () => {
    recordHandPlan("h1", "ai1", { street: "preflop", action: "call" });
    recordHandPlan("h2", "ai1", { street: "preflop", action: "fold" });
    clearHandPlan("h1");
    expect(getHandPlans("h1", "ai1")).toEqual([]);
    expect(getHandPlans("h2", "ai1")).toHaveLength(1);
    clearAllHandPlansForTests();
    expect(getHandPlans("h2", "ai1")).toEqual([]);
  });

  it("evicts the oldest hand keys once capacity (500) is exceeded", () => {
    for (let i = 0; i < 500; i++) {
      recordHandPlan(`hand-${i}`, "ai1", { street: "preflop", action: "call" });
    }
    expect(getHandPlans("hand-0", "ai1")).toHaveLength(1);
    expect(getHandPlans("hand-499", "ai1")).toHaveLength(1);

    recordHandPlan("hand-500", "ai1", { street: "preflop", action: "call" });
    expect(getHandPlans("hand-0", "ai1")).toEqual([]);
    expect(getHandPlans("hand-1", "ai1")).toHaveLength(1);
    expect(getHandPlans("hand-500", "ai1")).toHaveLength(1);
  });
});
