import { readAvatar, type Avatar } from "./avatar.js";
import { prisma } from "../db/client.js";
import {
  BAILOUT_AMOUNT,
  BAILOUT_DAILY_LIMIT,
  BAILOUT_THRESHOLD,
  getCatalogItem,
  type ItemSlot,
} from "./catalog.js";
import {
  setSeatEconomy,
  type EquippedItemView,
  type SeatEconomyCacheEntry,
} from "./economy.cache.js";
import type {
  ItemSettlement,
  PledgedItemInput,
} from "../poker/types.js";
import { isAiUserId } from "../ai/accounts.js";

export interface UserInventoryItem {
  instanceId: string;
  itemId: string;
  name: string;
  slot: ItemSlot;
  slotLabel: string;
  icon: string;
  purchasePrice: number;
  equipped: boolean;
  status: "owned" | "pledged";
  originalOwnerId: string | null;
  createdAt: string;
}

export interface AiOwnedItem {
  instanceId: string;
  itemId: string;
  name: string;
  icon: string;
  slot: ItemSlot;
  purchasePrice: number;
  originalOwnerId: string | null;
  originalOwnerName?: string;
}

export interface BailoutStatus {
  eligible: boolean;
  threshold: number;
  amount: number;
  usedToday: number;
  dailyLimit: number;
  remainingToday: number;
}

export interface UserAssetSummary {
  avatar: Avatar;
  points: number;
  tableChips: number;
  itemsValue: number;
  itemCount: number;
  totalAssets: number;
  isBroke: boolean;
  bailout: BailoutStatus;
}

interface UserItemRow {
  id: string;
  itemId: string;
  ownerId: string;
  purchasePrice: number;
  equipped: boolean;
  status: string;
  originalOwnerId: string | null;
  createdAt: Date;
}

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

export function beijingDateKey(now: Date = new Date()): string {
  return new Date(now.getTime() + BEIJING_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
}

function toInventoryItem(row: UserItemRow): UserInventoryItem | null {
  const catalogItem = getCatalogItem(row.itemId);
  if (!catalogItem) return null;
  return {
    instanceId: row.id,
    itemId: row.itemId,
    name: catalogItem.name,
    slot: catalogItem.slot,
    slotLabel: catalogItem.slotLabel,
    icon: catalogItem.icon,
    purchasePrice: row.purchasePrice,
    equipped: row.equipped,
    status: row.status === "pledged" ? "pledged" : "owned",
    originalOwnerId: row.originalOwnerId ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getUserAssetSummary(
  userId: string,
  tableChips: number,
  now: Date = new Date(),
): Promise<UserAssetSummary> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, points: true, isAi: true, avatar: true },
  });
  if (!user) throw new Error("USER_NOT_FOUND");

  const rawItems =
    typeof prisma.userItem?.findMany === "function"
      ? await prisma.userItem.findMany({
          where: { ownerId: userId, status: { in: ["owned", "pledged"] } },
          select: { purchasePrice: true },
        })
      : [];
  const items = Array.isArray(rawItems) ? rawItems : [];
  const rawUsedToday =
    typeof prisma.dailyBailout?.count === "function"
      ? await prisma.dailyBailout.count({
          where: { userId, beijingDate: beijingDateKey(now) },
        })
      : 0;
  const usedToday =
    typeof rawUsedToday === "number" && Number.isFinite(rawUsedToday)
      ? rawUsedToday
      : 0;

  const itemsValue = items.reduce((sum, item) => sum + item.purchasePrice, 0);
  const itemCount = items.length;
  const totalAssets = user.points + tableChips + itemsValue;
  const isBroke =
    !user.isAi &&
    user.points + tableChips < BAILOUT_THRESHOLD &&
    itemCount === 0;
  const remainingToday = Math.max(0, BAILOUT_DAILY_LIMIT - usedToday);

  return {
    avatar: readAvatar(user.avatar),
    points: user.points,
    tableChips,
    itemsValue,
    itemCount,
    totalAssets,
    isBroke,
    bailout: {
      eligible: isBroke && remainingToday > 0,
      threshold: BAILOUT_THRESHOLD,
      amount: BAILOUT_AMOUNT,
      usedToday,
      dailyLimit: BAILOUT_DAILY_LIMIT,
      remainingToday,
    },
  };
}

