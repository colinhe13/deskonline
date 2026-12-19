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
    <Card v-for="i in emptySlots" :key="'empty-' + i" :visible="false" />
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
  --w: clamp(20px, min(6.5cqw, 13cqh), 66px);
  display: flex;
  gap: clamp(3px, 0.7cqw, 8px);
  justify-content: center;
  color: #123650;
  --card-face: white;
  --card-red: #e13854;
  --card-red-alt: #de314e;
  --card-black: #102e4a;
}
.community-cards :deep(.card) {
  width: var(--w);
  height: calc(var(--w) * 1.38);
  border-radius: calc(var(--w) * 0.135);
  box-shadow: 0 3px 0 #0038564d;
}
.community-cards :deep(.card-rank) {
  font-size: calc(var(--w) * 0.51);
  font-weight: 850;
}
.community-cards :deep(.card-suit) {
  font-size: calc(var(--w) * 0.61);
}
.community-cards :deep(.card-face-down) {
  background: #00435b4d;
  box-shadow: none;
  border: 1px dashed #e0fff673;
}
.community-cards :deep(.card-face-down .card-inner) {
  visibility: hidden;
}
@container felt (width < 650px) {
  .community-cards {
    --w: clamp(23px, min(9.2cqw, 13cqh), 43px);
  }
}
@container felt (height < 330px) and (width >= 445px) {
  .community-cards {
    --w: clamp(23px, 11.5cqh, 36px);
  }
}
</style>
