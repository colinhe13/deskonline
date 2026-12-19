<template>
  <div class="modal-overlay game-shade" @click.self="$emit('close')">
    <div
      class="modal game-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-picker-title"
    >
      <h2 id="ai-picker-title"><GameIcon name="ai" />选择 AI</h2>
      <p v-if="seatIndex !== null && seatIndex !== undefined" class="hint">
        选择要加入 {{ seatIndex + 1 }} 号座位的 AI 玩家
      </p>
      <p v-else class="hint">选择要加入本桌的 AI 玩家</p>

      <div v-if="options.length" class="ai-options">
        <button
          v-for="option in options"
          :key="option.username"
          type="button"
          class="ai-option menu-row"
          :disabled="!option.available"
          @click="$emit('select', option.username)"
        >
          <GameIcon name="ai" /><span class="option-main">
            <span class="option-name">{{ option.username }}</span>
            <span
              class="option-stars"
              :aria-label="`难度 ${option.difficultyStars} 星`"
            >
              {{ "★".repeat(option.difficultyStars) }}
            </span>
          </span>
          <span v-if="!option.available" class="option-state">已在本桌</span>
          <span v-else class="option-state">＋ 可添加</span>
        </button>
      </div>
      <p v-else class="empty">暂无可用 AI</p>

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
import type { AiAccountOption } from "../../stores/game";

defineProps<{
  options: AiAccountOption[];
  seatIndex?: number | null;
}>();

defineEmits<{
  close: [];
  select: [username: string];
}>();
</script>
