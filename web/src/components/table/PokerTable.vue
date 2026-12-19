<template>
  <div class="poker-table">
    <div class="street" :title="room ? '#' + room.id : undefined">
      {{ phaseLabel(pokerState?.phase ?? "waiting") }}
    </div>
    <div ref="feltEl" class="table-felt">
      <div
        v-for="seat in mergedSeats"
        :key="seat.index"
        class="seat-position"
        :class="{ selectable: isSeatSelectable(seat) }"
        :style="seatStyle(seat.index)"
        @click="onSeatClick(seat)"
      >
        <PlayerSeat
          :seat="seat"
          :is-host="seat.isHost"
          :is-me="seat.isMe"
          :is-current="seat.isCurrent"
          :is-winner="seat.isWinner"
          :can-remove-ai="!!canManageAi && !!seat.isAi"
          :selectable="isSeatSelectable(seat)"
          @show-profile="onShowProfile(seat)"
        />
      </div>
      <div class="table-center">
        <PotDisplay
          :amount="pokerState?.pot || 0"
          :pledged-items="pokerState?.pledgedItems || []"
          :my-user-id="myUserId"
        />
        <CommunityCards :cards="pokerState?.communityCards || []" />
        <span v-if="room" class="table-id"
          >{{ room.smallBlind }} / {{ room.bigBlind }}</span
        >
      </div>
      <ChipFlight :flights="flights" @done="removeFlight" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import type { RoomDetail, PokerState, HandResultInfo } from "../../stores/game";
import {
  useTablePresentation,
  type PresentationSeat,
} from "../../composables/useTablePresentation";
import { phaseLabel } from "../../table3d/status";
import PlayerSeat from "./PlayerSeat.vue";
import CommunityCards from "./CommunityCards.vue";
import PotDisplay from "./PotDisplay.vue";
import ChipFlight, { type ChipFlightItem } from "./ChipFlight.vue";

const props = defineProps<{
  room: RoomDetail | null;
  pokerState: PokerState | null;
  myUserId: string | null;
  handResult: HandResultInfo | null;
  canManageAi?: boolean;
}>();

const emit = defineEmits<{
  sit: [seatIndex: number];
  "show-profile": [userId: string];
}>();

// 座位合并、行动者/赢家、空位可点性、在手与牌背判定都在共享展示层里，
// 本组件只负责经典桌的布局、几何与筹码动画。
const { mergedSeats, isSeatSelectable } = useTablePresentation(props);

function onShowProfile(seat: PresentationSeat) {
  if (seat.userId) emit("show-profile", seat.userId);
}

function onSeatClick(seat: PresentationSeat) {
  if (isSeatSelectable(seat)) emit("sit", seat.index);
}

// 下注筹码飞行动画：座位 bet 增加时，从该座位坐标飞向台面中心。
const flights = ref<ChipFlightItem[]>([]);
let flightSeq = 0;

watch(mergedSeats, (seats, prev) => {
  seats.forEach((seat, i) => {
    const prevBet = prev?.[i]?.bet ?? 0;
    const delta = seat.bet - prevBet;
    if (delta > 0 && seat.userId) {
      const pos = seatStyle(seat.index);
      const unit = Math.max(1, props.room?.bigBlind ?? 1);
      flights.value.push({
        id: ++flightSeq,
        from: { x: parseFloat(pos.left), y: parseFloat(pos.top) },
        count: Math.min(6, Math.max(1, Math.ceil(delta / unit))),
      });
    }
  });
});

function removeFlight(id: number) {
  flights.value = flights.value.filter((f) => f.id !== id);
}

// 与 CSS 的移动端断点保持一致；横竖屏切换时座位排布需要跟着变。
const mobileMediaQuery =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(max-width: 768px)")
    : null;
const isMobileLayout = ref(mobileMediaQuery?.matches ?? false);
function handleMediaChange(event: MediaQueryListEvent) {
  isMobileLayout.value = event.matches;
}

// 移动端座位按台面实测尺寸沿周长均布。
const feltEl = ref<HTMLElement | null>(null);
const feltSize = ref({ w: 0, h: 0 });
let feltObserver: ResizeObserver | null = null;

