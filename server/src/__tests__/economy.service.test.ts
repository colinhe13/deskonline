import { beforeEach, describe, expect, it, vi } from "vitest";

interface MockUser {
  id: string;
  username: string;
  points: number;
  isAi: boolean;
}

interface MockItem {
  id: string;
  itemId: string;
  ownerId: string;
  purchasePrice: number;
  equipped: boolean;
  status: string;
  pledgedRoomId: string | null;
  pledgedHandId: string | null;
  originalOwnerId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockBailout {
  id: string;
  userId: string;
  beijingDate: string;
  amount: number;
  createdAt: Date;
}

interface MockTx {
  user: unknown;
  userItem: unknown;
  dailyBailout: unknown;
  pointsTransaction: unknown;
}

const store = vi.hoisted(() => ({
  users: new Map<string, MockUser>(),
  items: new Map<string, MockItem>(),
  bailouts: [] as MockBailout[],
  transactions: [] as {
    userId: string;
    delta: number;
    balanceAfter: number;
    type: string;
  }[],
  seq: 0,
}));

const mocks = vi.hoisted(() => {
  function matchesWhere(
    row: Record<string, unknown>,
    where: Record<string, unknown> | undefined,
  ): boolean {
    if (!where) return true;
    for (const [key, expected] of Object.entries(where)) {
      if (expected === null || expected === undefined) continue;
      if (typeof expected === "object" && expected !== null) {
        const cond = expected as Record<string, unknown>;
        if ("in" in cond) {
          if (!(cond.in as unknown[]).includes(row[key])) return false;
          continue;
        }
        if ("gte" in cond) {
          if ((row[key] as number) < (cond.gte as number)) return false;
          continue;
        }
      }
      if (row[key] !== expected) return false;
    }
    return true;
  }

  const tx = {
    user: {
      findUnique: vi.fn(async (args: { where: { id: string } }) => {
        return store.users.get(args.where.id) ?? null;
      }),
      updateMany: vi.fn(
        async (args: {
          where: { id: string; points?: { gte?: number; lt?: number } };
          data: { points: { increment?: number; decrement?: number } };
        }) => {
          const user = store.users.get(args.where.id);
          if (!user) return { count: 0 };
          const cond = args.where.points;
          if (cond?.gte !== undefined && user.points < cond.gte) {
            return { count: 0 };
          }
          if (
            cond?.lt !== undefined &&
            user.points >= cond.lt
          ) {
            return { count: 0 };
          }
          if (args.data.points.increment !== undefined) {
            user.points += args.data.points.increment;
          }
          if (args.data.points.decrement !== undefined) {
            user.points -= args.data.points.decrement;
          }
          return { count: 1 };
        },
      ),
      update: vi.fn(
        async (args: {
          where: { id: string };
          data: { points: { increment?: number; decrement?: number } };
        }) => {
          const user = store.users.get(args.where.id);
          if (!user) throw new Error("USER_NOT_FOUND");
          if (args.data.points.increment !== undefined) {
            user.points += args.data.points.increment;
          }
          if (args.data.points.decrement !== undefined) {
            user.points -= args.data.points.decrement;
          }
          return { ...user };
        },
      ),
      findMany: vi.fn(
        async (args: { where?: { id?: { in: string[] } } }) => {
          const ids = args.where?.id?.in;
          return [...store.users.values()].filter(
            (u) => !ids || ids.includes(u.id),
          );
        },
      ),
    },
    userItem: {
      findMany: vi.fn(
        async (args: {
          where?: {
            ownerId?: string;
            equipped?: boolean;
            status?: { in: string[] } | string;
          };
          orderBy?: unknown;
        }) => {
          let rows = [...store.items.values()].filter((row) =>
            matchesWhere(row as unknown as Record<string, unknown>, args.where),
          );
          if (args.orderBy) {
            rows = rows.sort((a, b) => {
              if (a.equipped !== b.equipped) return a.equipped ? -1 : 1;
              return b.createdAt.getTime() - a.createdAt.getTime();
            });
          }
          return rows;
        },
      ),
      findUnique: vi.fn(async (args: { where: { id: string } }) => {
        return store.items.get(args.where.id) ?? null;
      }),
      create: vi.fn(
        async (args: {
          data: {
            itemId: string;
            ownerId: string;
            purchasePrice: number;
            equipped?: boolean;
            status?: string;
          };
        }) => {
          const id = `item-${++store.seq}`;
          const row: MockItem = {
            id,
            itemId: args.data.itemId,
            ownerId: args.data.ownerId,
            purchasePrice: args.data.purchasePrice,
            equipped: args.data.equipped ?? false,
            status: args.data.status ?? "owned",
            pledgedRoomId: null,
            pledgedHandId: null,
            originalOwnerId: null,
            createdAt: new Date(Date.now() + store.seq),
            updatedAt: new Date(),
          };
          store.items.set(id, row);
          return row;
        },
      ),
      update: vi.fn(
        async (args: { where: { id: string }; data: { equipped: boolean } }) => {
          const row = store.items.get(args.where.id);
          if (!row) throw new Error("ITEM_NOT_FOUND");
          row.equipped = args.data.equipped;
          return row;
        },
      ),
      deleteMany: vi.fn(
        async (args: {
          where: { id: string; ownerId?: string; status?: string };
        }) => {
          const row = store.items.get(args.where.id);
          if (
            !row ||
            (args.where.ownerId && row.ownerId !== args.where.ownerId) ||
            (args.where.status && row.status !== args.where.status)
          ) {
            return { count: 0 };
          }
          store.items.delete(args.where.id);
          return { count: 1 };
        },
      ),
      count: vi.fn(
        async (args: {
          where: { ownerId: string; status?: { in: string[] } };
        }) => {
          return [...store.items.values()].filter((row) =>
            matchesWhere(row as unknown as Record<string, unknown>, args.where),
          ).length;
        },
      ),
    },
    dailyBailout: {
      count: vi.fn(
        async (args: { where: { userId: string; beijingDate: string } }) => {
          return store.bailouts.filter(
            (row) =>
              row.userId === args.where.userId &&
              row.beijingDate === args.where.beijingDate,
          ).length;
        },
      ),
      create: vi.fn(
        async (args: {
          data: { userId: string; beijingDate: string; amount: number };
        }) => {
          const row: MockBailout = {
            id: `bailout-${++store.seq}`,
            ...args.data,
            createdAt: new Date(),
          };
          store.bailouts.push(row);
          return row;
        },
      ),
    },
    pointsTransaction: {
      create: vi.fn(
        async (args: {
          data: {
            userId: string;
            delta: number;
            balanceAfter: number;
            type: string;
          };
        }) => {
          store.transactions.push(args.data);
          return args.data;
        },
      ),
    },
  } as MockTx;

  return { tx };
});

vi.mock("../db/client.js", () => ({
  prisma: {
    user: {
      findUnique: mocks.tx.user.findUnique,
      findMany: mocks.tx.user.findMany,
    },
    userItem: {
      findMany: mocks.tx.userItem.findMany,
      count: mocks.tx.userItem.count,
      groupBy: vi.fn(),
    },
    dailyBailout: {
      count: mocks.tx.dailyBailout.count,
    },
    $transaction: vi.fn(async (callback: (tx: MockTx) => Promise<unknown>) => {
      return callback(mocks.tx);
    }),
  },
}));

import {
  beijingDateKey,
  buyItem,
  claimDailyBailout,
  equipItem,
  getUserAssetSummary,
  listUserInventory,
  sellItem,
} from "../economy/economy.service.js";
import { clearEconomyCacheForTests } from "../economy/economy.cache.js";

function seedUser(id: string, points: number, isAi = false) {
  store.users.set(id, { id, username: id, points, isAi });
}

function seedItem(
  id: string,
  itemId: string,
  ownerId: string,
  purchasePrice: number,
  equipped = false,
  status = "owned",
) {
  store.items.set(id, {
    id,
    itemId,
    ownerId,
    purchasePrice,
    equipped,
    status,
    pledgedRoomId: null,
    pledgedHandId: null,
    originalOwnerId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function resetStore() {
  store.users.clear();
  store.items.clear();
  store.bailouts.length = 0;
  store.transactions.length = 0;
  store.seq = 0;
}

describe("economy service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
    clearEconomyCacheForTests();
  });

  it("buying an item deducts liquid points, logs item_buy, and keeps total assets unchanged", async () => {
    seedUser("u1", 500_000);
    const before = await getUserAssetSummary("u1", 50_000);
    expect(before.totalAssets).toBe(550_000);

    const result = await buyItem("u1", "card_guard_brass", 50_000);

    expect(store.users.get("u1")!.points).toBe(499_000);
    expect(result.item).toMatchObject({
      itemId: "card_guard_brass",
      purchasePrice: 1_000,
      equipped: true,
      status: "owned",
    });
    expect(result.summary.points).toBe(499_000);
    expect(result.summary.itemsValue).toBe(1_000);
    expect(result.summary.totalAssets).toBe(550_000);
    expect(store.transactions).toContainEqual({
      userId: "u1",
      delta: -1_000,
      balanceAfter: 499_000,
      type: "item_buy",
    });
  });

  it("rejects purchases with insufficient points or unknown item ids", async () => {
    seedUser("u1", 500);
    await expect(buyItem("u1", "card_guard_brass", 0)).rejects.toThrow(
      "INSUFFICIENT_POINTS",
    );
    await expect(buyItem("u1", "not_an_item", 0)).rejects.toThrow(
      "INVALID_ITEM",
    );
  });

  it("auto-equips the first copy of an item and stores duplicates in the backpack", async () => {
    seedUser("u1", 500_000);

    const first = await buyItem("u1", "hat_cap", 0);
    const second = await buyItem("u1", "hat_cap", 0);

    expect(first.item?.equipped).toBe(true);
    expect(second.item?.equipped).toBe(false);
    const inventory = await listUserInventory("u1");
    expect(inventory).toHaveLength(2);
    expect(inventory.filter((item) => item.equipped)).toHaveLength(1);
    expect(inventory.every((item) => item.itemId === "hat_cap")).toBe(true);
  });

  it("switching equipped items within the same slot auto-unequips the previous one", async () => {
    seedUser("u1", 500_000);
    const brass = await buyItem("u1", "card_guard_brass", 0);
    const silver = await buyItem("u1", "card_guard_silver", 0);
    // Same slot: second purchase stays in the backpack.
    expect(silver.item?.equipped).toBe(false);

    const result = await equipItem("u1", silver.item!.instanceId, true, 0);

    const brassRow = inventoryRow(result.inventory, brass.item!.instanceId);
    const silverRow = inventoryRow(result.inventory, silver.item!.instanceId);
    expect(silverRow.equipped).toBe(true);
    expect(brassRow.equipped).toBe(false);
  });

  it("selling an owned item removes it, refunds 100% of the purchase price, and logs item_sell", async () => {
    seedUser("u1", 500_000);
    const bought = await buyItem("u1", "eyewear_aviator", 0);
    expect(store.users.get("u1")!.points).toBe(497_500);

    const result = await sellItem("u1", bought.item!.instanceId, 0);

    expect(result.refunded).toBe(2_500);
    expect(store.users.get("u1")!.points).toBe(500_000);
    expect(store.items.has(bought.item!.instanceId)).toBe(false);
    expect(await listUserInventory("u1")).toHaveLength(0);
    expect(store.transactions).toContainEqual({
      userId: "u1",
      delta: 2_500,
      balanceAfter: 500_000,
      type: "item_sell",
    });
  });

  it("rejects equipping or selling pledged or foreign items", async () => {
    seedUser("u1", 0);
    seedUser("u2", 0);
    seedItem("pledged-1", "hat_cap", "u1", 1_500, false, "pledged");
    seedItem("foreign-1", "hat_cap", "u2", 1_500, false, "owned");

    await expect(equipItem("u1", "pledged-1", true, 0)).rejects.toThrow(
      "ITEM_PLEDGED",
    );
    await expect(equipItem("u1", "foreign-1", true, 0)).rejects.toThrow(
      "ITEM_NOT_FOUND",
    );
    await expect(sellItem("u1", "pledged-1", 0)).rejects.toThrow(
      "ITEM_PLEDGED",
    );
  });

  it("marks a human broke only when chips are below threshold and they own no items", async () => {
    seedUser("broke", 10_000);
    seedUser("holder", 10_000);
    seedItem("owned-1", "card_guard_brass", "holder", 1_000);
    seedUser("ai1", 0, true);

    const broke = await getUserAssetSummary("broke", 10_000);
    expect(broke.isBroke).toBe(true);
    expect(broke.bailout.eligible).toBe(true);

    const holder = await getUserAssetSummary("holder", 10_000);
    expect(holder.isBroke).toBe(false);
    expect(holder.bailout.eligible).toBe(false);

    const ai = await getUserAssetSummary("ai1", 0);
    expect(ai.isBroke).toBe(false);
    expect(ai.bailout.eligible).toBe(false);
  });

  it("refuses bailout when the player still owns items", async () => {
    seedUser("u1", 0);
    seedItem("owned-1", "hat_cap", "u1", 1_500);

    await expect(claimDailyBailout("u1", 0)).rejects.toThrow(
      "BAILOUT_NOT_ELIGIBLE",
    );
  });

  it("grants 50,000 per daily bailout, logs it, and blocks the third claim", async () => {
    seedUser("u1", 0);
    const now = new Date("2026-12-17T04:00:00Z");

    const first = await claimDailyBailout("u1", 0, now);
    expect(first.amount).toBe(50_000);
    expect(first.summary.points).toBe(50_000);
    expect(first.summary.bailout.usedToday).toBe(1);
    expect(first.summary.bailout.remainingToday).toBe(1);
    expect(store.transactions).toContainEqual({
      userId: "u1",
      delta: 50_000,
      balanceAfter: 50_000,
      type: "bailout",
    });

    // Player loses the first bailout at the tables before claiming again.
    store.users.get("u1")!.points = 0;
    const second = await claimDailyBailout("u1", 0, now);
    expect(second.amount).toBe(50_000);
    expect(second.summary.bailout.usedToday).toBe(2);
    expect(second.summary.bailout.remainingToday).toBe(0);

    store.users.get("u1")!.points = 0;
    await expect(claimDailyBailout("u1", 0, now)).rejects.toThrow(
      "BAILOUT_LIMIT_REACHED",
    );
  });

  it("refuses the bailout when the atomic conditional credit does not match", async () => {
    seedUser("u1", 0);
    const now = new Date("2026-12-17T04:00:00Z");
    vi.mocked(mocks.tx.user.updateMany).mockResolvedValueOnce({ count: 0 });

    await expect(claimDailyBailout("u1", 0, now)).rejects.toThrow(
      "BAILOUT_NOT_ELIGIBLE",
    );
    expect(store.users.get("u1")!.points).toBe(0);
    expect(
      store.transactions.filter((tx) => tx.type === "bailout"),
    ).toHaveLength(0);
  });

  it("grants only one bailout when two claims race concurrently", async () => {
    seedUser("u1", 0);
    const now = new Date("2026-12-17T04:00:00Z");

    const results = await Promise.allSettled([
      claimDailyBailout("u1", 0, now),
      claimDailyBailout("u1", 0, now),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as Error).message).toBe("BAILOUT_NOT_ELIGIBLE");
    expect(store.users.get("u1")!.points).toBe(50_000);
    expect(
      store.transactions.filter((tx) => tx.type === "bailout"),
    ).toHaveLength(1);
  });

  it("formats the Beijing date key across UTC day boundaries", () => {
    expect(beijingDateKey(new Date("2026-12-16T15:59:59Z"))).toBe(
      "2026-12-16",
    );
    expect(beijingDateKey(new Date("2026-12-16T16:00:00Z"))).toBe(
      "2026-12-17",
    );
  });
});

function inventoryRow(
  inventory: { instanceId: string; equipped: boolean }[],
  instanceId: string,
) {
  const row = inventory.find((item) => item.instanceId === instanceId);
  if (!row) throw new Error(`missing inventory row ${instanceId}`);
  return row;
}
