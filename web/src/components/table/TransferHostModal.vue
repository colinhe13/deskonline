<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal">
      <h2>移交房主</h2>
      <p class="hint">选择一名玩家接任房主：</p>
      <div class="player-list">
        <button
          v-for="p in candidates"
          :key="p.index"
          class="player-btn"
          @click="$emit('transfer', p.userId!)"
        >
          <span class="player-avatar" aria-hidden="true">{{
            p.username?.charAt(0).toUpperCase()
          }}</span>
          {{ p.username }}
        </button>
        <p v-if="candidates.length === 0" class="empty">没有其他玩家可移交</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-ghost" @click="$emit('close')">
          取消
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { SeatInfo } from "../../stores/game";

const props = defineProps<{ seats: SeatInfo[]; myUserId: string | null }>();
defineEmits<{ close: []; transfer: [userId: string] }>();

const candidates = computed(() =>
  props.seats.filter((s) => s.userId && s.userId !== props.myUserId && !s.isAi),
);
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(38, 41, 46, 0.28);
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
  max-width: 360px;
  box-shadow: var(--shadow-lg);
}
.modal h2 {
  margin-bottom: 0.5rem;
  color: var(--text);
  font-weight: 600;
  letter-spacing: 0.02em;
}
.hint {
  font-size: var(--fs-sm);
  color: var(--text-3);
  margin-bottom: 0.75rem;
}
.player-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-bottom: 1rem;
}
.player-btn {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.6rem 0.75rem;
  min-height: 44px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: var(--fs-sm);
  text-align: left;
  color: var(--text);
  transition:
    border-color var(--dur-fast),
    background var(--dur-fast);
}
.player-btn:hover {
  background: var(--bg-1);
  border-color: var(--border-strong);
}
.player-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: linear-gradient(135deg, #9fb0c6, #7d92ad);
  color: #fff;
  font-size: var(--fs-xs);
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.empty {
  color: var(--text-3);
  font-size: var(--fs-sm);
  text-align: center;
}
.modal-actions {
  display: flex;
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
  background: transparent;
  color: var(--text-2);
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.modal-actions button:hover {
  color: var(--text);
  background: var(--bg-1);
}
.modal-actions button:active {
  transform: scale(0.98);
}
</style>
