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
      <div class="seat-box">
        <button
          class="avatar"
          type="button"
          :aria-label="'查看 ' + (seat.index + 1) + ' 号位玩家画像'"
          :aria-describedby="'player-name-' + seat.index"
          title="查看玩家画像"
          @click.stop="$emit('show-profile')"
        >
          <Portrait :avatar="seat.avatar" />
        </button>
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

        <span v-if="seat.isDealer" class="dealer-btn" title="庄家">D</span>
        <span v-if="seat.isSmallBlind" class="blind-badge sb" title="小盲注"
          >小盲</span
        >
        <span v-if="seat.isBigBlind" class="blind-badge bb" title="大盲注"
          >大盲</span
        >
      </div>
      <div class="box-meta">
        <span class="seat-name">
          <span
            class="seat-username"
            :id="'player-name-' + seat.index"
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
      <div class="seat-status">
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

        <span
          v-if="canRemoveAi && seat.pendingLeave"
          class="pending-leave-badge"
        >
          本手后离场
        </span>
        <div v-if="!seat.confirmed" class="unconfirmed-badge">待确认</div>
        <div v-if="seat.folded" class="fold-badge">弃牌</div>
        <div v-if="seat.allIn" class="allin-badge">ALL IN</div>
        <div v-if="!seat.connected" class="dc-badge">断线</div>
        <div v-if="seat.autoManaged" class="managed-badge">托管</div>
        <div v-if="seat.isBroke" class="broke-badge">吃土中</div>
      </div>
    </template>
    <template v-else>
      <button
        type="button"
        :disabled="!selectable"
        class="empty-seat"
        :title="selectable ? '点击选择这个座位' : undefined"
      >
        {{ seat.pendingReservation ? "留" : selectable ? "空位 +" : "空位" }}
      </button>
      <span v-if="seat.pendingReservation" class="reservation-badge">
        {{ seat.pendingReservation.username }} 待入座
      </span>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { seatShowsCardBacks } from "../../composables/useTablePresentation";
import Portrait from "../common/Portrait.vue";
import type { Avatar, EquippedItemView } from "../../stores/economy";
import { formatChips } from "../../utils/format";
import Card from "./Card.vue";

