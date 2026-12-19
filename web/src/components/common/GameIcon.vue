<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="game-icon"
  >
    <path :d="icons[name]" />
  </svg>
</template>
<script setup lang="ts">
const icons = {
  user: "M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M4 21v-2a8 5 0 0 1 16 0v2",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3",
  key: "M5 11a5 5 0 1 1 8 0l-9 9H2v-4l3-3H8v-2zM10 7h.1",
  mic: "M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zm-4 6a7 7 0 0 0 14 0m-7 7v3",
  micOff:
    "M3 3l18 18M9 5a3 3 0 0 1 6 1v5m-6-2v3a3 3 0 0 0 4 3m-8-3a7 7 0 0 0 10 6m-3 1v3",

  cards:
    "M8 20l-3 1L1 6l9-3 1 3 M12 5h9a1 1 0 0 1 1 1v15H11V6a1 1 0 0 1 1-1zm4.5 5-2 3 2 3 2-3z",
  history: "M3 12a9 9 0 1 1 3 6M3 6v6h6m3-5v5l4 2",
  play: "M8 4l12 8-12 8z",
  shop: "M4 8h16l1 13H3L4 8Z M8 10V7a4 4 0 0 1 8 0v3",
  trophy:
    "M6 4h12v5a6 6 0 0 1-12 0zm0 2H2v1q0 5 5 5m11-6h4v1q0 5-5 5m-5 3v5m-4 1h8",
  wardrobe: "M8 3 2 7l3 5 2-1v10h10V11l2 1 3-5-6-4a4 4 0 0 1-8 0Z",
  exit: "M9 21H4V3h5m7 4 5 5-5 5m4-5H9",
  chips:
    "M2 8a10 4 0 1 0 20 0 10 4 0 1 0-20 0v8a10 4 0 0 0 20 0V8M2 12a10 4 0 0 0 20 0",
  users:
    "M5 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M2 21v-2a7 5 0 0 1 14 0v2m1-16a4 4 0 0 1 0 7m2 3q3 1 3 5",
  more: "M4 7h16M4 12h16M4 17h16",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  raise: "M5 17l7-7 7 7M5 10l7-7 7 7",
  fold: "M6 6l12 12M18 6 6 18",
  check: "M4 12l5 5L20 6",
  back: "M20 12H4m6-6-6 6 6 6",
  detail: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20m0 9v5m0-9v.2",
  sound: "M11 5 6 9H3v6h3l5 4V5zm4 3a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14",
  mute: "M11 5 6 9H3v6h3l5 4V5zm5 4 6 6m0-6-6 6",
  plus: "M5 12h14m-7-7v14",
  ai: "M4 7h16v13H4zM9 12v2m6-2v2m-3-7V3m-2 0h4M2 11v4m20-4v4",
  sun: "M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0m4-10v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  settings: "M4 6h6m4 0h6M4 12h11m4 0h1M4 18h2m4 0h10M10 4v4m6 2v4m-8 2v4",
};
defineProps<{ name: keyof typeof icons }>();
</script>
<style scoped>
.game-icon {
  width: 1.35em;
  height: 1.35em;
  flex: none;
}
</style>
