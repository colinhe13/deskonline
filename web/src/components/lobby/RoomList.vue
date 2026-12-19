<template>
  <section class="room-list" aria-label="选择牌桌">
    <p v-if="rooms.length === 0" class="empty">暂无可用房间</p>
    <article v-for="(room, i) in rooms" :key="room.id" :style="{ '--i': i }">
      <div class="room-meta">
        <h2>{{ room.id === "main" ? "主桌" : "#" + room.id }}</h2>
        <span class="room-status" :class="room.status">{{
          room.status === "waiting" ? "等待中" : "游戏中"
        }}</span>
        <span class="count"
          ><GameIcon name="users" />{{ room.playerCount }} /
          {{ room.maxPlayers }}</span
        >
      </div>
      <button class="play-cta" @click="$emit('join', room)">
        <GameIcon name="play" />
        {{
          room.status === "playing" || room.playerCount >= room.maxPlayers
            ? "进入观战"
            : "进入牌桌"
        }}
        <GameIcon name="arrow" />
      </button>
      <details>
        <summary>
          <span
            >盲注
            <b
              >{{ formatChips(room.smallBlind) }} /
              {{ formatChips(room.bigBlind) }}</b
            ></span
          >
          <span
            >带入 <b>{{ formatChips(room.minBuyIn) }} 起</b></span
          >
          <GameIcon name="detail" />
        </summary>
        <p>
          带入 {{ formatChips(room.minBuyIn) }} –
          {{ formatChips(room.maxBuyIn) }}
        </p>
        <p>
          已确认 {{ room.confirmedCount }} · 观战 {{ room.spectatorCount
          }}<span v-if="room.pendingSeatReservationCount">
            · 待入座 {{ room.pendingSeatReservationCount }}</span
          >
        </p>
      </details>
    </article>
  </section>
</template>
<script setup lang="ts">
import type { RoomSummary } from "../../stores/lobby";
import GameIcon from "../common/GameIcon.vue";
import { formatChips } from "../../utils/format";
defineProps<{ rooms: RoomSummary[] }>();
defineEmits<{ join: [room: RoomSummary] }>();
</script>
<style scoped>
article + article {
  animation: show-table 0.24s var(--ease-out) min(0.3s, calc(40ms * var(--i)))
    both;
}
@keyframes show-table {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
.room-list {
  display: grid;
  gap: 24px;
}
.room-meta,
summary,
.count {
  display: flex;
  align-items: center;
}
.room-meta {
  gap: 12px;
  padding: 0 10px 13px;
}
h2 {
  font-size: clamp(21px, 2.2vw, 30px);
  letter-spacing: 0.01em;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.count {
  margin-left: auto;
  gap: 8px;
  font-weight: 800;
  white-space: nowrap;
}
.room-status {
  font-weight: 700;
  font-size: 14px;
  white-space: nowrap;
  color: var(--menu-accent);
}
.room-status::before {
  content: "";
  display: inline-block;
  background: currentColor;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 6px;
}
.room-status.playing {
  color: var(--menu-muted);
}
.play-cta {
  justify-content: space-between;
  padding-inline: 7%;
  font-size: clamp(21px, 2vw, 30px);
  min-height: clamp(58px, 9vh, 85px);
}
.play-cta svg:first-child {
  fill: currentColor;
  width: 1em;
}
details {
  font-size: clamp(12px, 1vw, 15px);
  color: var(--menu-muted);
  text-align: center;
  margin-top: 8px;
}
summary {
  list-style: none;
  cursor: pointer;
  gap: 10px;
  min-height: 44px;
  justify-content: space-around;
}
summary::-webkit-details-marker {
  display: none;
}
summary b {
  color: var(--menu-ink);
}
details[open] svg,
summary:hover svg {
  color: var(--menu-accent);
}
@media (max-height: 540px) {
  .room-meta {
    padding-bottom: 5px;
  }
  .play-cta {
    min-height: 47px;
  }
  details {
    margin-top: 4px;
  }
}
</style>
