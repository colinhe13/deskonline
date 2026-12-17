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
        :disabled="!ready || !canPeek"
        :aria-pressed="peeking"
        @keydown.space.prevent="$emit('peek-start')"
        @keyup.space.prevent="$emit('peek-end')"
        @blur="$emit('peek-end')"
        @contextmenu.prevent
        @pointerdown.prevent="$emit('peek-start')"
        @pointerup="$emit('peek-end')"
        @pointercancel="$emit('peek-end')"
        @pointerleave="$emit('peek-end')"
      >
        按住看牌
      </button>
    </div>
    <div class="hud-group">
      <slot />
      <button
        type="button"
        class="hud-btn hud-classic"
        @click="$emit('switch-classic')"
      >
        经典桌
      </button>
    </div>
    <p class="hud-hint">按住拖动转头 · Home 回正</p>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  ready: boolean;
  peeking: boolean;
  canPeek: boolean;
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
  min-height: 42px;
  min-width: 44px;
  padding: 0 12px;
  border-radius: 22px;
  border: 1px solid #ffffff38;
  background: #19182be8;
  color: #fff6e8;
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
  color: #b6acbd;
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
    justify-content: space-between;
    left: 8px;
    bottom: auto;
    top: 8px;
    right: 8px;
    gap: 6px;
  }
  .hud-btn {
    padding: 0 10px;
    font-size: 12px;
  }
  .hud-hint {
    display: none;
  }
}
.hud-peek {
  user-select: none;
  touch-action: none;
  -webkit-touch-callout: none;
}
.hud-peek:not(:disabled) {
  background: #ffcf74;
  color: #19182b;
  font-weight: 700;
}
.hud-peek.is-active:not(:disabled) {
  background: #74efd1;
}
@media (max-width: 980px) {
  .hud-hint {
    display: none;
  }
}
@media (max-width: 360px) {
  .hud-btn {
    padding: 0 6px;
  }
  .hud-group {
    gap: 3px;
  }
}
</style>
