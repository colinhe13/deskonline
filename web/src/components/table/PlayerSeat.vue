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
      'can-select': selectable,
      broke: !!seat.isBroke,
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
        <template v-if="showBacks">
          <Card :visible="false" />
          <Card :visible="false" />
        </template>
      </div>

      <div class="seat-box">
        <span v-if="seat.isDealer" class="dealer-btn" title="庄家">D</span>
        <span v-if="seat.isSmallBlind" class="blind-badge sb" title="小盲注"
          >小盲</span
        >
        <span v-if="seat.isBigBlind" class="blind-badge bb" title="大盲注"
          >大盲</span
        >
        <div
          class="avatar"
          :style="avatarStyle"
          title="查看玩家画像"
          @click.stop="$emit('show-profile')"
        >
          {{ seat.username?.charAt(0).toUpperCase() }}
        </div>
        <div class="box-meta">
          <span class="seat-name">
            <span
              class="seat-username"
              :title="seat.username ?? undefined"
              @click.stop="$emit('show-profile')"
            >
              {{ seat.username }}
            </span>
            <span v-if="isHost" class="host-badge">房主</span>
            <span v-if="seat.isAi" class="ai-badge">AI</span>
            <span v-if="isMe" class="me-badge">我</span>
          </span>
          <span class="seat-chips">{{ formatChips(seat.chips) }}</span>
        </div>
      </div>

      <div
        v-if="seat.equippedItems?.length"
        class="equipped-strip"
        aria-label="已穿戴物品"
      >
        <span
          v-for="item in seat.equippedItems"
          :key="item.instanceId"
          class="equipped-item"
          :class="{ stolen: !!item.originalOwnerName }"
          :title="
            item.originalOwnerName
              ? `${item.name}（夺自 ${item.originalOwnerName} · ¥${formatChips(item.price)}）`
              : `${item.name} (¥${formatChips(item.price)})`
          "
        >
          {{ item.icon }}
          <span v-if="item.originalOwnerName" class="stolen-from">
            夺自 {{ item.originalOwnerName }}
          </span>
        </span>
      </div>

      <div v-if="seat.bet > 0" class="seat-bet">
        下注 {{ formatChips(seat.bet) }}
      </div>
      <div v-if="isCurrent" class="thinking-note">
        {{ isMe ? "轮到你" : "思考中" }}
      </div>

      <span v-if="canRemoveAi && seat.pendingLeave" class="pending-leave-badge">
        本手后离场
      </span>
      <div v-if="!seat.confirmed" class="unconfirmed-badge">待确认</div>
      <div v-if="seat.folded" class="fold-badge">弃牌</div>
      <div v-if="seat.allIn" class="allin-badge">ALL IN</div>
      <div v-if="!seat.connected" class="dc-badge">断线</div>
      <div v-if="seat.autoManaged" class="managed-badge">托管</div>
      <div v-if="seat.isBroke" class="broke-badge">吃土中</div>
    </template>
    <template v-else>
      <div
        class="empty-seat"
        :title="selectable ? '点击选择这个座位' : undefined"
      >
        {{ seat.pendingReservation ? "留" : selectable ? "空位 +" : "空位" }}
      </div>
      <span v-if="seat.pendingReservation" class="reservation-badge">
        {{ seat.pendingReservation.username }} 待入座
      </span>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { seatShowsCardBacks } from "../../composables/useTablePresentation";
import type { EquippedItemView } from "../../stores/economy";
import { formatChips } from "../../utils/format";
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
  isSmallBlind?: boolean;
  isBigBlind?: boolean;
  isAi?: boolean;
  pendingLeave?: boolean;
  cards: { rank: string; suit: string }[];
  showBacks?: boolean;
  pendingReservation?: { username: string; seatIndex: number };
  equippedItems?: EquippedItemView[];
  isBroke?: boolean;
}

const props = defineProps<{
  seat: SeatView;
  isHost: boolean;
  isMe: boolean;
  isCurrent: boolean;
  isWinner: boolean;
  canRemoveAi?: boolean;
  selectable?: boolean;
}>();

defineEmits<{ "show-profile": [] }>();

// 与共享展示层共用同一判定：授权牌面优先，只有牌值为空数组时才补两张牌背。
const showBacks = computed(() => seatShowsCardBacks(props.seat));

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #9fb0c6, #7d92ad)",
  "linear-gradient(135deg, #a9bfa4, #87a181)",
  "linear-gradient(135deg, #c6b3a3, #a8917c)",
  "linear-gradient(135deg, #b6acc7, #97889f)",
  "linear-gradient(135deg, #c2bb9f, #a39a7a)",
  "linear-gradient(135deg, #9fb6ba, #7d989d)",
];

const avatarStyle = computed(() => {
  const name = props.seat.username ?? "";
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return {
    background: AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length],
  };
});
</script>

