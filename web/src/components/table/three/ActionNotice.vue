<template>
  <div class="action-notice" role="status" aria-atomic="true">
    <div
      v-if="entry"
      :key="entry.id"
      :style="{ animationDuration: entry.duration + 'ms' }"
      class="notice-line"
      :data-action="entry.row.action"
    >
      <Portrait :avatar="entry.avatar" />
      <strong>{{ entry.name }}</strong>
      <small v-if="entry.row.street !== model.phase">{{
        phaseLabel(entry.row.street)
      }}</small>
      <span>{{ entry.verb }}</span>
      <b v-if="entry.value">{{ formatChips(entry.value) }}</b>
    </div>
  </div>
</template>

<script setup lang="ts">
import { shallowRef, watch } from "vue";
import type { PublicAction } from "../../../stores/game";
import type { Table3DModel, Table3DSeat } from "../../../table3d/types";
import { actionVerbs, phaseLabel } from "../../../table3d/status";
import { formatChips } from "../../../utils/format";
import Portrait from "../../common/Portrait.vue";

const props = defineProps<{ model: Table3DModel }>();
const entry = shallowRef<{
  id: number;
  row: PublicAction;
  name: string;
  avatar: Table3DSeat["avatar"];
  verb: string;
  value: number;
  duration: number;
}>();

// 按手牌挂载，初始快照只作基线。只播最新操作，不因筹码刷新重播或排队阻塞决策。
watch(
  () => props.model.publicActions?.length ?? 0,
  (count, previous, onCleanup) => {
    entry.value = undefined;
    const row = props.model.publicActions?.[count - 1];
    if (count <= previous || !row || row.action === "blind") return;
    const seat = props.model.seats.find((s) => s.userId === row.userId);
    const raise = row.action === "raise";
    const allIn = row.action === "allin";
    const duration = raise || allIn ? 2500 : 1500;
    entry.value = {
      duration,
      id: count,
      row,
      name: seat?.isMe ? "我" : seat?.username || "已离桌",
      avatar: seat?.avatar,
      verb: raise ? "加注至" : actionVerbs[row.action],
      value: raise ? row.streetTotal : row.amount,
    };
    const timer = window.setTimeout(() => {
      entry.value = undefined;
    }, duration);
    onCleanup(() => window.clearTimeout(timer));
  },
);
</script>

<style scoped>
.action-notice {
  position: absolute;
  top: calc(100% + 5px);
  left: 50%;
  translate: -50% 0;
  pointer-events: none;
  width: max-content;
  max-width: min(90cqw, 340px);
}
.notice-line {
  --tone: #b9eaff;
  --portrait-size: 26px;
  display: flex;
  gap: 7px;
  align-items: center;
  border-radius: 24px;
  background: #092841f5;
  color: var(--tone);
  font-size: 14px;
  font-weight: 750;
  line-height: 1;
  white-space: nowrap;
  padding: 3px 14px 3px 4px;
  box-shadow:
    0 2px 0 var(--tone),
    0 4px 12px #00162b38;
}
.notice-line[data-action="bet"] {
  --tone: #60f4d2;
}
.notice-line[data-action="call"] {
  --tone: #82cdff;
}
.notice-line[data-action="fold"] {
  --tone: #c2cfda;
}
.notice-line[data-action="raise"],
.notice-line[data-action="pledge"] {
  --tone: #ffe063;
}
.notice-line[data-action="allin"] {
  --tone: #ff987b;
}
strong {
  overflow: hidden;
  text-overflow: ellipsis;
  color: white;
  max-width: 9em;
}
b {
  font-size: 1.24em;
  font-variant-numeric: tabular-nums;
}
@media (prefers-reduced-motion: no-preference) {
  .notice-line {
    animation: reveal ease-out both;
  }
}
@keyframes reveal {
  0% {
    opacity: 0;
    transform: translateY(-5px);
  }
  7%,
  92% {
    opacity: 1;
    transform: translateY(0);
  }
  100% {
    opacity: 0;
  }
}
@container desk (width < 560px) or (height < 420px) {
  .notice-line {
    --portrait-size: 21px;
    font-size: 12px;
    gap: 5px;
    padding: 2px 10px 2px 3px;
  }
  .action-notice {
    top: calc(100% + 3px);
  }
}
</style>
