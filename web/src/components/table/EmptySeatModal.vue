<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="empty-seat-title"
    >
      <h2 id="empty-seat-title">{{ seatIndex + 1 }} 号座位</h2>
      <p class="hint">选择要执行的操作</p>

      <div class="seat-options">
        <button v-if="canSit" type="button" class="seat-option" @click="onSit">
          <span class="option-name">坐到这里</span>
          <span class="option-desc">换到这个空位继续游戏</span>
        </button>
        <button
          v-if="canAddAi"
          type="button"
          class="seat-option"
          @click="$emit('add-ai')"
        >
          <span class="option-name">添加 AI</span>
          <span class="option-desc">让 AI 玩家加入这个座位</span>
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
  width: min(92vw, 360px);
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
.hint {
  margin-bottom: 1rem;
  color: var(--text-3);
  font-size: var(--fs-sm);
}
.seat-options {
  display: grid;
  gap: 0.55rem;
}
.seat-option {
  display: grid;
  gap: 0.18rem;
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
.seat-option:hover {
  border-color: rgba(81, 96, 194, 0.35);
  background: var(--accent-soft);
}
.option-name {
  font-weight: 600;
}
.option-desc {
  color: var(--text-3);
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
