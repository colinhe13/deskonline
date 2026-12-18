<template>
  <!--
    默认进入 3D，用户可随时切回经典桌。
    经典桌保持挂载（不重挂），切到 3D 时只做视觉隐藏，避免丢失座位几何与输入。
  -->
  <div class="table-surface" :data-surface-mode="mode">
    <div class="table-classic" :class="{ 'is-hidden': classicHidden }">
      <PokerTable
        :room="room"
        :poker-state="pokerState"
        :my-user-id="myUserId"
        :hand-result="handResult"
        :can-manage-ai="canManageAi"
        @sit="(seatIndex) => emit('sit', seatIndex)"
        @show-profile="(userId) => emit('show-profile', userId)"
      />
    </div>

    <component
      :is="Table3DSceneAsync"
      v-if="TABLE_3D_ENABLED && mode === 'three'"
      :model="model3d"
      :phase="pokerState?.phase ?? 'waiting'"
      :pot="pokerState?.pot ?? 0"
      :small-blind="room?.smallBlind ?? 0"
      :big-blind="room?.bigBlind ?? 0"
      :overlay-open="overlayOpen"
      @sit="(seatIndex) => emit('sit', seatIndex)"
      @show-profile="(userId) => emit('show-profile', userId)"
      @switch-classic="leave3d"
      @fallback="on3dFallback"
      @ready="on3dReady"
    >
      <template #result><slot v-if="threeReady" name="result" /></template>
    </component>
    <slot v-if="!threeReady" name="result" />

    <div v-if="TABLE_3D_ENABLED && mode === 'classic'" class="surface-switch">
      <button
        type="button"
        class="surface-switch-btn"
        :disabled="threeUnavailable"
        @click="enter3d"
      >
        {{ threeUnavailable ? "本局用经典桌" : "3D 视角" }}
      </button>
    </div>

    <p
      v-if="mode === 'three' && !threeReady"
      class="surface-loading"
      role="status"
    >
      正在加载 3D 牌桌…
    </p>
    <p v-if="notice" class="surface-notice" role="status">{{ notice }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from "vue";
import type { RoomDetail, PokerState, HandResultInfo } from "../../stores/game";
import { TABLE_3D_ENABLED } from "../../utils/featureFlags";
import { useTablePresentation } from "../../composables/useTablePresentation";
import { TABLE_3D_FALLBACK_MESSAGE } from "../../table3d/failure";
import { buildTable3DModel } from "../../table3d/model";
import PokerTable from "./PokerTable.vue";

// 宿主组件也走异步分包：关闭开关或只用经典桌时，连 3D 宿主与 HUD 都不进首屏。
const Table3DSceneAsync = defineAsyncComponent({
  loader: () => import("./three/Table3DScene.vue"),
  onError: (_error, _retry, fail) => {
    fail();
    on3dFallback();
  },
});

const props = defineProps<{
  room: RoomDetail | null;
  pokerState: PokerState | null;
  myUserId: string | null;
  handResult: HandResultInfo | null;
  canManageAi?: boolean;
  /** 抽屉/建议/弹窗打开：3D 侧据此释放指针捕获，避免抢焦点。 */
  overlayOpen?: boolean;
}>();

const emit = defineEmits<{
  sit: [seatIndex: number];
  "show-profile": [userId: string];
}>();

const presentation = useTablePresentation(props);
const mode = ref<"classic" | "three">(TABLE_3D_ENABLED ? "three" : "classic");
const notice = ref<string | null>(null);
/** 本局已回退过就不再给入口，避免循环重试。 */
const threeUnavailable = ref(false);
const threeReady = ref(false);

/** 加载期间不闪现经典桌，失败时立即恢复。 */
const classicHidden = computed(() => mode.value === "three");

const mySeatIndex = computed(() => {
  if (!props.myUserId) return null;
  const seat = props.room?.seats.find((item) => item.userId === props.myUserId);
  return seat ? seat.index : null;
});

const model3d = computed(() =>
  buildTable3DModel({
    seats: presentation.mergedSeats.value,
    roomId: props.room?.id,
    publicActions: props.pokerState?.publicActions,
    maxPlayers: props.room?.maxPlayers ?? 9,
    myUserId: props.myUserId,
    mySeatIndex: mySeatIndex.value,
    pot: props.pokerState?.pot ?? 0,
    players: props.pokerState?.players,
    settlement: props.pokerState?.settlement ?? props.handResult,
    phase: props.pokerState?.phase ?? "waiting",
    handNumber: props.pokerState?.handNumber ?? 0,
    communityCards: props.pokerState?.communityCards ?? [],
    pledgedItems: props.pokerState?.pledgedItems ?? [],
    isSeatSelectable: presentation.isSeatSelectable,
  }),
);

function enter3d(): void {
  if (threeUnavailable.value) return;
  notice.value = null;
  mode.value = "three";
}

function leave3d(): void {
  threeReady.value = false;
  mode.value = "classic";
}

function on3dReady(): void {
  threeReady.value = true;
}

function on3dFallback(): void {
  threeReady.value = false;
  mode.value = "classic";
  threeUnavailable.value = true;
  notice.value = TABLE_3D_FALLBACK_MESSAGE;
}
</script>

<style scoped>
.table-surface {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}
.table-classic {
  width: 100%;
  height: 100%;
}
/* 视觉隐藏但保留布局：经典桌座位几何与 ResizeObserver 尺寸不被重置。 */
.table-classic.is-hidden {
  position: absolute;
  inset: 0;
  visibility: hidden;
  pointer-events: none;
  z-index: 0;
}
.surface-switch {
  position: absolute;
  right: 12px;
  top: 12px;
  z-index: 30;
}
/* 低矮横屏行动时，聊天会移至桌面右上角，给它留出独立的触控区。 */
@media (max-height: 500px) and (min-width: 560px) {
  .surface-switch {
    right: 110px;
    top: 5px;
  }
}
.surface-switch-btn {
  min-height: 40px;
  padding: 0 14px;
  border-radius: var(--radius-md, 10px);
  border: 1px solid var(--border, #3a4258);
  background: var(--surface-glass, rgba(20, 24, 38, 0.82));
  color: var(--text, #f7f3ea);
  font-size: var(--fs-sm, 0.8125rem);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  cursor: pointer;
}
.surface-switch-btn:disabled {
  opacity: 0.6;
  cursor: default;
}
.surface-loading {
  position: absolute;
  right: 12px;
  top: 60px;
  z-index: 30;
  margin: 0;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(20, 24, 38, 0.82);
  color: #dfe4ee;
  font-size: 0.75rem;
}
.surface-notice {
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  z-index: 31;
  margin: 0;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(20, 24, 38, 0.88);
  color: #f7f3ea;
  font-size: var(--fs-sm, 0.8125rem);
}
</style>
