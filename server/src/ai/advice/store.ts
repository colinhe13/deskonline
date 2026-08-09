import type { AdviceResult } from "./types.js";

// Per-table advice cache. One entry per player per hand; in-flight markers
// prevent duplicate LLM calls for the same request. Memory-only, same
// lifecycle as the profiling store.
export class AdviceStore {
  private byRoom = new Map<string, Map<string, AdviceResult>>();
  private inFlight = new Set<string>();

  get(roomId: string, userId: string): AdviceResult | undefined {
    return this.byRoom.get(roomId)?.get(userId);
  }

  set(roomId: string, userId: string, result: AdviceResult): void {
    let byUser = this.byRoom.get(roomId);
    if (!byUser) {
      byUser = new Map();
      this.byRoom.set(roomId, byUser);
    }
    byUser.set(userId, result);
  }

  // Every hand starts with a fresh engine, so cached advice never survives a
  // hand boundary.
  clearHand(roomId: string): void {
    this.byRoom.delete(roomId);
  }

  clearRoom(roomId: string): void {
    this.byRoom.delete(roomId);
    for (const key of this.inFlight) {
      if (key.startsWith(`${roomId}:`)) this.inFlight.delete(key);
    }
  }

  hasInFlight(roomId: string, userId: string): boolean {
    return this.inFlight.has(`${roomId}:${userId}`);
  }

  markInFlight(roomId: string, userId: string): void {
    this.inFlight.add(`${roomId}:${userId}`);
  }

  clearInFlight(roomId: string, userId: string): void {
    this.inFlight.delete(`${roomId}:${userId}`);
  }
}

export const adviceStore = new AdviceStore();
