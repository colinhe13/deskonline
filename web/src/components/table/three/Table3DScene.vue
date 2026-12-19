<template>
  <div
    class="table-3d"
    :class="{
      'is-ready': ready,
      'in-hand': !!hero && !fitting,
      'in-overview': overview || !hero,
    }"
  >
    <div ref="frameEl" class="camera-frame" aria-hidden="true"></div>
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
    <OutfitPreview
      v-if="fitting && hero"
      :hero="hero"
      @change="preview"
      @close="closePreview"
    />
    <template v-else>
      <div v-if="ready" class="bet-labels" aria-label="本轮下注">
        <span
          v-for="bet in bets"
          :key="bet.seatIndex"
          class="chip-amount"
          :class="{
            compact: bet.compact,
            mine: model.seats[bet.seatIndex]?.isMe,
          }"
          :aria-label="
            (model.seats[bet.seatIndex]?.username ?? '') +
            ' 本轮已下 ' +
            bet.text
          "
          :style="{
            width: bet.width + 'px',
            transform: 'translate(' + bet.x + 'px,' + bet.y + 'px)',
          }"
          >{{ bet.text }}</span
        >
      </div>
      <Table3DToolbar
        :ready="ready"
        :overview="overview"
        :can-reset="Math.abs(yaw) > 0.01 || Math.abs(tilt) > 0.01"
        :seated="!!hero"
        @overview="toggleOverview"
        :peeking="peeking"
        :can-peek="canPeek"
        @reset="resetView"
        @switch-classic="emit('switch-classic')"
        @peek-start="startPeek"
        @peek-end="stopPeek"
      >
        <button
          class="roster-trigger"
          type="button"
          :aria-expanded="listing && !historyOpen"
          @click="toggleSeats"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="9" cy="8" r="3.5" />
            <path
              d="M2 20v-2a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v2M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6"
            />
          </svg>
          <span>座位</span> {{ occupied }}/{{ model.maxPlayers }}
        </button>
      </Table3DToolbar>
      <section
        v-if="listing"
        class="roster"
        :class="{ history: historyOpen }"
        :aria-label="historyOpen ? '本手行动' : '全桌座位'"
      >
        <header>
          <GameIcon :name="historyOpen ? 'history' : 'users'" />{{
            historyOpen ? "本手行动" : "座位与装备"
          }}
          <button type="button" @click="listing = false">关闭</button>
        </header>
        <template v-if="historyOpen">
          <p v-if="!actions.length && !latestBets.length" class="history-empty">
            本手暂无行动
          </p>
          <template v-if="!actions.length">
            <div
              v-for="s in latestBets"
              :key="s.seatIndex"
              class="action-entry"
            >
              <b>{{ s.isMe ? "我" : s.username }}</b
              >本轮已下 {{ formatChips(s.bet) }}
            </div>
          </template>
          <div v-for="(row, i) in actions" :key="i" class="action-entry">
            <small>{{ phaseLabel(row.street) }}</small>
            <b>{{ row.name }}</b
            ><span>{{ row.text }}</span>
            <small>本轮 {{ formatChips(row.streetTotal) }}</small>
          </div>
        </template>
        <template v-else>
          <button
            v-if="actions.length"
            type="button"
            @click="historyOpen = true"
          >
            本手行动记录 ›
          </button>
          <button
            v-if="hero?.isMe && !hero.isCurrent"
            type="button"
            @click="openPreview"
          >
            试穿
          </button>
          <div
            v-for="seat in model.seats"
            :key="seat.seatIndex"
            class="seat-row"
            :class="{ acting: seat.isCurrent }"
          >
            <button
              type="button"
              :disabled="!seat.selectable && (!seat.userId || seat.isMe)"
              @click="selectSeat(seat)"
            >
              <b
                >{{ seat.seatIndex + 1 }} ·
                {{ seat.username || (seat.reserved ? "已预约" : "空座") }}</b
              >
              <span v-if="seat.userId"
                >{{ seat.isMe ? "我 · " : "" }}{{ seat.isAi ? "AI · " : ""
                }}{{ formatChips(seat.chips) }}
                {{
                  seat.folded
                    ? "弃牌"
                    : seat.isCurrent
                      ? "行动中"
                      : seat.allIn
                        ? "全下"
                        : ""
                }}</span
              >
              <small v-if="seat.isDealer">庄家</small>
              <small v-if="seat.isSmallBlind">小盲</small>
              <small v-if="seat.isBigBlind">大盲</small>
              <small v-if="seat.pendingLeave">待离场</small>
              <small v-else-if="seat.autoManaged">托管</small>
              <small v-else-if="seat.connected === false && seat.userId"
                >离线</small
              >
              <small v-if="seat.bet">已下 {{ formatChips(seat.bet) }}</small>
              <small v-if="seat.equippedItems?.length">{{
                seat.equippedItems
                  .map((i) =>
                    i.originalOwnerName
                      ? i.name + "（夺自" + i.originalOwnerName + "）"
                      : i.name,
                  )
                  .join(" · ")
              }}</small>
            </button>
            <button
              v-if="seat.userId && !seat.isMe"
              type="button"
              @click="lookAtSeat(seat)"
            >
              看向
            </button>
          </div>
          <template v-if="model.pledgedItems?.length">
            <header>押物明细 · 已计入底池</header>
            <div
              class="seat-row"
              v-for="item in model.pledgedItems"
              :key="item.instanceId"
            >
              <b
                v-if="
                  item.originalOwnerId &&
                  item.originalOwnerId === model.myUserId &&
                  item.pledgedByUserId !== model.myUserId
                "
                >可夺回</b
              >
              {{ item.street === model.phase ? "本轮" : "已入池" }} ·
              {{ item.pledgedByUsername }} · {{ item.name }}　{{
                formatChips(item.value)
              }}
            </div>
          </template>
        </template>
      </section>
      <nav
        v-if="ready && hero"
        class="desk-shortcuts"
        aria-label="牌桌快捷操作"
      >
        <button
          type="button"
          class="last-action"
          :aria-expanded="historyOpen && listing"
          @click="showHistory"
        >
          <GameIcon name="history" />记录
        </button>
        <button
          type="button"
          class="wardrobe-btn"
          :disabled="hero.isCurrent"
          @click="openPreview"
        >
          <GameIcon name="wardrobe" />装扮
        </button>
      </nav>
      <div v-if="ready" class="hero-info">
        <span v-if="hero?.isDealer" class="dealer">D</span>
        <div>
          <small>{{ hero ? "我的筹码" : "观战中" }}</small
          ><strong v-if="hero"
            ><GameIcon name="chips" />{{ formatChips(hero.chips) }}</strong
          >
        </div>
        <span v-if="hero?.bet" class="hero-bet"
          >本轮 {{ formatChips(hero.bet) }}</span
        >
        <span v-if="hero?.folded" class="hero-state">已弃牌</span>
        <span v-else-if="hero?.allIn" class="hero-state">已全下</span>
        <span v-else-if="hero?.isBroke">吃土中</span>
      </div>
      <div class="desk-info" v-if="ready && !listing">
        <button
          v-if="model.pledgedItems?.length"
          type="button"
          @click="toggleSeats"
        >
          押物 × {{ model.pledgedItems.length }}
        </button>
        <button
          v-if="acting && !acting.isMe"
          type="button"
          @click="lookAtSeat(acting)"
        >
          行动中 · {{ acting.username }}
        </button>
      </div>
      <button
        v-if="inspected"
        type="button"
        class="pledge-detail"
        @click="inspectedId = null"
        title="点击关闭押物详情"
      >
        <strong>{{ inspected.icon }} {{ inspected.name }}</strong>
        <span
          >{{ inspected.pledgedByUsername }} ·
          {{ inspected.street === model.phase ? "本轮押上" : "已入池" }}
          {{ formatChips(inspected.value) }}</span
        >
        <b aria-hidden="true">×</b>
      </button>
      <div class="table-readout">
        <Table3DStatusBar
          :phase="phase"
          :pot="pot"
          :small-blind="smallBlind"
          :big-blind="bigBlind"
        >
          <ActionNotice
            v-if="
              ready &&
              !model.settlement &&
              !['waiting', 'settled', 'showdown'].includes(model.phase)
            "
            :key="[model.roomId, model.handNumber, model.myUserId].join('/')"
            :model="model"
          />
          <slot name="result" />
        </Table3DStatusBar>
        <button
          v-if="ready && model.communityCards.length"
          type="button"
          class="mini-board"
          :class="{ expanded: boardOpen }"
          :aria-expanded="boardOpen"
          :aria-label="boardOpen ? '收起公共牌' : '展开公共牌'"
          @click="boardOpen = !boardOpen"
        >
          <template v-if="boardOpen">
            <span
              v-for="card in model.communityCards"
              :key="card.rank + card.suit"
              :class="{ red: ['hearts', 'diamonds'].includes(card.suit) }"
              ><b>{{ card.rank }}</b
              ><b>{{ SUIT_SYMBOLS[card.suit] }}</b></span
            >
          </template>
          <template v-else><GameIcon name="cards" />公共牌</template>
        </button>
      </div>
    </template>
    <p v-if="!ready" class="table-3d-loading" role="status">
      正在加载 3D 牌桌…
    </p>
  </div>
