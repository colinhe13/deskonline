import { aiAppearance } from "../ai/appearance.js";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { WebSocketGateway } from "../ws/gateway.js";
import { roomManager } from "./room.manager.js";
import {
  activateBuyInHold,
  addPoints,
  createBuyInHold,
  deductPoints,
  refundBuyInHold,
  settleBuyInHold,
  updateBuyInHoldAmount,
} from "../points/points.service.js";
import { getSeatEconomy } from "../economy/economy.cache.js";
import {
  listAiOwnedItemsForPledge,
  pledgeItemsForHand,
  recoverUnsettledPledgedItems,
  refreshUserEconomyCache,
  releasePledgedItems,
  settlePledgedItems,
} from "../economy/economy.service.js";
import { HandJournal, type ActionOrigin } from "../poker/handJournal.js";
import { PokerEngine, HandResult } from "../poker/engine.js";
import { Room } from "./room.js";
import { chooseAiSeats } from "./aiSeats.js";
import { livekitService } from "../voice/livekit.service.js";
import {
  aiAccountById,
  listAiAccounts,
  findAiAccount,
  isAiUserId,
  listAiAccountOptions,
  pickFreeAi,
} from "../ai/accounts.js";
import { decideAiAction } from "../ai/decision.js";
import { computeThinkDelayMs } from "../ai/humanize/timing.js";
import { shouldAiRevealOnFoldWin } from "../ai/humanize/reveal.js";
import { moodStore } from "../ai/humanize/mood.js";
import {
  tableTalkManager,
  type TableTalkEvent,
} from "../ai/humanize/tableTalk.js";
import { selectAiPledgeItems } from "../ai/pledge.js";
import { analyzeHand } from "../ai/handAnalyzer.js";
import {
  clearHandPlan,
  recordHandPlan,
  type HandStreetPlan,
} from "../ai/handPlan.js";
import { generateAdvice } from "../ai/advice/advice.js";
import { adviceStore } from "../ai/advice/store.js";
import type { AdvicePushPayload } from "../ai/advice/types.js";
import { evolveAiUser } from "../ai/evolution/engine.js";
import { recordAiDecision } from "../ai/stats.js";
import { personaOfUser } from "../ai/personas.js";
import { personaNoteBySlug } from "../ai/profiling/aiNote.js";
import { buildHandRecord } from "../ai/profiling/handRecord.js";
import { profileStore } from "../ai/profiling/store.js";
import { summarizeOpponent } from "../ai/profiling/summarizer.js";
import {
  accumulateHumanHandForLongTerm,
  clearLongTermRoom,
  flushLongTermProfiles,
  getCachedLongTermProfile,
  preloadLongTermProfiles,
  recordLongTermNote,
} from "../ai/profiling/persist.js";
import type { HandRecord } from "../ai/profiling/types.js";
import { evaluateHandForUser } from "../ai/selfreview/evaluate.js";
import {
  accumulateEvaluation,
  clearSelfStatsRoom,
  flushSelfStats,
} from "../ai/selfreview/persist.js";
import { selfReviewStore } from "../ai/selfreview/store.js";
import { buildSummaryDraft } from "../ai/reflection/summary.js";
import { reflectAll } from "../ai/reflection/reflect.js";
import {
  accumulateSummary,
  clearSummariesRoom,
  flushSummaries,
} from "../ai/reflection/store.js";
import { config } from "../config.js";
import {
  ActionOption,
  GameState,
  PlayerActionType,
  PledgedItemInput,
} from "../poker/types.js";
import {
  ChatMessage,
  MAX_CHAT_LENGTH,
  validateChatText,
} from "../ws/protocol.js";

export const SETTLEMENT_WINDOW_MS = 8000;

const addAiPayloadSchema = z.union([
  z.object({ count: z.number().int().positive() }).strict(),
  // 兼容旧客户端的单人请求。
  z
    .object({
      aiUsername: z.string().trim().min(1).max(32),
      seatIndex: z.number().int().min(0).optional(),
    })
    .strict(),
]);

export class LobbyHandler {
  private engines: Map<string, PokerEngine> = new Map();
  // Stable table assets used by the leaderboard. This remains at the last
  // completed-hand boundary while an engine is dealing the next hand.
  private settledTableChipsByRoom: Map<string, Map<string, number>> = new Map();
  // A late response must not consume a later turn of the same AI.
  private aiPending = new Map<string, symbol>();
  // Bumped whenever a room's engine is replaced, invalidating stale timers.
  private engineGeneration: Map<string, number> = new Map();
  // Commands that can race with hand settlement are serialized per room.
  private roomCommandQueues: Map<string, Promise<void>> = new Map();
  // Pending reservations keep their spectator slot for the same 60s window as
  // seated players. The timer is transferred to the seat if activation happens
  // while the user is disconnected.
  private pendingDisconnectTimers: Map<string, ReturnType<typeof setTimeout>> =
    new Map();
  private pendingDisconnectDeadlines: Map<string, number> = new Map();
  private seatDisconnectTimers: Map<string, ReturnType<typeof setTimeout>> =
    new Map();
  private seatDisconnectVersions: Map<string, number> = new Map();
  // Prevents synchronous engine broadcasts from recursively scheduling the
  // same room's disconnected turns.
  private disconnectedActionRooms: Set<string> = new Set();
  // One profile-summary run per room at a time; summaries are fire-and-forget.
  private profilingBusy: Set<string> = new Set();
  // Settled-hand counter per room (the engine restarts at 1 every hand, so
  // the room keeps its own tally for the evolve/flush boundary).
  private roomHandCounts: Map<string, number> = new Map();
  // One self-stats flush + evolution cycle per room at a time.
  private evolutionBusy: Set<string> = new Set();
  // Server-wide settled-hand counter (in-process; reset on restart only
  // shifts the reflection boundary cadence). Drives the global reflection.
  private serverHandCount = 0;
  // Unique hand id per room, used to tag pledged items in the database.
  private roomHandIds: Map<string, string> = new Map();
  // Item settlement persistence in flight after poker:hand_result.
  private pendingItemSettlementPromises: Map<string, Promise<void>> = new Map();

  constructor(private gateway: WebSocketGateway) {}

  private getRoomIdFromPayload(payload: unknown): string {
    const roomId = (payload as { roomId?: unknown } | null)?.roomId;
    return typeof roomId === "string" && roomId.length > 0 ? roomId : "main";
  }

  private findRoomForUser(userId: string): Room | undefined {
    return (
      roomManager.findRoomByPlayer(userId) ??
      roomManager.findRoomByPendingSeatReservation(userId) ??
      roomManager.findRoomBySpectator(userId)
    );
  }

  private async withRoomCommandLock<T>(
    roomId: string,
    command: () => Promise<T>,
  ): Promise<T> {
    const previous = this.roomCommandQueues.get(roomId);
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = (previous ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => current);
    this.roomCommandQueues.set(roomId, tail);

    if (previous) await previous.catch(() => undefined);
    try {
      return await command();
    } finally {
      release();
      if (this.roomCommandQueues.get(roomId) === tail) {
        this.roomCommandQueues.delete(roomId);
      }
    }
  }

  // 只转发同桌临时姿态，不写入牌局、历史或数据库。按实际座位限制广播频率。
  private readonly gazeTimes = new WeakMap<
    Room["seats"][number],
    { time: number; active: boolean }
  >();

  private relayGaze(userId: string, payload: unknown) {
    const room = roomManager.findRoomByPlayer(userId);
    const seat = room?.findSeatByUserId(userId);
    if (
      !room ||
      !seat?.connected ||
      seat.isAi ||
      !payload ||
      typeof payload !== "object"
    )
      return;
    const { roomId, seatIndex, focus, tilt } = payload as Record<string, unknown>;
    if (roomId !== room.id || seatIndex !== seat.index) return;
    // 仅转发主动拖动的俯仰，私牌特写不参与同步。
    if (
      tilt !== undefined &&
      (typeof tilt !== "number" || !Number.isFinite(tilt) || tilt < -0.62 || tilt > 1.35)
    ) return;
    // focus 是相对座号，可落在两个座位之间。null 表示离开第一视角。
    if (
      focus !== null &&
      (typeof focus !== "number" ||
        !Number.isFinite(focus) ||
        focus < 1 ||
        focus > room.settings.maxPlayers - 1)
    )
      return;
    const now = Date.now();
    const last = this.gazeTimes.get(seat);
    // 切回经典桌或进入后台时，最后一次复位不能被上一帧的限频吞掉。
    if (focus === null) {
      if (!last?.active) return;
      last.active = false;
    } else {
      if (last && now - last.time < 60) return;
      this.gazeTimes.set(seat, { time: now, active: true });
    }
    this.gateway.broadcast(
      room.broadcastRecipientIds.filter((id) => id !== userId),
      "room:gaze",
      {
        roomId,
        seatIndex,
        userId,
        focus,
        ...(tilt !== undefined && focus !== null ? { tilt } : {}),
      },
    );
  }

