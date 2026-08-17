<template>
  <div class="community-cards">
    <Card
      v-for="(card, i) in cards"
      :key="i"
      :card="card"
      :visible="true"
      effect="flip"
      :delay="i * 0.08"
    />
    <div v-for="i in emptySlots" :key="'empty-' + i" class="card-slot"></div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import Card from "./Card.vue";

const props = defineProps<{ cards: { rank: string; suit: string }[] }>();
const emptySlots = computed(() => Math.max(0, 5 - props.cards.length));
</script>

<style scoped>
.community-cards {
  display: flex;
  gap: 6px;
  justify-content: center;
  min-height: 58px;
  align-items: center;
}
.community-cards :deep(.card) {
  width: 42px;
  height: 58px;
}
.community-cards :deep(.card-rank) {
  font-size: 1rem;
}
.community-cards :deep(.card-suit) {
  font-size: 1.2rem;
}
.card-slot {
  width: 42px;
  height: 58px;
  border: 1px dashed rgba(38, 41, 46, 0.18);
  border-radius: 6px;
}
@media (max-width: 768px) {
  .community-cards {
    min-height: 40px;
  }
  .community-cards :deep(.card) {
    width: 30px;
    height: 42px;
  }
  .community-cards :deep(.card-rank) {
    font-size: 0.75rem;
  }
  .community-cards :deep(.card-suit) {
    font-size: 0.9rem;
  }
  .card-slot {
    width: 30px;
    height: 42px;
  }
}
</style>