export async function listUserInventory(
  userId: string,
): Promise<UserInventoryItem[]> {
  if (typeof prisma.userItem?.findMany !== "function") return [];
  const result = await prisma.userItem.findMany({
    where: { ownerId: userId },
    orderBy: [{ equipped: "desc" }, { createdAt: "desc" }],
  });
  const rows = Array.isArray(result) ? (result as UserItemRow[]) : [];
  const inventory: UserInventoryItem[] = [];
  for (const row of rows) {
    const mapped = toInventoryItem(row);
    if (mapped) inventory.push(mapped);
  }
  return inventory;
}

export async function refreshUserEconomyCache(
  userId: string,
  tableChips: number,
): Promise<SeatEconomyCacheEntry | null> {
  if (typeof prisma.userItem?.findMany !== "function") return null;
  if (typeof prisma.user?.findUnique !== "function") return null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, points: true, isAi: true, avatar: true },
  });
  if (!user) return null;

  const rawRows = await prisma.userItem.findMany({
    where: { ownerId: userId, status: { in: ["owned", "pledged"] } },
  });
  const rows = Array.isArray(rawRows) ? (rawRows as UserItemRow[]) : [];

  const equippedRows = rows.filter(
    (row) => row.equipped === true && row.status === "owned",
  );
  const originalOwnerIds = [
    ...new Set(
      equippedRows
        .map((row) => row.originalOwnerId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const ownerNames = new Map<string, string>();
  if (
    originalOwnerIds.length > 0 &&
    typeof prisma.user?.findMany === "function"
  ) {
    try {
      const owners = await prisma.user.findMany({
        where: { id: { in: originalOwnerIds } },
        select: { id: true, username: true },
      });
      for (const owner of owners) ownerNames.set(owner.id, owner.username);
    } catch {
      // Owner display names are cosmetic; never block the economy refresh.
    }
  }

  const equippedItems: EquippedItemView[] = [];
  for (const row of equippedRows) {
    const catalogItem = getCatalogItem(row.itemId);
    if (!catalogItem) continue;
    const originalOwnerName = row.originalOwnerId
      ? ownerNames.get(row.originalOwnerId)
      : undefined;
    equippedItems.push({
      instanceId: row.id,
      itemId: row.itemId,
      name: catalogItem.name,
      slot: catalogItem.slot,
      price: row.purchasePrice,
      icon: catalogItem.icon,
      ...(originalOwnerName ? { originalOwnerName } : {}),
    });
  }

  const itemsValue = rows.reduce((sum, row) => sum + row.purchasePrice, 0);
  const totalAssets = user.points + tableChips + itemsValue;
  const isBroke =
    !user.isAi &&
    user.points + tableChips < BAILOUT_THRESHOLD &&
    rows.length === 0;

  const entry: SeatEconomyCacheEntry = {
    avatar: readAvatar(user.avatar),
    equippedItems,
    isBroke,
    totalAssets,
    itemsValue,
  };
  setSeatEconomy(userId, entry);
  return entry;
}

export async function saveAvatar(
  userId: string,
  avatar: Avatar,
  tableChips: number,
) {
  await prisma.user.update({
    where: { id: userId },
    data: { avatar },
    select: { id: true },
  });
  await refreshUserEconomyCache(userId, tableChips);
}

export async function buyItem(
  userId: string,
  itemId: string,
  tableChips: number,
) {
  const catalogItem = getCatalogItem(itemId);
  if (!catalogItem) throw new Error("INVALID_ITEM");

  const created = await prisma.$transaction(async (tx) => {
    const result = await tx.user.updateMany({
      where: { id: userId, points: { gte: catalogItem.price } },
      data: { points: { decrement: catalogItem.price } },
    });
    if (result.count === 0) throw new Error("INSUFFICIENT_POINTS");

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { points: true },
    });
    if (!user) throw new Error("USER_NOT_FOUND");

    await tx.pointsTransaction.create({
      data: {
        userId,
        delta: -catalogItem.price,
        balanceAfter: user.points,
        type: "item_buy",
      },
    });

    const equippedRows = await tx.userItem.findMany({
      where: { ownerId: userId, equipped: true },
    });
    const hasSameSlotEquipped = equippedRows.some(
      (row) => getCatalogItem(row.itemId)?.slot === catalogItem.slot,
    );

    return tx.userItem.create({
      data: {
        itemId: catalogItem.id,
        ownerId: userId,
        purchasePrice: catalogItem.price,
        equipped: !hasSameSlotEquipped,
        status: "owned",
      },
    });
  });

  await refreshUserEconomyCache(userId, tableChips);
  const summary = await getUserAssetSummary(userId, tableChips);
  const inventory = await listUserInventory(userId);
  const item = toInventoryItem(created as UserItemRow);
  return { item, summary, inventory };
}