  async handleMessage(
    userId: string,
    username: string,
    type: string,
    payload: unknown,
  ) {
    switch (type) {
      case "room:gaze":
        this.relayGaze(userId, payload);
        break;
      case "room:join":
        await this.handleJoinRoom(userId, username, payload);
        break;
      case "room:confirm":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleConfirmBuyIn(userId, payload),
        );
        break;
      case "room:queue-join":
        await this.withRoomCommandLock(this.getRoomIdFromPayload(payload), () =>
          this.handleQueueJoin(userId, username, payload),
        );
        break;
      case "room:cancel-queue-join":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleCancelQueueJoin(userId),
        );
        break;
      case "room:leave":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleLeaveRoom(userId),
        );
        break;
      case "room:update-settings":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleUpdateSettings(userId, payload),
        );
        break;
      case "room:transfer-host":
        this.handleTransferHost(userId, payload);
        break;
      case "room:move-seat":
        this.handleMoveSeat(userId, payload);
        break;
      case "room:start":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleStartGame(userId),
        );
        break;
      case "poker:action":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handlePokerAction(userId, payload),
        );
        break;
      case "poker:reveal":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleRevealCards(userId),
        );
        break;
      case "poker:advice:request":
        this.handleAdviceRequest(userId);
        break;
      case "reconnect":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleReconnect(userId, username),
        );
        break;
      case "room:list:request":
        this.sendRoomListToUser(userId);
        break;
      case "room:chat:send":
        this.handleChatSend(userId, username, payload);
        break;
      case "ai:add":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleAddAi(userId, payload),
        );
        break;
      case "ai:remove":
        await this.withRoomCommandLock(
          this.findRoomForUser(userId)?.id ?? "main",
          () => this.handleRemoveAi(userId, payload),
        );
        break;
      default:
        break;
    }
  }

  // Chips committed to tables, per user. While an engine runs, its state is
  // authoritative (chips + open bet); otherwise the seat holds the chips.
  getTableChipsByUserId(): Map<string, number> {
    const chips = new Map<string, number>();
    const add = (userId: string, amount: number) => {
      if (amount <= 0) return;
      chips.set(userId, (chips.get(userId) ?? 0) + amount);
    };
    for (const room of roomManager.allRooms()) {
      const engine = this.engines.get(room.id);
      if (engine) {
        for (const p of engine.getState().players) {
          add(p.userId, p.chips + p.bet);
        }
      } else {
        for (const seat of room.seats) {
          if (seat.userId) add(seat.userId, seat.chips);
        }
      }
      for (const reservation of room.pendingSeatReservations) {
        add(reservation.userId, reservation.buyIn);
      }
    }
    return chips;
  }

  // The leaderboard reads only stable snapshots. During a hand, the previous
  // boundary remains authoritative until all settlement work is complete.
  getSettledTableChipsByUserId(): Map<string, number> {
    const chips = new Map<string, number>();
    const add = (userId: string, amount: number) => {
      if (amount <= 0) return;
      chips.set(userId, (chips.get(userId) ?? 0) + amount);
    };

    for (const room of roomManager.allRooms()) {
      if (!this.settledTableChipsByRoom.has(room.id)) {
        this.captureSettledTableChips(room);
      }
      for (const [userId, amount] of this.settledTableChipsByRoom.get(
        room.id,
      ) ?? []) {
        add(userId, amount);
      }
    }
    return chips;
  }

  private captureSettledTableChips(room: Room) {
    const chips = new Map<string, number>();
    const add = (userId: string, amount: number) => {
      if (amount <= 0) return;
      chips.set(userId, (chips.get(userId) ?? 0) + amount);
    };

    for (const seat of room.seats) {
      if (seat.userId) add(seat.userId, seat.chips);
    }
    for (const reservation of room.pendingSeatReservations) {
      add(reservation.userId, reservation.buyIn);
    }
    this.settledTableChipsByRoom.set(room.id, chips);
  }

  private publishSettledLeaderboard(room: Room) {
    this.captureSettledTableChips(room);
    const gateway = this.gateway as unknown as {
      requestLeaderboardRefresh?: () => void;
    };
    gateway.requestLeaderboardRefresh?.();
  }

  private async handlePokerAction(userId: string, payload: unknown) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;
    const seat = room.findSeatByUserId(userId);
    if (
      !seat ||
      !seat.connected ||
      seat.autoManaged ||
      room.pendingLeaveUserIds.includes(userId)
    )
      return;
    const engine = this.engines.get(room.id);
    if (!engine) return;

    const p = payload as {
      action: string;
      amount?: number;
      itemInstanceIds?: unknown;
    };
    if (p.action === "pledge") {
      const rawIds = p.itemInstanceIds;
      const valid =
        Array.isArray(rawIds) &&
        rawIds.length >= 1 &&
        rawIds.every(
          (id) => typeof id === "string" && id.trim().length >= 1,
        );
      if (!valid) {
        this.gateway.sendToUser(userId, "room:error", {
          code: "INVALID_PLEDGE_ITEMS",
          message: "请选择要抵押的物品",
        });
        return;
      }
      if (!engine.canPlayerPledge(userId)) {
        this.gateway.sendToUser(userId, "room:error", {
          code: "NOT_YOUR_TURN",
          message: "当前无法押物下注",
        });
        return;
      }
      const ids = (rawIds as string[]).map((id) => id.trim());
      const handId = this.roomHandIds.get(room.id) ?? `${room.id}-hand`;
      let pledgedItems: PledgedItemInput[];
      try {
        pledgedItems = await pledgeItemsForHand(
          userId,
          ids,
          room.id,
          handId,
        );
      } catch {
        this.gateway.sendToUser(userId, "room:error", {
          code: "ITEM_NOT_AVAILABLE",
          message: "部分物品不可抵押，请刷新背包后重试",
        });
        return;
      }
      const ok = engine.handlePledge(userId, pledgedItems);
      if (!ok) {
        await releasePledgedItems(pledgedItems.map((i) => i.instanceId));
        return;
      }
      await this.safeRefreshSeatEconomy(userId);
      this.sendRoomState(room);
      this.gateway.sendToUser(userId, "economy:updated", {});
      return;
    }
    engine.handleAction(userId, p.action, p.amount);
  }

  // Read-only side channel: advice generation includes an LLM call, so it
  // stays outside the room command lock and never blocks the hand. Only the
  // player whose turn it is may generate; everyone else is rejected and the
  // client falls back to its cached advice.
  private handleAdviceRequest(userId: string) {
    const send = (p: AdvicePushPayload) =>
      this.gateway.sendToUser(userId, "poker:advice:result", p);

    const room = roomManager.findRoomByPlayer(userId);
    const seat = room?.findSeatByUserId(userId);
    if (
      !room ||
      !seat ||
      !seat.connected ||
      seat.autoManaged ||
      room.pendingLeaveUserIds.includes(userId)
    ) {
      send({ ok: false, reason: "not-seated" });
      return;
    }
    const engine = this.engines.get(room.id);
    if (!engine) {
      send({ ok: false, reason: "no-hand" });
      return;
    }
    const state = engine.getState();
    if (state.phase === "showdown" || state.phase === "settled") {
      send({ ok: false, reason: "no-hand" });
      return;
    }
    const current = state.players[state.currentPlayerIndex];
    if (!current || current.userId !== userId) {
      send({ ok: false, reason: "not-your-turn" });
      return;
    }
    if (adviceStore.hasInFlight(room.id, userId)) {
      send({ ok: false, reason: "in-flight" });
      return;
    }

    adviceStore.markInFlight(room.id, userId);
    const roomId = room.id;
    const gen = this.engineGeneration.get(roomId) ?? 0;
    void (async () => {
      try {
        const advice = await generateAdvice(engine, roomId, userId);
        // The engine may have been rebuilt while the LLM was thinking; the
        // decisionPoint belongs to a previous hand then, so drop it.
        if ((this.engineGeneration.get(roomId) ?? -1) !== gen) return;
        send({ ok: true, advice });
      } catch (err) {
        console.error("[advice] generation failed", err);
        send({ ok: false, reason: "no-hand" });
      } finally {
        adviceStore.clearInFlight(roomId, userId);
      }
    })();
  }

  private async handleRevealCards(userId: string) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;
    if (room.pendingLeaveUserIds.includes(userId)) return;
    const engine = this.engines.get(room.id);
    if (!engine) return;
    const revealed = engine.revealCards(userId);
    if (!revealed) return;
    try {
      const handName = engine.getRevealedHandName(userId);
      if (handName && !isAiUserId(userId)) {
        profileStore.attachReveal(
          room.id,
          userId,
          handName,
          engine.getState().handNumber,
        );
      }
    } catch (err) {
      // Profiling must never disturb the reveal broadcast.
      console.error("[profiling] reveal collection failed", err);
    }
  }

  // Identity and timestamps are server-generated; the client only supplies the
  // text. Reserved (queued) users keep their spectator entry, so membership
  // lookup covers them too.
  private handleChatSend(userId: string, username: string, payload: unknown) {
    const room = this.findRoomForUser(userId);
    if (!room) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "NOT_IN_ROOM",
        message: "请先进入房间",
      });
      return;
    }

    const p = payload as { text?: unknown } | null;
    const result = validateChatText(p?.text);
    if (!result.ok) {
      this.gateway.sendToUser(userId, "room:error", {
        code: result.code,
        message:
          result.code === "CHAT_EMPTY"
            ? "消息不能为空"
            : `消息最长 ${MAX_CHAT_LENGTH} 字`,
      });
      return;
    }

    const message: ChatMessage = {
      id: randomUUID(),
      userId,
      username,
      text: result.text,
      sentAt: Date.now(),
    };
    room.broadcast(this.gateway, "room:chat:message", { message });
  }

  // ------------------------------------------------------------------
  // Engine lifecycle
  // ------------------------------------------------------------------

  private bumpGeneration(roomId: string) {
    this.engineGeneration.set(
      roomId,
      (this.engineGeneration.get(roomId) ?? 0) + 1,
    );
  }

  // keepDealer=true reuses the previous dealer (voided hand); otherwise the
  // button advances to the next seat in the rebuilt roster.
  private startEngine(room: Room, keepDealer = false) {
    // Capture before blinds are posted so the snapshot belongs to the hand
    // that just ended, not to the newly started hand.
    this.publishSettledLeaderboard(room);
    const players = room.confirmedSeats().map((s) => ({
      userId: s.userId!,
      username: s.username!,
      seatIndex: s.index,
      chips: s.chips,
      isAi: s.isAi,
    }));

    const dealerIndex = this.resolveDealerIndex(room, players, keepDealer);
    room.dealerSeatIndex = null;

    const handId = randomUUID();
    const engine = new PokerEngine(
      players,
      room.settings.smallBlind,
      room.settings.bigBlind,
      dealerIndex,
      (type, payload) => this.broadcastEngineMessage(room, type, payload),
      (this.roomHandCounts.get(room.id) ?? 0) + 1,
      new HandJournal(handId, room.id),
    );
    // Hydrate seated humans' locked long-term baselines in the background
    // (never blocks the hand start).
    void this.hydrateHumanLongTermProfiles(
      room,
      players
        .filter((p) => !isAiUserId(p.userId))
        .map((p) => ({ userId: p.userId, username: p.username })),
    );

    this.engines.set(room.id, engine);
    this.bumpGeneration(room.id);
    this.roomHandIds.set(room.id, handId);
    adviceStore.clearHand(room.id);
    engine.startHand();
    this.scheduleDisconnectedTurns(room);
  }

  private resolveDealerIndex(
    room: Room,
    players: { seatIndex: number }[],
    keepDealer: boolean,
  ): number {
    if (players.length === 0) return 0;
    const seatIndexes = players.map((p) => p.seatIndex);
    const prevDealerSeat = room.dealerSeatIndex;
    if (prevDealerSeat === null) return 0;
    if (keepDealer && seatIndexes.includes(prevDealerSeat)) {
      return players.findIndex((p) => p.seatIndex === prevDealerSeat);
    }
    const after = seatIndexes.filter((i) => i > prevDealerSeat);
    const nextSeat =
      after.length > 0 ? Math.min(...after) : Math.min(...seatIndexes);
    const idx = players.findIndex((p) => p.seatIndex === nextSeat);
    return idx >= 0 ? idx : 0;
  }

  private destroyEngine(room: Room) {
    const engine = this.engines.get(room.id);
    if (engine) {
      const state = engine.getState();
      room.dealerSeatIndex =
        state.players[state.dealerIndex]?.seatIndex ?? null;
      engine.destroy();
      this.engines.delete(room.id);
    }
    const handId = this.roomHandIds.get(room.id);
    if (handId) clearHandPlan(handId);
    this.aiPending.delete(room.id);
    this.bumpGeneration(room.id);
  }

  private broadcastEngineMessage(room: Room, type: string, payload: unknown) {
    if (type === "poker:update") {
      const p = payload as {
        targetUserId: string;
        state: unknown;
        availableActions: ActionOption[];
      };
      if (isAiUserId(p.targetUserId)) {
        // AI seats have no WS connection; drive their decisions server-side.
        if (p.availableActions.length > 0) {
          this.scheduleAiTurn(room, p.targetUserId);
        }
      } else {
        this.gateway.sendToUser(p.targetUserId, "poker:update", {
          state: p.state,
          availableActions: p.availableActions,
        });
      }
      this.pushSpectatorView(room);
      this.scheduleDisconnectedTurns(room);
    } else if (type === "poker:hand_result") {
      room.broadcast(this.gateway, "poker:hand_result", {
        ...(payload as HandResult),
        displayMs: SETTLEMENT_WINDOW_MS,
      });
      const handResult = payload as HandResult;
      if (handResult.itemSettlements?.length) {
        const settlePromise = settlePledgedItems(handResult.itemSettlements)
          .then(async () => {
            await this.refreshSeatedEconomy(room);
            const nameOf = (id: string | null | undefined): string => {
              if (!id) return "";
              return (
                room.seats.find((seat) => seat.userId === id)?.username ?? id
              );
            };
            for (const s of handResult.itemSettlements ?? []) {
              if (s.action !== "transfer") continue;
              const fromName = nameOf(s.fromUserId);
              const toName = nameOf(s.toUserId);
              if (s.reclaimed === true) {
                this.broadcastSystemChat(
                  room,
                  `🏆 ${toName} 复仇成功！从 ${fromName} 手中原物夺回了 ${s.icon}${s.name}！`,
                );
              } else if (s.toUserId && isAiUserId(s.toUserId)) {
                this.broadcastSystemChat(
                  room,
                  `😈 ${toName} 收下并装备了 ${fromName} 的 ${s.icon}${s.name}，等它下次押上桌再夺回来！`,
                );
              }
            }
            this.publishSettledLeaderboard(room);
            this.sendRoomState(room);
            room.broadcast(this.gateway, "economy:updated", {});
          })
          .catch((err) => {
            console.error("[economy] settle pledged items failed", err);
          });
        this.pendingItemSettlementPromises.set(room.id, settlePromise);
      }
      const engine = this.engines.get(room.id);
      if (engine) {
        // Hand settled: drop the per-hand cross-street memory for this hand.
        const handId = this.roomHandIds.get(room.id);
        if (handId) clearHandPlan(handId);
        const state = engine.getState();
        for (const p of state.players) {
          const seat = room.findSeatByUserId(p.userId);
          if (seat) seat.chips = p.chips;
        }
        // Built once and shared by profiling and AI self-review.
        let record: HandRecord | null = null;
        try {
          record = buildHandRecord(
            engine.getHandHistory(),
            payload as HandResult,
            state.handNumber,
          );
          this.collectHandForProfiling(room, state, record);
        } catch (err) {
          // Profiling must never disturb settlement or the next hand.
          console.error("[profiling] hand collection failed", err);
        }
        try {
          if (record)
            this.collectHandForSelfReview(
              room,
              state,
              record,
              payload as HandResult,
            );
        } catch (err) {
          // Self-review must never disturb settlement or the next hand.
          console.error("[selfreview] hand collection failed", err);
        }
        let foldWinReveal: { userId: string; wasBluff: boolean } | null =
          null;
        try {
          if (
            record &&
            handResult.reason === "fold" &&
            handResult.winners.length === 1 &&
            isAiUserId(handResult.winners[0].userId)
          ) {
            const winnerId = handResult.winners[0].userId;
            const winnerPlayer = state.players.find(
              (p) => p.userId === winnerId,
            );
            if (winnerPlayer && winnerPlayer.cards.length === 2) {
              const analysis = analyzeHand(
                winnerPlayer.cards,
                state.communityCards,
              );
              const evaluation = evaluateHandForUser(
                record,
                winnerId,
                winnerPlayer.cards,
                state.communityCards,
              );
              const wasBluff = evaluation.bluff === "success";
              const potBB = state.pot / Math.max(1, state.bigBlind);
              const shouldReveal = shouldAiRevealOnFoldWin({
                personaSlug: personaOfUser(winnerId)?.slug ?? null,
                strengthTier: analysis?.strengthTier,
                wasBluff,
                potBB,
              });
              if (shouldReveal && engine.revealCards(winnerId)) {
                foldWinReveal = { userId: winnerId, wasBluff };
              }
            }
          }
        } catch (err) {
          // Voluntary reveal is cosmetic and must never disturb settlement.
          console.error("[ai][reveal] fold win reveal failed", err);
        }
        if (record) {
          const count = (this.roomHandCounts.get(room.id) ?? 0) + 1;
          this.roomHandCounts.set(room.id, count);
          try {
            this.maybeAiTableTalk(
              room,
              state,
              record,
              payload as HandResult,
              foldWinReveal,
              count,
            );
          } catch (err) {
            // Table talk must never disturb settlement or the next hand.
            console.error("[ai][tabletalk] failed", err);
          }
          if (count % config.aiProfileFlushEveryHands === 0) {
            void flushLongTermProfiles(room.id).catch((err) =>
              console.error("[profiling] periodic flush failed", err),
            );
          }
          if (count % config.aiEvolveEveryHands === 0) {
            void this.runLearningCycle(room);
          }
          this.serverHandCount += 1;
          if (this.serverHandCount % config.aiReflectEveryHands === 0) {
            void reflectAll().catch((err) => {
              console.error("[ai][reflect] cycle failed", err);
            });
          }
        }
      }
      // Busted humans become unconfirmed (their client shows the rebuy
      // prompt); busted AI seats are handled at the hand boundary.
      let humanBusted = false;
      for (const seat of room.seats) {
        if (seat.userId && seat.confirmed && seat.chips === 0 && !seat.isAi) {
          seat.confirmed = false;
          seat.buyIn = 0;
          humanBusted = true;
        }
      }
      room.autoResume = humanBusted;
      this.aiPending.delete(room.id);
      const gen = this.engineGeneration.get(room.id) ?? 0;
      setTimeout(() => {
        this.handleHandEnd(room, gen).catch((err) => {
          // A settlement failure (e.g. transient DB error) must not leave the
          // room stuck in "playing" with no engine.
          console.error("[lobby] hand settlement failed", err);
          if (!this.engines.get(room.id) && room.status === "playing") {
            room.status = "waiting";
            room.autoResume = true;
            this.sendRoomState(room);
          }
        });
      }, SETTLEMENT_WINDOW_MS);
    }
  }

  private scheduleDisconnectedTurns(room: Room) {
    if (
      !room.seats.some((seat) => seat.userId && !seat.connected && !seat.isAi)
    ) {
      return;
    }
    if (this.disconnectedActionRooms.has(room.id)) return;
    this.disconnectedActionRooms.add(room.id);
    queueMicrotask(() => {
      void this.withRoomCommandLock(room.id, async () => {
        this.driveDisconnectedTurns(room);
      })
        .catch((err) => {
          console.error("[lobby] disconnected turn failed", err);
        })
        .finally(() => {
          this.disconnectedActionRooms.delete(room.id);
        });
    });
  }

  private driveDisconnectedTurns(room: Room) {
    const maxSteps = room.seats.length * 4;
    let steps = 0;

    while (steps < maxSteps) {
      const engine = this.engines.get(room.id);
      if (!engine) return;
      const state = engine.getState();
      if (state.phase === "showdown" || state.phase === "settled") return;

      const current = state.players[state.currentPlayerIndex];
      if (!current) return;
      const seat = room.findSeatByUserId(current.userId);
      if (!seat || seat.connected || seat.isAi) return;

      const actions = engine.getAvailableActionsForPlayer(current.userId);
      const pick =
        actions.find((action) => action.type === "check") ??
        actions.find((action) => action.type === "fold");
      if (!pick) return;

      const applied = engine.handleAction(
        current.userId,
        pick.type,
        pick.amount,
        { source: "disconnect" },
      );
      if (!applied) return;
      steps++;
    }

    if (steps === maxSteps) {
      console.error(`[lobby] disconnected turn limit reached in ${room.id}`);
    }
  }

  // ------------------------------------------------------------------
  // AI turn scheduling
  // ------------------------------------------------------------------

  private scheduleAiTurn(room: Room, userId: string) {
    const roomId = room.id;
    if (this.aiPending.has(roomId)) return;
    const engine = this.engines.get(roomId);
    if (!engine) return;
    const state = engine.getState();
    if (state.phase === "showdown" || state.phase === "settled") return;
    const current = state.players[state.currentPlayerIndex];
    if (!current || current.userId !== userId) return;

    const turn = Symbol(userId);
    this.aiPending.set(roomId, turn);
    const handKey = this.roomHandIds.get(roomId);
    let decision: ActionOrigin["decision"];
    let proposed: HandStreetPlan | undefined;
    // An accepted check may synchronously start the same AI's next street
    // before handleAction returns. Commit before the engine broadcasts it.
    const origin = (
      source: ActionOrigin["source"],
      invalidated?: string,
    ): ActionOrigin => ({
      source,
      decision,
      onApplied(actual) {
        if (handKey)
          recordHandPlan(handKey, userId, {
            ...(invalidated ? { invalidated } : proposed),
            street: actual.street,
            action: actual.action,
          });
      },
    });
    console.info(`[ai] turn scheduled for ${userId}`);

    // Last-resort watchdog: whatever happens inside the LLM path, this turn MUST
    // produce a legal action within a bounded time or the table stalls.
    const watchdog = setTimeout(() => {
      void this.withRoomCommandLock(roomId, async () => {
        const eng = this.engines.get(roomId);
        // A rebuilt engine owns a fresh pending marker; never touch it here.
        if (!eng || eng !== engine) return;
        const st = eng.getState();
        if (st.phase === "showdown" || st.phase === "settled") return;
        if (!this.consumeAiPending(roomId, turn)) return;
        console.warn(`[ai] watchdog forcing fallback action for ${userId}`);
        const me = st.players.find((p) => p.userId === userId);
        const phase = st.phase,
          toCall = me ? Math.max(0, st.currentBet - me.bet) : 0;
        const applied = this.applyFallbackAction(
          eng,
          userId,
          origin("watchdog", "超时接管"),
        );
        if (applied) {
          recordAiDecision({
            username: me?.username ?? userId,
            phase,
            handNo: st.handNumber,
            toCall,
            source: "watchdog",
            failReason: "no_response",
            finalAction: applied,
          });
        }
      }).catch((err) => {
        console.error("[ai] watchdog action failed", err);
      });
    }, config.aiTimeoutMs + 5000);

    const startedAt = Date.now();
    const liveIds = new Set(
      state.players
        .filter((p) => !p.folded && p.userId !== userId)
        .map((p) => p.userId),
    );
    const opponentProfiles = profileStore
      .getViews(roomId)
      .filter((v) => liveIds.has(v.userId));
    decideAiAction(
      state,
      userId,
      engine.getAvailableActionsForPlayer(userId),
      opponentProfiles,
      selfReviewStore.getSelfReview(roomId, userId),
      selfReviewStore.getRecentHands(roomId),
      {
        handKey,
        onDecision(trace, plan) {
          decision = trace;
          proposed = plan;
        },
        mood: moodStore.getMood(roomId, userId),
      },
    )
      .then(async ({ action, amount }) => {
        clearTimeout(watchdog);
        if (config.aiHumanizeDelayEnabled) {
          const delayState = engine.getState();
          const cur = delayState.players.find((p) => p.userId === userId);
          if (
            cur &&
            delayState.phase !== "showdown" &&
            delayState.phase !== "settled"
          ) {
            const toCall = Math.max(0, delayState.currentBet - cur.bet);
            const extraDelayMs = computeThinkDelayMs({
              phase: delayState.phase,
              action,
              toCall,
              pot: delayState.pot,
              chips: cur.chips,
              bigBlind: delayState.bigBlind,
              strengthTier: analyzeHand(cur.cards, delayState.communityCards)
                ?.strengthTier,
              personaSlug: personaOfUser(userId)?.slug ?? null,
              elapsedMs: Date.now() - startedAt,
            });
            if (extraDelayMs > 0) {
              await new Promise((resolve) =>
                setTimeout(resolve, extraDelayMs),
              );
            }
          }
        }
        void this.withRoomCommandLock(roomId, async () => {
          const eng = this.engines.get(roomId);
          // The table may have changed while the LLM was thinking; a rebuilt
          // engine has already rescheduled this AI's turn on its own.
          if (!eng || eng !== engine) return;
          if (!this.consumeAiPending(roomId, turn)) return;
          const st = eng.getState();
          if (st.phase === "showdown" || st.phase === "settled") return;
          const cur = st.players[st.currentPlayerIndex];
          if (!cur || cur.userId !== userId) return;

          if (eng.canPlayerPledge(userId)) {
            let ownedItems: Awaited<
              ReturnType<typeof listAiOwnedItemsForPledge>
            > = [];
            try {
              ownedItems = await listAiOwnedItemsForPledge(userId);
            } catch (err) {
              console.warn("[ai] list owned items for pledge failed", err);
              ownedItems = [];
            }
            if (ownedItems.length > 0) {
              const seatedHumanIds = new Set(
                st.players
                  .filter((p) => !p.isAi)
                  .map((p) => p.userId),
              );
              const toCall = Math.max(0, st.currentBet - cur.bet);
              const selection = selectAiPledgeItems({
                aiUserId: userId,
                personaSlug: personaOfUser(userId)?.slug ?? null,
                action,
                amount,
                toCall,
                aiChips: cur.chips,
                pot: st.pot,
                seatedHumanIds,
                ownedItems,
                strengthTier: analyzeHand(cur.cards, st.communityCards)
                  ?.strengthTier,
              });
              if (selection) {
                let pledgedItems: PledgedItemInput[] | null = null;
                try {
                  const handId =
                    this.roomHandIds.get(roomId) ?? `${roomId}-hand`;
                  pledgedItems = await pledgeItemsForHand(
                    userId,
                    selection.instanceIds,
                    roomId,
                    handId,
                  );
                  const pledgedOk = eng.handlePledge(
                    userId,
                    pledgedItems,
                    origin("ai", "实际改为押物"),
                  );
                  if (pledgedOk) {
                    await this.safeRefreshSeatEconomy(userId);
                    this.sendRoomState(room);
                    const names = pledgedItems
                      .map((i) => `${i.icon}${i.name}`)
                      .join("、");
                    const totalStr = pledgedItems
                      .reduce((sum, i) => sum + i.value, 0)
                      .toLocaleString("en-US");
                    const owners = [
                      ...new Set(
                        pledgedItems
                          .map((i) => i.originalOwnerName)
                          .filter((name): name is string => !!name),
                      ),
                    ].join("、");
                    if (owners) {
                      this.broadcastSystemChat(
                        room,
                        `🔥 ${cur.username} 得意地将夺自 ${owners} 的 ${names}（¥${totalStr}）拍上了牌桌，赢下底池即可原物夺回！`,
                      );
                    } else {
                      this.broadcastSystemChat(
                        room,
                        `🔥 ${cur.username} 将 ${names}（¥${totalStr}）押上了牌桌！`,
                      );
                    }
                    return;
                  }
                  await releasePledgedItems(
                    pledgedItems.map((i) => i.instanceId),
                  );
                } catch (err) {
                  console.warn(
                    "[ai] pledge conversion failed, falling back to action",
                    err,
                  );
                  if (pledgedItems) {
                    try {
                      await releasePledgedItems(
                        pledgedItems.map((i) => i.instanceId),
                      );
                    } catch {
                      // Release is best-effort; startup recovery is the backstop.
                    }
                  }
                }
              }
            }
          }

          if (!eng.handleAction(userId, action, amount, origin("ai"))) {
            const applied = this.applyFallbackAction(
              eng,
              userId,
              origin("rejected", "原动作被拒绝"),
            );
            console.warn(
              `[ai] rejected action ${action}, applied fallback ${applied ?? "none"}`,
            );
          }
        }).catch((err) => {
          console.error("[ai] decision action failed", err);
        });
      })
      .catch((err) => {
        clearTimeout(watchdog);
        console.error("[ai] decision failed", err);
        void this.withRoomCommandLock(roomId, async () => {
          const eng = this.engines.get(roomId);
          if (!eng || eng !== engine) return;
          if (!this.consumeAiPending(roomId, turn)) return;
          this.applyFallbackAction(eng, userId, origin("error", "异常接管"));
        }).catch((lockErr) => {
          console.error("[ai] fallback action failed", lockErr);
        });
      });
  }

  // Atomically claims the pending-AI slot so the decide callback and the
  // watchdog can never both act on the same turn.
  private consumeAiPending(roomId: string, turn: symbol): boolean {
    if (this.aiPending.get(roomId) !== turn) return false;
    this.aiPending.delete(roomId);
    return true;
  }

  // check -> fold -> call -> allin: every branch is legal by construction,
  // so a fallback can never be rejected and stall the hand. Check comes
  // first and fold before call: a timeout must never auto-call a shove.
  private applyFallbackAction(
    eng: PokerEngine,
    userId: string,
    origin: ActionOrigin,
  ): PlayerActionType | undefined {
    const actions = eng.getAvailableActionsForPlayer(userId);
    const pick =
      actions.find((a) => a.type === "check") ||
      actions.find((a) => a.type === "fold") ||
      actions.find((a) => a.type === "call") ||
      actions.find((a) => a.type === "allin");
    if (!pick) return undefined;
    return eng.handleAction(userId, pick.type, pick.amount, origin)
      ? pick.type
      : undefined;
  }

  // Loads persisted long-term profiles for seated humans and locks each as
  // the profile's immutable long-term baseline snapshot for this table.
  private async hydrateHumanLongTermProfiles(
    room: Room,
    targets: { userId: string; username: string }[],
  ): Promise<void> {
    const humans = targets.filter((t) => !isAiUserId(t.userId));
    if (humans.length === 0) return;
    await preloadLongTermProfiles(humans.map((h) => h.userId));
    let attached = false;
    for (const h of humans) {
      const cached = getCachedLongTermProfile(h.userId);
      if (!cached) continue;
      profileStore.attachLongTermBaseline(
        room.id,
        h.userId,
        h.username,
        cached,
      );
      attached = true;
    }
    if (attached) this.broadcastProfiles(room);
  }

  // ------------------------------------------------------------------
  // Opponent profiling
  // ------------------------------------------------------------------

  // Records one settled hand for every seated participant, AI included — AI
  // profiles feed AI-vs-AI mutual reading and are filtered out on the
  // human-facing consumer side (broadcast/snapshot), never in storage.
  // Called synchronously at settlement; the LLM summary runs asynchronously
  // and never blocks the game loop.
  private collectHandForProfiling(
    room: Room,
    state: GameState,
    record: HandRecord,
  ) {
    for (const p of state.players) {
      // Preserve the action in the deal, but do not learn a seat's style
      // from a hand in which the server made decisions on its behalf.
      if (record.actions.some((a) => a.userId === p.userId && a.forced))
        continue;
      profileStore.recordHand(room.id, p.userId, p.username, record);
      if (!isAiUserId(p.userId)) {
        accumulateHumanHandForLongTerm(room.id, p.userId, record);
      }
      if (isAiUserId(p.userId)) {
        // Deterministic persona note instead of an LLM summary: written once
        // at first recording; toView still gates display on aiProfileMinHands.
        const persona = personaOfUser(p.userId);
        const note = persona ? personaNoteBySlug[persona.slug] : undefined;
        if (note && profileStore.getProfile(room.id, p.userId)?.note == null) {
          profileStore.setNote(room.id, p.userId, note);
        }
      }
    }
    // Forget players who already left so views stay bounded and current.
    const keep = this.seatedKeepSet(room);
    profileStore.pruneTo(room.id, keep);
    moodStore.pruneTo(room.id, keep);
    this.broadcastProfiles(room);
    void this.runProfileSummaries(room);
  }

  // Deterministic self-review for every seated AI after a settled hand:
  // recent-hand memory plus each AI's own bluff/c-bet outcomes. Must run
  // before the next startHand clears hole cards; the settlement callback
  // order guarantees that.
  private collectHandForSelfReview(
    room: Room,
    state: GameState,
    record: HandRecord,
    result: HandResult,
  ) {
    selfReviewStore.recordHand(room.id, record);
    for (const p of state.players) {
      if (!isAiUserId(p.userId)) continue;
      if (p.cards.length !== 2) continue;
      const evaluation = evaluateHandForUser(
        record,
        p.userId,
        p.cards,
        state.communityCards,
      );
      selfReviewStore.recordEvaluation(room.id, p.userId, evaluation);
      // Dual write: the table-scoped window above drives same-session image
      // management; this accumulator feeds the cross-match evolution signal.
      accumulateEvaluation(room.id, evaluation);
      // Reflection material: compact self-view summary, no hole cards.
      const draft = buildSummaryDraft(
        state,
        record,
        result,
        p.userId,
        evaluation,
      );
      if (draft) accumulateSummary(room.id, draft);
      const winAmount = result.winners
        .filter((w) => w.userId === p.userId)
        .reduce((sum, w) => sum + w.amount, 0);
      const wonHand = result.winners.some((w) => w.userId === p.userId);
      const opponentWinner = result.winners.find((w) => w.userId !== p.userId);
      const rivalName = opponentWinner
        ? state.players.find((pl) => pl.userId === opponentWinner.userId)
            ?.username
        : undefined;
      moodStore.recordHandOutcome(room.id, p.userId, {
        netBB: (winAmount - p.totalBet) / Math.max(1, state.bigBlind),
        wonHand,
        lostShowdown:
          !wonHand && record.showdownParticipantIds.includes(p.userId),
        rivalName,
        personaSlug: personaOfUser(p.userId)?.slug ?? null,
      });
    }
    const keep = this.seatedKeepSet(room);
    selfReviewStore.pruneTo(room.id, keep);
    moodStore.pruneTo(room.id, keep);
  }

  // Low-frequency, persona-flavoured table talk after settlement: at most one
  // line per hand, ordered by event priority across all participating AIs.
  private maybeAiTableTalk(
    room: Room,
    state: GameState,
    record: HandRecord,
    result: HandResult,
    foldWinReveal: { userId: string; wasBluff: boolean } | null,
    handNo: number,
  ) {
    const bb = Math.max(1, state.bigBlind);
    const potBB = state.pot / bb;
    const priority: Record<TableTalkEvent, number> = {
      bluff_revealed: 0,
      hero_call_win: 1,
      bad_beat_loss: 2,
      monster_win: 3,
      big_fold_win: 4,
    };
    const candidates: {
      priority: number;
      userId: string;
      event: TableTalkEvent;
      rivalName?: string;
    }[] = [];
    for (const p of state.players) {
      if (!isAiUserId(p.userId)) continue;
      if (p.cards.length !== 2) continue;
      const strengthTier = analyzeHand(
        p.cards,
        state.communityCards,
      )?.strengthTier;
      const wonHand = result.winners.some((w) => w.userId === p.userId);
      const atShowdown = record.showdownParticipantIds.includes(p.userId);
      const opponentWinner = result.winners.find((w) => w.userId !== p.userId);
      const rivalName = opponentWinner
        ? state.players.find((pl) => pl.userId === opponentWinner.userId)
            ?.username
        : undefined;
      let event: TableTalkEvent | null = null;
      if (
        foldWinReveal &&
        foldWinReveal.userId === p.userId &&
        foldWinReveal.wasBluff
      ) {
        event = "bluff_revealed";
      } else if (
        wonHand &&
        atShowdown &&
        record.actions.some(
          (a) =>
            a.userId === p.userId &&
            a.action === "call" &&
            (a.street === "flop" ||
              a.street === "turn" ||
              a.street === "river") &&
            a.amount >= bb,
        )
      ) {
        event = "hero_call_win";
      } else if (
        !wonHand &&
        atShowdown &&
        (strengthTier === "monster" || strengthTier === "strong")
      ) {
        event = "bad_beat_loss";
      } else if (wonHand && strengthTier === "monster") {
        event = "monster_win";
      } else if (
        wonHand &&
        result.reason === "fold" &&
        potBB >= 8
      ) {
        event = "big_fold_win";
      }
      if (!event) continue;
      let talkRival = rivalName;
      if (wonHand) {
        const other =
          state.players.find(
            (pl) => pl.userId !== p.userId && !pl.folded,
          ) ?? state.players.find((pl) => pl.userId !== p.userId);
        talkRival = other?.username;
      }
      candidates.push({
        priority: priority[event],
        userId: p.userId,
        event,
        rivalName: talkRival,
      });
    }
    candidates.sort((a, b) => a.priority - b.priority);
    for (const c of candidates) {
      const ai = state.players.find((p) => p.userId === c.userId);
      if (!ai) continue;
      const text = tableTalkManager.maybeSpeak({
        roomId: room.id,
        userId: c.userId,
        personaSlug: personaOfUser(c.userId)?.slug ?? null,
        event: c.event,
        rivalName: c.rivalName,
        handNo,
      });
      if (!text) continue;
      const message: ChatMessage = {
        id: randomUUID(),
        userId: ai.userId,
        username: ai.username,
        text,
        sentAt: Date.now(),
      };
      room.broadcast(this.gateway, "room:chat:message", { message });
      break;
    }
  }

  private seatedKeepSet(room: Room): Set<string> {
    const keep = new Set<string>();
    for (const seat of room.seats) if (seat.userId) keep.add(seat.userId);
    for (const r of room.pendingSeatReservations) keep.add(r.userId);
    return keep;
  }

  // ------------------------------------------------------------------
  // Cross-match learning: self-stats flush + persona evolution
  // ------------------------------------------------------------------

  // Every aiEvolveEveryHands settled hands: flush the pending self-stats
  // increments, then run persona evolution for the seated AIs. Async and
  // fire-and-forget — a DB outage degrades to in-memory-only state and must
  // never disturb the game. One cycle per room at a time (busy lock, same
  // pattern as profilingBusy).
  private async runLearningCycle(room: Room) {
    if (this.evolutionBusy.has(room.id)) return;
    this.evolutionBusy.add(room.id);
    try {
      await this.flushAndEvolveRoom(room.id, this.seatedAiUserIds(room));
    } finally {
      this.evolutionBusy.delete(room.id);
    }
  }

  // Final cycle at teardown: flush whatever the boundary flush hasn't
  // written yet, evolve the AIs that just left, then drop the room's
  // learning state. Runs even when a boundary cycle is in flight (the
  // self-stats flush is increment-safe, the summary flush skips itself
  // while one is in flight; evolution is skipped if the lock is held).
  private async finalizeRoomLearning(roomId: string, aiUserIds: string[]) {
    try {
      await flushSelfStats(roomId);
      await flushSummaries(roomId);
      await flushLongTermProfiles(roomId);
    } catch (err) {
      console.error("[ai][selfstats] final flush failed", err);
    }
    clearSelfStatsRoom(roomId);
    clearSummariesRoom(roomId);
    clearLongTermRoom(roomId);
    this.roomHandCounts.delete(roomId);
    if (this.evolutionBusy.has(roomId)) return;
    this.evolutionBusy.add(roomId);
    try {
      await this.flushAndEvolveRoom(roomId, aiUserIds, { skipFlush: true });
    } finally {
      this.evolutionBusy.delete(roomId);
    }
  }

  private async flushAndEvolveRoom(
    roomId: string,
    aiUserIds: string[],
    opts: { skipFlush?: boolean } = {},
  ) {
    if (!opts.skipFlush) {
      try {
        await flushSelfStats(roomId);
        await flushSummaries(roomId);
      } catch (err) {
        console.error("[ai][selfstats] flush failed", err);
        return;
      }
    }
    for (const userId of aiUserIds) {
      try {
        await evolveAiUser(userId);
      } catch (err) {
        console.error("[ai][evolution] evolve failed", err);
      }
    }
  }

  private seatedAiUserIds(room: Room): string[] {
    return room
      .aiSeats()
      .map((s) => s.userId)
      .filter((u): u is string => !!u);
  }

  // Human-facing feed: AI entries are filtered out so AI-vs-AI mutual
  // reading stays server-internal (leaking it would let humans manipulate
  // the AIs' adaptive reads).
  private broadcastProfiles(room: Room) {
    room.broadcast(this.gateway, "ai:profile:update", {
      profiles: profileStore.getViews(room.id).filter((v) => !v.isAi),
    });
  }

  private broadcastSystemChat(room: Room, text: string) {
    const message: ChatMessage = {
      id: randomUUID(),
      userId: "system",
      username: "牌桌播报",
      text,
      sentAt: Date.now(),
    };
    room.broadcast(this.gateway, "room:chat:message", { message });
  }

  // room:state is the full snapshot (also sent on reconnect); attaching the
  // profile views here lets clients rebuild their profile cache from scratch.
  // Economy info is read from the synchronously-maintained cache so this
  // payload builder stays sync and existing broadcast chains are unaffected.
  private roomStatePayload(room: Room) {
    const detail = room.toDetail();
    const seats = detail.seats.map((seat) => {
      const cached = seat.userId ? getSeatEconomy(seat.userId) : undefined;
      const account =
        seat.isAi && seat.userId ? aiAccountById(seat.userId) : undefined;
      const look = account && aiAppearance(account.username);
      const equipped = cached?.equippedItems ?? [];
      return {
        ...seat,
        avatar: look?.avatar ?? cached?.avatar,
        equippedItems: look
          ? [
              ...equipped,
              ...look.equippedItems.filter(
                (item) => !equipped.some((part) => part.slot === item.slot),
              ),
            ]
          : equipped,
        isBroke: cached?.isBroke ?? false,
      };
    });
    return {
      room: { ...detail, seats },
      // Same human-only filter as broadcastProfiles.
      profiles: profileStore.getViews(room.id).filter((v) => !v.isAi),
      aiOptions: listAiAccountOptions(room),
    };
  }

  private sendRoomState(room: Room) {
    room.broadcast(this.gateway, "room:state", this.roomStatePayload(room));
  }

  private sendRoomStateToUser(room: Room, userId: string) {
    this.gateway.sendToUser(userId, "room:state", this.roomStatePayload(room));
  }

  private async runProfileSummaries(room: Room) {
    const roomId = room.id;
    if (!room.aiSeats().some((s) => s.userId)) return;
    if (this.profilingBusy.has(roomId)) return;

    const eligible = profileStore.listProfiles(roomId).filter(
      (p) =>
        // AI targets get deterministic persona notes, never an LLM summary:
        // the per-hand summary budget stays entirely for humans.
        !isAiUserId(p.userId) &&
        p.stats.hands >= config.aiProfileMinHands &&
        p.handsSinceLastSummary >= config.aiProfileSummaryEvery,
    );
    if (eligible.length === 0) return;

    this.profilingBusy.add(roomId);
    try {
      // Summarize only the stalest player per hand boundary: serial summary
      // calls share the API key with decision calls and stall them.
      const target = eligible.reduce((a, b) =>
        b.handsSinceLastSummary > a.handsSinceLastSummary ? b : a,
      );
      const allProfiles = profileStore.listProfiles(roomId);
      const nameMap = new Map<string, string>(
        allProfiles.map((p) => [p.userId, p.username]),
      );
      const note = await summarizeOpponent(
        target,
        profileStore.getRecentRecords(roomId, target.userId),
        nameMap,
      );
      if (note) {
        profileStore.setNote(roomId, target.userId, note);
        recordLongTermNote(roomId, target.userId, note);
        this.broadcastProfiles(room);
      }
    } catch (err) {
      console.error("[profiling] summary run failed", err);
    } finally {
      this.profilingBusy.delete(roomId);
    }
  }

  // ------------------------------------------------------------------
  // Hand boundary: AI rebuy, seat changes, rebuild
  // ------------------------------------------------------------------

  // Applies queued seat changes at a hand boundary. Returns nothing; callers
  // inspect the room afterwards.
  private async settleSeatChanges(room: Room) {
    // Busted AI seats auto-rebuy at the table minimum; leave when the AI
    // account cannot pay.
    for (const seat of room.seats) {
      const uid = seat.userId;
      if (!uid || !seat.isAi || !seat.confirmed || seat.chips !== 0) continue;
      try {
        await deductPoints(uid, room.settings.minBuyIn);
        room.confirmBuyIn(uid, room.settings.minBuyIn);
      } catch {
        room.removePlayer(uid);
      }
    }

    for (const uid of [...room.pendingLeaveUserIds]) {
      const seat = room.findSeatByUserId(uid);
      if (seat) {
        const chips = seat.chips;
        const holdOperationId = seat.buyInHoldOperationId;
        if (holdOperationId) {
          const settled = await settleBuyInHold(holdOperationId, chips);
          if (!settled) throw new Error("HOLD_SETTLEMENT_FAILED");
        } else if (chips > 0) {
          await addPoints(uid, chips);
        }
        room.removePlayer(uid);
      }
    }
    room.pendingLeaveUserIds = [];
  }

  private async settleActiveHolds(room: Room) {
    for (const seat of room.seats) {
      if (!seat.userId || !seat.buyInHoldOperationId) continue;

      if (seat.confirmed && seat.chips > 0) {
        const updated = await updateBuyInHoldAmount(
          seat.buyInHoldOperationId,
          seat.chips,
        );
        if (!updated) throw new Error("HOLD_UPDATE_FAILED");
      } else {
        const settled = await settleBuyInHold(
          seat.buyInHoldOperationId,
          seat.chips,
        );
        if (!settled) throw new Error("HOLD_SETTLEMENT_FAILED");
        seat.buyInHoldOperationId = null;
      }
    }
  }

  private async safeRefreshSeatEconomy(userId: string) {
    try {
      const tableChips = this.getTableChipsByUserId().get(userId) ?? 0;
      await refreshUserEconomyCache(userId, tableChips);
    } catch (err) {
      console.error("[economy] refresh seat economy failed", err);
    }
  }

  private async refreshSeatedEconomy(room: Room) {
    for (const seat of room.seats) {
      if (seat.userId) {
        await this.safeRefreshSeatEconomy(seat.userId);
      }
    }
  }

  private async activatePendingReservations(room: Room) {
    for (const reservation of [...room.pendingSeatReservations]) {
      const target = room.seats[reservation.seatIndex];
      const targetUnavailable = !target || target.userId !== null;
      if (targetUnavailable) {
        const cancelled = await this.cancelPendingReservation(
          room,
          reservation.userId,
        );
        if (!cancelled) {
          console.error(
            `[lobby] failed to refund unavailable reservation ${reservation.operationId}`,
          );
          continue;
        }
        this.sendQueueError(
          reservation.userId,
          "SEAT_UNAVAILABLE",
          "预约座位已不可用，带入积分已返还",
        );
        continue;
      }

      try {
        const activated = await activateBuyInHold(reservation.operationId);
        if (!activated) throw new Error("HOLD_NOT_FOUND");

        const { seat } = room.activatePendingSeatReservation(
          reservation.userId,
        );
        room.removeSpectator(reservation.userId);
        const pendingDeadline = this.pendingDisconnectDeadlines.get(
          reservation.userId,
        );
        this.clearPendingDisconnectTimer(reservation.userId);
        if (seat.connected) {
          this.sendVoiceToken(
            reservation.userId,
            reservation.username,
            room.id,
          );
        } else {
          this.scheduleSeatDisconnect(
            room,
            reservation.userId,
            pendingDeadline ?? Date.now() + 60_000,
          );
        }
        await this.safeRefreshSeatEconomy(reservation.userId);
        this.gateway.sendToUser(
          reservation.userId,
          "room:queue-join:activated",
          { roomId: room.id, seatIndex: seat.index },
        );
      } catch {
        await refundBuyInHold(reservation.operationId);
        room.removePendingSeatReservation(reservation.userId);
        room.removeSpectator(reservation.userId);
        this.clearPendingDisconnectTimer(reservation.userId);
        this.sendQueueError(
          reservation.userId,
          "QUEUE_JOIN_FAILED",
          "预约未能激活，带入积分已返还",
        );
      }
    }
  }

  private async cancelPendingReservation(room: Room, userId: string) {
    const reservation = room.findPendingSeatReservation(userId);
    if (!reservation) return false;
    const refunded = await refundBuyInHold(reservation.operationId);
    if (!refunded) return false;
    room.removePendingSeatReservation(userId);
    this.clearPendingDisconnectTimer(userId);
    return true;
  }

  private async cancelAllPendingReservations(room: Room) {
    for (const reservation of [...room.pendingSeatReservations]) {
      const cancelled = await this.cancelPendingReservation(
        room,
        reservation.userId,
      );
      if (!cancelled) {
        console.error(
          `[lobby] failed to refund pending reservation ${reservation.operationId}`,
        );
        continue;
      }
      room.removeSpectator(reservation.userId);
      this.sendQueueError(
        reservation.userId,
        "QUEUE_CANCELLED",
        "牌局已结束，预约已取消，带入积分已返还",
      );
    }
  }

  private async handleHandEnd(room: Room, gen: number) {
    return this.withRoomCommandLock(room.id, () =>
      this.handleHandEndUnsafe(room, gen),
    );
  }

  private async handleHandEndUnsafe(room: Room, gen: number) {
    if (this.engineGeneration.get(room.id) !== gen) return;
    const engine = this.engines.get(room.id);
    if (!engine || room.status !== "playing") return;

    this.destroyEngine(room);
    const pendingSettle = this.pendingItemSettlementPromises.get(room.id);
    if (pendingSettle) {
      this.pendingItemSettlementPromises.delete(room.id);
      await pendingSettle;
    }
    await this.settleManagedDisconnectedPlayers(room);
    await this.settleSeatChanges(room);
    if (!room.humanSeats().some((seat) => !seat.confirmed)) {
      room.autoResume = false;
    }
    if (room.seats.some((seat) => seat.buyInHoldOperationId)) {
      await this.settleActiveHolds(room);
    }
    if (room.pendingSeatReservations.length > 0) {
      await this.activatePendingReservations(room);
    }
    await this.refreshSeatedEconomy(room);

    if (!room.hasHuman()) {
      await this.removeAllAi(room);
      room.status = "waiting";
      room.autoResume = false;
      this.publishSettledLeaderboard(room);
      this.sendRoomState(room);
      this.broadcastLobbyList();
      return;
    }

    const needsConfirm =
      room.humanSeats().some((s) => !s.confirmed) || room.autoResume;
    if (needsConfirm) {
      room.status = "waiting";
      room.autoResume = true;
      this.publishSettledLeaderboard(room);
      this.sendRoomState(room);
      this.broadcastLobbyList();
      return;
    }

    const roster = room.confirmedSeats().filter((s) => s.chips > 0);
    if (roster.length < 2) {
      room.status = "waiting";
      room.autoResume = false;
      this.publishSettledLeaderboard(room);
      this.sendRoomState(room);
      this.broadcastLobbyList();
      return;
    }

    room.status = "playing";
    this.startEngine(room);
    this.sendRoomState(room);
  }

  private async settleManagedDisconnectedPlayers(room: Room) {
    for (const seat of [...room.seats]) {
      const userId = seat.userId;
      if (!userId || seat.isAi || seat.connected || !seat.autoManaged) {
        continue;
      }

      const chips = seat.chips;
      const holdOperationId = seat.buyInHoldOperationId;
      if (holdOperationId) {
        const settled = await settleBuyInHold(holdOperationId, chips);
        if (!settled) throw new Error("HOLD_SETTLEMENT_FAILED");
      } else if (chips > 0) {
        await addPoints(userId, chips);
      }

      this.clearSeatDisconnectTimer(userId);
      this.gateway.sendToUser(userId, "voice:disconnect", {});
      room.removePlayer(userId);
    }
  }

  // Removes every AI seat, refunding chips. Enforces "no pure-AI tables".
  private async removeAllAi(room: Room) {
    // Capture before seats are removed: the teardown learning cycle needs
    // the AI roster to run one last evolution per account.
    const aiUserIds = this.seatedAiUserIds(room);
    for (const seat of room.aiSeats()) {
      const uid = seat.userId!;
      const chips = seat.chips;
      room.removePlayer(uid);
      if (chips > 0) await addPoints(uid, chips);
    }
    room.pendingLeaveUserIds = [];
    // Final cross-match flush + evolution before the table-scoped stores are
    // cleared. Fire-and-forget: the stores below are the table-scoped state,
    // independent of the persisted counters.
    void this.finalizeRoomLearning(room.id, aiUserIds).catch((err) => {
      console.error("[ai][learning] teardown cycle failed", err);
    });
    profileStore.clearRoom(room.id);
    selfReviewStore.clearRoom(room.id);
    adviceStore.clearRoom(room.id);
    moodStore.clearRoom(room.id);
    tableTalkManager.clearRoom(room.id);
  }

  // ------------------------------------------------------------------
  // Room join / buy-in / leave
  // ------------------------------------------------------------------

  private async handleJoinRoom(
    userId: string,
    username: string,
    payload: unknown,
  ) {
    const p = payload as { roomId?: string; seatIndex?: number };

    const existing = roomManager.findRoomByPlayer(userId);
    if (existing) {
      if (existing.pendingLeaveUserIds.includes(userId)) {
        this.gateway.sendToUser(userId, "room:error", {
          code: "LEAVE_PENDING",
          message: "当前牌局结束后才能重新入桌",
        });
        return;
      }
      this.gateway.sendToUser(userId, "room:error", {
        code: "ALREADY_IN_ROOM",
        message: "你已在房间中",
      });
      return;
    }

    const targetRoomId = p?.roomId || "main";
    const spectatingRoom = roomManager.findRoomBySpectator(userId);
    if (spectatingRoom) {
      if (spectatingRoom.id === targetRoomId) {
        await this.handleSpectatorJoin(
          userId,
          username,
          spectatingRoom,
          p?.seatIndex,
        );
        return;
      }
      if (spectatingRoom.findPendingSeatReservation(userId)) {
        const cancelled = await this.cancelPendingReservation(
          spectatingRoom,
          userId,
        );
        if (!cancelled) {
          this.sendQueueError(
            userId,
            "REFUND_FAILED",
            "预约退款失败，请稍后重试",
          );
          return;
        }
      }
      spectatingRoom.removeSpectator(userId);
      this.broadcastLobbyList();
      this.sendRoomState(spectatingRoom);
    }

    const room = roomManager.getRoom(targetRoomId);
    if (!room) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "ROOM_NOT_FOUND",
        message: "房间不存在",
      });
      return;
    }

    // Mid-hand or full rooms are entered as a spectator; once the room is
    // back to waiting with a free seat, the spectator seats themselves.
    if (room.status === "playing" || room.isFull) {
      this.enterAsSpectator(userId, username, room);
      return;
    }

    room.addPlayer(userId, username);
    await this.safeRefreshSeatEconomy(userId);
    if (!isAiUserId(userId)) {
      void this.hydrateHumanLongTermProfiles(room, [{ userId, username }]);
    }
    this.broadcastLobbyList();
    this.sendRoomState(room);
    this.sendVoiceToken(userId, username, room.id);
  }

  // A spectator re-joining: sit down when possible, otherwise resend the
  // current snapshot so their view never goes stale.
  private async handleSpectatorJoin(
    userId: string,
    username: string,
    room: Room,
    seatIndex?: number,
  ) {
    if (room.findPendingSeatReservation(userId)) {
      this.sendRoomStateToUser(room, userId);
      this.sendSpectatorSnapshot(userId, room);
      return;
    }
    if (room.status !== "waiting" || room.isFull) {
      this.sendRoomStateToUser(room, userId);
      this.sendSpectatorSnapshot(userId, room);
      return;
    }

    room.removeSpectator(userId);
    room.addPlayer(userId, username);
    if (
      typeof seatIndex === "number" &&
      room.seats[seatIndex]?.userId === null
    ) {
      room.moveSeat(userId, seatIndex);
    }
    await this.safeRefreshSeatEconomy(userId);
    if (!isAiUserId(userId)) {
      void this.hydrateHumanLongTermProfiles(room, [{ userId, username }]);
    }
    this.broadcastLobbyList();
    this.sendRoomState(room);
    this.sendVoiceToken(userId, username, room.id);
  }

  private enterAsSpectator(userId: string, username: string, room: Room) {
    room.addSpectator(userId, username);
    this.broadcastLobbyList();
    this.sendRoomState(room);
    this.sendSpectatorSnapshot(userId, room);
  }

  // Spectators get the observer view only — no hole cards, no actions.
  private sendSpectatorSnapshot(userId: string, room: Room) {
    const engine = this.engines.get(room.id);
    if (!engine) return;
    this.gateway.sendToUser(userId, "poker:update", {
      state: engine.getStateForSpectator(),
      availableActions: [],
    });
  }

  // Every engine update also reaches spectators with a single shared payload.
  private pushSpectatorView(room: Room) {
    if (room.spectators.length === 0) return;
    const engine = this.engines.get(room.id);
    if (!engine) return;
    this.gateway.broadcast(
      room.spectators.map((sp) => sp.userId),
      "poker:update",
      { state: engine.getStateForSpectator(), availableActions: [] },
    );
  }

  private async handleQueueJoin(
    userId: string,
    username: string,
    payload: unknown,
  ): Promise<void> {
    const p =
      (payload as {
        roomId?: unknown;
        seatIndex?: unknown;
        buyIn?: unknown;
      } | null) ?? {};
    const roomId = this.getRoomIdFromPayload(payload);
    const room = roomManager.getRoom(roomId);
    if (!room) {
      this.sendQueueError(userId, "ROOM_NOT_FOUND", "房间不存在");
      return;
    }

    if (roomManager.findRoomBySpectator(userId) !== room) {
      this.sendQueueError(userId, "NOT_SPECTATOR", "请先进入房间观战");
      return;
    }
    if (room.status !== "playing" || !this.engines.has(room.id)) {
      this.sendQueueError(
        userId,
        "GAME_NOT_IN_PROGRESS",
        "当前没有进行中的牌局",
      );
      return;
    }
    if (
      typeof p.seatIndex !== "number" ||
      !room.isValidSeatIndex(p.seatIndex)
    ) {
      this.sendQueueError(userId, "INVALID_SEAT", "座位号无效");
      return;
    }
    if (room.findPendingSeatReservation(userId)) {
      this.sendQueueError(
        userId,
        "PENDING_JOIN_EXISTS",
        "你已经预约了一个座位",
      );
      return;
    }
    if (
      room.isSeatReserved(p.seatIndex) ||
      room.seats[p.seatIndex].userId !== null
    ) {
      this.sendQueueError(userId, "SEAT_TAKEN", "该座位已被占用");
      return;
    }
    if (
      typeof p.buyIn !== "number" ||
      !Number.isInteger(p.buyIn) ||
      p.buyIn < room.settings.minBuyIn ||
      p.buyIn > room.settings.maxBuyIn
    ) {
      this.sendQueueError(
        userId,
        "INVALID_BUYIN",
        `带入金额需在 ${room.settings.minBuyIn} - ${room.settings.maxBuyIn} 之间`,
      );
      return;
    }

    // The operation ID is only an idempotency key. Keep user and room data out
    // of it so UUID-based identities stay within the database column limit.
    const operationId = `midhand:${randomUUID()}`;
    try {
      await createBuyInHold({
        operationId,
        roomId: room.id,
        userId,
        seatIndex: p.seatIndex,
        amount: p.buyIn,
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code !== "INSUFFICIENT_POINTS") {
        console.error("[lobby] createBuyInHold failed", err);
      }
      this.sendQueueError(
        userId,
        code === "INSUFFICIENT_POINTS"
          ? "INSUFFICIENT_POINTS"
          : "QUEUE_JOIN_FAILED",
        code === "INSUFFICIENT_POINTS" ? "积分不足" : "预约入桌失败",
      );
      return;
    }

    try {
      room.addPendingSeatReservation(
        userId,
        username,
        p.seatIndex,
        p.buyIn,
        operationId,
      );
    } catch (err) {
      let refunded = false;
      try {
        refunded = await refundBuyInHold(operationId);
      } catch (refundError) {
        console.error(
          "[lobby] rejected reservation refund failed",
          refundError,
        );
      }
      if (!refunded) {
        console.error(
          `[lobby] failed to refund rejected reservation ${operationId}`,
        );
      }
      const code = err instanceof Error ? err.message : "";
      this.sendQueueError(
        userId,
        code === "PENDING_JOIN_EXISTS" ? code : "SEAT_TAKEN",
        code === "PENDING_JOIN_EXISTS"
          ? "你已经预约了一个座位"
          : "该座位已被占用",
      );
      return;
    }

    this.sendRoomState(room);
    this.broadcastLobbyList();
    this.gateway.sendToUser(userId, "room:queue-join:accepted", {
      roomId: room.id,
      seatIndex: p.seatIndex,
    });
  }

  private async handleCancelQueueJoin(userId: string): Promise<void> {
    const room = roomManager.findRoomByPendingSeatReservation(userId);
    if (!room) {
      this.sendQueueError(
        userId,
        "PENDING_JOIN_NOT_FOUND",
        "没有待激活的座位预约",
      );
      return;
    }
    const reservation = room.findPendingSeatReservation(userId);
    if (!reservation) return;

    try {
      const refunded = await refundBuyInHold(reservation.operationId);
      if (!refunded) {
        this.sendQueueError(
          userId,
          "REFUND_FAILED",
          "预约退款失败，请稍后重试",
        );
        return;
      }
    } catch {
      this.sendQueueError(userId, "REFUND_FAILED", "预约退款失败，请稍后重试");
      return;
    }

    this.clearPendingDisconnectTimer(userId);
    room.removePendingSeatReservation(userId);
    this.sendRoomState(room);
    this.broadcastLobbyList();
    this.gateway.sendToUser(userId, "room:queue-join:cancelled", {
      roomId: room.id,
    });
  }

  private sendQueueError(userId: string, code: string, message: string) {
    this.gateway.sendToUser(userId, "room:error", { code, message });
  }

  private clearPendingDisconnectTimer(userId: string) {
    const timer = this.pendingDisconnectTimers.get(userId);
    if (timer) clearTimeout(timer);
    this.pendingDisconnectTimers.delete(userId);
    this.pendingDisconnectDeadlines.delete(userId);
  }

  private clearSeatDisconnectTimer(userId: string) {
    const timer = this.seatDisconnectTimers.get(userId);
    if (timer) clearTimeout(timer);
    this.seatDisconnectTimers.delete(userId);
    this.seatDisconnectVersions.set(
      userId,
      (this.seatDisconnectVersions.get(userId) ?? 0) + 1,
    );
  }

  private scheduleSeatDisconnect(
    room: Room,
    userId: string,
    deadlineAt = Date.now() + 60_000,
  ) {
    this.clearSeatDisconnectTimer(userId);
    const version = (this.seatDisconnectVersions.get(userId) ?? 0) + 1;
    this.seatDisconnectVersions.set(userId, version);
    const delay = Math.max(0, deadlineAt - Date.now());
    const timer = setTimeout(() => {
      if (this.seatDisconnectVersions.get(userId) !== version) return;
      this.seatDisconnectTimers.delete(userId);
      void this.withRoomCommandLock(room.id, async () => {
        if (this.seatDisconnectVersions.get(userId) !== version) return;
        const currentRoom = roomManager.findRoomByPlayer(userId);
        const seat = currentRoom?.findSeatByUserId(userId);
        if (
          !currentRoom ||
          currentRoom.id !== room.id ||
          !seat ||
          seat.connected
        ) {
          return;
        }

        if (currentRoom.status === "playing" && this.engines.has(room.id)) {
          if (currentRoom.markAutoManaged(userId)) {
            this.sendRoomState(currentRoom);
            this.scheduleDisconnectedTurns(currentRoom);
          }
          return;
        }

        try {
          await this.ejectPlayer(currentRoom, userId);
        } catch (err) {
          console.error("[lobby] disconnect eject failed", err);
        }
      }).catch((err) => {
        console.error("[lobby] seat disconnect timeout failed", err);
      });
    }, delay);
    this.seatDisconnectTimers.set(userId, timer);
  }

  private schedulePendingDisconnect(room: Room, userId: string) {
    this.clearPendingDisconnectTimer(userId);
    const deadlineAt = Date.now() + 60_000;
    this.pendingDisconnectDeadlines.set(userId, deadlineAt);
    const timer = setTimeout(() => {
      this.pendingDisconnectTimers.delete(userId);
      this.pendingDisconnectDeadlines.delete(userId);
      void this.withRoomCommandLock(room.id, async () => {
        const currentRoom = this.findRoomForUser(userId);
        if (!currentRoom) return;

        const reservation = currentRoom.findPendingSeatReservation(userId);
        if (reservation && !reservation.connected) {
          const cancelled = await this.cancelPendingReservation(
            currentRoom,
            userId,
          );
          if (cancelled) {
            currentRoom.removeSpectator(userId);
            this.sendRoomState(currentRoom);
            this.broadcastLobbyList();
          }
          return;
        }
      }).catch((err) => {
        console.error("[lobby] pending disconnect cleanup failed", err);
      });
    }, 60_000);
    this.pendingDisconnectTimers.set(userId, timer);
  }

  private async handleConfirmBuyIn(userId: string, payload: unknown) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;

    const seat = room.findSeatByUserId(userId);
    if (!seat) return;

    if (room.status === "playing") {
      this.gateway.sendToUser(userId, "room:error", {
        code: "GAME_IN_PROGRESS",
        message: "游戏进行中，无法修改带入",
      });
      return;
    }

    const p = payload as { buyIn?: number };
    const buyIn = p?.buyIn ?? 0;
    if (
      !Number.isInteger(buyIn) ||
      buyIn < room.settings.minBuyIn ||
      buyIn > room.settings.maxBuyIn
    ) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "INVALID_BUYIN",
        message: `带入金额需在 ${room.settings.minBuyIn} - ${room.settings.maxBuyIn} 之间`,
      });
      return;
    }

    try {
      if (seat.buyInHoldOperationId) {
        const settled = await settleBuyInHold(
          seat.buyInHoldOperationId,
          seat.chips,
        );
        if (!settled) throw new Error("HOLD_SETTLEMENT_FAILED");
        seat.buyInHoldOperationId = null;
      }
      if (seat.confirmed) {
        // Adjust already-committed chips to the new buy-in.
        const net = buyIn - seat.chips;
        if (net > 0) await deductPoints(userId, net);
        else if (net < 0) await addPoints(userId, -net);
      } else {
        await deductPoints(userId, buyIn);
      }
    } catch {
      this.gateway.sendToUser(userId, "room:error", {
        code: "INSUFFICIENT_POINTS",
        message: "积分不足",
      });
      return;
    }

    room.confirmBuyIn(userId, buyIn);
    this.publishSettledLeaderboard(room);
    await this.safeRefreshSeatEconomy(userId);
    this.sendRoomState(room);
    this.tryResumeGame(room);
  }

  // After a pause (busted rebuy or queued human), resume once every seated
  // human is confirmed with chips.
  private tryResumeGame(room: Room) {
    if (!room.autoResume || room.status !== "waiting") return;
    const confirmed = room.confirmedSeats();
    if (confirmed.length < 2) return;
    if (confirmed.some((s) => s.chips <= 0)) return;
    if (room.humanSeats().some((s) => !s.confirmed)) return;
    room.autoResume = false;
    room.status = "playing";
    this.sendRoomState(room);
    this.startEngine(room);
  }

  private async handleUpdateSettings(userId: string, payload: unknown) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;

    if (room.hostId !== userId) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "NOT_HOST",
        message: "只有房主可以修改设置",
      });
      return;
    }
    if (room.status === "playing") {
      this.gateway.sendToUser(userId, "room:error", {
        code: "GAME_IN_PROGRESS",
        message: "游戏进行中，无法修改设置",
      });
      return;
    }

    const p = payload as {
      maxPlayers?: number;
      smallBlind?: number;
      bigBlind?: number;
      minBuyIn?: number;
      maxBuyIn?: number;
    };

    const maxPlayers = p.maxPlayers ?? room.settings.maxPlayers;
    const smallBlind = p.smallBlind ?? room.settings.smallBlind;
    const bigBlind = p.bigBlind ?? room.settings.bigBlind;
    const minBuyIn = p.minBuyIn ?? room.settings.minBuyIn;
    const maxBuyIn = p.maxBuyIn ?? room.settings.maxBuyIn;

    if (
      maxPlayers < 2 ||
      maxPlayers > 9 ||
      maxPlayers < room.playerCount + room.pendingSeatReservations.length
    ) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "INVALID_SETTINGS",
        message: "人数设置无效",
      });
      return;
    }
    if (smallBlind <= 0 || bigBlind <= smallBlind) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "INVALID_SETTINGS",
        message: "盲注设置无效",
      });
      return;
    }
    if (minBuyIn < bigBlind || maxBuyIn < minBuyIn) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "INVALID_SETTINGS",
        message: "带入范围设置无效",
      });
      return;
    }

    // Changing settings voids every player's committed buy-in; refund them.
    const activeHoldByUser = new Map(
      room.seats
        .filter((seat) => seat.userId && seat.buyInHoldOperationId)
        .map((seat) => [seat.userId!, seat.buyInHoldOperationId!] as const),
    );
    const refunds = room.seats
      .filter((seat) => seat.userId && seat.confirmed)
      .map((seat) => ({ userId: seat.userId!, chips: seat.chips }));
    for (const r of refunds) {
      const holdOperationId = activeHoldByUser.get(r.userId);
      if (holdOperationId) await settleBuyInHold(holdOperationId, r.chips);
      else await addPoints(r.userId, r.chips);
    }
    room.clearConfirmations();

    room.settings = { maxPlayers, smallBlind, bigBlind, minBuyIn, maxBuyIn };

    // AI seats re-confirm automatically at the new minimum buy-in so a
    // settings change never strands them unconfirmed.
    for (const seat of room.aiSeats()) {
      try {
        await deductPoints(seat.userId!, room.settings.minBuyIn);
        room.confirmBuyIn(seat.userId!, room.settings.minBuyIn);
      } catch {
        room.removePlayer(seat.userId!);
      }
    }

    this.publishSettledLeaderboard(room);
    this.broadcastLobbyList();
    this.sendRoomState(room);
  }

  private handleTransferHost(userId: string, payload: unknown) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;

    if (room.hostId !== userId) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "NOT_HOST",
        message: "只有房主可以移交房主",
      });
      return;
    }

    const p = payload as { targetUserId?: string };
    const targetSeat = p?.targetUserId
      ? room.findSeatByUserId(p.targetUserId)
      : undefined;
    if (!targetSeat) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "INVALID_TARGET",
        message: "目标玩家不在房间中",
      });
      return;
    }
    if (targetSeat.isAi) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "INVALID_TARGET",
        message: "不能把房主移交给 AI",
      });
      return;
    }

    room.transferHost(p!.targetUserId!);
    this.sendRoomState(room);
  }

  private handleMoveSeat(userId: string, payload: unknown) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;

    if (room.status === "playing") {
      this.gateway.sendToUser(userId, "room:error", {
        code: "GAME_IN_PROGRESS",
        message: "游戏进行中，无法换座",
      });
      return;
    }

    const p = payload as { seatIndex?: number };
    if (typeof p?.seatIndex !== "number") return;

    if (!room.moveSeat(userId, p.seatIndex)) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "SEAT_TAKEN",
        message: "该座位已被占用",
      });
      return;
    }

    this.sendRoomState(room);
  }

  private async handleStartGame(userId: string) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;

    if (room.hostId !== userId) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "NOT_HOST",
        message: "只有房主可以开始游戏",
      });
      return;
    }
    if (room.status === "playing") return;

    // Buy-in gate: the host must confirm their own buy-in before starting,
    // even when AI seats already satisfy the confirmed-count threshold.
    if (!room.findSeatByUserId(userId)?.confirmed) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "BUY_IN_NOT_CONFIRMED",
        message: "请先确认你的带入再开始游戏",
      });
      return;
    }

    if (room.confirmedCount < 2) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "NOT_ENOUGH_PLAYERS",
        message: "至少需要2名已确认带入的玩家",
      });
      return;
    }

    room.status = "playing";
    room.autoResume = false;
    this.sendRoomState(room);
    this.startEngine(room);
  }

  private async handleLeaveRoom(userId: string) {
    const pendingRoom = roomManager.findRoomByPendingSeatReservation(userId);
    if (pendingRoom) {
      const cancelled = await this.cancelPendingReservation(
        pendingRoom,
        userId,
      );
      if (!cancelled) {
        this.sendQueueError(
          userId,
          "REFUND_FAILED",
          "预约退款失败，请稍后重试",
        );
        return;
      }
      pendingRoom.removeSpectator(userId);
      this.broadcastLobbyList();
      this.sendRoomState(pendingRoom);
      return;
    }

    const spectatingRoom = roomManager.findRoomBySpectator(userId);
    if (spectatingRoom) {
      spectatingRoom.removeSpectator(userId);
      this.broadcastLobbyList();
      this.sendRoomState(spectatingRoom);
      return;
    }

    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;
    if (!isAiUserId(userId)) {
      void flushLongTermProfiles(room.id, userId).catch((err) =>
        console.error("[profiling] leave flush failed", err),
      );
    }

    this.clearSeatDisconnectTimer(userId);
    this.gateway.sendToUser(userId, "voice:disconnect", {});

    const engine = this.engines.get(room.id);
    if (room.status === "playing" && engine) {
      // Last active human leaving mid-hand: void the hand (refund all
      // in-hand bets), settle the leaver and tear the table down instead
      // of letting AI-vs-AI play out.
      const isLastHuman = room
        .humanSeats()
        .every(
          (s) =>
            s.userId === userId || room.pendingLeaveUserIds.includes(s.userId!),
        );
      if (isLastHuman) {
        await this.ejectPlayer(room, userId);
        return;
      }
      if (room.markManualLeave(userId)) {
        engine.foldPlayer(userId);
        this.sendRoomState(room);
      }
      return;
    }

    await this.ejectPlayer(room, userId);
  }

  // Removes a player, settling chips and keeping the system room alive.
  private async ejectPlayer(room: Room, userId: string) {
    try {
      await this.ejectPlayerUnsafe(room, userId);
    } catch (err) {
      console.error("[lobby] ejectPlayer failed", err);
      this.recoverEjectFailure(room);
      throw err;
    }
  }

  // A settlement failure (e.g. transient DB error) must not leave the room
  // stuck in "playing" with no engine — mirrors the handEnd timer fallback.
  private recoverEjectFailure(room: Room) {
    if (this.engines.has(room.id) || room.status !== "playing") return;
    if (room.confirmedCount >= 2) {
      this.sendRoomState(room);
      this.startEngine(room);
    } else {
      room.status = "waiting";
      room.autoResume = true;
      this.sendRoomState(room);
    }
  }

  private async ejectPlayerUnsafe(room: Room, userId: string) {
    this.clearSeatDisconnectTimer(userId);
    const engine = this.engines.get(room.id);
    const state = engine?.getState();
    const wasInHand = !!state && state.players.some((p) => p.userId === userId);
    // Once a hand is settled, seat chips are final (already synced from the
    // engine); voiding would add stale totalBet on top and mint points.
    const handSettled = !!state && state.phase === "settled";

    if (engine && wasInHand && !handSettled) {
      this.voidHandToSeats(room, engine);
    }

    const seat = room.findSeatByUserId(userId);
    const holdOperationId = seat?.buyInHoldOperationId;
    const chips = seat?.chips ?? 0;
    if (holdOperationId) {
      const settled = await settleBuyInHold(holdOperationId, chips);
      if (!settled) throw new Error("HOLD_SETTLEMENT_FAILED");
    }
    const removedChips = room.removePlayer(userId);
    if (!holdOperationId) await addPoints(userId, removedChips);

    if (engine && wasInHand) {
      this.destroyEngine(room);
      await this.settleSeatChanges(room);
      await this.settleActiveHolds(room);
      if (handSettled) await this.activatePendingReservations(room);
      else await this.cancelAllPendingReservations(room);

      if (!room.hasHuman()) {
        await this.removeAllAi(room);
        room.status = "waiting";
        room.autoResume = false;
      } else {
        const needsConfirm =
          room.humanSeats().some((s) => !s.confirmed) || room.autoResume;
        if (needsConfirm) {
          room.status = "waiting";
          room.autoResume = true;
        } else if (room.confirmedCount >= 2) {
          room.status = "playing";
          // A voided hand replays with the same dealer; a settled hand advances.
          this.startEngine(room, !handSettled);
        } else {
          room.status = "waiting";
        }
      }
    } else if (!room.hasHuman()) {
      await this.removeAllAi(room);
      room.status = "waiting";
      room.autoResume = false;
    }

    this.sendRoomState(room);
    this.broadcastLobbyList();
    this.publishSettledLeaderboard(room);
  }

  private voidHandToSeats(room: Room, engine: PokerEngine) {
    const state = engine.getState();
    for (const p of state.players) {
      const seat = room.findSeatByUserId(p.userId);
      if (seat) {
        seat.chips =
          p.chips + Math.max(0, p.totalBet - (p.pledgedValue ?? 0));
      }
    }
    if (state.pledgedItems.length > 0) {
      void recoverUnsettledPledgedItems(room.id)
        .then(() => this.refreshSeatedEconomy(room))
        .catch((err) => {
          console.error("[economy] recover pledged items failed", err);
        });
    }
  }

  handleDisconnect(userId: string) {
    const pendingRoom = roomManager.findRoomByPendingSeatReservation(userId);
    if (pendingRoom) {
      pendingRoom.markPendingDisconnected(userId);
      this.schedulePendingDisconnect(pendingRoom, userId);
      this.sendRoomState(pendingRoom);
      return;
    }

    const spectatingRoom = roomManager.findRoomBySpectator(userId);
    if (spectatingRoom) {
      spectatingRoom.removeSpectator(userId);
      this.broadcastLobbyList();
      this.sendRoomState(spectatingRoom);
      return;
    }

    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;

    const seat = room.findSeatByUserId(userId);
    if (!seat) return;
    if (room.pendingLeaveUserIds.includes(userId)) {
      room.markDisconnected(userId);
      this.sendRoomState(room);
      return;
    }
    if (seat.connected) {
      room.markDisconnected(userId);
      this.scheduleSeatDisconnect(room, userId);
    } else if (!seat.autoManaged && !this.seatDisconnectTimers.has(userId)) {
      this.scheduleSeatDisconnect(room, userId);
    }
    this.sendRoomState(room);
    this.scheduleDisconnectedTurns(room);
  }

  // ------------------------------------------------------------------
  // AI management (any seated player)
  // ------------------------------------------------------------------

  private async handleAddAi(userId: string, payload: unknown) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;

    if (room.isFull) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "ROOM_FULL",
        message: "房间已满，无法添加 AI",
      });
      return;
    }

    const parsed = addAiPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "AI_REQUIRED",
        message: "请选择有效的 AI 人数",
      });
      return;
    }

    const accounts = [];
    let seatIndices: number[];
    if ("count" in parsed.data) {
      const { count } = parsed.data;
      const free = listAiAccounts().filter(
        (account) => !room.findSeatByUserId(account.id),
      );
      seatIndices = chooseAiSeats(room, count);
      if (seatIndices.length !== count || count > free.length) {
        this.gateway.sendToUser(userId, "room:error", {
          code: "AI_NOT_AVAILABLE",
          message: "空位或可用 AI 不足，请重新选择人数",
        });
        return;
      }
      for (let i = 0; i < count; i++) {
        accounts.push(free.splice(randomInt(free.length), 1)[0]);
      }
    } else {
      const configuredAccount = findAiAccount(parsed.data.aiUsername);
      if (!configuredAccount) {
        this.gateway.sendToUser(userId, "room:error", {
          code: "AI_NOT_AVAILABLE",
          message: "该 AI 当前不可添加",
        });
        return;
      }

      const requestedSeat =
        parsed.data.seatIndex !== undefined
          ? room.seats[parsed.data.seatIndex]
          : undefined;
      if (
        parsed.data.seatIndex !== undefined &&
        (!requestedSeat ||
          requestedSeat.userId !== null ||
          room.isSeatReserved(parsed.data.seatIndex))
      ) {
        this.gateway.sendToUser(userId, "room:error", {
          code: "SEAT_TAKEN",
          message: "该座位已被占用",
        });
        return;
      }

      const account = pickFreeAi(room, configuredAccount.username);
      if (!account) {
        this.gateway.sendToUser(userId, "room:error", {
          code: "AI_ALREADY_SEATED",
          message: "该 AI 已在本桌",
        });
        return;
      }

      accounts.push(account);
      seatIndices = parsed.data.seatIndex === undefined
        ? chooseAiSeats(room, 1)
        : [parsed.data.seatIndex];
    }

    const buyIn = room.settings.minBuyIn;
    for (const [index, account] of accounts.entries()) {
      room.addPlayer(
        account.id,
        aiAppearance(account.username)?.name ?? account.username,
        true,
        seatIndices[index],
      );
    }
    const ids = accounts.map((account) => account.id);
    try {
      await deductPoints(ids.length === 1 ? ids[0] : ids, buyIn);
    } catch {
      for (const id of ids) room.removePlayer(id);
      this.gateway.sendToUser(userId, "room:error", {
        code: "AI_INSUFFICIENT_POINTS",
        message: "AI 账号积分不足",
      });
      return;
    }
    for (const id of ids) room.confirmBuyIn(id, buyIn);
    await Promise.all(ids.map((id) => this.safeRefreshSeatEconomy(id)));

    this.publishSettledLeaderboard(room);
    this.broadcastLobbyList();
    this.sendRoomState(room);
    this.tryResumeGame(room);
  }

  private async handleRemoveAi(userId: string, payload: unknown) {
    const room = roomManager.findRoomByPlayer(userId);
    if (!room) return;

    const p = payload as { targetUserId?: string };
    const targetId = p?.targetUserId;
    const seat = targetId ? room.findSeatByUserId(targetId) : undefined;
    if (!seat || !seat.isAi) {
      this.gateway.sendToUser(userId, "room:error", {
        code: "NOT_AI",
        message: "目标不是 AI 玩家",
      });
      return;
    }

    if (room.status === "playing") {
      // Mid-hand removal takes effect once the current hand settles.
      room.queuePendingLeave(targetId!);
      this.sendRoomState(room);
      return;
    }

    const chips = room.removePlayer(targetId!);
    if (chips > 0) await addPoints(targetId!, chips);
    this.publishSettledLeaderboard(room);
    this.broadcastLobbyList();
    this.sendRoomState(room);
  }

  // ------------------------------------------------------------------
  // Misc
  // ------------------------------------------------------------------

  notifyUserEconomyUpdated(userId: string) {
    const room =
      roomManager.findRoomByPlayer(userId) ??
      roomManager.findRoomBySpectator(userId);
    if (!room) return;
    if (room.findSeatByUserId(userId)) {
      this.sendRoomState(room);
    }
  }

  broadcastLobbyList() {
    this.gateway.broadcastAll("room:list", { rooms: roomManager.listRooms() });
  }

  sendRoomListToUser(userId: string) {
    this.gateway.sendToUser(userId, "room:list", {
      rooms: roomManager.listRooms(),
    });
  }

  private async handleReconnect(userId: string, username: string) {
    const room = roomManager.findRoomByPlayer(userId);
    if (room) {
      if (room.pendingLeaveUserIds.includes(userId)) {
        this.gateway.sendToUser(userId, "reconnect:failed", {
          reason: "LEAVE_PENDING",
        });
        return;
      }
      this.clearSeatDisconnectTimer(userId);
      this.clearPendingDisconnectTimer(userId);
      room.markReconnected(userId);
      await this.safeRefreshSeatEconomy(userId);
      this.sendRoomState(room);

      const engine = this.engines.get(room.id);
      if (engine) {
        const state = engine.getStateForPlayer(userId);
        const actions = engine.getAvailableActionsForPlayer(userId);
        this.gateway.sendToUser(userId, "poker:update", {
          state,
          availableActions: actions,
        });
      }

      this.sendVoiceToken(userId, username, room.id);
      this.gateway.sendToUser(userId, "reconnect:success", { roomId: room.id });
      return;
    }

    const spectatingRoom = roomManager.findRoomBySpectator(userId);
    if (spectatingRoom) {
      if (spectatingRoom.findPendingSeatReservation(userId)) {
        this.clearPendingDisconnectTimer(userId);
        spectatingRoom.markPendingReconnected(userId);
      }
      this.sendRoomState(spectatingRoom);
      this.sendSpectatorSnapshot(userId, spectatingRoom);
      this.gateway.sendToUser(userId, "reconnect:success", {
        roomId: spectatingRoom.id,
      });
      return;
    }

    this.gateway.sendToUser(userId, "reconnect:failed", {
      reason: "NO_ACTIVE_ROOM",
    });
  }

  private async sendVoiceToken(
    userId: string,
    username: string,
    roomId: string,
  ) {
    // Voice is optional and disabled by default on the web client. Skip token
    // generation entirely when LiveKit credentials are not configured.
    const voiceService = livekitService as {
      isConfigured?: () => boolean;
    };
    if (
      typeof voiceService.isConfigured === "function" &&
      !voiceService.isConfigured()
    ) {
      return;
    }
    try {
      const roomName = livekitService.getRoomName(roomId);
      const token = await livekitService.generateToken(
        roomName,
        userId,
        username,
      );
      const url = livekitService.getClientUrl();
      this.gateway.sendToUser(userId, "voice:token", { token, url });
    } catch (err) {
      // LiveKit is optional (front-end VOICE_ENABLED=false by default).
      // A missing/invalid LiveKit config must never crash room entry.
      console.error("[voice] failed to issue token", err);
    }
  }
}
