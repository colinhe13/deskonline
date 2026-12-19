<template>
  <div class="lobby-page">
    <GameStage>
      <template #tools>
        <div class="profile">
          <Portrait :avatar="economy.summary?.avatar" />
          <strong>{{ auth.user?.username }}</strong>
          <GameIcon name="chips" /><span aria-label="可用筹码">{{
            formatChips(economy.summary?.points ?? displayPoints)
          }}</span>
        </div>
        <ThemeToggle />
        <button
          class="logout-btn"
          title="退出登录"
          aria-label="退出登录"
          @click="auth.logout()"
        >
          <GameIcon name="exit" />
        </button>
      </template>
      <div
        v-if="economy.summary?.bailout.eligible"
        class="broke-banner"
        role="status"
      >
        <span>
          今日补给 +{{ formatChips(economy.summary.bailout.amount) }}
        </span>
        <button
          type="button"
          class="claim-bailout-btn"
          :disabled="economy.busy"
          @click="claimBailout"
        >
          一键领取
        </button>
      </div>
      <RoomList :rooms="lobby.rooms" @join="joinRoom" />
      <nav aria-label="大厅">
        <button @click="openStudio(false)">
          <GameIcon name="wardrobe" />装扮
        </button>
        <button class="shop-btn" @click="showShop = true">
          <GameIcon name="shop" />商店
        </button>
        <button class="leaderboard-btn" @click="showLeaderboard = true">
          <GameIcon name="trophy" />排行
        </button>
      </nav>
    </GameStage>
    <Transition name="modal">
      <LeaderboardModal
        v-if="showLeaderboard"
        @close="showLeaderboard = false"
      />
    </Transition>
    <Transition name="modal">
      <ShopInventoryModal v-if="showShop" @close="showShop = false">
        <button type="button" class="shop-btn" @click="openStudio(true)">
          我的形象
        </button>
      </ShopInventoryModal>
    </Transition>
    <AvatarStudio
      v-if="studio"
      :close-label="returnToShop ? '返回商店' : '返回大厅'"
      @close="
        studio = false;
        showShop = returnToShop;
      "
    />
    <Transition name="toast">
      <div v-if="toastMsg" class="lobby-toast" :class="toastKind">
        {{ toastMsg }}
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import {
  defineAsyncComponent,
  computed,
  ref,
  onMounted,
  onUnmounted,
} from "vue";
import { useRouter } from "vue-router";
import { useAuthStore } from "../stores/auth";
import { useLobbyStore } from "../stores/lobby";
import { useGameStore } from "../stores/game";
import { useEconomyStore } from "../stores/economy";
import { useWebSocket } from "../composables/useWebSocket";
import { useCountUp } from "../composables/useCountUp";
import { formatChips } from "../utils/format";
import RoomList from "../components/lobby/RoomList.vue";
import LeaderboardModal from "../components/lobby/LeaderboardModal.vue";
import ShopInventoryModal from "../components/economy/ShopInventoryModal.vue";
import Portrait from "../components/common/Portrait.vue";
import GameStage from "../components/common/GameStage.vue";
import GameIcon from "../components/common/GameIcon.vue";
import ThemeToggle from "../components/common/ThemeToggle.vue";
import type { RoomSummary } from "../stores/lobby";
import type { RoomDetail } from "../stores/game";

const auth = useAuthStore();
const lobby = useLobbyStore();
const game = useGameStore();
const economy = useEconomyStore();
const router = useRouter();
const { send, isOpen, onMessage, offMessage } = useWebSocket();

const displayPoints = useCountUp(computed(() => auth.user?.points ?? 0));

function handleRoomList(payload: unknown) {
  const p = payload as { rooms: RoomSummary[] };
  lobby.updateRooms(p.rooms);
}

function handleRoomState(payload: unknown) {
  const p = payload as { room: RoomDetail | null; reason?: string };
  if (p.room) {
    game.setRoom(p.room);
    game.setMyUserId(auth.user?.id ?? null);
    router.push(`/table/${p.room.id}`);
  }
}

function joinRoom(room: RoomSummary) {
  if (!isOpen()) {
    showToast("正在连接服务器，请稍候重试", "error");
    return;
  }
  send("room:join", { roomId: room.id });
}

