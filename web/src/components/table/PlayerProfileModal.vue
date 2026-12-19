<template>
  <div class="modal-overlay game-shade" @click.self="$emit('close')">
    <div
      class="modal game-panel"
      role="dialog"
      aria-modal="true"
      aria-label="玩家画像"
    >
      <h2>
        <Portrait :avatar="avatar" />
        {{ username }}
        <span v-if="isAi" class="ai-badge">AI</span>
      </h2>
      <div v-if="equipment?.length" class="profile-items">
        <span v-for="part in equipment" :key="part.instanceId">{{
          part.name
        }}</span>
      </div>

      <template v-if="isAi">
        <p class="placeholder">AI 玩家按 GTO 基准策略决策，不积累画像。</p>
      </template>
      <template v-else-if="!profile">
        <p class="placeholder">暂无观察数据。</p>
      </template>
      <template v-else-if="!profile.ready">
        <p class="placeholder">数据积累中（已观察 {{ profile.hands }} 手）</p>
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
import Portrait from "../common/Portrait.vue";
import type { Avatar, EquippedItemView } from "../../stores/economy";
import { computed } from "vue";
import type { ProfileView } from "../../stores/profiles";

const props = defineProps<{
  avatar?: Avatar;
  equipment?: EquippedItemView[];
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