export async function equipItem(
  userId: string,
  instanceId: string,
  equipped: boolean,
  tableChips: number,
) {
  await prisma.$transaction(async (tx) => {
    const target = await tx.userItem.findUnique({ where: { id: instanceId } });
    if (!target || target.ownerId !== userId) {
      throw new Error("ITEM_NOT_FOUND");
    }
    if (target.status !== "owned") throw new Error("ITEM_PLEDGED");

    const catalogItem = getCatalogItem(target.itemId);
    if (!catalogItem) throw new Error("INVALID_ITEM");

    if (equipped) {
      const equippedRows = await tx.userItem.findMany({
        where: { ownerId: userId, equipped: true },
      });
      for (const row of equippedRows) {
        if (
          row.id !== instanceId &&
          getCatalogItem(row.itemId)?.slot === catalogItem.slot
        ) {
          await tx.userItem.update({
            where: { id: row.id },
            data: { equipped: false },
          });
        }
      }
      await tx.userItem.update({
        where: { id: instanceId },
        data: { equipped: true },
      });
    } else {
      await tx.userItem.update({
        where: { id: instanceId },
        data: { equipped: false },
      });
    }
  });

  await refreshUserEconomyCache(userId, tableChips);
  const summary = await getUserAssetSummary(userId, tableChips);
  const inventory = await listUserInventory(userId);
  return { inventory, summary };
}

export async function sellItem(
  userId: string,
  instanceId: string,
  tableChips: number,
) {
  const refunded = await prisma.$transaction(async (tx) => {
    const target = await tx.userItem.findUnique({ where: { id: instanceId } });
    if (!target || target.ownerId !== userId) {
      throw new Error("ITEM_NOT_FOUND");
    }
    if (target.status !== "owned") throw new Error("ITEM_PLEDGED");

    const deleted = await tx.userItem.deleteMany({
      where: { id: instanceId, ownerId: userId, status: "owned" },
    });
    if (deleted.count !== 1) throw new Error("ITEM_PLEDGED");

    const updated = await tx.user.update({
      where: { id: userId },
      data: { points: { increment: target.purchasePrice } },
      select: { points: true },
    });
    await tx.pointsTransaction.create({
      data: {
        userId,
        delta: target.purchasePrice,
        balanceAfter: updated.points,
        type: "item_sell",
      },
    });
    return target.purchasePrice;
  });

  await refreshUserEconomyCache(userId, tableChips);
  const summary = await getUserAssetSummary(userId, tableChips);
  const inventory = await listUserInventory(userId);
  return { refunded, summary, inventory };
}

