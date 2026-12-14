<template>
  <!--
    桌面层容器：A 阶段只有经典桌。3D（B 片）才会在同一个手、同一条连接上
    叠加画布并提供切换；这里只向经典桌透传数据与两个交互事件。
  -->
  <div class="table-surface" data-surface-mode="classic">
    <PokerTable
      :room="room"
      :poker-state="pokerState"
      :my-user-id="myUserId"
      :hand-result="handResult"
      :is-viewer-host="isViewerHost"
      @sit="(seatIndex) => emit('sit', seatIndex)"
      @show-profile="(userId) => emit('show-profile', userId)"
    />
  </div>
</template>

<script setup lang="ts">
import type { RoomDetail, PokerState, HandResultInfo } from "../../stores/game";
import PokerTable from "./PokerTable.vue";

defineProps<{
  room: RoomDetail | null;
  pokerState: PokerState | null;
  myUserId: string | null;
  handResult: HandResultInfo | null;
  isViewerHost?: boolean;
}>();

const emit = defineEmits<{
  sit: [seatIndex: number];
  "show-profile": [userId: string];
}>();
</script>

<style scoped>
.table-surface {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}
</style>
