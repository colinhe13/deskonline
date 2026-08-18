<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal">
      <h2>
        {{ username }}
        <span v-if="isAi" class="ai-badge">AI</span>
      </h2>

      <template v-if="isAi">
        <p class="placeholder">AI 玩家按 GTO 基准策略决策，不积累画像。</p>
      </template>
      <template v-else-if="!profile">
        <p class="placeholder">暂无观察数据。</p>
      </template>
      <template v-else-if="!profile.ready">
        <p class="placeholder">AI 观察中（已观察 {{ profile.hands }} 手）</p>
      </template>
      <template v-else>
        <div class="stats-grid">
          <div v-for="item in statItems" :key="item.label" class="stat-cell">
            <span class="stat-value">{{ item.value }}</span>
            <span class="stat-label">{{ item.label }}</span>
          </div>
        </div>
        <p v-if="profile.note" class="note">{{ profile.note }}</p>
        <p class="disclaimer">AI 观察，仅供娱乐</p>
      </template>

      <p v-if="isAi && canRemove && pendingLeave" class="pending-note">
        该 AI 将在本手结束后离场
      </p>
      <div class="modal-actions">
        <button
          v-if="isAi && canRemove && !pendingLeave"
          type="button"
          class="btn-remove"
          @click="$emit('remove')"
        >
          移除 AI
        </button>
        <button type="button" class="btn-ghost" @click="$emit('close')">
          关闭
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { ProfileView } from "../../stores/profiles";

const props = defineProps<{
  username: string;
  isAi: boolean;
  profile: ProfileView | null;
  canRemove?: boolean;
  pendingLeave?: boolean;
}>();
defineEmits<{ close: []; remove: [] }>();

function pct(v: number | null | undefined): string {
  return v == null ? "—" : `${v}%`;
}

const statItems = computed(() => {
  const s = props.profile?.stats;
  if (!s) return [];
  return [
    { label: "入池率 VPIP", value: pct(s.vpip) },
    { label: "翻前加注率 PFR", value: pct(s.pfr) },
    { label: "三注率 3-Bet", value: pct(s.threeBet) },
    { label: "翻后激进度 AF", value: s.af == null ? "—" : String(s.af) },
    { label: "面对加注弃牌率", value: pct(s.foldToRaise) },
    { label: "进摊牌率 WTSD", value: pct(s.wtsd) },
  ];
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
  padding: 1.6rem 1.5rem;
  width: 90%;
  max-width: 360px;
  box-shadow: var(--shadow-lg);
}
.modal h2 {
  margin-bottom: 0.75rem;
  color: var(--text);
  font-weight: 600;
  letter-spacing: 0.01em;
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.ai-badge {
  background: var(--allin-soft);
  color: var(--allin);
  font-size: 0.6rem;
  font-weight: 600;
  padding: 0.1rem 0.4rem;
  border-radius: var(--radius-pill);
}
.placeholder {
  color: var(--text-2);
  font-size: var(--fs-sm);
  margin-bottom: 1rem;
}
.stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.5rem;
  margin-bottom: 0.9rem;
}
.stat-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15rem;
  padding: 0.5rem 0.25rem;
  background: var(--bg-1);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.stat-value {
  color: var(--text);
  font-weight: 600;
  font-size: var(--fs-md);
  font-variant-numeric: tabular-nums;
}
.stat-label {
  color: var(--text-3);
  font-size: 0.58rem;
  text-align: center;
}
.note {
  color: var(--text);
  font-size: var(--fs-sm);
  line-height: 1.5;
  padding: 0.6rem 0.75rem;
  background: var(--accent-soft);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  margin-bottom: 0.6rem;
}
.disclaimer {
  color: var(--text-3);
  font-size: 0.58rem;
  text-align: right;
  margin-bottom: 0.9rem;
}
.modal-actions {
  display: flex;
  gap: 0.5rem;
}
.pending-note {
  color: var(--text-3);
  font-size: var(--fs-xs);
  text-align: center;
  margin-bottom: 0.6rem;
}
.modal-actions .btn-remove {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: var(--danger-border);
}
.modal-actions .btn-remove:hover {
  background: var(--danger-soft);
  color: var(--danger);
  filter: brightness(0.96);
}
.modal-actions button {
  flex: 1;
  min-height: 44px;
  padding: 0.6rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: var(--fs-sm);
  font-weight: 600;
  background: var(--surface-2);
  color: var(--text-2);
  transition:
    background var(--dur-fast) var(--ease-out),
    color var(--dur-fast);
}
.modal-actions button:hover {
  background: var(--bg-1);
  color: var(--text);
}
.modal-actions button:active {
  transform: scale(0.98);
}
</style>
