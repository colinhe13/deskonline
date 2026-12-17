import { prisma } from "../../db/client.js";
import { isAiUserId } from "../accounts.js";
import { applyHandToStats, createStats } from "./stats.js";
import { addStats, mergeWithDecay, scaleStats } from "./longTerm.js";
import type { HandRecord, PlayerStats } from "./types.js";

export interface LongTermProfileEntry {
  stats: PlayerStats;
  totalHandsPlayed: number;
  note: string | null;
}

interface PendingEntry {
  delta: PlayerStats;
  handsDelta: number;
  note?: string;
}

interface ProfileRowLike {
  hands: number;
  vpipHands: number;
  pfrHands: number;
  threeBetHands: number;
  threeBetOpps: number;
  postflopAggr: number;
  postflopCalls: number;
  foldToRaiseOpps: number;
  foldToRaiseFolds: number;
  foldToCbetOpps: number;
  foldToCbetFolds: number;
  sawFlopHands: number;
  showdownHands: number;
  totalHandsPlayed: number;
  longTermNote: string | null;
}

// Latest persisted long-term profile per human user, cached process-wide so
// a new table (or a new room) sees a player's history immediately.
const longTermCache = new Map<string, LongTermProfileEntry>();
// Room-scoped increments not yet written to PG. Snapshotted on flush so
// increments arriving mid-flight stay buffered for the next flush.
const pendingByRoom = new Map<string, Map<string, PendingEntry>>();
// Per-room flush serialization so two concurrent flushes cannot double-write
// the same snapshot while still preserving increments that arrive mid-flight.
const flushChains = new Map<string, Promise<void>>();

function statsFromRow(row: ProfileRowLike): PlayerStats {
  const stats = createStats();
  stats.hands = row.hands;
  stats.vpipHands = row.vpipHands;
  stats.pfrHands = row.pfrHands;
  stats.threeBetHands = row.threeBetHands;
  stats.threeBetOpps = row.threeBetOpps;
  stats.postflopAggr = row.postflopAggr;
  stats.postflopCalls = row.postflopCalls;
  stats.foldToRaiseOpps = row.foldToRaiseOpps;
  stats.foldToRaiseFolds = row.foldToRaiseFolds;
  stats.foldToCbetOpps = row.foldToCbetOpps;
  stats.foldToCbetFolds = row.foldToCbetFolds;
  stats.sawFlopHands = row.sawFlopHands;
  stats.showdownHands = row.showdownHands;
  return stats;
}

function cloneEntry(entry: LongTermProfileEntry): LongTermProfileEntry {
  return {
    stats: { ...entry.stats },
    totalHandsPlayed: entry.totalHandsPlayed,
    note: entry.note,
  };
}

// Loads persisted profiles for the given users into the process cache.
// Never throws: DB outages / test doubles without the model degrade to
// whatever the in-memory cache already has.
export async function preloadLongTermProfiles(
  userIds: string[],
): Promise<Map<string, LongTermProfileEntry>> {
  const humanIds = [
    ...new Set(userIds.filter((id) => !!id && !isAiUserId(id))),
  ];
  const result = new Map<string, LongTermProfileEntry>();
  if (humanIds.length === 0) return result;
  try {
    const rows = await prisma.playerPokerProfile.findMany({
      where: { userId: { in: humanIds } },
    });
    for (const row of rows) {
      const entry: LongTermProfileEntry = {
        stats: statsFromRow(row),
        totalHandsPlayed: row.totalHandsPlayed,
        note: row.longTermNote ?? null,
      };
      longTermCache.set(row.userId, entry);
    }
  } catch (err) {
    console.warn("[profiling] long-term preload failed, using cache", err);
  }
  for (const id of humanIds) {
    const cached = longTermCache.get(id);
    if (cached) result.set(id, cloneEntry(cached));
  }
  return result;
}

export function getCachedLongTermProfile(
  userId: string,
): LongTermProfileEntry | null {
  const entry = longTermCache.get(userId);
  if (!entry) return null;
  return cloneEntry(entry);
}

