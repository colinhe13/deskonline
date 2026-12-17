<template>
  <div class="lobby-page">
    <header class="lobby-header">
      <h1>大厅</h1>
      <div class="user-info">
        <span class="user-name">{{ auth.user?.username }}</span>
        <span class="points-pill">
          <span class="points-label">积分</span>
          <span class="points">{{ displayPoints }}</span>
        </span>
        <ThemeToggle />
        <button class="leaderboard-btn" @click="showLeaderboard = true">
          排行榜
        </button>
        <button class="logout-btn" @click="auth.logout()">退出</button>
      </div>
    </header>
    <main class="lobby-content">
      <RoomList :rooms="lobby.rooms" @join="joinRoom" />
    </main>
    <Transition name="modal">
      <LeaderboardModal
        v-if="showLeaderboard"
        @close="showLeaderboard = false"
      />
    </Transition>
    <Transition name="toast">
      <div v-if="toastMsg" class="lobby-toast" :class="toastKind">
        {{ toastMsg }}
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { useAuthStore } from "../stores/auth";
import { useLobbyStore } from "../stores/lobby";
import { useGameStore } from "../stores/game";
import { useWebSocket } from "../composables/useWebSocket";
import { useCountUp } from "../composables/useCountUp";
import RoomList from "../components/lobby/RoomList.vue";
import LeaderboardModal from "../components/lobby/LeaderboardModal.vue";
import ThemeToggle from "../components/common/ThemeToggle.vue";
import type { RoomSummary } from "../stores/lobby";
import type { RoomDetail } from "../stores/game";

const auth = useAuthStore();
const lobby = useLobbyStore();
const game = useGameStore();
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

onMounted(() => {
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
.logout-btn,
.leaderboard-btn {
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
.leaderboard-btn {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-sm);
}
.leaderboard-btn:hover {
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

@media (max-width: 768px) {
  .lobby-header {
    padding: 0.75rem 1rem;
  }
  .user-name {
    display: none;
  }
  .lobby-content {
    padding: 1.25rem 1rem;
  }
}

@media (max-width: 480px) {
  .lobby-header {
    padding: 0.6rem 0.75rem;
  }
  .lobby-header h1 {
    font-size: var(--fs-md);
  }
  .user-info {
    gap: 0.5rem;
  }
  .points-pill {
    padding: 0.25rem 0.6rem;
    font-size: var(--fs-xs);
  }
  .logout-btn {
    min-height: 40px;
    padding: 0.3rem 0.7rem;
    font-size: var(--fs-xs);
  }
  .leaderboard-btn {
    min-height: 40px;
    padding: 0.3rem 0.7rem;
    font-size: var(--fs-xs);
  }
  .lobby-content {
    padding: 0.9rem 0.75rem;
  }
  .room-info {
    gap: 0.6rem;
    font-size: var(--fs-xs);
  }
}
</style>
