<template>
  <div class="table-3d" :class="{ 'is-ready': ready }">
    <canvas
      ref="canvasEl"
      class="table-3d-canvas"
      aria-label="3D 牌桌画面"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerCancel"
      @pointerleave="onPointerLeave"
    />
    <Table3DToolbar
      :ready="ready"
      :peeking="peeking"
      @reset="resetView"
      @switch-classic="emit('switch-classic')"
      @peek-start="startPeek"
      @peek-end="stopPeek"
    />
    <Table3DStatusBar
      :phase="phase"
      :pot="pot"
      :small-blind="smallBlind"
      :big-blind="bigBlind"
    />
    <p v-if="!ready" class="table-3d-loading" role="status">
      正在加载 3D 牌桌…
    </p>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { loadTable3DScene } from "../../../table3d/loader";
import {
  yawAfterDrag,
  cameraState,
  resetYawAt,
  CAMERA_RESET_MS,
  yawFromKey,
} from "../../../table3d/camera";
import {
  SCENE_LOAD_TIMEOUT_MS,
  classifySceneError,
  probeWebglSupport,
} from "../../../table3d/failure";
import {
  Table3DGesture,
  hitSeatAnchor,
  type PointerPoint,
} from "../../../table3d/gesture";
import type {
  Table3DFailureReason,
  Table3DModel,
  Table3DSceneHandle,
} from "../../../table3d/types";
import Table3DToolbar from "./Table3DToolbar.vue";
import Table3DStatusBar from "./Table3DStatusBar.vue";

const props = withDefaults(
  defineProps<{
    model: Table3DModel;
    /** 聊天抽屉/建议/弹窗打开时为 true：释放指针捕获并停用转头快捷键。 */
    overlayOpen?: boolean;
    /** 以下四项均来自现有响应式快照（pokerState / room），不在场景内自算或缓存。 */
    phase?: string;
    pot?: number;
    smallBlind?: number;
    bigBlind?: number;
  }>(),
  {
    phase: "waiting",
    pot: 0,
    smallBlind: 0,
    bigBlind: 0,
  },
);

const emit = defineEmits<{
  sit: [seatIndex: number];
  "show-profile": [userId: string];
  fallback: [reason: Table3DFailureReason];
  ready: [];
  "switch-classic": [];
}>();

const canvasEl = ref<HTMLCanvasElement | null>(null);
const ready = ref(false);
const peeking = ref(false);
const yaw = ref(0);

const gesture = new Table3DGesture();
let scene: Table3DSceneHandle | null = null;
let frame = 0;
let loadToken = 0;
let loadTimer: ReturnType<typeof setTimeout> | null = null;
let disposed = false;
let failed = false;
let resetFrom: number | null = null;
let resetStartedAt = 0;
let gesturePointerId = 0;
let lastHandNumber = props.model.handNumber;

const RESIZE_EVENTS = ["resize", "orientationchange"] as const;

function applyCamera(): void {
  scene?.setCamera(cameraState(yaw.value, peeking.value));
}

function releaseCapture(): void {
  const canvas = canvasEl.value;
  if (!canvas) return;
  try {
    if (canvas.hasPointerCapture?.(gesturePointerId)) {
      canvas.releasePointerCapture(gesturePointerId);
    }
  } catch {
    // 捕获已随指针取消释放时忽略
  }
}

function releaseAllInput(): void {
  gesture.cancel();
  releaseCapture();
  stopPeek();
}

function startPeek(): void {
  if (!ready.value || props.overlayOpen) return;
  peeking.value = true;
  applyCamera();
}

function stopPeek(): void {
  if (!peeking.value) return;
  peeking.value = false;
  applyCamera();
}

function resetView(): void {
  if (!ready.value) return;
  resetFrom = yaw.value;
  resetStartedAt = performance.now();
}

function tick(): void {
  if (disposed) return;
  if (resetFrom !== null) {
    const elapsed = performance.now() - resetStartedAt;
    yaw.value = elapsed >= CAMERA_RESET_MS ? 0 : resetYawAt(resetFrom, elapsed);
    if (elapsed >= CAMERA_RESET_MS) resetFrom = null;
    applyCamera();
  }
  scene?.render();
  frame = requestAnimationFrame(tick);
}

function teardownScene(): void {
  if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  scene?.dispose();
  scene = null;
  ready.value = false;
}

function failWith(reason: Table3DFailureReason): void {
  if (disposed || failed) return;
  failed = true;
  loadToken += 1;
  if (loadTimer) {
    clearTimeout(loadTimer);
    loadTimer = null;
  }
  releaseAllInput();
  teardownScene();
  emit("fallback", reason);
}

function canvasPoint(event: PointerEvent): PointerPoint {
  const rect = canvasEl.value?.getBoundingClientRect();
  return {
    x: event.clientX - (rect?.left ?? 0),
    y: event.clientY - (rect?.top ?? 0),
    pointerId: event.pointerId,
  };
}

function onPointerDown(event: PointerEvent): void {
  if (!ready.value || props.overlayOpen) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  gesture.begin(canvasPoint(event));
  gesturePointerId = event.pointerId;
  resetFrom = null;
  try {
    canvasEl.value?.setPointerCapture?.(event.pointerId);
  } catch {
    // 不支持捕获的环境下仍可用普通拖动
  }
}

function onPointerMove(event: PointerEvent): void {
  if (!ready.value) return;
  const step = gesture.move(canvasPoint(event));
  if (!step.dragging || step.deltaX === 0) return;
  yaw.value = yawAfterDrag(yaw.value, step.deltaX);
  applyCamera();
}

