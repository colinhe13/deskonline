import { config } from "../../config.js";
import { isAiUserId } from "../accounts.js";
import type {
  HandRecord,
  OpponentProfile,
  PlayerStats,
  ProfileView,
} from "./types.js";
import { applyHandToStats, computeRates, createStats } from "./stats.js";
import { blendProfiles, detectSessionShift } from "./longTerm.js";

export class ProfileStore {
  private rooms = new Map<string, Map<string, OpponentProfile>>();
  private recentRecords = new Map<string, Map<string, HandRecord[]>>();

  recordHand(
    roomId: string,
    userId: string,
    username: string,
    record: HandRecord,
  ): void {
    let profiles = this.rooms.get(roomId);
    if (!profiles) {
      profiles = new Map();
      this.rooms.set(roomId, profiles);
    }
    let profile = profiles.get(userId);
    if (!profile) {
      profile = {
        userId,
        username,
        stats: createStats(),
        note: null,
        handsSinceLastSummary: 0,
        lastUpdatedAt: new Date().toISOString(),
      };
      profiles.set(userId, profile);
    }
    profile.username = username;
    applyHandToStats(profile.stats, record, userId);
    profile.handsSinceLastSummary += 1;
    profile.lastUpdatedAt = new Date().toISOString();

    let recordsByUser = this.recentRecords.get(roomId);
    if (!recordsByUser) {
      recordsByUser = new Map();
      this.recentRecords.set(roomId, recordsByUser);
    }
    const list = recordsByUser.get(userId) ?? [];
    list.push(record);
    while (list.length > config.aiProfileSummaryWindow) list.shift();
    recordsByUser.set(userId, list);
  }

  getProfile(roomId: string, userId: string): OpponentProfile | undefined {
    return this.rooms.get(roomId)?.get(userId);
  }

  // Seats a player with their locked long-term baseline snapshot. Creates the
  // profile entry if the player has no session hands yet (a returning veteran
  // is immediately readable). Never overwrites an existing baseline.
  attachLongTermBaseline(
    roomId: string,
    userId: string,
    username: string,
    baseline: {
      stats: PlayerStats;
      totalHandsPlayed: number;
      note: string | null;
    },
  ): void {
    let profiles = this.rooms.get(roomId);
    if (!profiles) {
      profiles = new Map();
      this.rooms.set(roomId, profiles);
    }
    let profile = profiles.get(userId);
    if (!profile) {
      profile = {
        userId,
        username,
        stats: createStats(),
        note: baseline.note,
        handsSinceLastSummary: 0,
        lastUpdatedAt: new Date().toISOString(),
        longTermBaseline: {
          stats: { ...baseline.stats },
          totalHandsPlayed: baseline.totalHandsPlayed,
          note: baseline.note,
        },
      };
      profiles.set(userId, profile);
      return;
    }
    if (!profile.longTermBaseline) {
      profile.longTermBaseline = {
        stats: { ...baseline.stats },
        totalHandsPlayed: baseline.totalHandsPlayed,
        note: baseline.note,
      };
      if (profile.note == null && baseline.note != null) {
        profile.note = baseline.note;
      }
    }
  }

  // A voluntary reveal can only happen while the just-settled hand is on
  // display, so the user's most recent record is normally the right target.
  // The handNumber check guards the rare case where collection failed for
  // this user and their last record belongs to an earlier hand. Records are
  // shared by reference across seated players, one object per hand, so a
  // single write reaches every observer's history.
  attachReveal(
    roomId: string,
    userId: string,
    handName: string,
    handNumber: number,
  ): void {
    const list = this.recentRecords.get(roomId)?.get(userId);
    if (!list || list.length === 0) return;
    const last = list[list.length - 1];
    if (last.handNumber !== handNumber) return;
    last.revealedHandNames[userId] = handName;
  }

  getRecentRecords(roomId: string, userId: string): HandRecord[] {
    return this.recentRecords.get(roomId)?.get(userId) ?? [];
  }

  setNote(roomId: string, userId: string, note: string): void {
    const profile = this.rooms.get(roomId)?.get(userId);
    if (!profile) return;
    profile.note = note;
    profile.handsSinceLastSummary = 0;
    profile.lastUpdatedAt = new Date().toISOString();
  }

  listProfiles(roomId: string): OpponentProfile[] {
    return [...(this.rooms.get(roomId)?.values() ?? [])];
  }

  getViews(roomId: string): ProfileView[] {
    return this.listProfiles(roomId).map((p) => toView(p));
  }

  clearRoom(roomId: string): void {
    this.rooms.delete(roomId);
    this.recentRecords.delete(roomId);
  }

  // Drop profiles of users who are no longer seated nor queue-reserved, so a
  // long-running table does not accumulate (and broadcast) stale entries.
  pruneTo(roomId: string, keepUserIds: Set<string>): void {
    const profiles = this.rooms.get(roomId);
    if (!profiles) return;
    for (const userId of profiles.keys()) {
      if (!keepUserIds.has(userId)) profiles.delete(userId);
    }
    if (profiles.size === 0) {
      this.clearRoom(roomId);
      return;
    }
    const recordsByUser = this.recentRecords.get(roomId);
    if (recordsByUser) {
      for (const userId of recordsByUser.keys()) {
        if (!keepUserIds.has(userId)) recordsByUser.delete(userId);
      }
    }
  }
}

export function toView(profile: OpponentProfile): ProfileView {
  const baselineStats = profile.longTermBaseline?.stats ?? null;
  const effectiveStats = blendProfiles(baselineStats, profile.stats);
  const effectiveHands = Math.round(effectiveStats.hands);
  const totalHands =
    (profile.longTermBaseline?.totalHandsPlayed ?? 0) + profile.stats.hands;
  const ready = effectiveHands >= config.aiProfileMinHands;
  const stats = ready ? computeRates(effectiveStats) : null;
  const note = ready
    ? (profile.note ?? profile.longTermBaseline?.note ?? null)
    : null;
  const sessionShift = ready
    ? detectSessionShift(baselineStats, profile.stats)
    : null;
  return {
    userId: profile.userId,
    username: profile.username,
    isAi: isAiUserId(profile.userId),
    hands: effectiveHands,
    ...(ready
      ? {
          opportunities: {
            foldToCbet: Math.floor(effectiveStats.foldToCbetOpps),
            foldToRaise: Math.floor(effectiveStats.foldToRaiseOpps),
            wtsd: Math.floor(effectiveStats.sawFlopHands),
            threeBet: Math.floor(effectiveStats.threeBetOpps),
          },
        }
      : {}),
    sessionHands: profile.stats.hands,
    totalHands,
    ready,
    stats,
    note,
    ...(sessionShift ? { sessionShift } : {}),
  };
}

export const profileStore = new ProfileStore();
