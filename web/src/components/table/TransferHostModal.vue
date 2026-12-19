<template>
  <div class="modal-overlay game-shade" @click.self="$emit('close')">
    <div
      class="modal game-panel"
      role="dialog"
      aria-modal="true"
      aria-label="移交房主"
    >
      <h2><GameIcon name="users" />移交房主</h2>
      <p class="hint">选择一名玩家接任房主：</p>
      <div class="player-list">
        <button
          v-for="p in candidates"
          :key="p.index"
          class="player-btn menu-row"
          @click="$emit('transfer', p.userId!)"
        >
          <Portrait :avatar="p.avatar" />{{ p.username }}
          <GameIcon name="arrow" />
        </button>
        <p v-if="candidates.length === 0" class="empty">没有其他玩家可移交</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-ghost" @click="$emit('close')">
          取消
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import Portrait from "../common/Portrait.vue";
import GameIcon from "../common/GameIcon.vue";
import { computed } from "vue";
import type { SeatInfo } from "../../stores/game";

const props = defineProps<{ seats: SeatInfo[]; myUserId: string | null }>();
defineEmits<{ close: []; transfer: [userId: string] }>();

const candidates = computed(() =>
  props.seats.filter((s) => s.userId && s.userId !== props.myUserId && !s.isAi),
);
</script>
