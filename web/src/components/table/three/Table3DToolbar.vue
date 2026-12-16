<template>
  <div class="table-3d-hud">
    <div class="hud-group">
      <button
        type="button"
        class="hud-btn hud-reset"
        :disabled="!ready"
        @click="$emit('reset')"
      >
        回正
      </button>
      <button
        type="button"
        class="hud-btn hud-peek"
        :class="{ 'is-active': peeking }"
        :disabled="!ready"
        :aria-pressed="peeking"
        @pointerdown.prevent="$emit('peek-start')"
        @pointerup="$emit('peek-end')"
        @pointercancel="$emit('peek-end')"
        @pointerleave="$emit('peek-end')"
      >
        按住看牌
      </button>
    </div>
    <div class="hud-group">
      <button
        type="button"
        class="hud-btn hud-classic"
        @click="$emit('switch-classic')"
      >
        经典桌
      </button>
    </div>
    <p class="hud-hint">拖动画面转头 · Home 回正</p>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  ready: boolean;
  peeking: boolean;
}>();

defineEmits<{
  reset: [];
  "peek-start": [];
  "peek-end": [];
  "switch-classic": [];
}>();
</script>

<style scoped>
.table-3d-hud {
  position: absolute;
  left: 12px;
  top: 12px;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  max-width: calc(100% - 24px);
  pointer-events: none;
}
.hud-group {
  display: inline-flex;
  gap: 6px;
  pointer-events: auto;
}
.hud-btn {
  min-height: 40px;
  min-width: 44px;
  padding: 0 12px;
  border-radius: var(--radius-md, 10px);
  border: 1px solid var(--border, #3a4258);
  background: var(--surface-glass, rgba(20, 24, 38, 0.82));
  color: var(--text, #f7f3ea);
  font-size: var(--fs-sm, 0.8125rem);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  cursor: pointer;
  transition:
    background var(--dur-fast, 0.15s),
    border-color var(--dur-fast, 0.15s);
}
.hud-btn:hover:not(:disabled) {
  border-color: var(--border-strong, #6b7899);
}
.hud-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.hud-btn.is-active {
  border-color: #74efd1;
  color: #74efd1;
}
.hud-hint {
  margin: 0;
  font-size: 0.7rem;
  /* 固定深色提示底：用固定亮灰，不跟随浅色主题的 --text-3。 */
  color: #a9b4c9;
  background: rgba(20, 24, 38, 0.7);
  border-radius: 999px;
  padding: 4px 10px;
  pointer-events: none;
}
@media (max-width: 768px) {
  .table-3d-hud {
    left: 8px;
    bottom: auto;
    top: 8px;
    right: 8px;
    gap: 6px;
  }
  .hud-hint {
    display: none;
  }
}
</style>
