<template>
  <div class="table-3d-hud">
    <div class="hud-group camera-tools" role="group" aria-label="视角">
      <button
        type="button"
        v-show="canReset !== false"
        class="hud-btn hud-reset"
        :disabled="!ready"
        title="回正视角（Home）"
        aria-label="回正视角"
        @click="$emit('reset')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" />
          <path d="M12 2v4m0 12v4M2 12h4m12 0h4" />
          <circle cx="12" cy="12" r="1.5" fill="currentColor" /></svg
        ><span>回正</span>
      </button>
      <button
        v-if="seated"
        type="button"
        class="hud-btn hud-overview"
        :aria-pressed="overview"
        title="切换全景"
        @click="$emit('overview')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            :d="
              overview
                ? 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5'
                : 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5'
            "
          /></svg
        >{{ overview ? "近景" : "全景" }}
      </button>
    </div>
    <span class="hud-hint">拖动查看四周和桌面</span>
    <div class="hud-group room-tools" role="group" aria-label="牌桌">
      <slot />
      <button
        type="button"
        class="hud-btn hud-classic"
        aria-label="切换到 2D 经典桌"
        title="切换到 2D 经典桌"
        @click="$emit('switch-classic')"
      >
        2D<span>经典桌</span>
      </button>
    </div>
    <button
      type="button"
      v-if="seated && canPeek"
      class="hud-btn hud-peek"
      :class="{ 'is-active': peeking }"
      :disabled="!ready || !canPeek"
      :aria-pressed="peeking"
      @keydown.enter.prevent="$emit('peek-start')"
      @keyup.enter.prevent="$emit('peek-end')"
      @keydown.space.prevent="$emit('peek-start')"
      @keyup.space.prevent="$emit('peek-end')"
      @blur="$emit('peek-end')"
      @contextmenu.prevent
      @pointerdown.prevent="beginHold"
      @pointerup="endHold"
      @pointercancel="endHold"
      @lostpointercapture="endHold"
      @pointerleave="leaveHold"
      @touchend.prevent
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m9 20-3 1L1 6l9-3 1 3" />
        <rect x="10" y="5" width="12" height="16" rx="2" />
        <path d="m16 10 2 3-2 3-2-3Z" fill="currentColor" />
      </svg>
      {{ peeking ? "松开收牌" : "按住看牌" }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { watch } from "vue";

const props = defineProps<{
  ready: boolean;
  overview: boolean;
  canReset?: boolean;
  seated: boolean;
  peeking: boolean;
  canPeek: boolean;
}>();

const emit = defineEmits<{
  reset: [];
  overview: [];
  "peek-start": [];
  "peek-end": [];
  "switch-classic": [];
}>();
// 只让发起看牌的指针收牌，避免回合切换或第二根手指误触。
let holding: number | null = null;
watch(
  () => props.peeking,
  (active) => {
    // 切到后台或换手时也可能不再收到原指针的抬起事件。
    if (!active) holding = null;
  },
);
function beginHold(event: PointerEvent) {
  if (holding !== null || event.button > 0) return;
  const button = event.currentTarget as HTMLButtonElement;
  holding = event.pointerId;
  try {
    button.setPointerCapture?.(event.pointerId);
  } catch {
    // 指针已取消，不能在缺少后续释放事件的情况下亮牌。
    holding = null;
    return;
  }
  emit("peek-start");
}
function endHold(event: PointerEvent) {
  if (event.pointerId !== holding) return;
  holding = null;
  emit("peek-end");
}
function leaveHold(event: PointerEvent) {
  const button = event.currentTarget as HTMLButtonElement;
  if (!button.hasPointerCapture?.(event.pointerId)) endHold(event);
}
</script>

<style scoped>
.table-3d-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 30;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 7px var(--desk-edge, 12px);
}
.hud-group {
  background: var(--club-paper);
  box-shadow: var(--club-shadow);
  color: var(--club-navy);
  text-shadow: none;
}
.hud-group,
.hud-peek {
  display: flex;
  align-items: center;
  pointer-events: auto;
  transition:
    background-color 0.14s,
    box-shadow 0.14s;
  border-radius: 28px;
}
.room-tools {
  margin-left: auto;
}
.room-tools > :not(:first-child) {
  border-left: 1px solid #0d476722;
}
.hud-btn,
.hud-group :deep(.roster-trigger) {
  text-shadow: inherit;
  cursor: pointer;
  color: var(--club-navy);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 40px;
  min-width: 42px;
  border: 0;
  padding: 0 13px;
  background: transparent;
  border-radius: 28px;
  font-size: 13px;
  white-space: nowrap;
  font-weight: 800;
}
.hud-btn svg,
.hud-group :deep(svg) {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.hud-group button:hover,
.hud-group :deep(button[aria-expanded="true"]),
.hud-overview[aria-pressed="true"] {
  color: #10334e;
  background: var(--club-mint);
}
.hud-btn:disabled {
  color: #b6acbd;
  cursor: default;
}
.hud-hint {
  color: #a9b4c9;
  position: absolute;
  top: 58px;
  left: var(--desk-edge);
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 6px;
  background: #171d2de8;
  opacity: 0;
  transition: opacity 0.15s;
}
.camera-tools:hover + .hud-hint,
.camera-tools:focus-within + .hud-hint {
  opacity: 1;
}
.hud-peek {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  bottom: var(--dock, 16px);
  user-select: none;
  touch-action: none;
  -webkit-touch-callout: none;
  min-height: 46px;
  padding: 0 22px;
  letter-spacing: 0.04em;
  font-size: 15px;
  border-radius: 30px;
  background: var(--desk-panel, #162942);
}
.hud-peek:not(:disabled) {
  background: var(--club-paper);
  color: #102a40;
  font-weight: 750;
  box-shadow: var(--club-shadow);
}
.hud-peek.is-active:not(:disabled) {
  background: var(--club-mint);
  box-shadow: 0 2px 0 #277f70;
}
@container desk (width < 860px) {
  .table-3d-hud {
    padding: 8px;
    gap: 0;
  }
  .hud-btn,
  .hud-group :deep(.roster-trigger) {
    padding: 0 10px;
    font-size: 12px;
    gap: 5px;
  }
  .hud-hint {
    display: none;
  }
  .hud-peek {
    min-height: 42px;
    padding: 0 14px;
    left: 56%;
  }
}
@container desk (width < 680px) or (height < 420px) {
  .hud-btn span {
    display: none;
  }
  .hud-btn,
  .hud-group :deep(.roster-trigger) {
    padding: 0 8px;
  }
}
@container desk (width < 370px) {
  .hud-peek svg {
    display: none;
  }
  .hud-peek {
    left: 60%;
  }
}
@container desk (height < 420px) {
  .table-3d-hud {
    padding: 4px;
  }
  .hud-btn,
  .hud-group :deep(.roster-trigger) {
    min-height: 34px;
    min-width: 34px;
    padding: 0 6px;
    gap: 3px;
  }
  .hud-overview svg {
    display: none;
  }
  .hud-peek {
    left: 50%;
  }
}
</style>