export function accumulateHumanHandForLongTerm(
  roomId: string,
  userId: string,
  record: HandRecord,
): void {
  if (isAiUserId(userId)) return;
  let byUser = pendingByRoom.get(roomId);
  if (!byUser) {
    byUser = new Map();
    pendingByRoom.set(roomId, byUser);
  }
  let entry = byUser.get(userId);
  if (!entry) {
    entry = { delta: createStats(), handsDelta: 0 };
    byUser.set(userId, entry);
  }
  const before = entry.delta.hands;
  applyHandToStats(entry.delta, record, userId);
  if (entry.delta.hands > before) entry.handsDelta += 1;
}

export function recordLongTermNote(
  roomId: string,
  userId: string,
  note: string,
): void {
  if (isAiUserId(userId)) return;
  let byUser = pendingByRoom.get(roomId);
  if (!byUser) {
    byUser = new Map();
    pendingByRoom.set(roomId, byUser);
  }
  let entry = byUser.get(userId);
  if (!entry) {
    entry = { delta: createStats(), handsDelta: 0 };
    byUser.set(userId, entry);
  }
  entry.note = note;
  const cached = longTermCache.get(userId);
  if (cached) cached.note = note;
}

async function flushRoom(
  roomId: string,
  onlyUserId?: string,
): Promise<void> {
  const byUser = pendingByRoom.get(roomId);
  if (!byUser || byUser.size === 0) return;
  const candidates = [...byUser.entries()].filter(([userId, entry]) => {
    if (onlyUserId && userId !== onlyUserId) return false;
    return entry.delta.hands > 0 || entry.handsDelta > 0 || !!entry.note;
  });
  if (candidates.length === 0) return;

  const snapshot = candidates.map(
    ([userId, entry]) =>
      [
        userId,
        {
          delta: { ...entry.delta },
          handsDelta: entry.handsDelta,
          note: entry.note,
        },
      ] as const,
  );

  await Promise.all(
    snapshot.map(async ([userId, flushed]) => {
      try {
        const existing = await prisma.playerPokerProfile.findUnique({
          where: { userId },
        });
        const existingStats = existing ? statsFromRow(existing) : createStats();
        const existingTotal = existing?.totalHandsPlayed ?? 0;
        const existingNote = existing?.longTermNote ?? null;
        const merged = mergeWithDecay(existingStats, flushed.delta);
        const totalHandsPlayed = existingTotal + flushed.handsDelta;
        const longTermNote = flushed.note ?? existingNote ?? null;
        await prisma.playerPokerProfile.upsert({
          where: { userId },
          update: {
            ...merged,
            totalHandsPlayed,
            longTermNote,
          },
          create: {
            userId,
            ...merged,
            totalHandsPlayed,
            longTermNote,
          },
        });
        longTermCache.set(userId, {
          stats: { ...merged },
          totalHandsPlayed,
          note: longTermNote,
        });
        // Only subtract what was actually flushed: increments accumulated
        // while the DB write was in flight stay in the buffer.
        const current = byUser.get(userId);
        if (!current) return;
        current.delta = addStats(
          current.delta,
          scaleStats(flushed.delta, -1),
        );
        current.handsDelta -= flushed.handsDelta;
        if (flushed.note !== undefined && current.note === flushed.note) {
          delete current.note;
        }
        if (
          current.delta.hands <= 0 &&
          current.handsDelta <= 0 &&
          !current.note
        ) {
          byUser.delete(userId);
        }
      } catch (err) {
        // Keep this user's pending increments for the next flush; other
        // users still flush independently.
        console.error("[profiling] long-term flush failed for user", userId, err);
      }
    }),
  );
  if (byUser.size === 0) pendingByRoom.delete(roomId);
}

export async function flushLongTermProfiles(
  roomId: string,
  onlyUserId?: string,
): Promise<void> {
  const prev = flushChains.get(roomId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chain = prev.then(() => gate);
  flushChains.set(roomId, chain);
  await prev;
  try {
    await flushRoom(roomId, onlyUserId);
  } finally {
    release();
    if (flushChains.get(roomId) === chain) flushChains.delete(roomId);
  }
}

export function clearLongTermRoom(roomId: string): void {
  pendingByRoom.delete(roomId);
}

export function resetLongTermProfileStoreForTests(): void {
  longTermCache.clear();
  pendingByRoom.clear();
  flushChains.clear();
}