function onPointerUp(event: PointerEvent): void {
  if (!ready.value) return;
  const result = gesture.end(canvasPoint(event));
  releaseCapture();
  if (!result.click || props.overlayOpen) return;
  const anchors = scene?.hitAnchors() ?? [];
  // 按下与抬起都要命中同一座位才算点击；拖过别的座位再松手不触发。
  const downSeat = hitSeatAnchor(anchors, result.down);
  const upSeat = hitSeatAnchor(anchors, result.up);
  if (downSeat === null || downSeat !== upSeat) return;
  const seat = props.model.seats.find((item) => item.seatIndex === downSeat);
  if (!seat) return;
  if (!seat.userId) {
    if (seat.selectable) emit("sit", seat.seatIndex);
    return;
  }
  if (seat.isMe) return;
  emit("show-profile", seat.userId);
}

function onPointerCancel(): void {
  gesture.cancel();
  releaseCapture();
}

function onPointerLeave(event: PointerEvent): void {
  if (event.buttons === 0) {
    gesture.cancel();
    releaseCapture();
  }
}

function syncSize(): void {
  const canvas = canvasEl.value;
  if (!canvas) return;
  scene?.resize(canvas.clientWidth, canvas.clientHeight);
}

/** 把场景的名牌/锚点计数写到画布 data-*，供真实 e2e 断言空位不再渲染名牌。 */
function syncSceneMeta(): void {
  const canvas = canvasEl.value;
  const labels = scene?.labelStats?.();
  if (!canvas || !labels) return;
  canvas.dataset.occupiedSeats = String(labels.occupiedSeats);
  canvas.dataset.renderedPlates = String(labels.renderedPlates);
  canvas.dataset.emptySeatPlates = String(labels.emptySeatPlates);
  canvas.dataset.reservedSeats = String(labels.reservedSeats);
  canvas.dataset.hitAnchors = String(labels.anchors);
}

function onKeyDown(event: KeyboardEvent): void {
  if (!ready.value || props.overlayOpen) return;
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  ) {
    return;
  }
  const next = yawFromKey(event.key, yaw.value);
  if (!next) return;
  event.preventDefault();
  if (next.reset) {
    resetView();
    return;
  }
  yaw.value = next.yaw;
  applyCamera();
}

function onWindowBlur(): void {
  releaseAllInput();
}

function onVisibilityChange(): void {
  if (document.visibilityState !== "visible") releaseAllInput();
}

async function init(): Promise<void> {
  const token = ++loadToken;
  const canvas = canvasEl.value;
  if (!canvas) return;
  loadTimer = setTimeout(() => {
    if (!disposed && token === loadToken && !ready.value) failWith("timeout");
  }, SCENE_LOAD_TIMEOUT_MS);

  // B2：先探测再下载 —— 没有 WebGL 的机器零分包请求。
  if (!probeWebglSupport()) {
    failWith("no-webgl");
    return;
  }

  let module: Awaited<ReturnType<typeof loadTable3DScene>>;
  try {
    module = await loadTable3DScene();
  } catch {
    failWith("import-failed");
    return;
  }
  // 迟到加载不得抢回画面：超时/回退/卸载之后的解析结果一律丢弃。
  if (disposed || failed || token !== loadToken) return;
  if (loadTimer) {
    clearTimeout(loadTimer);
    loadTimer = null;
  }
  try {
    scene = module.createTable3DScene({
      canvas,
      model: props.model,
      onContextLost: () => failWith("context-lost"),
    });
    scene.resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
    applyCamera();
    scene.render();
    syncSceneMeta();
  } catch (error) {
    failWith(classifySceneError(error));
    return;
  }
  ready.value = true;
  emit("ready");
  frame = requestAnimationFrame(tick);
}

watch(
  () => props.model,
  (next) => {
    // 换手清理看牌态；同一手内的快照更新不动相机。
    if (next.handNumber !== lastHandNumber) {
      lastHandNumber = next.handNumber;
      stopPeek();
    }
    scene?.update(next);
    syncSceneMeta();
  },
);

watch(
  () => props.model.mySeatIndex,
  (next, prev) => {
    // 同 handNumber 下换座/换人：视角所属的座位变了，看牌态必须立即失效。
    if (next !== prev) stopPeek();
  },
);

watch(
  () => props.overlayOpen,
  (open) => {
    if (open) releaseAllInput();
  },
);

onMounted(() => {
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);
  for (const name of RESIZE_EVENTS) window.addEventListener(name, syncSize);
  void init();
});

onBeforeUnmount(() => {
  disposed = true;
  loadToken += 1;
  if (loadTimer) {
    clearTimeout(loadTimer);
    loadTimer = null;
  }
  window.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("blur", onWindowBlur);
  document.removeEventListener("visibilitychange", onVisibilityChange);
  for (const name of RESIZE_EVENTS) window.removeEventListener(name, syncSize);
  releaseAllInput();
  teardownScene();
});
</script>

<style scoped>
.table-3d {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #19182b;
  z-index: 1;
}
.table-3d-canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: grab;
}
.table-3d-canvas:active {
  cursor: grabbing;
}
.table-3d-loading {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  margin: 0;
  /* 3D 画布是固定深色底（#19182b）：固定亮色，不吃浅色主题的深字 token。 */
  color: #dfe4ee;
  font-size: var(--fs-sm, 0.8125rem);
  letter-spacing: 0.06em;
}
</style>
