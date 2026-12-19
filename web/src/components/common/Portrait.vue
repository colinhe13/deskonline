<template>
  <span aria-hidden="true" class="portrait" :style="portraitPosition(avatar)" />
</template>
<script setup lang="ts">
import type { Avatar } from "../../stores/economy";
import { portraitPosition } from "./portrait";
defineProps<{ avatar?: Avatar }>();
</script>
<style scoped>
.portrait {
  display: inline-block;
  flex: none;
  background-image: url("../../assets/portraits.webp");
  background-repeat: no-repeat;
  background-color: var(--portrait-color, #77ebdb);
  width: var(--portrait-size, 42px);
  aspect-ratio: 1;
  border-radius: 50%;
}
</style>
