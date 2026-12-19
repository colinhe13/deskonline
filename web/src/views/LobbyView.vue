<template>
  <div class="lobby-page">
    <header class="lobby-header">
      <h1>大厅</h1>
      <div class="user-info">
        <span class="user-name">{{ auth.user?.username }}</span>
        <span class="points-pill">
          <span class="points-label">积分</span>
          <span class="points">{{ formatChips(displayPoints) }}</span>
        </span>
        <span v-if="economy.summary" class="assets-pill">
          <span class="points-label">总资产</span>
          <span class="assets-value">
            {{ formatChips(economy.summary.totalAssets) }}
          </span>
        </span>
        <ThemeToggle />
        <button class="shop-btn" @click="showShop = true">商店 / 衣橱</button>
        <button class="leaderboard-btn" @click="showLeaderboard = true">
          排行榜
        </button>
        <button class="logout-btn" @click="auth.logout()">退出</button>
      </div>
    </header>
    <div
      v-if="economy.summary?.bailout.eligible"
      class="broke-banner"
      role="status"
    >
      <span>
        当前处于吃土状态，可领取今日低保 +{{
          formatChips(economy.summary.bailout.amount)
        }}
        翻身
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
    <main class="lobby-content">
      <RoomList :rooms="lobby.rooms" @join="joinRoom" />
    </main>
    <Transition name="modal">
      <LeaderboardModal
        v-if="showLeaderboard"
        @close="showLeaderboard = false"
      />
    </Transition>
    <Transition name="modal">
      <ShopInventoryModal v-if="showShop" @close="showShop = false">
        <button
          type="button"
          class="shop-btn"
          @click="
            studio = true;
            showShop = false;
          "
        >
          我的形象
        </button>
      </ShopInventoryModal>
    </Transition>
    <AvatarStudio
      v-if="studio"
      @close="
        studio = false;
        showShop = true;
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
.lobby-page {
  min-height: 100dvh;
  background:
    radial-gradient(90% 50% at 50% -10%, var(--bg-1) 0%, var(--glow-fade) 60%),
    var(--bg-0);
}
.lobby-header {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem 2rem;
  background: var(--surface-glass);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}
.lobby-header h1 {
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text);
}
.user-info {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  font-size: var(--fs-sm);
}
.user-name {
  color: var(--text-2);
}
.points-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.35rem 0.8rem;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  box-shadow: var(--shadow-sm);
}
.points-label {
  color: var(--text-3);
  font-size: var(--fs-xs);
}
.points {
  min-width: 2ch;
  text-align: right;
  color: var(--text);
  font-weight: 600;
}
.assets-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0.8rem;
  background: var(--accent-soft);
  border: 1px solid var(--accent-ring);
  border-radius: var(--radius-pill);
}
.assets-value {
  color: var(--accent);
  font-weight: 600;
}
.broke-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding: 0.55rem 1rem;
  background: var(--warn-soft);
  border-bottom: 1px solid var(--warn);
  color: var(--warn);
  font-size: var(--fs-sm);
}
.claim-bailout-btn {
  min-height: 34px;
  padding: 0.25rem 0.85rem;
  border: none;
  border-radius: var(--radius-pill);
  background: var(--btn-solid);
  color: var(--on-solid);
  font-size: var(--fs-xs);
  font-weight: 600;
  cursor: pointer;
}
.claim-bailout-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.logout-btn,
.leaderboard-btn,
.shop-btn {
  padding: 0.4rem 0.9rem;
  min-height: 44px;
  border-radius: var(--radius-pill);
  cursor: pointer;
  font-size: var(--fs-sm);
  transition:
    color var(--dur-fast),
    border-color var(--dur-fast),
    background var(--dur-fast);
}
.logout-btn {
  background: transparent;
  color: var(--text-2);
  border: 1px solid var(--border-strong);
}
.logout-btn:hover {
  color: var(--text);
  background: var(--surface-2);
}
.leaderboard-btn,
.shop-btn {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-sm);
}
.leaderboard-btn:hover,
.shop-btn:hover {
  border-color: var(--border-strong);
  background: var(--bg-1);
}
.modal-enter-active,
.modal-leave-active {
  transition: opacity var(--dur-base) var(--ease-out);
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.lobby-content {
  padding: 2rem;
  max-width: 820px;
  margin: 0 auto;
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

/* 积分与资产占独立空间，窄屏下工具栏移到下一行。 */
.lobby-header h1,
.user-info > button {
  flex: none;
  white-space: nowrap;
}
.user-info {
  min-width: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.user-name {
  max-width: 16ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (max-width: 1000px) {
  .lobby-header {
    padding: 8px max(12px, env(safe-area-inset-right)) 8px
      max(12px, env(safe-area-inset-left));
    gap: 12px;
  }
  .user-info {
    gap: 6px;
  }
  .user-name {
    display: none;
  }
  .user-info > button:not(.theme-toggle),
  .points-pill,
  .assets-pill {
    padding-inline: 10px;
  }
  .lobby-content {
    padding: 14px
      max(12px, env(safe-area-inset-left), env(safe-area-inset-right));
  }
}
@media (max-width: 730px) {
  .lobby-header {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) minmax(0, 0.77fr) auto;
    gap: 8px;
  }
  .lobby-header h1 {
    font-size: 18px;
  }
  .user-info {
    display: contents;
  }
  .points-pill,
  .assets-pill {
    justify-content: center;
    gap: 5px;
    padding: 5px;
    font-size: 12px;
    line-height: 1.4;
    border-radius: 11px;
    flex-wrap: wrap;
    overflow-wrap: anywhere;
  }

  .points-label {
    white-space: nowrap;
  }
  .user-info > button {
    grid-row: 2;
    font-size: 13px;
  }

  .assets-pill {
    grid-column: 3 / -1;
  }
  .lobby-header:not(:has(.assets-pill)) .points-pill {
    grid-column: 2/-1;
  }
  .user-info > button:not(.theme-toggle) {
    padding-inline: 5px;
    border-radius: 12px;
  }
}
@media (max-height: 500px) {
  .lobby-header {
    position: static;
  }
}
@media (orientation: portrait) and (max-width: 768px) {
  .lobby-page {
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  .lobby-header {
    padding-top: max(8px, env(safe-area-inset-top, 0px));
  }
}
</style>
