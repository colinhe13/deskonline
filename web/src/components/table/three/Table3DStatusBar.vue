<template>
  <div class="table-3d-status">
    <dl aria-label="牌局状态">
      <div class="t3d-status-item t3d-status-phase">
        <dt class="t3d-status-label">阶段</dt>
        <dd class="t3d-status-value">{{ phaseText }}</dd>
      </div>
      <div class="t3d-status-item t3d-status-blind">
        <dt class="t3d-status-label">盲注</dt>
        <dd class="t3d-status-value">{{ blindText }}</dd>
      </div>
      <div class="t3d-status-item t3d-status-pot">
        <dt class="t3d-status-label"><GameIcon name="chips" />底池</dt>
        <dd class="t3d-status-value">{{ potText }}</dd>
      </div>
    </dl>
    <slot />
  </div>
</template>

<script setup lang="ts">
import GameIcon from "../../common/GameIcon.vue";
import { computed } from "vue";
import { formatBlinds, formatPot, phaseLabel } from "../../../table3d/status";

const props = withDefaults(
  defineProps<{
    /** 来自 pokerState.phase 的原始快照值。 */
    phase?: string;
    /** 来自 pokerState.pot 的原始快照值。 */
    pot?: number;
    /** 来自 room.smallBlind 的原始快照值。 */
    smallBlind?: number;
    /** 来自 room.bigBlind 的原始快照值。 */
    bigBlind?: number;
  }>(),
  {
    phase: "waiting",
    pot: 0,
    smallBlind: 0,
    bigBlind: 0,
  },
);

const phaseText = computed(() => phaseLabel(props.phase));
const blindText = computed(() =>
  formatBlinds(props.smallBlind, props.bigBlind),
);
const potText = computed(() => formatPot(props.pot));
</script>

<style scoped>
/* 让状态项继续参与外层网格，结算浮层直接锚定整栏的下沿。 */
dl {
  display: contents;
}
.table-3d-status {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 29;
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin: 0;
  padding: 11px 17px;
  border-radius: 24px;
  border: 1px solid #3a4258;
  background: #19182be8;
  /* 固定深色 HUD：固定亮色，不吃浅色主题的 --text（#26292e）。 */
  color: #f7f3ea;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  /* 纯展示层：不拦截画布拖动与空位点选。 */
  pointer-events: none;
  user-select: none;
  font-size: 14px;
  line-height: 1.3;
}
.t3d-status-item {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  white-space: nowrap;
}
.t3d-status-item + .t3d-status-item {
  padding-left: 10px;
  border-left: 1px solid rgba(255, 255, 255, 0.14);
}
.t3d-status-label {
  color: #c9e9f4;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  letter-spacing: 0.06em;
}
.t3d-status-value {
  margin: 0;
  color: #f7f3ea;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  font-family: inherit;
  letter-spacing: 0.01em;
}
.t3d-status-pot .t3d-status-value {
  color: #ffe674;
  font-size: 1.24em;
  font-weight: 900;
}
@media (max-width: 768px) {
  .table-3d-status {
    top: 56px;
    left: 8px;
    right: 8px;
    width: fit-content;
    max-width: calc(100% - 16px);
    margin: 0 auto;
    gap: 8px;
    padding: 6px 10px;
    font-size: 12px;
    flex-wrap: wrap;
    justify-content: center;
  }
  .t3d-status-item + .t3d-status-item {
    padding-left: 8px;
  }
}
</style>