onMounted(() => {
  mobileMediaQuery?.addEventListener("change", handleMediaChange);
  if (feltEl.value && typeof ResizeObserver !== "undefined") {
    feltObserver = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      feltSize.value = { w: rect.width, h: rect.height };
    });
    feltObserver.observe(feltEl.value);
  }
});
onUnmounted(() => {
  mobileMediaQuery?.removeEventListener("change", handleMediaChange);
  feltObserver?.disconnect();
});

// 座位中心沿"台面内缩后的圆角矩形"周长等弧长分布（顺时针；0 号座在底部中点）。
// 内缩量保证座位盒（含手牌）不越过视口边缘或顶栏。
const SEAT_INSET_X = 42;
const SEAT_INSET_Y = 58;
function mobileSeatPoint(index: number, total: number) {
  const { w, h } = feltSize.value;
  if (w <= 0 || h <= 0) return { left: "50%", top: "50%" };
  // 矮屏的九人桌在上下边分别安排两席、三席，给两侧玩家和公共牌留出完整宽度。
  if (total === 9 && h < 390 && w < 445) {
    const col = [0.5, 0.234, 0.129, 0.129, 0.354, 0.646, 0.871, 0.871, 0.766];
    const row = [
      h - 48,
      h - 52,
      h * 0.546,
      h * 0.299,
      34,
      34,
      h * 0.299,
      h * 0.546,
      h - 52,
    ];
    return { left: col[index] * 100 + "%", top: (row[index] * 100) / h + "%" };
  }
  const insetY = h < 350 && w >= 445 ? 43 : SEAT_INSET_Y;
  const pathW = Math.max(1, w - SEAT_INSET_X * 2);
  const pathH = Math.max(1, h - insetY * 2);
  const r = Math.min(pathW * 0.28, pathH * 0.28, pathW / 2 - 1, pathH / 2 - 1);
  const arc = (Math.PI / 2) * r;
  const halfTop = pathW / 2 - r;
  const side = pathH - 2 * r;
  const bottom = pathW - 2 * r;
  // 周长九段：上右半边、右上弧、右边、右下弧、下边、左下弧、左边、左上弧、上左半边的入段
  const segs = [halfTop, arc, side, arc, bottom, arc, side, arc, halfTop];
  const perimeter = segs.reduce((sum, len) => sum + len, 0);
  // 半周长偏移：让 0 号座（进房默认座位）位于底部中点，顶部自然落两个座位。
  const frac = ((((index % total) + total) % total) / total + 0.5) % 1;
  let d = frac * perimeter;
  let seg = 0;
  while (seg < segs.length - 1 && d >= segs[seg]) {
    d -= segs[seg];
    seg++;
  }
  const px = SEAT_INSET_X;
  const py = insetY;
  const a = segs[seg] > 0 ? (d / segs[seg]) * (Math.PI / 2) : 0;
  let x: number;
  let y: number;
  switch (seg) {
    case 0: // 顶部中点向右
      x = w / 2 + d;
      y = py;
      break;
    case 1: // 右上角弧
      x = px + pathW - r + r * Math.sin(a);
      y = py + r * (1 - Math.cos(a));
      break;
    case 2: // 右边向下
      x = px + pathW;
      y = py + r + d;
      break;
    case 3: // 右下角弧
      x = px + pathW - r + r * Math.cos(a);
      y = py + pathH - r + r * Math.sin(a);
      break;
    case 4: // 底部向左
      x = px + pathW - r - d;
      y = py + pathH;
      break;
    case 5: // 左下角弧
      x = px + r - r * Math.sin(a);
      y = py + pathH - r + r * Math.cos(a);
      break;
    case 6: // 左边向上
      x = px;
      y = py + pathH - r - d;
      break;
    case 7: // 左上角弧
      x = px + r - r * Math.cos(a);
      y = py + r - r * Math.sin(a);
      break;
    default: // 顶部向左回到中点
      x = px + r + d;
      y = py;
      break;
  }
  return {
    left: `${(x / w) * 100}%`,
    top: `${(y / h) * 100}%`,
  };
}

