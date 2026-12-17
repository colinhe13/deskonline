<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-picker-title"
    >
      <h2 id="ai-picker-title">选择 AI</h2>
      <p v-if="seatIndex !== null && seatIndex !== undefined" class="hint">
        选择要加入 {{ seatIndex + 1 }} 号座位的 AI 玩家
      </p>
      <p v-else class="hint">选择要加入本桌的 AI 玩家</p>

      <div v-if="options.length" class="ai-options">
        <button
          v-for="option in options"
          :key="option.username"
          type="button"
          class="ai-option"
          :disabled="!option.available || option.unlocked === false"
          @click="$emit('select', option.username)"
        >
          <span class="option-main">
            <span class="option-name">{{ option.username }}</span>
            <span class="option-style">
              {{ option.displayName }} · {{ option.styleLabel }} ·
              {{
                option.minTotalAssets
                  ? `门槛 ${formatChips(option.minTotalAssets)}`
                  : "无门槛"
              }}
            </span>
          </span>
          <span v-if="option.unlocked === false" class="option-state">
            需总资产 {{ formatChips(option.minTotalAssets ?? 0) }}
          </span>
          <span v-else-if="!option.available" class="option-state">
            已在本桌
          </span>
          <span v-else class="option-state">可添加</span>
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
import type { AiAccountOption } from "../../stores/game";
import { formatChips } from "../../utils/format";

defineProps<{
  options: AiAccountOption[];
  seatIndex?: number | null;
}>();

defineEmits<{
  close: [];
  select: [username: string];
}>();
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: var(--overlay);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}
.modal {
  width: min(92vw, 390px);
  padding: 1.5rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  background: var(--surface-2);
  box-shadow: var(--shadow-lg);
}
.modal h2 {
  margin-bottom: 0.3rem;
  color: var(--text);
  font-weight: 600;
  letter-spacing: 0.02em;
}
.hint,
.empty {
  margin-bottom: 1rem;
  color: var(--text-3);
  font-size: var(--fs-sm);
}
.ai-options {
  display: grid;
  gap: 0.55rem;
  max-height: min(52vh, 330px);
  overflow-y: auto;
}
.ai-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: 54px;
  padding: 0.65rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition:
    background var(--dur-fast),
    border-color var(--dur-fast);
}
.ai-option:hover:not(:disabled) {
  border-color: rgba(81, 96, 194, 0.35);
  background: var(--accent-soft);
}
.ai-option:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
.option-main {
  display: grid;
  gap: 0.18rem;
  min-width: 0;
}
.option-name {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.option-style {
  color: var(--text-3);
  font-size: var(--fs-xs);
}
.option-state {
  flex: 0 0 auto;
  color: var(--text-2);
  font-size: var(--fs-xs);
}
.modal-actions {
  display: flex;
  margin-top: 1rem;
}
.modal-actions button {
  flex: 1;
  min-height: 44px;
  padding: 0.6rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-2);
  font-size: var(--fs-sm);
  font-weight: 500;
  cursor: pointer;
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.modal-actions button:hover {
  color: var(--text);
  background: var(--bg-1);
}
</style>
