<template>
  <div
    class="player-seat"
    :class="{
      occupied: seat.userId,
      folded: seat.folded,
      current: isCurrent,
      'is-me': isMe,
      winner: isWinner,
      managed: seat.autoManaged,
    }"
  >
    <template v-if="seat.userId">
      <div class="cards-row">
        <Card
          v-for="(card, i) in seat.cards"
          :key="i"
          :card="card"
          :visible="true"
        />
      </div>
      <div class="seat-info">
        <span class="seat-name">
          <span v-if="seat.isDealer" class="dealer-btn">D</span>
          <span
            class="seat-username"
            title="查看玩家画像"
            @click.stop="$emit('show-profile')"
          >
            {{ seat.username }}
          </span>
          <span v-if="isHost" class="host-badge">房主</span>
          <span v-if="seat.isAi" class="ai-badge">AI</span>
          <span v-if="isMe" class="me-badge">我</span>
        </span>
        <span class="seat-chips">{{ seat.chips }}</span>
      </div>
      <div v-if="seat.bet > 0" class="seat-bet">下注 {{ seat.bet }}</div>
      <div v-if="isCurrent" class="thinking-note">思考中</div>
      <span v-if="canRemoveAi && seat.pendingLeave" class="pending-leave-badge">
        本手后离场
      </span>
      <button
        v-else-if="canRemoveAi"
        class="remove-ai-btn"
        title="移除 AI"
        @click.stop="$emit('remove-ai')"
      >
        移除
      </button>
      <div v-if="!seat.confirmed" class="unconfirmed-badge">待确认</div>
      <div v-if="seat.folded" class="fold-badge">弃牌</div>
      <div v-if="seat.allIn" class="allin-badge">ALL IN</div>
      <div v-if="!seat.connected" class="dc-badge">断线</div>
      <div v-if="seat.autoManaged" class="managed-badge">托管</div>
    </template>
    <template v-else>
      <div class="empty-seat">
        {{ seat.pendingReservation ? "留" : "空位" }}
      </div>
      <span v-if="seat.pendingReservation" class="reservation-badge">
        {{ seat.pendingReservation.username }} 待入座
      </span>
    </template>
  </div>
</template>

<script setup lang="ts">
import Card from "./Card.vue";

interface SeatView {
  index: number;
  userId: string | null;
  username: string | null;
  chips: number;
  buyIn: number;
  connected: boolean;
  autoManaged: boolean;
  confirmed: boolean;
  bet: number;
  folded: boolean;
  allIn: boolean;
  isDealer: boolean;
  isAi?: boolean;
  pendingLeave?: boolean;
  cards: { rank: string; suit: string }[];
  pendingReservation?: { username: string; seatIndex: number };
}

defineProps<{
  seat: SeatView;
  isHost: boolean;
  isMe: boolean;
  isCurrent: boolean;
  isWinner: boolean;
  canRemoveAi?: boolean;
}>();

defineEmits<{ "remove-ai": []; "show-profile": [] }>();
</script>

<style scoped>
.player-seat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 74px;
  position: relative;
  padding: 6px 8px;
  border-radius: var(--radius-md);
  border: 1.5px solid transparent;
  transition: border-color var(--dur-base) var(--ease-out);
}
.current {
  border-color: var(--accent);
  background: rgba(255, 255, 255, 0.55);
}
.cards-row {
  display: flex;
  gap: 3px;
  min-height: 50px;
  align-items: center;
}
.seat-info {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  max-width: 104px;
}
.seat-name {
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  min-width: 0;
}
.seat-username {
  min-width: 0;
  flex: 0 1 auto;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
}
.seat-username:hover {
  color: var(--accent);
}
.winner .seat-username {
  color: var(--accent-strong);
}
.winner :deep(.card-front) {
  box-shadow:
    0 0 0 2px var(--accent-ring),
    0 2px 6px rgba(30, 28, 24, 0.2);
}
.seat-chips {
  color: var(--text-3);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}
.seat-bet {
  color: var(--text-2);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}
.thinking-note {
  color: var(--accent);
  font-size: var(--fs-xs);
}
.dealer-btn {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--text);
  color: #fff;
  font-size: 0.6rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.empty-seat {
  color: var(--text-3);
  font-size: var(--fs-xs);
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-pill);
  padding: 0.4rem 0.9rem;
}
.reservation-badge {
  color: var(--text-2);
  font-size: 0.58rem;
  white-space: nowrap;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  padding: 0.08rem 0.35rem;
  box-shadow: var(--shadow-sm);
}
.host-badge {
  background: var(--text);
  color: #fff;
  font-size: 0.55rem;
  padding: 0 3px;
  border-radius: 3px;
  flex-shrink: 0;
}
.ai-badge {
  background: var(--allin-soft);
  color: var(--allin);
  font-size: 0.55rem;
  padding: 0 3px;
  border-radius: 3px;
  flex-shrink: 0;
}
.me-badge {
  background: var(--accent);
  color: #fff;
  font-size: 0.55rem;
  padding: 0 3px;
  border-radius: 3px;
  flex-shrink: 0;
}
.remove-ai-btn {
  position: absolute;
  top: -10px;
  right: -8px;
  z-index: 2;
  padding: 4px 10px;
  min-height: 32px;
  font-size: 0.7rem;
  color: var(--danger);
  background: rgba(255, 255, 255, 0.95);
  border: 1px solid rgba(198, 90, 81, 0.35);
  border-radius: var(--radius-pill);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
}
.pending-leave-badge {
  position: absolute;
  top: -10px;
  right: -8px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  min-height: 32px;
  font-size: 0.6rem;
  white-space: nowrap;
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.95);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  box-shadow: var(--shadow-sm);
}
.fold-badge,
.allin-badge,
.dc-badge,
.managed-badge,
.unconfirmed-badge {
  font-size: 0.6rem;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  color: #fff;
}
.fold-badge {
  background: rgba(38, 41, 46, 0.4);
}
.unconfirmed-badge {
  background: rgba(38, 41, 46, 0.28);
}
.allin-badge {
  background: var(--allin);
}
.dc-badge {
  background: var(--danger);
}
.managed-badge {
  background: var(--warn);
}
.folded {
  opacity: 0.45;
}

@media (max-width: 768px) {
  .player-seat {
    min-width: 54px;
    gap: 2px;
    padding: 4px 5px;
  }
  .cards-row {
    min-height: 40px;
    gap: 1px;
  }
  .seat-info {
    max-width: 78px;
  }
  .seat-username {
    font-size: 0.62rem;
  }
  .host-badge,
  .me-badge,
  .ai-badge {
    font-size: 0.45rem;
    padding: 0 2px;
  }
  .dealer-btn {
    width: 13px;
    height: 13px;
    font-size: 0.5rem;
  }
  .seat-chips {
    font-size: 0.6rem;
  }
  .seat-bet,
  .thinking-note {
    font-size: 0.55rem;
  }
  .empty-seat {
    padding: 0.3rem 0.6rem;
    font-size: 0.6rem;
  }
  .fold-badge,
  .allin-badge,
  .dc-badge,
  .managed-badge,
  .unconfirmed-badge {
    font-size: 0.5rem;
    padding: 0 3px;
  }
  /* Keep the 32px tap target; only tighten text on narrow seats. */
  .remove-ai-btn,
  .pending-leave-badge {
    padding: 2px 8px;
    font-size: 0.55rem;
  }
}
</style>
