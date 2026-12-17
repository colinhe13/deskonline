<template>
  <div class="chip-flight-layer" aria-hidden="true">
    <span
      v-for="f in flights"
      :key="f.id"
      class="flight-chip"
      :style="chipStyle(f)"
      @transitionend="emit('done', f.id)"
    >
      <span
        v-for="n in f.count ?? 1"
        :key="n"
        class="flight-chip-layer"
        :style="layerStyle(n)"
      ></span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { nextTick, watch } from "vue";

export interface ChipFlightItem {
  id: number;
  from: { x: number; y: number };
  to?: { x: number; y: number } | null;
  flying?: boolean;
  /** 这一笔下注携带的筹码枚数（用于堆叠表现，默认 1）。 */
  count?: number;
}

const props = defineProps<{ flights: ChipFlightItem[] }>();
const emit = defineEmits<{ done: [id: number] }>();

// 新筹码挂载在起点后，下一帧再切换到台面中心，触发 CSS transition 飞行。
watch(
  () => props.flights.length,
  async () => {
    await nextTick();
    props.flights.forEach((f) => {
      if (!f.to) {
        f.to = { x: 50, y: 50 };
        f.flying = true;
      }
    });
  },
);

function chipStyle(f: ChipFlightItem) {
  const pos = f.to ?? f.from;
  return {
    left: `${pos.x}%`,
    top: `${pos.y}%`,
    transform: f.flying
      ? "translate(-50%, -50%) scale(0.6)"
      : "translate(-50%, -50%)",
    opacity: f.flying ? 0 : 1,
  };
}

function layerStyle(n: number) {
  const offset = (n - 1) * 2.5;
  return {
    transform: `translate(${-offset}px, ${-offset}px)`,
    zIndex: String(10 - n),
  };
}
</script>

<style scoped>
.chip-flight-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 5;
}
.flight-chip {
  position: absolute;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  transition:
    left 0.6s var(--ease-out),
    top 0.6s var(--ease-out),
    opacity 0.55s var(--ease-out),
    transform 0.55s var(--ease-out);
  will-change: left, top;
}
.flight-chip-layer {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background:
    radial-gradient(circle at 50% 50%, #f7f1e3 0 32%, transparent 33%),
    conic-gradient(
      from 0deg,
      #c9584a 0 25%,
      #f3efe4 0 50%,
      #c9584a 0 75%,
      #f3efe4 0
    );
  border: 1.5px solid #ffffff;
  box-shadow: 0 2px 6px rgba(30, 28, 24, 0.22);
}
</style>