</template>

<script setup lang="ts">
import GameIcon from "../../common/GameIcon.vue";
import type { ItemSlot } from "../../../stores/economy";
import { SUIT_SYMBOLS } from "../../../utils/cards";
import { formatChips } from "../../../utils/format";
import { useTableGaze } from "../../../composables/useTableGaze";
import ActionNotice from "./ActionNotice.vue";
import { actionVerbs, phaseLabel } from "../../../table3d/status";
import { heroSeat } from "../../../table3d/model";
import OutfitPreview from "./OutfitPreview.vue";
import type { Table3DSeat } from "../../../table3d/types";
import "./lounge.css";
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { loadTable3DScene } from "../../../table3d/loader";
import {
  turnToSeat,
  yawAfterDrag,
  cameraState,
  resetYawAt,
  CAMERA_RESET_MS,
  MAX_DOWN_TILT,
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
  BetLabel,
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

const frameEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
const ready = ref(false);
const peeking = ref(false);
const yaw = ref(0);
const tilt = ref(0);
function tiltBy(delta: number) {
  if (!overview.value && props.model.mySeatIndex !== null)
    tilt.value = Math.min(MAX_DOWN_TILT, Math.max(-0.62, tilt.value + delta));
}
const overview = ref(false);
const boardOpen = ref(false);
const inspectedId = ref<string | null>(null);
const inspected = computed(() =>
  props.model.pledgedItems?.find(
    (item) => item.instanceId === inspectedId.value,
  ),
);

const listing = ref(false);
const historyOpen = ref(false);
function showHistory() {
  releaseAllInput();
  listing.value = !(listing.value && historyOpen.value);
  historyOpen.value = listing.value;
}
// 旧服务端没有逐笔记录时，只展示快照中已确认的本轮金额。
const latestBets = computed(() =>
  props.model.seats
    .filter((s) => s.userId && s.bet > 0)
    .sort((a, b) => b.bet - a.bet),
);
const actions = computed(() => {
  const table = props.model;
  return [...(table.publicActions ?? [])].reverse().map((row) => {
    const seat = table.seats.find((s) => s.userId === row.userId);
    const name = seat?.isMe ? "我" : (seat?.username ?? "已离桌");
    const text =
      actionVerbs[row.action] +
      (row.amount > 0 ? " +" + formatChips(row.amount) : "");
    return { ...row, name, text };
  });
});
const fitting = ref(false);
function openPreview() {
  if (props.overlayOpen || !ready.value || hero.value?.isCurrent) return;
  releaseAllInput();
  listing.value = false;
  fitting.value = true;
}
function preview(seat: Table3DSeat, focus?: ItemSlot) {
  scene?.preview?.(seat, focus);
}
function closePreview() {
  if (!fitting.value) return;
  fitting.value = false;
  scene?.preview?.(null);
}

const hero = computed(() => heroSeat(props.model));
const canPeek = computed(
  () =>
    !!hero.value?.isMe &&
    !hero.value.folded &&
    hero.value.cards.length === 2 &&
    !["waiting", "settled", "showdown"].includes(props.model.phase),
);
const acting = computed(() => props.model.seats.find((s) => s.isCurrent));
const occupied = computed(
  () => props.model.seats.filter((s) => s.userId).length,
);
let observer: ResizeObserver | undefined;
function toggleSeats() {
  releaseAllInput();
  listing.value = !listing.value || historyOpen.value;
  historyOpen.value = false;
}
function selectSeat(seat: Table3DSeat) {
  listing.value = false;
  if (seat.userId && !seat.isMe) emit("show-profile", seat.userId);
  else if (seat.selectable) emit("sit", seat.seatIndex);
}
function seatTurn(seat: Table3DSeat) {
  const canvas = canvasEl.value;
  const aspect = canvas
    ? canvas.clientWidth /
      Math.max(1, frameEl.value?.clientHeight || canvas.clientHeight)
    : 1.6;
  return turnToSeat(seat.pose, aspect, props.model.maxPlayers, !hero.value);
}

function lookAtSeat(seat: Table3DSeat) {
  listing.value = false;
  overview.value = false;
  moveTo(seatTurn(seat));
}

// 稀疏房间若只有一名侧座对手，首次进入时稍向他转头，避免只看见空桌。
// 后续快照不抢镜头，回正仍看向对面。
function initialTurn() {
  if (!hero.value || props.model.phase !== "waiting" || occupied.value !== 2)
    return 0;
  const other = props.model.seats.find((s) => s.userId && !s.isMe);
  if (!other) return 0;
  const angle = seatTurn(other);
  return Math.abs(angle) > 0.7 ? angle * 0.7 : 0;
}

const gesture = new Table3DGesture();
let scene: Table3DSceneHandle | null = null;
useTableGaze(
  () => props.model,
  () => scene,
  () => {
    const canvas = canvasEl.value;
    if (!canvas || overview.value || fitting.value) return null;
    return {
      turn: yaw.value,
      tilt: tilt.value,
      aspect:
        canvas.clientWidth /
        Math.max(1, frameEl.value?.clientHeight || canvas.clientHeight),
    };
  },
);
let frame = 0;
let loadToken = 0;
let loadTimer: ReturnType<typeof setTimeout> | null = null;
let disposed = false;
let failed = false;
let resetFrom: number | null = null;
let targetYaw = 0;
let resetStartedAt = 0;
let gesturePointerId = 0;
let lastHandNumber = props.model.handNumber;

const RESIZE_EVENTS = ["resize", "orientationchange"] as const;

function applyCamera(): void {
  scene?.setCamera({
    ...cameraState(yaw.value, peeking.value),
    tilt: tilt.value,
    overview: overview.value,
  });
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
  if (!ready.value || props.overlayOpen || fitting.value) return;
  if (!canPeek.value) return;
  listing.value = false;
  peeking.value = true;
  applyCamera();
}

function stopPeek(): void {
  if (!peeking.value) return;
  peeking.value = false;
  applyCamera();
}

function toggleOverview() {
  overview.value = !overview.value;
  listing.value = false;
  resetView();
  applyCamera();
}

function resetView(): void {
  if (!ready.value) return;
  moveTo(0);
}
function moveTo(target: number) {
  tilt.value = 0;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
    yaw.value = target;
    resetFrom = null;
    applyCamera();
    return;
  }
  targetYaw = target;
  resetFrom = yaw.value;
  resetStartedAt = performance.now();
}