<style scoped>
.player-seat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 96px;
  position: relative;
}
.cards-row {
  display: flex;
  gap: 3px;
  min-height: 50px;
  align-items: center;
}
/* 玩家信息框：圆角，左头像，右上名称、右下筹码 */
.seat-box {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 150px;
  padding: 5px 10px 5px 5px;
  background: var(--surface-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  transition: box-shadow var(--dur-base) var(--ease-out);
}
.current .seat-box {
  border-color: transparent;
  box-shadow:
    0 0 0 2px var(--accent),
    0 0 14px 3px var(--accent-ring);
}
.winner .seat-box {
  border-color: transparent;
  box-shadow:
    0 0 0 2px var(--accent),
    0 4px 14px rgba(30, 28, 24, 0.2);
}
.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
  font-size: 0.95rem;
  flex-shrink: 0;
  cursor: pointer;
}
.box-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  min-width: 0;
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
  color: var(--text-2);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}
.dealer-btn {
  position: absolute;
  top: -5px;
  left: -5px;
  z-index: 2;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--btn-solid);
  color: var(--on-solid);
  font-size: 0.62rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 3px rgba(30, 28, 24, 0.25);
}
.blind-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  z-index: 2;
  padding: 1px 4px;
  border-radius: var(--radius-pill);
  font-size: 0.5rem;
  line-height: 1.25;
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(30, 28, 24, 0.16);
  white-space: nowrap;
}
.blind-badge.sb {
  background: var(--info-soft);
  color: var(--info);
  border: 1px solid var(--info);
}
.blind-badge.bb {
  background: var(--warn-soft);
  color: var(--warn);
  border: 1px solid var(--warn);
}
.seat-bet {
  color: var(--text-2);
  font-size: var(--fs-xs);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.thinking-note {
  color: var(--accent);
  font-size: var(--fs-xs);
}
.empty-seat {
  color: var(--text-3);
  font-size: var(--fs-xs);
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-pill);
  padding: 0.4rem 0.9rem;
  background: var(--surface-glass-soft);
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}
.can-select .empty-seat {
  border-color: var(--accent);
  color: var(--accent);
  border-style: dashed;
}
.reservation-badge {
  color: var(--text-2);
  font-size: 0.58rem;
  white-space: nowrap;
  background: var(--surface-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  padding: 0.08rem 0.35rem;
  box-shadow: var(--shadow-sm);
}
.host-badge {
  background: var(--btn-solid);
  color: var(--on-solid);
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
  color: var(--on-solid);
  font-size: 0.55rem;
  padding: 0 3px;
  border-radius: 3px;
  flex-shrink: 0;
}
.pending-leave-badge {
  position: absolute;
  top: -10px;
  right: -8px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  min-height: 32px;
  font-size: 0.6rem;
  white-space: nowrap;
  color: var(--text-2);
  background: var(--surface-glass);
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
  background: var(--badge-muted);
}
.unconfirmed-badge {
  background: var(--badge-muted-soft);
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
  opacity: 0.55;
}
.equipped-strip {
  display: flex;
  align-items: center;
  gap: 2px;
  max-width: 150px;
  flex-wrap: wrap;
  justify-content: center;
}
.equipped-item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  font-size: 0.8rem;
  line-height: 1;
  border-radius: var(--radius-pill);
  background: var(--surface-glass);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-sm);
}
.equipped-item.stolen {
  width: auto;
  max-width: 150px;
  height: 20px;
  padding: 0 5px;
  gap: 3px;
  border-color: var(--warn);
  background: var(--warn-soft, var(--surface-2));
}
.stolen-from {
  max-width: 82px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.55rem;
  font-weight: 600;
  color: var(--warn);
}
.broke .seat-box {
  border: 1px dashed var(--text-3);
  filter: grayscale(0.65);
}
.broke-badge {
  font-size: 0.6rem;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  color: var(--text-2);
  background: var(--surface-sunken);
  border: 1px dashed var(--border-strong);
}

@media (max-width: 768px) {
  .player-seat {
    min-width: 72px;
    gap: 3px;
  }
  .cards-row {
    min-height: 40px;
    gap: 1px;
  }
  .seat-box {
    max-width: 118px;
    gap: 5px;
    padding: 3px 7px 3px 3px;
  }
  .avatar {
    width: 24px;
    height: 24px;
    font-size: 0.7rem;
  }
  .seat-username {
    font-size: 0.6rem;
  }
  .seat-chips {
    font-size: 0.55rem;
  }
  .host-badge,
  .me-badge,
  .ai-badge {
    font-size: 0.45rem;
    padding: 0 2px;
  }
  .dealer-btn {
    width: 14px;
    height: 14px;
    font-size: 0.5rem;
    top: -4px;
    left: -4px;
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
  .pending-leave-badge {
    padding: 2px 8px;
    font-size: 0.55rem;
  }
}
</style>
