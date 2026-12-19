<template>
  <div class="modal-overlay game-shade" @click.self="$emit('close')">
    <div
      class="modal game-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="empty-seat-title"
    >
      <h2 id="empty-seat-title">
        <GameIcon name="users" />{{ seatIndex + 1 }} 号座位
      </h2>

      <div class="seat-options">
        <button
          v-if="canSit"
          type="button"
          class="seat-option menu-row"
          @click="onSit"
        >
          <GameIcon name="users" /><span class="option-name">坐到这里</span>
          <GameIcon name="arrow" />
        </button>
        <button
          v-if="canAddAi"
          type="button"
          class="seat-option menu-row"
          @click="$emit('add-ai')"
        >
          <GameIcon name="ai" /><span class="option-name">添加 AI</span>
          <GameIcon name="arrow" />
        </button>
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
import GameIcon from "../common/GameIcon.vue";
defineProps<{
  seatIndex: number;
  canSit: boolean;
  canAddAi: boolean;
}>();

const emit = defineEmits<{
  close: [];
  sit: [];
  "add-ai": [];
}>();

function onSit() {
  emit("sit");
}
</script>