interface SeatView {
  avatar?: Avatar;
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
</script>

<style scoped>
.player-seat {
  --card-face: white;
  --card-red: #e13854;
  --card-red-alt: #de314e;
  --card-black: #102e4a;
  --portrait-size: clamp(39px, min(6cqw, 10cqh), 68px);
  --tag: clamp(12px, min(1.75cqw, 2.6cqh), 16px);
  position: relative;
  display: flex;
  align-items: center;
  flex-direction: column;
  width: calc(var(--portrait-size) * 2.1);
  text-align: center;
  line-height: 1.16;
  white-space: nowrap;
  color: white;
  font-size: var(--tag);
  font-weight: 700;
  text-shadow: 0 1px 3px #00264272;
}
.seat-box,
.seat-name,
.cards-row,
.seat-status,
.equipped-strip {
  display: flex;
  align-items: center;
  justify-content: center;
}
.seat-box {
  position: relative;
  min-height: var(--portrait-size);
}
.avatar {
  position: relative;
  background: none;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 50%;
  transition: transform 0.18s;
}
.avatar:is(:hover, :focus-visible) {
  transform: scale(1.08);
}
.portrait {
  box-shadow:
    0 0 0 2.5px white,
    0 5px 12px #0625444d;
}
.cards-row {
  margin-left: -3px;
  align-self: end;
  transform: translateY(1px);
}
.cards-row:empty {
  display: none;
}
.cards-row :deep(.card) {
  width: calc(var(--portrait-size) * 0.52);
  height: calc(var(--portrait-size) * 0.74);
  filter: drop-shadow(0 2px 2px #04203e55);
  border-radius: 4px;
}
.cards-row :deep(.card:first-child) {
  transform: rotate(-6deg);
}
.cards-row :deep(.card:last-child) {
  transform: rotate(7deg);
}
.cards-row :deep(.card-face-down) {
  width: calc(var(--portrait-size) * 0.39);
  height: calc(var(--portrait-size) * 0.57);
}
.cards-row :deep(.card-face-down + .card-face-down) {
  margin-left: calc(var(--portrait-size) * -0.19);
}
.cards-row :deep(.card-rank) {
  font-size: calc(var(--portrait-size) * 0.31);
  font-weight: 800;
}
.cards-row :deep(.card-suit) {
  font-size: calc(var(--portrait-size) * 0.34);
}
.box-meta {
  margin-top: 6px;
  max-width: 100%;
}
.seat-name {
  gap: 3px;
  font-weight: 700;
}
.seat-name > span:not(.seat-username) {
  flex: none;
}
.seat-username {
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}
.seat-chips {
  font-weight: 850;
  color: #e4fffa;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.015em;
}
.seat-status {
  gap: 4px;
  color: #d4f7fc;
  font-size: 0.85em;
  position: absolute;
  top: calc(100% + 3px);
  flex-wrap: wrap;
  width: 120%;
}
.seat-bet {
  color: #ffec83;
  font-weight: 800;
}
.thinking-note {
  color: #67ffea;
}
.is-me .thinking-note {
  position: absolute;
  clip-path: inset(50%);
}
.current .portrait,
.winner .portrait {
  box-shadow:
    0 0 0 3px #ffdf53,
    0 0 0 7px #ffdf5338;
}
.current .seat-chips,
.winner .seat-chips {
  color: #ffef79;
}
.winner .avatar::after {
  right: 0;
  content: "♛";
  position: absolute;
  color: #ffdf53;
  top: -0.7em;
  font-size: 1.6em;
}
.folded {
  opacity: 0.64;
}
.folded .portrait {
  filter: grayscale(0.75);
}
.dealer-btn,
.blind-badge {
  position: absolute;
  left: -0.8em;
  bottom: -1px;
  line-height: 1.8em;
  min-width: 1.8em;
  background: #ffe257;
  color: #112e42;
  border-radius: 30px;
  font-size: 0.78em;
  text-shadow: none;
  font-weight: 850;
}
/* 牌面在右边，盲注和庄位在左边。单挑时庄家兼小盲，两个标记错开。 */
.seat-box:has(.blind-badge) .dealer-btn {
  bottom: auto;
  top: -0.25em;
}
.blind-badge {
  left: -1.65em;
  bottom: -0.33em;
  padding-inline: 0.4em;
  background: white;
}
.bb {
  background: #b8e8ff;
}
.host-badge,
.me-badge,
.ai-badge {
  font-size: 0.72em;
  color: #91f6e0;
}
.me-badge {
  color: #ffeb69;
}
.allin-badge,
.dc-badge,
.broke-badge {
  color: #ffb896;
}
.empty-seat {
  min-height: 44px;
  min-width: 56px;
  color: white;
  background: #0c385441;
  border: 2px dashed #bcffe893;
  border-radius: 50px;
  padding: 6px 12px;
  font-size: 0.94em;
}
.empty-seat:disabled {
  opacity: 0.6;
  cursor: default;
}
.can-select .empty-seat:is(:hover, :focus-visible) {
  background: #ffdf53;
  color: #112b48;
  border-color: transparent;
}
.reservation-badge {
  font-size: 0.8em;
  overflow: hidden;
  max-width: 100%;
}
.equipped-strip {
  display: none;
}
.player-seat:has(.equipped-strip) .avatar::before {
  content: "◆";
  position: absolute;
  left: -4px;
  top: -6px;
  color: #ffdf53;
  text-shadow: 0 1px 3px #00324b;
}
@media (hover: hover) {
  .player-seat:hover .equipped-strip {
    display: flex;
    position: absolute;
    bottom: calc(100% + 2.2em);
    font-size: 12px;
    gap: 1px;
  }
}
.equipped-item {
  background: #103044;
  border-radius: 50%;
  padding: 2px;
}
.stolen-from {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  bottom: 100%;
  display: none;
}
.equipped-item:hover .stolen-from {
  display: block;
  background: #13344e;
  padding: 3px 6px;
}
@container felt (width < 760px) or (height < 410px) {
  .player-seat {
    --portrait-size: clamp(29px, min(10cqw, 9cqh), 42px);
    --tag: clamp(10px, min(3.5cqw, 3.15cqh), 12px);
    width: calc(var(--portrait-size) * 2.15);
  }
  .portrait {
    box-shadow: 0 0 0 2px white;
  }
  .box-meta {
    margin-top: 4px;
  }
  .seat-status {
    font-size: 10px;
    gap: 2px;
    line-height: 1.05;
  }
  .seat-name {
    gap: 2px;
  }
  .host-badge {
    font-size: 0;
  }
  .host-badge::before {
    content: "♛";
    font-size: 10px;
  }
  .cards-row :deep(.card-rank),
  .cards-row :deep(.card-suit) {
    font-size: clamp(10px, calc(var(--portrait-size) * 0.34), 14px);
  }
  .equipped-strip {
    font-size: 10px;
  }
  .equipped-item {
    padding: 0;
  }
  .thinking-note:not(:first-child) {
    position: absolute;
    clip-path: inset(50%);
  }
}
@container felt (width < 445px) and (height < 390px) {
  .player-seat {
    width: 20.4cqw;
    --portrait-size: clamp(24px, 8.9cqh, 33px);
    --tag: 10px;
  }
  .seat-status {
    top: 100%;
    font-size: 9px;
  }
  .box-meta {
    margin-top: 2px;
  }
}
@container felt (width < 760px) {
  .cards-row :deep(.card:not(.card-face-down)) {
    width: calc(var(--portrait-size) * 0.57);
    height: calc(var(--portrait-size) * 0.85);
  }
}
</style>