function seatStyle(index: number) {
  const total = props.room?.maxPlayers || 9;
  // 只旋转屏幕坐标，真实座号和发给服务端的操作保持原值。
  const hero = props.myUserId
    ? props.room?.seats.find((s) => s.userId === props.myUserId)?.index
    : null;
  index = (index - (hero ?? 0) + total) % total;
  if (
    isMobileLayout.value ||
    (feltSize.value.w > 0 && feltSize.value.w < 760)
  ) {
    return mobileSeatPoint(index, total);
  }
  // +π/2：0 号座（进房默认座位）位于椭圆底部中点，与移动端一致。
  const angle = (2 * Math.PI * index) / total + Math.PI / 2;
  const x = 50 + 40 * Math.cos(angle);
  const y = 50 + 36 * Math.sin(angle);
  return {
    left: `${x}%`,
    top: `${y}%`,
  };
}
</script>

<style scoped>
.street {
  position: absolute;
  inset: 0 auto auto 50%;
  transform: translateX(-50%);
  line-height: 42px;
  color: var(--text);
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.1em;
}
.street::before {
  content: "";
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #08c6ac;
  margin: 0 7px 1px 0;
}
.poker-table {
  display: grid;
  place-items: center;
  grid-template: 100% / 100%;
  height: 100%;
  padding: 12px 18px 19px;
}
.table-felt {
  position: relative;
  isolation: isolate;
  container: felt / size;
  width: min(100%, 1100px);
  height: min(100%, 680px);
  border-radius: 46% / 50%;
  color: white;
  background:
    radial-gradient(#fff1 1px, transparent 1.2px) 0 0/9px 9px,
    radial-gradient(ellipse at 48% 35%, #019f92 0%, #057e81 45%, #055276 100%);
  box-shadow:
    0 0 0 4px #7bf2dc,
    0 0 0 11px #123650,
    0 7px 0 11px #0a263f,
    0 22px 34px #0450783b,
    inset 0 5px 30px #00294780;
}
.table-felt::before,
.table-felt::after {
  content: "";
  position: absolute;
  inset: 10px;
  border: 2px solid #b2ffea63;
  border-radius: inherit;
  pointer-events: none;
}
.table-felt::after {
  inset: 21% 20%;
  border: 1px solid #d8fff854;
}
.seat-position,
.table-center {
  position: absolute;
  transform: translate(-50%, -50%);
}
.seat-position {
  z-index: 2;
}
.seat-position:nth-child(4n + 1) {
  --portrait-color: #ffe07e;
}
.seat-position:nth-child(4n + 2) {
  --portrait-color: #8adfff;
}
.seat-position:nth-child(4n + 3) {
  --portrait-color: #ffada7;
}
.seat-position:nth-child(4n + 4) {
  --portrait-color: #83f6d2;
}
.seat-position.selectable {
  cursor: pointer;
}
.table-center {
  left: 50%;
  top: 50%;
  display: grid;
  justify-items: center;
  gap: clamp(5px, 1.7cqh, 14px);
}
.table-id {
  font-weight: 750;
  font-size: clamp(11px, 2.3cqh, 15px);
  color: #cbf7ef;
}
.table-id::before {
  content: "盲注 ";
  font-weight: 500;
}
.table-center:has(.pot-items[open]) {
  z-index: 4;
}
@media (max-width: 900px) and (orientation: portrait) {
  .poker-table {
    padding: 10px 13px 14px;
  }
  .table-felt {
    width: min(100%, 620px);
    height: 100%;
    border-radius: 30% / 22%;
    box-shadow:
      0 0 0 3px #7bf2dc,
      0 0 0 9px #123650,
      0 5px 0 9px #0a263f,
      inset 0 5px 24px #00395d80;
  }
  .table-felt::before {
    inset: 5px;
  }
  .table-felt::after {
    inset: 21% 18%;
    border-radius: 46%;
  }
}
@media (max-height: 500px) and (orientation: landscape) {
  .table-felt {
    border-radius: 23% / 45%;
  }
  .street {
    display: none;
  }
  .table-center {
    gap: 4px;
  }
}
</style>
