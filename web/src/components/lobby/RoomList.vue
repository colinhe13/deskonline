<template>
  <div class="room-list">
    <p v-if="rooms.length === 0" class="empty">
      <span class="empty-suits" aria-hidden="true">♠ ♥ ♦ ♣</span>
      暂无可用房间
    </p>
    <div
      v-for="(room, i) in rooms"
      :key="room.id"
      class="room-card"
      role="button"
      tabindex="0"
      :aria-label="`进入房间 #${room.id}`"
      :style="{ '--i': i }"
      @click="$emit('join', room)"
      @keydown.enter.prevent="$emit('join', room)"
      @keydown.space.prevent="$emit('join', room)"
    >
      <div class="room-id">#{{ room.id }}</div>
      <div class="room-info">
        <span>{{ room.playerCount }}/{{ room.maxPlayers }} 人</span>
        <span>已确认 {{ room.confirmedCount }}</span>
        <span>盲注 {{ room.smallBlind }}/{{ room.bigBlind }}</span>
        <span>带入 {{ room.minBuyIn }}-{{ room.maxBuyIn }}</span>
        <span v-if="room.spectatorCount > 0">
          观战 {{ room.spectatorCount }}
        </span>
        <span v-if="room.pendingSeatReservationCount">
          待入座 {{ room.pendingSeatReservationCount }}
        </span>
      </div>
      <div class="room-status" :class="room.status">
        <span class="status-dot" aria-hidden="true"></span>
        {{ room.status === "waiting" ? "等待中" : "游戏中" }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { RoomSummary } from "../../stores/lobby";

defineProps<{ rooms: RoomSummary[] }>();
defineEmits<{ join: [room: RoomSummary] }>();
</script>

<style scoped>
.room-list {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}
.empty {
  text-align: center;
  color: var(--text-3);
  padding: 4rem 1rem;
  font-size: var(--fs-sm);
}
.empty-suits {
  display: block;
  font-size: 1.6rem;
  letter-spacing: 0.5em;
  color: var(--text-3);
  opacity: 0.4;
  margin-bottom: 0.9rem;
}
.room-card {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  padding: 1.15rem 1.4rem;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  cursor: pointer;
  overflow: hidden;
  box-shadow: var(--shadow-sm);
  animation: card-in 0.45s var(--ease-out) both;
  animation-delay: calc(var(--i, 0) * 50ms);
  transition:
    transform var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}
@keyframes card-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
.room-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
  border-color: var(--border-strong);
}
.room-card:active {
  transform: translateY(0) scale(0.995);
}
.room-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.room-id {
  font-weight: 600;
  color: var(--text);
  min-width: 3ch;
  font-variant-numeric: tabular-nums;
}
.room-info {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.room-status {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: var(--fs-xs);
  padding: 0.25rem 0.7rem;
  border-radius: var(--radius-pill);
  font-weight: 500;
}
.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.room-status.waiting {
  background: var(--success-soft);
  color: var(--success);
}
.room-status.waiting .status-dot {
  background: var(--success);
}
.room-status.playing {
  background: var(--accent-soft);
  color: var(--accent);
}
.room-status.playing .status-dot {
  background: var(--accent);
}
/* 房号和状态同排，房间参数在卡片内部换行，不受父组件 scoped 样式限制。 */
@media (max-width: 1000px) {
  .room-list {
    gap: 10px;
  }
  .room-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 9px;
    padding: 14px 16px;
  }
  .room-id {
    overflow-wrap: anywhere;
  }
  .room-status {
    grid-column: 2;
    grid-row: 1;
    white-space: nowrap;
  }
  .room-info {
    grid-column: 1/-1;
    gap: 5px 16px;
    font-size: 13px;
  }
  .room-info span {
    overflow-wrap: anywhere;
    max-width: 100%;
  }
}
@media (max-width: 390px) {
  .room-card {
    padding: 12px;
  }
  .room-info {
    gap: 5px 12px;
    font-size: 12px;
  }
}
</style>
