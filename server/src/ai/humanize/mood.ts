export type AiMoodState = "calm" | "confident" | "tilted" | "cautious";

export interface AiMoodView {
  state: AiMoodState;
  intensity: 1 | 2 | 3;
  reason: string;
  rivalName?: string;
  handsLeft: number;
}

export interface MoodHandOutcome {
  netBB: number;
  wonHand: boolean;
  lostShowdown: boolean;
  rivalName?: string;
  personaSlug?: string | null;
}

interface InternalMood {
  winStreak: number;
  lossStreak: number;
  streakLossBB: number;
  active: AiMoodView | null;
}

// Lightweight per-room emotional state machine: rare, bounded swings that
// colour edge decisions for a few hands and then naturally fade back to calm.
export class MoodStore {
  private rooms: Map<string, Map<string, InternalMood>> = new Map();

  private getOrCreate(roomId: string, userId: string): InternalMood {
    let roomMap = this.rooms.get(roomId);
    if (!roomMap) {
      roomMap = new Map();
      this.rooms.set(roomId, roomMap);
    }
    let mood = roomMap.get(userId);
    if (!mood) {
      mood = {
        winStreak: 0,
        lossStreak: 0,
        streakLossBB: 0,
        active: null,
      };
      roomMap.set(userId, mood);
    }
    return mood;
  }

  recordHandOutcome(
    roomId: string,
    userId: string,
    outcome: MoodHandOutcome,
  ): AiMoodView | null {
    const mood = this.getOrCreate(roomId, userId);

    // Fade the current mood by one hand first; expired moods clear silently.
    if (mood.active) {
      mood.active.handsLeft -= 1;
      if (mood.active.handsLeft <= 0) mood.active = null;
    }

    if (outcome.wonHand && outcome.netBB > 0) {
      mood.winStreak += 1;
      mood.lossStreak = 0;
      mood.streakLossBB = 0;
    } else if (!outcome.wonHand && outcome.netBB < 0) {
      mood.lossStreak += 1;
      mood.winStreak = 0;
      mood.streakLossBB += Math.abs(outcome.netBB);
    }

    const bigLoss =
      outcome.netBB <= -25 ||
      (mood.lossStreak >= 3 && mood.streakLossBB >= 15);
    const hotWin =
      outcome.netBB >= 20 || mood.winStreak >= 3;

    if (bigLoss) {
      const volatile =
        outcome.personaSlug === "maniac" ||
        outcome.personaSlug === "loose-aggressive";
      if (volatile || outcome.netBB <= -45) {
        const intensity: 1 | 2 | 3 =
          outcome.netBB <= -50 ? 3 : outcome.netBB <= -30 ? 2 : 1;
        const rivalSuffix = outcome.rivalName
          ? `刚输给 ${outcome.rivalName} 大底池`
          : "刚经历大底池失利";
        mood.active = {
          state: "tilted",
          intensity,
          reason: `${rivalSuffix}，情绪略微上头，反击欲偏强`,
          ...(outcome.rivalName ? { rivalName: outcome.rivalName } : {}),
          handsLeft: volatile ? 4 : 3,
        };
      } else {
        mood.active = {
          state: "cautious",
          intensity: 1,
          reason: "刚经历大底池失利，短暂收紧稳住节奏",
          handsLeft: 3,
        };
      }
    } else if (hotWin) {
      const intensity: 1 | 2 =
        outcome.netBB >= 40 || mood.winStreak >= 4 ? 2 : 1;
      mood.active = {
        state: "confident",
        intensity,
        reason: "近期手风顺、气势正盛，更愿意施压争抢边缘底池",
        handsLeft: 3,
      };
    }

    return this.getMood(roomId, userId);
  }

  getMood(roomId: string, userId: string): AiMoodView | null {
    const active = this.rooms.get(roomId)?.get(userId)?.active;
    if (!active || active.state === "calm") return null;
    return { ...active };
  }

  pruneTo(roomId: string, keepUserIds: Set<string>): void {
    const roomMap = this.rooms.get(roomId);
    if (!roomMap) return;
    for (const userId of [...roomMap.keys()]) {
      if (!keepUserIds.has(userId)) roomMap.delete(userId);
    }
    if (roomMap.size === 0) this.rooms.delete(roomId);
  }

  clearRoom(roomId: string): void {
    this.rooms.delete(roomId);
  }
}

export const moodStore = new MoodStore();