export async function pledgeItemsForHand(
  userId: string,
  itemInstanceIds: string[],
  roomId: string,
  handId: string,
): Promise<PledgedItemInput[]> {
  const uniqueIds = [...new Set(itemInstanceIds)];
  if (uniqueIds.length === 0) throw new Error("INVALID_PLEDGE_ITEMS");

  return prisma.$transaction(async (tx) => {
    const rows = await tx.userItem.findMany({
      where: { id: { in: uniqueIds }, ownerId: userId, status: "owned" },
    });
    if (rows.length !== uniqueIds.length) throw new Error("ITEM_NOT_AVAILABLE");

    const updated = await tx.userItem.updateMany({
      where: { id: { in: uniqueIds }, ownerId: userId, status: "owned" },
      data: { status: "pledged", pledgedRoomId: roomId, pledgedHandId: handId },
    });
    if (updated.count !== uniqueIds.length) {
      throw new Error("ITEM_NOT_AVAILABLE");
    }

    const ownerNames = new Map<string, string>();
    const ownerIds = [
      ...new Set(
        rows
          .map((row) => row.originalOwnerId)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    ];
    if (ownerIds.length > 0 && typeof tx.user?.findMany === "function") {
      const owners = await tx.user.findMany({
        where: { id: { in: ownerIds } },
        select: { id: true, username: true },
      });
      for (const owner of owners ?? []) {
        if (owner?.id && owner.username) {
          ownerNames.set(owner.id, owner.username);
        }
      }
    }

    const rowById = new Map(rows.map((row) => [row.id, row]));
    const pledged: PledgedItemInput[] = [];
    for (const instanceId of uniqueIds) {
      const row = rowById.get(instanceId);
      if (!row) throw new Error("ITEM_NOT_AVAILABLE");
      const catalogItem = getCatalogItem(row.itemId);
      if (!catalogItem) throw new Error("INVALID_ITEM");
      const originalOwnerId = row.originalOwnerId ?? null;
      const originalOwnerName = originalOwnerId
        ? ownerNames.get(originalOwnerId)
        : undefined;
      pledged.push({
        instanceId: row.id,
        itemId: catalogItem.id,
        name: catalogItem.name,
        icon: catalogItem.icon,
        slot: catalogItem.slot,
        value: row.purchasePrice,
        originalOwnerId,
        ...(originalOwnerName ? { originalOwnerName } : {}),
      });
    }
    return pledged;
  });
}

export async function listAiOwnedItemsForPledge(
  aiUserId: string,
): Promise<AiOwnedItem[]> {
  if (typeof prisma.userItem?.findMany !== "function") return [];
  const rawRows = await prisma.userItem.findMany({
    where: { ownerId: aiUserId, status: "owned" },
    orderBy: [{ purchasePrice: "desc" }, { createdAt: "desc" }],
  });
  const rows = Array.isArray(rawRows) ? (rawRows as UserItemRow[]) : [];
  if (rows.length === 0) return [];

  const ownerNames = new Map<string, string>();
  const ownerIds = [
    ...new Set(
      rows
        .map((row) => row.originalOwnerId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  if (ownerIds.length > 0 && typeof prisma.user?.findMany === "function") {
    const owners = await prisma.user.findMany({
      where: { id: { in: ownerIds } },
      select: { id: true, username: true },
    });
    for (const owner of owners ?? []) {
      if (owner?.id && owner.username) {
        ownerNames.set(owner.id, owner.username);
      }
    }
  }

  const items: AiOwnedItem[] = [];
  for (const row of rows) {
    const catalogItem = getCatalogItem(row.itemId);
    if (!catalogItem) continue;
    const originalOwnerId = row.originalOwnerId ?? null;
    const originalOwnerName = originalOwnerId
      ? ownerNames.get(originalOwnerId)
      : undefined;
    items.push({
      instanceId: row.id,
      itemId: catalogItem.id,
      name: catalogItem.name,
      icon: catalogItem.icon,
      slot: catalogItem.slot,
      purchasePrice: row.purchasePrice,
      originalOwnerId,
      ...(originalOwnerName ? { originalOwnerName } : {}),
    });
  }
  return items;
}

export async function releasePledgedItems(
  instanceIds: string[],
): Promise<number> {
  if (instanceIds.length === 0) return 0;
  if (typeof prisma.userItem?.updateMany !== "function") return 0;
  const result = await prisma.userItem.updateMany({
    where: { id: { in: instanceIds }, status: "pledged" },
    data: { status: "owned", pledgedRoomId: null, pledgedHandId: null },
  });
  return result.count;
}

export async function settlePledgedItems(
  settlements: ItemSettlement[],
): Promise<void> {
  if (settlements.length === 0) return;
  if (typeof prisma.$transaction !== "function") return;
  await prisma.$transaction(async (tx) => {
    const userIds = new Set<string>();
    for (const s of settlements) {
      if (s.action === "transfer" && s.toUserId) {
        userIds.add(s.toUserId);
        userIds.add(s.fromUserId);
      }
    }
    const isAiById = new Map<string, boolean>();
    if (userIds.size > 0 && typeof tx.user?.findMany === "function") {
      const users = await tx.user.findMany({
        where: { id: { in: [...userIds] } },
        select: { id: true, isAi: true },
      });
      for (const user of users ?? []) {
        if (user?.id) isAiById.set(user.id, user.isAi === true);
      }
    }
    const resolveIsAi = (id: string): boolean =>
      isAiById.get(id) === true || isAiUserId(id);

    const aiWinnerIds = new Set<string>();

    for (const s of settlements) {
      if (s.action === "return") {
        await tx.userItem.updateMany({
          where: { id: s.instanceId, status: "pledged" },
          data: { status: "owned", pledgedRoomId: null, pledgedHandId: null },
        });
      } else if (s.action === "transfer") {
        if (!s.toUserId) continue;
        const toIsAi = resolveIsAi(s.toUserId);
        const fromIsAi = resolveIsAi(s.fromUserId);
        let existing: { originalOwnerId?: string | null } | null = null;
        if (typeof tx.userItem.findUnique === "function") {
          existing = await tx.userItem.findUnique({
            where: { id: s.instanceId },
          });
        }
        if (toIsAi) {
          const nextOriginalOwnerId = !fromIsAi
            ? s.fromUserId
            : (existing?.originalOwnerId ?? s.originalOwnerId ?? null);
          await tx.userItem.updateMany({
            where: { id: s.instanceId, status: "pledged" },
            data: {
              ownerId: s.toUserId,
              status: "owned",
              equipped: false,
              pledgedRoomId: null,
              pledgedHandId: null,
              originalOwnerId: nextOriginalOwnerId,
            },
          });
          aiWinnerIds.add(s.toUserId);
        } else {
          await tx.userItem.updateMany({
            where: { id: s.instanceId, status: "pledged" },
            data: {
              ownerId: s.toUserId,
              status: "owned",
              equipped: false,
              pledgedRoomId: null,
              pledgedHandId: null,
              originalOwnerId: null,
            },
          });
        }
      } else if (s.action === "liquidate") {
        await tx.userItem.deleteMany({
          where: { id: s.instanceId, status: "pledged" },
        });
      }
    }

    if (
      typeof tx.userItem.findMany === "function" &&
      typeof tx.userItem.update === "function"
    ) {
      for (const aiId of aiWinnerIds) {
        const ownedRows = await tx.userItem.findMany({
          where: { ownerId: aiId, status: "owned" },
        });
        if (!Array.isArray(ownedRows)) continue;
        const groups = new Map<string, typeof ownedRows>();
        for (const row of ownedRows) {
          const catalogItem = getCatalogItem(row.itemId);
          if (!catalogItem) continue;
          const existingGroup = groups.get(catalogItem.slot);
          if (existingGroup) existingGroup.push(row);
          else groups.set(catalogItem.slot, [row]);
        }
        for (const group of groups.values()) {
          const timeOf = (value: unknown): number =>
            value instanceof Date ? value.getTime() : 0;
          let best = group[0];
          for (const row of group.slice(1)) {
            const updatedDiff =
              timeOf(row.updatedAt) - timeOf(best.updatedAt);
            const newerTie =
              updatedDiff !== 0
                ? updatedDiff > 0
                : timeOf(row.createdAt) > timeOf(best.createdAt);
            if (
              row.purchasePrice > best.purchasePrice ||
              (row.purchasePrice === best.purchasePrice && newerTie)
            ) {
              best = row;
            }
          }
          for (const row of group) {
            const shouldEquip = row.id === best.id;
            if (row.equipped !== shouldEquip) {
              await tx.userItem.update({
                where: { id: row.id },
                data: { equipped: shouldEquip },
              });
            }
          }
        }
      }
    }
  });
}

export async function recoverUnsettledPledgedItems(
  roomId?: string,
): Promise<number> {
  if (typeof prisma.userItem?.updateMany !== "function") return 0;
  const where: { status: string; pledgedRoomId?: string } = {
    status: "pledged",
  };
  if (roomId) where.pledgedRoomId = roomId;
  const result = await prisma.userItem.updateMany({
    where,
    data: { status: "owned", pledgedRoomId: null, pledgedHandId: null },
  });
  return result.count;
}

export async function claimDailyBailout(
  userId: string,
  tableChips: number,
  now: Date = new Date(),
) {
  const amount = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, points: true, isAi: true },
    });
    if (!user) throw new Error("USER_NOT_FOUND");

    const itemCount = await tx.userItem.count({
      where: { ownerId: userId, status: { in: ["owned", "pledged"] } },
    });
    if (
      user.isAi ||
      user.points + tableChips >= BAILOUT_THRESHOLD ||
      itemCount > 0
    ) {
      throw new Error("BAILOUT_NOT_ELIGIBLE");
    }

    const today = beijingDateKey(now);
    const usedToday = await tx.dailyBailout.count({
      where: { userId, beijingDate: today },
    });
    if (usedToday >= BAILOUT_DAILY_LIMIT) {
      throw new Error("BAILOUT_LIMIT_REACHED");
    }

    await tx.dailyBailout.create({
      data: { userId, beijingDate: today, amount: BAILOUT_AMOUNT },
    });
    const maxLiquidPoints = Math.max(0, BAILOUT_THRESHOLD - tableChips);
    const credited = await tx.user.updateMany({
      where: { id: userId, points: { lt: maxLiquidPoints } },
      data: { points: { increment: BAILOUT_AMOUNT } },
    });
    if (credited.count !== 1) throw new Error("BAILOUT_NOT_ELIGIBLE");
    const updated = await tx.user.findUnique({
      where: { id: userId },
      select: { points: true },
    });
    if (!updated) throw new Error("USER_NOT_FOUND");
    await tx.pointsTransaction.create({
      data: {
        userId,
        delta: BAILOUT_AMOUNT,
        balanceAfter: updated.points,
        type: "bailout",
      },
    });
    return BAILOUT_AMOUNT;
  });

  await refreshUserEconomyCache(userId, tableChips);
  const summary = await getUserAssetSummary(userId, tableChips, now);
  const inventory = await listUserInventory(userId);
  return { amount, summary, inventory };
}
