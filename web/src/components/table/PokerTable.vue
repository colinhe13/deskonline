<template>
  <div class="poker-table">
    <div class="table-felt">
      <div
        v-for="seat in mergedSeats"
        :key="seat.index"
        class="seat-position"
        :class="{
          selectable: !seat.userId && !seat.pendingReservation && canMoveSeats,
        }"
        :style="seatStyle(seat.index)"
        @click="onSeatClick(seat)"
      >
        <PlayerSeat
          :seat="seat"
          :is-host="seat.userId === room?.hostId"
          :is-me="seat.userId === myUserId"
          :is-current="isCurrentSeat(seat)"
          :is-winner="isWinner(seat)"
          :can-remove-ai="!!isViewerHost && !!seat.isAi"
          @show-profile="onShowProfile(seat)"
        />
      </div>
      <div class="table-center">
        <PotDisplay :amount="pokerState?.pot || 0" />
        <CommunityCards :cards="pokerState?.communityCards || []" />
        <span class="table-id">#{{ room?.id }}</span>
      </div>
      <ChipFlight :flights="flights" @done="removeFlight" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type {
  RoomDetail,
  PokerState,
  SeatInfo,
  PokerPlayer,
  HandResultInfo,
  PendingSeatReservationInfo,
} from "../../stores/game";
import PlayerSeat from "./PlayerSeat.vue";
import CommunityCards from "./CommunityCards.vue";
import PotDisplay from "./PotDisplay.vue";
import ChipFlight, { type ChipFlightItem } from "./ChipFlight.vue";

const props = defineProps<{
  room: RoomDetail | null;
  pokerState: PokerState | null;
  myUserId: string | null;
  handResult: HandResultInfo | null;
  isViewerHost?: boolean;
}>();

const emit = defineEmits<{
  sit: [seatIndex: number];
  "show-profile": [userId: string];
}>();

function onShowProfile(seat: MergedSeat) {
  if (seat.userId) emit("show-profile", seat.userId);
}

const isViewerSpectator = computed(
  () =>
    !!props.myUserId &&
    !!props.room?.spectators?.some((s) => s.userId === props.myUserId),
);

const canMoveSeats = computed(
  () =>
    !!props.myUserId &&
    !props.room?.pendingSeatReservations?.some(
      (reservation) => reservation.userId === props.myUserId,
    ) &&
    ((props.room?.status === "waiting" &&
      (!!props.room?.seats.some((s) => s.userId === props.myUserId) ||
        isViewerSpectator.value)) ||
      (props.room?.status === "playing" && isViewerSpectator.value)),
);

function onSeatClick(seat: MergedSeat) {
  if (!seat.userId && !seat.pendingReservation && canMoveSeats.value) {
    emit("sit", seat.index);
  }
}

interface MergedSeat extends SeatInfo {
  bet: number;
  folded: boolean;
  allIn: boolean;
  isDealer: boolean;
  cards: { rank: string; suit: string }[];
  showBacks: boolean;
  pendingReservation?: PendingSeatReservationInfo;
}

const mergedSeats = computed<MergedSeat[]>(() => {
  const seats = props.room?.seats || [];
  const handActive = !!props.pokerState && props.pokerState.phase !== "settled";
  return seats.map((seat) => {
    const player: PokerPlayer | undefined = props.pokerState?.players.find(
      (p) => p.userId === seat.userId,
    );
    const pendingReservation = props.room?.pendingSeatReservations?.find(
      (reservation) => reservation.seatIndex === seat.index,
    );
    return {
      ...seat,
      pendingReservation,
      chips: player ? player.chips : seat.chips,
      bet: player?.bet || 0,
      folded: player?.folded || false,
      allIn: player?.allIn || false,
      isDealer: player?.isDealer || false,
      cards: player?.cards || [],
      showBacks: handActive && !!player && !player.folded,
    };
  });
});

// 下注筹码飞行动画：座位 bet 增加时，从该座位坐标飞向台面中心。
const flights = ref<ChipFlightItem[]>([]);
let flightSeq = 0;

watch(mergedSeats, (seats, prev) => {
  seats.forEach((seat, i) => {
    const prevBet = prev?.[i]?.bet ?? 0;
    if (seat.bet > prevBet && seat.userId) {
      const pos = seatStyle(seat.index);
      flights.value.push({
        id: ++flightSeq,
        from: { x: parseFloat(pos.left), y: parseFloat(pos.top) },
      });
    }
  });
});

function removeFlight(id: number) {
  flights.value = flights.value.filter((f) => f.id !== id);
}

function isCurrentSeat(seat: MergedSeat): boolean {
  if (!props.pokerState) return false;
  const current = props.pokerState.players[props.pokerState.currentPlayerIndex];
  return current?.userId === seat.userId && seat.userId !== null;
}

function isWinner(seat: MergedSeat): boolean {
  if (!props.handResult || !seat.userId) return false;
  return props.handResult.winners.some((w) => w.userId === seat.userId);
}

// 与 CSS 的移动端断点保持一致；横竖屏切换时座位半径需要跟着变。
const mobileMediaQuery =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(max-width: 768px)")
    : null;
const isMobileLayout = ref(mobileMediaQuery?.matches ?? false);
function handleMediaChange(event: MediaQueryListEvent) {
  isMobileLayout.value = event.matches;
}
onMounted(() => {
  mobileMediaQuery?.addEventListener("change", handleMediaChange);
});
onUnmounted(() => {
  mobileMediaQuery?.removeEventListener("change", handleMediaChange);
});

function seatStyle(index: number) {
  const total = props.room?.maxPlayers || 9;
  const angle = (2 * Math.PI * index) / total - Math.PI / 2;
  if (isMobileLayout.value) {
    // 台面是大圆角矩形：用超椭圆（n=4）让座位贴住直边与圆角，
    // 避免椭圆排布造成的横向过挤、纵向过散。
    const exp = 0.5; // 2/n
    const cx = Math.sign(Math.cos(angle)) * Math.abs(Math.cos(angle)) ** exp;
    const cy = Math.sign(Math.sin(angle)) * Math.abs(Math.sin(angle)) ** exp;
    return {
      left: `${50 + 38 * cx}%`,
      top: `${50 + 45 * cy}%`,
    };
  }
  const x = 50 + 42 * Math.cos(angle);
  const y = 50 + 38 * Math.sin(angle);
  return {
    left: `${x}%`,
    top: `${y}%`,
  };
}
</script>

<style scoped>
.poker-table {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
.table-felt {
  position: relative;
  width: 90%;
  max-width: min(800px, calc((100dvh - 240px) * 1.6));
  aspect-ratio: 1.6;
  border-radius: 50%;
  background: var(--felt);
  border: 1px solid var(--felt-border);
}
.seat-position {
  position: absolute;
  transform: translate(-50%, -50%);
}
.seat-position.selectable {
  cursor: pointer;
}
.table-center {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.table-id {
  color: var(--text-3);
  font-size: var(--fs-sm);
  letter-spacing: 0.1em;
}

@media (max-width: 768px) {
  /* Keep compact-table seat information above the center card area. */
  .seat-position {
    z-index: 1;
  }
  .table-felt {
    width: 100%;
    max-width: none;
    height: 100%;
    aspect-ratio: auto;
    /* 大圆角矩形：铺满表头与操作区之间的可用区域，替代近圆形台面。 */
    border-radius: clamp(24px, 6vw, 48px);
  }
  .table-center {
    z-index: 0;
    transform: translate(-50%, calc(-50% + 8px));
    gap: 4px;
  }
  .table-id {
    font-size: 0.65rem;
  }
}
</style>