const bets = shallowRef<BetLabel[]>([]);
function tick(): void {
  if (disposed) return;
  if (resetFrom !== null) {
    const elapsed = performance.now() - resetStartedAt;
    yaw.value = resetYawAt(resetFrom, elapsed, targetYaw);
    if (elapsed >= CAMERA_RESET_MS) resetFrom = null;
    applyCamera();
  }
  try {
    scene?.render();
    // 镜头和筹码静止时场景返回同一引用，不触发 Vue 重绘。
    const next = scene?.betLabels?.();
    if (next && !fitting.value) bets.value = next;
  } catch {
    failWith("init-failed");
    return;
  }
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
  if (!ready.value || props.overlayOpen || fitting.value) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (listing.value) {
    listing.value = false;
    return;
  }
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
  if (!step.dragging) return;
  inspectedId.value = null;
  // 画面跟随手指或鼠标，上拖低头、下拖抬头。
  tiltBy(
    -step.deltaY *
      Math.min(0.0055, 2.5 / Math.max(1, frameEl.value?.clientHeight || 600)),
  );
  yaw.value = yawAfterDrag(
    yaw.value,
    step.deltaX,
    canvasEl.value?.clientWidth || 960,
  );
  applyCamera();
}

function onPointerUp(event: PointerEvent): void {
  if (!ready.value) return;
  const result = gesture.end(canvasPoint(event));
  releaseCapture();
  if (!result.click || props.overlayOpen) return;
  const item = scene?.hitPledge?.(result.up);
  if (item && item === scene?.hitPledge?.(result.down)) {
    inspectedId.value = item === inspectedId.value ? null : item;
    return;
  }
  inspectedId.value = null;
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
  scene?.resize(
    canvas.clientWidth,
    frameEl.value?.clientHeight || canvas.clientHeight,
    canvas.clientHeight,
  );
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
  if (fitting.value) {
    if (event.key === "Escape") closePreview();
    return;
  }
  if (listing.value) {
    if (event.key === "Escape") listing.value = false;
    return;
  }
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
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault();
    tiltBy(event.key === "ArrowUp" ? -0.11 : 0.11);
    applyCamera();
    return;
  }
  const next = yawFromKey(event.key, yaw.value);
  if (!next) return;
  event.preventDefault();
  if (next.reset) {
    resetView();
    return;
  }
  resetFrom = null;
  yaw.value = next.yaw;
  applyCamera();
}

