import type { Prisma } from "@prisma/client";
import { prisma } from "../db/client.js";
import type { AiDecisionTrace } from "../ai/stats.js";
import type { HandResult } from "./engine.js";
import type { GameState, PlayerState, StructuredAction } from "./types.js";

type PublicAction = NonNullable<GameState["publicActions"]>[number];

export type ActionOrigin = {
  source:
    | "player"
    | "blind"
    | "disconnect"
    | "leave"
    | "ai"
    | "watchdog"
    | "rejected"
    | "error";
  decision?: AiDecisionTrace;
  onApplied?: (actual: PublicAction) => void;
};

type HandRow = Prisma.PokerHandCreateInput;

async function saveHand(row: HandRow) {
  const { id, actions, board, result, status, endedAt } = row;
  await prisma.pokerHand.upsert({
    where: { id },
    create: row,
    update: { actions, board, result, status, endedAt },
  });
}

// One writer per deal. Full ordered snapshots mean a later write also repairs
// a missing prefix. Coalesce updates while a write is in flight. Never wait
// for analytics storage on the betting path.
export class HandJournal {
  private readonly startedAt = new Date();
  private seats: Prisma.InputJsonArray = [];
  private actions: Prisma.InputJsonObject[] = [];
  private pending?: HandRow;
  private writing?: Promise<void>;
  private endedAt?: Date;
  private result?: Prisma.InputJsonObject;
  private savedCount = 0;
  private revealed: string[] = [];

  constructor(
    private readonly id: string,
    private readonly roomId: string,
    private readonly save = saveHand,
  ) {}

  record(
    state: GameState,
    player: PlayerState,
    action: PublicAction,
    effective: StructuredAction["action"],
    previousBet: number,
    pledged: number,
    origin: ActionOrigin,
  ) {
    if (!this.seats.length)
      this.seats = state.players.map((p) => ({
        userId: p.userId,
        seat: p.seatIndex,
        isAi: !!p.isAi,
        dealer: p.isDealer,
        sb: p.isSmallBlind,
        bb: p.isBigBlind,
        chips: p.chips + p.totalBet - p.pledgedValue,
      }));
    const before = action.streetTotal - action.amount;
    this.actions.push({
      seq: this.actions.length + 1,
      at: new Date().toISOString(),
      ...action,
      effective,
      source: origin.source,
      decision: origin.decision,
      potBefore:
        state.players.reduce((sum, p) => sum + p.totalBet, 0) - action.amount,
      toCall: Math.max(0, previousBet - before),
      chipsAfter: player.chips,
      allIn: player.allIn,
      pledged,
    });
  }

  settle(state: GameState, result: HandResult) {
    this.endedAt = new Date();
    this.result = {
      reason: result.reason,
      winners: result.winners.map(({ userId, amount }) => ({ userId, amount })),
      refunds: result.refunds.map(({ userId, amount }) => ({ userId, amount })),
      pots: state.sidePots.map(({ amount, eligible }) => ({
        amount,
        eligible,
      })),
      items: result.itemSettlements?.map(
        ({ fromUserId, toUserId, value, action, reason }) => ({
          fromUserId,
          toUserId,
          value,
          action,
          reason,
        }),
      ),
      stacks: state.players.map(({ userId, chips }) => ({ userId, chips })),
    };
    this.snapshot(state, "settled");
  }

  reveal(state: GameState, userId: string) {
    this.revealed.push(userId);
    this.snapshot(state, "settled");
  }

  close(state: GameState) {
    if (this.endedAt) return;
    this.endedAt = new Date();
    this.snapshot(state, "void");
  }

  update(state: GameState) {
    if (!this.endedAt && this.actions.length !== this.savedCount)
      this.snapshot(state, "playing");
  }

  private snapshot(state: GameState, status: "playing" | "void" | "settled") {
    this.savedCount = this.actions.length;
    this.pending = {
      id: this.id,
      roomId: this.roomId,
      handNumber: state.handNumber,
      startedAt: this.startedAt,
      endedAt: this.endedAt,
      status,
      smallBlind: state.smallBlind,
      bigBlind: state.bigBlind,
      userIds: state.players.map((p) => p.userId),
      seats: this.seats,
      board: state.communityCards.map(({ rank, suit }) => ({ rank, suit })),
      actions: this.actions.slice(),
      result: this.result && {
        ...this.result,
        voluntaryReveals: this.revealed.slice(),
      },
    };
    if (!this.writing)
      this.writing = Promise.resolve().then(() => this.drain());
  }

  private async drain() {
    let failures = 0;
    while (this.pending) {
      const row = this.pending;
      this.pending = undefined;
      try {
        await this.save(row);
        failures = 0;
      } catch {
        if (++failures >= 4) {
          console.error(
            "[history] failed to persist hand",
            this.id,
            row.status,
          );
          failures = 0;
          continue;
        }
        this.pending ??= row;
        await new Promise((resolve) =>
          setTimeout(resolve, 100 * 5 ** (failures - 1)),
        );
      }
    }
    this.writing = undefined;
  }

  async flush() {
    await this.writing;
  }
}
