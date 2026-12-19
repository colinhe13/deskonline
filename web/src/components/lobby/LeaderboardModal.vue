<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="board-title"
    >
      <header>
        <h2 id="board-title"><GameIcon name="trophy" />总资产排行榜</h2>
        <button type="button" aria-label="关闭排行榜" @click="$emit('close')">
          ×
        </button>
      </header>
      <details class="board-note">
        <summary>排名规则</summary>
        总资产 = 流动筹码 + 桌上筹码 + 物品原价 ·
        今日变化仅统计牌局盈亏（北京时间 0 点起算）
      </details>
      <p v-if="loading" class="board-status">加载中…</p>
      <p v-else-if="error" class="board-status error">{{ error }}</p>
      <p v-else-if="!entries.length" class="board-status">暂无排名</p>
      <ol v-else class="board">
        <li
          v-for="entry in entries"
          :key="entry.userId"
          class="board-row"
          :class="{ 'top-rank': entry.rank <= 3 }"
        >
          <span class="rank">{{ entry.rank }}</span>
          <span class="name">
            <strong :title="entry.username">{{ entry.username }}</strong>
            <span v-if="entry.isAi" class="ai-badge">AI</span>
            <span v-if="entry.isBroke" class="broke-tag">吃土中</span>
          </span>
          <div class="score">
            <span class="total">{{ formatChips(entry.total) }}</span>
            <span class="daily" :class="dailyClass(entry.dailyDelta)"
              >今日 {{ formatDaily(entry.dailyDelta) }}</span
            >
          </div>
        </li>
      </ol>
    </div>
  </div>
</template>

<script setup lang="ts">
import GameIcon from "../common/GameIcon.vue";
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
  padding: 1rem;
  width: 100%;
  max-height: 92dvh;
  overflow: auto;
  max-width: 430px;
  box-shadow: var(--shadow-lg);
}
header,
.modal h2 {
  display: flex;
  align-items: center;
  gap: 12px;
}
header button {
  margin-left: auto;
  background: none;
  border: 0;
  color: var(--text-2);
  width: 44px;
  height: 44px;
  font-size: 26px;
}
.modal h2 svg {
  color: var(--accent);
}
.modal h2 {
  font-size: 20px;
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
  gap: 8px;
  padding: 9px 2px;
  border-bottom: 1px solid var(--border);
  font-size: var(--fs-sm);
  color: var(--text);
}
.board-row.top-rank .rank {
  background: #ffdf53;
  color: #182d44;
  font-weight: 800;
}
.board-row:nth-child(2) .rank {
  background: #cce0ee;
}
.board-row:nth-child(3) .rank {
  background: #edb78d;
}
.rank {
  width: 28px;
  line-height: 28px;
  border-radius: 50%;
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
.name strong {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.score {
  display: grid;
  text-align: right;
}
.total {
  font-weight: 600;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.daily {
  flex: none;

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
  font-size: var(--fs-xs);
  color: var(--text-3);
}
.board-note summary {
  padding: 8px 0;
  cursor: pointer;
  font-size: 14px;
  color: var(--accent);
}
</style>
