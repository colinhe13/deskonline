import { aiAppearance } from "../ai/appearance.js";
import { prisma } from "../db/client.js";
import { BAILOUT_THRESHOLD } from "../economy/catalog.js";

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  isAi: boolean;
  points: number;
  tableChips: number;
  itemsValue: number;
  total: number;
  dailyDelta: number;
  isBroke: boolean;
}

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Start of the current day in Beijing time (UTC+8), independent of the
// server's system timezone.
export function beijingDayStart(now: Date = new Date()): Date {
  const beijingDayMs =
    Math.floor((now.getTime() + BEIJING_OFFSET_MS) / DAY_MS) * DAY_MS;
  return new Date(beijingDayMs - BEIJING_OFFSET_MS);
}

// Total assets = DB points + chips committed to tables + item purchase value.
// Item purchases / sales and bailouts are asset-preserving or income
// transfers, so dailyDelta only counts poker results.
export async function getLeaderboard(
  tableChipsByUser: ReadonlyMap<string, number>,
): Promise<LeaderboardEntry[]> {
  const [users, dailySums, itemGroups] = await Promise.all([
    prisma.user.findMany({
      select: { id: true, username: true, points: true, isAi: true },
    }),
    prisma.pointsTransaction.groupBy({
      by: ["userId"],
      where: {
        createdAt: { gte: beijingDayStart() },
        type: { in: ["buy_in", "refund", "settle"] },
      },
      _sum: { delta: true },
    }),
    typeof prisma.userItem?.groupBy === "function"
      ? prisma.userItem.groupBy({
          by: ["ownerId"],
          where: { status: { in: ["owned", "pledged"] } },
          _sum: { purchasePrice: true },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);

  const deltaByUser = new Map<string, number>();
  for (const row of dailySums) {
    deltaByUser.set(row.userId, row._sum.delta ?? 0);
  }

  const itemSumByUser = new Map<string, number>();
  const itemCountByUser = new Map<string, number>();
  const itemRows = Array.isArray(itemGroups) ? itemGroups : [];
  for (const row of itemRows) {
    const ownerId = "ownerId" in row ? row.ownerId : "";
    if (!ownerId) continue;
    const sum = row._sum?.purchasePrice ?? 0;
    itemSumByUser.set(ownerId, sum);
    const count = row._count?._all ?? 0;
    itemCountByUser.set(ownerId, count);
  }

  const entries = users.map((u) => {
    const tableChips = tableChipsByUser.get(u.id) ?? 0;
    const itemsValue = itemSumByUser.get(u.id) ?? 0;
    const itemCount = itemCountByUser.get(u.id) ?? 0;
    return {
      userId: u.id,
      username: u.isAi
        ? (aiAppearance(u.username)?.name ?? u.username)
        : u.username,
      isAi: u.isAi,
      points: u.points,
      tableChips,
      itemsValue,
      total: u.points + tableChips + itemsValue,
      dailyDelta: deltaByUser.get(u.id) ?? 0,
      isBroke:
        !u.isAi && u.points + tableChips < BAILOUT_THRESHOLD && itemCount === 0,
    };
  });

  entries.sort(
    (a, b) => b.total - a.total || a.username.localeCompare(b.username),
  );
  return entries.map((e, i) => ({ rank: i + 1, ...e }));
}