function onWindowBlur(): void {
  const wasPeeking = peeking.value;
  releaseAllInput();
  // 后台页可能暂停动画帧，失焦时立刻覆盖上一帧的私牌。
  if (wasPeeking) {
    try {
      scene?.render();
    } catch {
      failWith("init-failed");
    }
  }
}

function onVisibilityChange(): void {
  if (document.visibilityState !== "visible") onWindowBlur();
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
    syncSize();
    yaw.value = initialTurn();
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
  (next, previous) => {
    // 换手清理看牌态；同一手内的快照更新不动相机。
    if (next.phase !== previous.phase || next.handNumber !== lastHandNumber)
      inspectedId.value = null;
    if (
      !next.communityCards.length ||
      next.handNumber !== lastHandNumber ||
      next.roomId !== previous.roomId
    )
      boardOpen.value = false;
    if (next.handNumber !== lastHandNumber) {
      closePreview();
      if (historyOpen.value) listing.value = false;
      lastHandNumber = next.handNumber;
      stopPeek();
    }
    if (hero.value?.isCurrent || !hero.value?.isMe) closePreview();
    scene?.update(next);
    syncSceneMeta();
  },
);

watch(
  () => props.model.mySeatIndex,
  (next, prev) => {
    // 换座或从观战入座后，从新座位平视，清除旧座位的看牌与转头状态。
    if (next !== prev) {
      closePreview();
      overview.value = false;
      resetFrom = null;
      tilt.value = 0;
      yaw.value = 0;
      releaseAllInput();
      applyCamera();
    }
  },
);