const toastMsg = ref("");
const toastKind = ref<"error" | "info">("info");
const showLeaderboard = ref(false);
const showShop = ref(false);
const studio = ref(false);
const returnToShop = ref(false);
function openStudio(fromShop: boolean) {
  returnToShop.value = fromShop;
  showShop.value = false;
  studio.value = true;
}
const AvatarStudio = defineAsyncComponent(
  () => import("../components/economy/AvatarStudio.vue"),
);
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function showToast(message: string, kind: "error" | "info") {
  toastMsg.value = message;
  toastKind.value = kind;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastMsg.value = ""), 3000);
}

function handleRoomError(payload: unknown) {
  const p = payload as { message?: string };
  showToast(p.message || "操作失败", "error");
}

async function claimBailout() {
  const ok = await economy.claimBailout();
  showToast(
    ok ? "已领取今日低保" : economy.error || "领取失败",
    ok ? "info" : "error",
  );
}

onMounted(() => {
  void economy.fetchMe();
  void economy.fetchCatalog();
  onMessage("room:list", handleRoomList);
  onMessage("room:state", handleRoomState);
  onMessage("room:error", handleRoomError);
  send("room:list:request", {});
});

onUnmounted(() => {
  if (toastTimer) clearTimeout(toastTimer);
  offMessage("room:list", handleRoomList);
  offMessage("room:state", handleRoomState);
  offMessage("room:error", handleRoomError);
});
</script>

<style scoped>
.profile,
nav,
nav button,
.broke-banner {
  display: flex;
  align-items: center;
}
.profile {
  margin-right: auto;
  gap: 8px;
  font-size: 16px;
  font-weight: 750;
  min-width: 0;
}
.profile strong {
  max-width: 14ch;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  padding-right: 16px;
  margin-right: 6px;
  border-right: 1px solid #91a4aa;
}
.profile svg {
  color: var(--menu-accent);
}
nav {
  justify-content: space-evenly;
  margin-top: clamp(18px, 4dvh, 42px);
}
nav button {
  background: none;
  border: none;
  font-size: 15px;
  gap: 7px;
  flex-direction: column;
  font-weight: 800;
  color: inherit;
  min-width: 25%;
  transition: transform 0.17s;
}
nav .game-icon {
  width: 32px;
  height: 32px;
  stroke-width: 1.8;
}
nav button:hover,
nav button:focus-visible {
  color: var(--menu-accent);
  transform: translateY(-4px);
}
nav button:active {
  transform: scale(0.93);
}
.shop-modal .shop-btn,
.claim-bailout-btn {
  color: var(--accent);
  font-weight: bold;
  background: none;
  border: none;
  padding: 8px;
}
.broke-banner {
  justify-content: space-between;
  color: var(--menu-ink);
}
@media (max-width: 800px) and (orientation: portrait), (max-width: 600px) {
  .profile {
    padding: 5px 12px 5px 5px;
    --portrait-size: 32px;
    background: #0a213eb3;
    border-radius: 24px;
    font-size: 14px;
  }
  .profile svg {
    color: #ffdf5e;
  }
  .profile strong {
    padding-right: 9px;
    margin-right: 0;
  }
}
@media (max-width: 359px) {
  .profile {
    font-size: 12px;
    gap: 4px;
    --portrait-size: 27px;
  }
}
@media (max-height: 540px) {
  nav {
    margin-top: 12px;
  }
  nav button {
    font-size: 13px;
    gap: 3px;
  }
  nav svg {
    width: 24px;
    height: 24px;
  }
}
.lobby-toast {
  position: fixed;
  bottom: 32px;
  left: 50%;
  transform: translateX(-50%);
  padding: 0.6rem 1.2rem;
  border-radius: var(--radius-md);
  font-size: var(--fs-sm);
  z-index: var(--z-toast);
  box-shadow: var(--shadow-md);
}
.lobby-toast.error {
  background: var(--btn-solid);
  color: var(--on-solid);
}
.lobby-toast.info {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
}
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity var(--dur-base) var(--ease-out),
    transform var(--dur-base) var(--ease-out);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 16px);
}
</style>
