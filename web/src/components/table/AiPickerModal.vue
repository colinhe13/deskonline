<template>
  <div class="modal-overlay game-shade" @click.self="$emit('close')">
    <div
      class="modal game-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-picker-title"
    >
      <h2 id="ai-picker-title"><GameIcon name="ai" />添加 AI</h2>
      <p v-if="maxCount" class="hint">
        选择人数，系统将随机挑选 AI 并自动安排座位
      </p>
      <div v-if="maxCount" class="ai-options">
        <button
          v-for="count in maxCount"
          :key="count"
          type="button"
          class="ai-option"
          @click="$emit('select', count)"
        >
          {{ count }} 人
        </button>
      </div>
      <p v-else class="empty">当前没有空位或可添加的 AI</p>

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

defineProps<{ maxCount: number }>();
defineEmits<{
  close: [];
  select: [count: number];
}>();
</script>

<style scoped>
.ai-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
  gap: 8px;
  margin-block: 16px;
}
.ai-option {
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--accent-soft);
  color: var(--text);
  cursor: pointer;
  min-height: 48px;
  padding-inline: 4px;
  font-size: 1.1rem;
  font-weight: 600;
}
.ai-option:is(:hover, :focus-visible) {
  border-color: var(--accent);
  color: var(--accent);
}
</style>
