import { beforeEach, describe, expect, it, vi } from "vitest";

interface MockUser {
  id: string;
  username: string;
  points: number;
  isAi: boolean;
  avatar?: Avatar;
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
      updateMany: vi.fn(
        async (args: {
          where: {
            id?: string | { in: string[] };
            ownerId?: string;
            status?: string;
            pledgedRoomId?: string;
          };
          data: Record<string, unknown>;
        }) => {
          const where = args.where;
          const matches = [...store.items.values()].filter((row) => {
            if (typeof where.id === "string" && row.id !== where.id) {
              return false;
            }
            if (
              typeof where.id === "object" &&
              where.id !== null &&
              "in" in where.id &&
              !where.id.in.includes(row.id)
            ) {
              return false;
            }
            if (where.ownerId !== undefined && row.ownerId !== where.ownerId) {
              return false;
            }
            if (where.status !== undefined && row.status !== where.status) {
              return false;
            }
            if (
              where.pledgedRoomId !== undefined &&
              row.pledgedRoomId !== where.pledgedRoomId
            ) {
              return false;
            }
            return true;
          });
          for (const row of matches) {
            Object.assign(row, args.data);
          }
          return { count: matches.length };
        },
      ),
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
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { avatar: Avatar };
        }) => {
          const user = store.users.get(where.id)!;
          user.avatar = data.avatar;
          return { id: user.id };
        },
      ),
      findMany: mocks.tx.user.findMany,
    },
    userItem: {
      findMany: mocks.tx.userItem.findMany,
      updateMany: mocks.tx.userItem.updateMany,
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
  saveAvatar,
  listUserInventory,
  pledgeItemsForHand,
  recoverUnsettledPledgedItems,
  releasePledgedItems,
  sellItem,
  settlePledgedItems,
} from "../economy/economy.service.js";
import { listCatalog } from "../economy/catalog.js";
import { avatarSchema, readAvatar, type Avatar } from "../economy/avatar.js";
import {
  clearEconomyCacheForTests,
  getSeatEconomy,
} from "../economy/economy.cache.js";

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

  it("旧中性和侧分存档映射至默认选项，只允许六种预设衣色", () => {
    expect(
      readAvatar({ gender: "neutral", hair: "parted", face: "oval" }),
    ).toEqual({ gender: "male", hair: "short", face: "oval", shirt: "stone" });
    const base = readAvatar(null);
    for (const shirt of ["stone", "oat", "moss", "sky", "rose", "lilac"]) {
      expect(avatarSchema.parse({ ...base, shirt }).shirt).toBe(shirt);
    }
    for (const invalid of [
      { shirt: "#000000" },
      { gender: "neutral" },
      { hair: "parted" },
    ]) {
      expect(avatarSchema.safeParse({ ...base, ...invalid }).success).toBe(
        false,
      );
    }
  });
  it("耳饰与其余部位独立，换耳饰不影响外套，入池后按购买价计算", async () => {
    const catalog = listCatalog();
    expect(new Set(catalog.map((i) => i.id)).size).toBe(32);
    expect(catalog.filter((i) => i.slot === "card_guard")).toHaveLength(8);
    seedUser("user", 500000);
    await buyItem("user", "outerwear_sailor", 0);
    await buyItem("user", "earring_star", 0);
    const pearl = await buyItem("user", "earring_pearl", 0);
    const id = pearl.item!.instanceId;
    await equipItem("user", id, true, 0);
    expect(
      getSeatEconomy("user")
        ?.equippedItems.map((i) => i.itemId)
        .sort(),
    ).toEqual(["earring_pearl", "outerwear_sailor"]);
    const pledged = await pledgeItemsForHand("user", [id], "room", "hand");
    expect(pledged).toMatchObject([
      { itemId: "earring_pearl", slot: "earring", value: 9000 },
    ]);
  });
  it("基础形象按账号保存并刷新座位缓存，不能写入物品、价格或别人的 ID", async () => {
    seedUser("a", 50000);
    seedUser("b", 50000);
    const base = readAvatar(null);
    expect((await getUserAssetSummary("a", 0)).avatar).toEqual(base);
    expect(readAvatar({ hair: "invalid" })).toEqual(base);
    const avatar = avatarSchema.parse({
      gender: "male",
      hair: "curls",
      face: "square",
    });
    for (const invalid of [
      { hair: "premium" },
      { gender: "unknown" },
      { face: null },
      { equippedItems: ["hat_cap"] },
      { price: 1 },
      { userId: "b" },
    ]) {
      expect(avatarSchema.safeParse({ ...avatar, ...invalid }).success).toBe(
        false,
      );
    }
    await saveAvatar("a", avatar, 0);
    expect(getSeatEconomy("a")).toMatchObject({ avatar, equippedItems: [] });
    expect(await getUserAssetSummary("a", 0)).toMatchObject({
      avatar,
      points: 50000,
    });
    expect((await getUserAssetSummary("b", 0)).avatar).toEqual(base);
    expect(store.transactions).toEqual([]);
  });
  it("buying an item deducts liquid points, logs item_buy, and keeps total assets unchanged", async () => {
    seedUser("u1", 500_000);
    const before = await getUserAssetSummary("u1", 50_000);
    expect(before.totalAssets).toBe(550_000);

    const result = await buyItem("u1", "card_guard_brass", 50_000);

    expect(store.users.get("u1")!.points).toBe(495_000);
    expect(result.item).toMatchObject({
      itemId: "card_guard_brass",
      purchasePrice: 5_000,
      equipped: true,
      status: "owned",
    });
    expect(result.summary.points).toBe(495_000);
    expect(result.summary.itemsValue).toBe(5_000);
    expect(result.summary.totalAssets).toBe(550_000);
    expect(store.transactions).toContainEqual({
      userId: "u1",
      delta: -5_000,
      balanceAfter: 495_000,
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
    expect(store.users.get("u1")!.points).toBe(488_000);

    const result = await sellItem("u1", bought.item!.instanceId, 0);

    expect(result.refunded).toBe(12_000);
    expect(store.users.get("u1")!.points).toBe(500_000);
    expect(store.items.has(bought.item!.instanceId)).toBe(false);
    expect(await listUserInventory("u1")).toHaveLength(0);
    expect(store.transactions).toContainEqual({
      userId: "u1",
      delta: 12_000,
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

  it("pledges multiple owned items into pledged status and rejects unavailable items", async () => {
    seedUser("u1", 500_000);
    seedUser("u2", 500_000);
    seedItem("i1", "wrist_submariner", "u1", 100_000, true, "owned");
    seedItem("i2", "eyewear_designer", "u1", 6_000, false, "owned");
    seedItem("pledged-1", "hat_cap", "u1", 1_500, false, "pledged");
    seedItem("foreign-1", "hat_cap", "u2", 1_500, false, "owned");

    const pledged = await pledgeItemsForHand(
      "u1",
      ["i2", "i1", "i2"],
      "room-1",
      "room-1-hand-1",
    );
    expect(pledged).toEqual([
      {
        instanceId: "i2",
        itemId: "eyewear_designer",
        name: "设计师潮牌墨镜",
        icon: "👓",
        slot: "eyewear",
        value: 6_000,
        originalOwnerId: null,
      },
      {
        instanceId: "i1",
        itemId: "wrist_submariner",
        name: "潜航者名表",
        icon: "⏱️",
        slot: "wrist",
        value: 100_000,
        originalOwnerId: null,
      },
    ]);
    for (const id of ["i1", "i2"]) {
      const row = store.items.get(id)!;
      expect(row.status).toBe("pledged");
      expect(row.pledgedRoomId).toBe("room-1");
      expect(row.pledgedHandId).toBe("room-1-hand-1");
    }
    expect(store.items.get("pledged-1")!.status).toBe("pledged");
    expect(store.items.get("foreign-1")!.ownerId).toBe("u2");

    await expect(
      pledgeItemsForHand("u1", [], "room-1", "hand"),
    ).rejects.toThrow("INVALID_PLEDGE_ITEMS");
    await expect(
      pledgeItemsForHand("u1", ["i1"], "room-1", "hand"),
    ).rejects.toThrow("ITEM_NOT_AVAILABLE");
    await expect(
      pledgeItemsForHand("u1", ["pledged-1"], "room-1", "hand"),
    ).rejects.toThrow("ITEM_NOT_AVAILABLE");
    await expect(
      pledgeItemsForHand("u1", ["foreign-1"], "room-1", "hand"),
    ).rejects.toThrow("ITEM_NOT_AVAILABLE");
    await expect(
      pledgeItemsForHand("u1", ["missing"], "room-1", "hand"),
    ).rejects.toThrow("ITEM_NOT_AVAILABLE");

    const released = await releasePledgedItems(["i1", "i2"]);
    expect(released).toBe(2);
    expect(store.items.get("i1")!.status).toBe("owned");
    expect(store.items.get("i1")!.pledgedRoomId).toBeNull();
  });

  it("uses the item row purchasePrice as the pledge value even when the catalog price differs", async () => {
    seedUser("u1", 500_000);
    // Catalog price for wrist_submariner is 100,000; this row was bought at 88,000.
    seedItem("i-discount", "wrist_submariner", "u1", 88_000, true, "owned");

    const pledged = await pledgeItemsForHand(
      "u1",
      ["i-discount"],
      "room-1",
      "hand-1",
    );

    expect(pledged).toHaveLength(1);
    expect(pledged[0].value).toBe(88_000);
    expect(pledged[0].value).not.toBe(100_000);
  });

  it("settles pledged items as return, transfer, or liquidation", async () => {
    seedUser("u1", 0);
    seedUser("u2", 0);
    seedItem("ret", "eyewear_designer", "u1", 6_000, true, "pledged");
    seedItem("xfer", "wrist_submariner", "u1", 100_000, true, "pledged");
    seedItem("liq", "hat_cap", "u1", 1_500, false, "pledged");
    for (const row of store.items.values()) {
      row.pledgedRoomId = "room-1";
      row.pledgedHandId = "hand-1";
    }

    await settlePledgedItems([
      {
        instanceId: "ret",
        itemId: "eyewear_designer",
        name: "设计师潮牌墨镜",
        icon: "👓",
        value: 6_000,
        fromUserId: "u1",
        toUserId: "u1",
        action: "return",
        reason: "fold_win",
      },
      {
        instanceId: "xfer",
        itemId: "wrist_submariner",
        name: "潜航者名表",
        icon: "⏱️",
        value: 100_000,
        fromUserId: "u1",
        toUserId: "u2",
        action: "transfer",
        reason: "showdown_win",
      },
      {
        instanceId: "liq",
        itemId: "hat_cap",
        name: "潮牌鸭舌帽",
        icon: "🧢",
        value: 1_500,
        fromUserId: "u1",
        toUserId: null,
        action: "liquidate",
        reason: "short_pot",
      },
    ]);

    const returned = store.items.get("ret")!;
    expect(returned.status).toBe("owned");
    expect(returned.equipped).toBe(true);
    expect(returned.ownerId).toBe("u1");
    expect(returned.pledgedRoomId).toBeNull();
    expect(returned.pledgedHandId).toBeNull();

    const transferred = store.items.get("xfer")!;
    expect(transferred.status).toBe("owned");
    expect(transferred.ownerId).toBe("u2");
    expect(transferred.equipped).toBe(false);
    expect(transferred.pledgedRoomId).toBeNull();
    expect(transferred.pledgedHandId).toBeNull();

    expect(store.items.has("liq")).toBe(false);
  });

  it("records originalOwnerId when losing to AI and auto-equips the highest-value item in each slot", async () => {
    seedUser("u1", 0);
    seedUser("ai1", 0, true);
    seedItem("old-sun", "eyewear_aviator", "ai1", 2_500, true, "owned");
    seedItem("new-sun", "eyewear_gold", "u1", 18_000, true, "pledged");
    store.items.get("new-sun")!.pledgedRoomId = "room-1";
    store.items.get("new-sun")!.pledgedHandId = "hand-1";

    await settlePledgedItems([
      {
        instanceId: "new-sun",
        itemId: "eyewear_gold",
        name: "金丝奢华墨镜",
        icon: "✨",
        value: 18_000,
        fromUserId: "u1",
        toUserId: "ai1",
        action: "transfer",
        reason: "showdown_win",
      },
    ]);

    const won = store.items.get("new-sun")!;
    expect(won.ownerId).toBe("ai1");
    expect(won.originalOwnerId).toBe("u1");
    expect(won.status).toBe("owned");
    expect(won.pledgedRoomId).toBeNull();
    expect(won.pledgedHandId).toBeNull();
    expect(won.equipped).toBe(true);
    expect(store.items.get("old-sun")!.equipped).toBe(false);
  });

  it("clears originalOwnerId and unequips the item when a human wins it back from AI", async () => {
    seedUser("u1", 0);
    seedUser("ai1", 0, true);
    seedItem("trophy", "eyewear_gold", "ai1", 18_000, true, "pledged");
    const row = store.items.get("trophy")!;
    row.originalOwnerId = "u1";
    row.pledgedRoomId = "room-1";
    row.pledgedHandId = "hand-1";

    await settlePledgedItems([
      {
        instanceId: "trophy",
        itemId: "eyewear_gold",
        name: "金丝奢华墨镜",
        icon: "✨",
        value: 18_000,
        fromUserId: "ai1",
        toUserId: "u1",
        action: "transfer",
        reason: "showdown_win",
        originalOwnerId: "u1",
        reclaimed: true,
      },
    ]);

    const reclaimed = store.items.get("trophy")!;
    expect(reclaimed.ownerId).toBe("u1");
    expect(reclaimed.originalOwnerId).toBeNull();
    expect(reclaimed.equipped).toBe(false);
    expect(reclaimed.status).toBe("owned");
  });

  it("fills originalOwnerName when pledging a reclaimed trophy", async () => {
    seedUser("u1", 500_000);
    store.users.set("u2", {
      id: "u2",
      username: "Alice",
      points: 0,
      isAi: false,
    });
    seedItem("trophy", "eyewear_gold", "u1", 18_000, true, "owned");
    store.items.get("trophy")!.originalOwnerId = "u2";

    const pledged = await pledgeItemsForHand(
      "u1",
      ["trophy"],
      "room-1",
      "hand-1",
    );

    expect(pledged).toHaveLength(1);
    expect(pledged[0].originalOwnerId).toBe("u2");
    expect(pledged[0].originalOwnerName).toBe("Alice");
    expect(pledged[0].value).toBe(18_000);
  });

  it("recovers unsettled pledged items for one room or globally", async () => {
    seedItem("a", "hat_cap", "u1", 1_500, false, "pledged");
    seedItem("b", "hat_cap", "u2", 1_500, false, "pledged");
    seedItem("owned", "hat_cap", "u1", 1_500, false, "owned");
    store.items.get("a")!.pledgedRoomId = "room-a";
    store.items.get("a")!.pledgedHandId = "hand-a";
    store.items.get("b")!.pledgedRoomId = "room-b";
    store.items.get("b")!.pledgedHandId = "hand-b";

    expect(await recoverUnsettledPledgedItems("room-a")).toBe(1);
    expect(store.items.get("a")!.status).toBe("owned");
    expect(store.items.get("a")!.pledgedRoomId).toBeNull();
    expect(store.items.get("b")!.status).toBe("pledged");

    expect(await recoverUnsettledPledgedItems()).toBe(1);
    expect(store.items.get("b")!.status).toBe("owned");
    expect(store.items.get("b")!.pledgedHandId).toBeNull();
    expect(store.items.get("owned")!.status).toBe("owned");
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
