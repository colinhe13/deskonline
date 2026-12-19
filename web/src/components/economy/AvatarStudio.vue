<template>
  <section
    class="studio"
    role="dialog"
    aria-modal="true"
    aria-label="我的形象"
    @keydown.esc="$emit('close')"
  >
    <canvas ref="canvas" aria-hidden="true" />
    <p v-if="failed" role="status">当前设备无法预览 3D，仍可保存形象</p>
    <OutfitPreview
      :hero="hero"
      :close-label="closeLabel"
      @change="preview"
      @close="$emit('close')"
    />
  </section>
</template>
<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
import { useEconomyStore, type ItemSlot } from "../../stores/economy";
import { useAuthStore } from "../../stores/auth";
import { buildTable3DModel } from "../../table3d/model";
import { createTable3DScene } from "../../table3d/scene";
import type { Table3DSceneHandle, Table3DSeat } from "../../table3d/types";
import OutfitPreview from "../table/three/OutfitPreview.vue";

withDefaults(defineProps<{ closeLabel?: string }>(), {
  closeLabel: "返回商店",
});
defineEmits<{ close: [] }>();
const auth = useAuthStore(),
  economy = useEconomyStore();
const canvas = ref<HTMLCanvasElement>();
const failed = ref(false);
// 仅为试衣镜创建本地画面，不入座、不连接游戏房间。
const model = buildTable3DModel({
  seats: [],
  mySeatIndex: 0,
  myUserId: auth.user?.id ?? null,
  maxPlayers: 1,
  pot: 0,
  phase: "waiting",
  handNumber: 0,
  communityCards: [],
  isSeatSelectable: () => false,
});
Object.assign(model.seats[0], {
  userId: auth.user?.id,
  username: auth.user?.username,
  isMe: true,
});
const hero = computed<Table3DSeat>(() => ({
  ...model.seats[0],
  avatar: economy.summary?.avatar,
  equippedItems: economy.inventory
    .filter((i) => i.equipped && i.status === "owned")
    .map((i) => ({ ...i, price: i.purchasePrice })),
}));
let scene: Table3DSceneHandle | undefined;
let current: Table3DSeat;
let frame = 0,
  last = -100;
function preview(seat: Table3DSeat, focus?: ItemSlot) {
  current = seat;
  scene?.preview?.(seat, focus);
}
function draw(now: number) {
  if (failed.value) return;
  if (now - last >= 1000 / 30) {
    scene?.render();
    last = now;
  }
  frame = requestAnimationFrame(draw);
}
function resize() {
  const el = canvas.value;
  if (el) scene?.resize(el.clientWidth, el.clientHeight);
}
onMounted(() => {
  try {
    scene = createTable3DScene({
      canvas: canvas.value!,
      model,
      onContextLost: () => {
        failed.value = true;
      },
    });
    resize();
    scene.preview?.(current ?? hero.value);
    window.addEventListener("resize", resize);
    frame = requestAnimationFrame(draw);
  } catch {
    failed.value = true;
  }
});
onBeforeUnmount(() => {
  window.removeEventListener("resize", resize);
  cancelAnimationFrame(frame);
  scene?.dispose();
});
</script>
<style scoped>
.studio {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: #151b2d;
}
canvas {
  width: 100%;
  height: 100%;
  display: block;
}
p {
  position: absolute;
  top: 15%;
  width: 56%;
  text-align: center;
  color: #fff;
}
@media (orientation: portrait) {
  p {
    width: 100%;
  }
}
</style>
