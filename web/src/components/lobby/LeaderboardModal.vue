<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal">
      <h2>总资产排行榜</h2>
      <p class="board-note">
        总资产 = 流动筹码 + 桌上筹码 + 物品原价 · 今日变化仅统计牌局盈亏（北京时间
        0 点起算）
      </p>
      <p v-if="loading" class="board-status">加载中…</p>
      <p v-else-if="error" class="board-status error">{{ error }}</p>
      <ol v-else class="board">
        <li
          v-for="entry in entries"
          :key="entry.userId"
          class="board-row"
          :class="{ 'top-rank': entry.rank <= 3 }"
        >
          <span class="rank">{{ entry.rank }}</span>
          <span class="name">
            {{ entry.username }}
            <span v-if="entry.isAi" class="ai-badge">AI</span>
            <span v-if="entry.isBroke" class="broke-tag">吃土中</span>
          </span>
          <span class="daily" :class="dailyClass(entry.dailyDelta)">
            {{ formatDaily(entry.dailyDelta) }}
          </span>
          <span class="total">{{ formatChips(entry.total) }}</span>
        </li>
      </ol>
      <div class="modal-actions">
        <button type="button" class="btn-ghost" @click="$emit('close')">
          关闭
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import { http } from "../../utils/http";
import { formatChips } from "../../utils/format";
import { useWebSocket } from "../../composables/useWebSocket";

interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  isAi: boolean;
  total: number;
  dailyDelta: number;
  itemsValue?: number;
  isBroke?: boolean;
}

defineEmits<{ close: [] }>();

function formatDaily(delta: number): string {
  if (delta > 0) return `+${formatChips(delta)}`;
  return formatChips(delta);
}

function dailyClass(delta: number): string {
  if (delta > 0) return "daily-up";
  if (delta < 0) return "daily-down";
  return "daily-flat";
}

const entries = ref<LeaderboardEntry[]>([]);
const loading = ref(true);
const error = ref("");
const revision = ref(0);
const { onMessage, offMessage } = useWebSocket();

function applySnapshot(payload: unknown) {
  const p = payload as {
    entries?: LeaderboardEntry[];
    revision?: number;
  };
  if (!Array.isArray(p.entries)) return;

  const nextRevision =
    typeof p.revision === "number" && Number.isFinite(p.revision)
      ? p.revision
      : revision.value;
  if (nextRevision < revision.value) return;

  entries.value = p.entries;
  revision.value = nextRevision;
  loading.value = false;
  error.value = "";
}

function handleLeaderboardUpdate(payload: unknown) {
  applySnapshot(payload);
}

async function loadLeaderboard() {
  try {
    const res = await http.get("/api/leaderboard");
    applySnapshot(res.data);
  } catch {
    if (entries.value.length === 0) {
      error.value = "排行榜加载失败，请重试";
    }
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  onMessage("leaderboard:update", handleLeaderboardUpdate);
  void loadLeaderboard();
});

onUnmounted(() => {
  offMessage("leaderboard:update", handleLeaderboardUpdate);
});
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  z-index: var(--z-modal);
}
.modal {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  padding: 1.75rem 1.5rem;
  width: 90%;
  max-width: 430px;
  box-shadow: var(--shadow-lg);
}
.modal h2 {
  margin-bottom: 0.9rem;
  color: var(--text);
  font-weight: 600;
  letter-spacing: 0.02em;
}
.board-status {
  text-align: center;
  color: var(--text-3);
  font-size: var(--fs-sm);
  padding: 1.5rem 0;
}
.board-status.error {
  color: var(--danger);
}
.board {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 55vh;
  overflow-y: auto;
}
.board-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.55rem 0.6rem;
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
  color: var(--text);
}
.board-row:nth-child(odd) {
  background: var(--bg-1);
}
.board-row.top-rank .rank {
  color: var(--text);
  font-weight: 700;
}
.rank {
  width: 2.2ch;
  text-align: center;
  color: var(--text-3);
  flex: none;
  font-variant-numeric: tabular-nums;
}
.name {
  flex: 1;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.broke-tag {
  flex: none;
  font-size: var(--fs-xs);
  padding: 0.05rem 0.4rem;
  border-radius: var(--radius-pill);
  background: var(--surface-sunken);
  color: var(--text-2);
  border: 1px dashed var(--border-strong);
}
.ai-badge {
  flex: none;
  font-size: var(--fs-xs);
  padding: 0.05rem 0.4rem;
  border-radius: var(--radius-pill);
  background: var(--allin-soft);
  color: var(--allin);
  border: 1px solid rgba(122, 107, 192, 0.25);
}
.total {
  font-weight: 600;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.daily {
  flex: none;
  width: 6.5ch;
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: var(--fs-xs);
}
.daily-up {
  color: var(--success);
}
.daily-down {
  color: var(--danger);
}
.daily-flat {
  color: var(--text-3);
}
.board-note {
  margin: -0.5rem 0 0.8rem;
  font-size: var(--fs-xs);
  color: var(--text-3);
}
.modal-actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 1.1rem;
}
.modal-actions button {
  flex: 1;
  min-height: 44px;
  padding: 0.6rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: var(--fs-sm);
  font-weight: 500;
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.btn-ghost {
  background: transparent;
  color: var(--text-2);
}
.btn-ghost:hover {
  color: var(--text);
  background: var(--bg-1);
}
</style>