watch(
  () => props.overlayOpen,
  (open) => {
    if (open) {
      closePreview();
      listing.value = false;
      releaseAllInput();
    }
  },
);

watch(() => hero.value?.userId, closePreview);
// 身份和底牌变化可能伴随相同手号（例如引擎重建），及时中止本地掀牌。
watch(
  () =>
    [
      hero.value?.userId,
      canPeek.value,
      hero.value?.cards.map((c) => c.rank + c.suit).join(","),
    ].join("/"),
  stopPeek,
);
onMounted(() => {
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);
  for (const name of RESIZE_EVENTS) window.addEventListener(name, syncSize);
  if (typeof ResizeObserver !== "undefined" && canvasEl.value) {
    observer = new ResizeObserver(syncSize);
    observer.observe(canvasEl.value);
    if (frameEl.value) observer.observe(frameEl.value);
  }
  void init();
});

onBeforeUnmount(() => {
  observer?.disconnect();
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
.camera-frame {
  position: absolute;
  inset: 0;
  height: 100%;
  visibility: hidden;
  pointer-events: none;
}
.bet-labels {
  position: absolute;
  inset: 0;
  pointer-events: none;
  user-select: none;
  z-index: 2;
}
.chip-amount {
  position: absolute;
  left: 0;
  top: 0;
  display: block;
  text-align: center;
  color: #ffe76e;
  background: #07263df2;
  border-radius: 10px;
  box-shadow:
    0 1px 4px #02213277,
    inset 0 0 0 1px #fff5;
  font:
    800 14px/20px Arial,
    sans-serif;
  font-variant-numeric: tabular-nums;
}
.chip-amount.compact {
  font-size: 11px;
  line-height: 16px;
}
.chip-amount.mine {
  color: #72ffe1;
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
