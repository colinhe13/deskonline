<template>
  <span aria-hidden="true" class="item-icon" :style="tile">{{
    tile ? "" : fallback
  }}</span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import ids from "../../assets/wardrobe.json";
import atlas from "../../assets/wardrobe.webp";

const props = defineProps<{ itemId: string; fallback: string }>();
// 静态图集由 scripts/table3d/wardrobe.html 烘焙，列表不创建 WebGL 上下文。
const tile = computed(() => {
  const index = ids.indexOf(props.itemId);
  if (index < 0) return undefined;
  const columns = 8;
  const rows = Math.ceil(ids.length / columns);
  return {
    backgroundImage: `url(${atlas})`,
    backgroundSize: `${columns * 100}% ${rows * 100}%`,
    backgroundPosition: `${((index % columns) * 100) / (columns - 1)}% ${(Math.floor(index / columns) * 100) / Math.max(1, rows - 1)}%`,
  };
});
</script>
<style scoped>
.item-icon {
  display: grid;
  place-items: center;
  width: 46px;
  aspect-ratio: 1;
  flex: none;
  background-color: #bead95;
  background-repeat: no-repeat;
  border-radius: 8px;
  box-shadow: inset 0 0 0 1px #86694250;
}
</style>
