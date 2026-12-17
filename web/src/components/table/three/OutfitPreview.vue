<template>
  <section class="fitting" aria-label="牌桌形象预览">
    <header>
      <div>
        <small>♠　{{ hero.username }}</small>
        <h2>牌桌形象</h2>
      </div>
      <button type="button" @click="emit('close')">返回牌桌</button>
    </header>
    <nav aria-label="选择装扮部位">
      <button
        v-for="(label, key) in labels"
        :key="key"
        type="button"
        :aria-pressed="slot === key"
        @click="slot = key"
      >
        {{ label }}
      </button>
    </nav>
    <div class="options">
      <button type="button" :aria-pressed="!current" @click="choose()">
        默认
      </button>
      <button
        v-for="item in candidates"
        :key="item.id"
        type="button"
        :aria-pressed="current?.itemId === item.id"
        @click="choose(item)"
      >
        <span>{{ item.name }}</span
        ><small>{{ formatChips(item.price) }} 筹码</small>
      </button>
    </div>
    <p v-if="!candidates.length">
      {{ economy.loading ? "正在读取装扮…" : "暂时没有可预览的装扮" }}
    </p>
    <footer>
      <p>试穿仅在这里可见。购买或穿戴请前往商店。</p>
      <button type="button" @click="changes = {}">恢复当前穿戴</button>
    </footer>
  </section>
</template>
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  useEconomyStore,
  type ItemSlot,
  type EquippedItemView,
  type CatalogItem,
} from "../../../stores/economy";
import { formatChips } from "../../../utils/format";
import type { Table3DSeat } from "../../../table3d/types";
const props = defineProps<{ hero: Table3DSeat }>();
const emit = defineEmits<{ close: []; change: [seat: Table3DSeat] }>();
const economy = useEconomyStore();
const labels = {
  headwear: "帽子",
  eyewear: "眼镜",
  outerwear: "外套",
  wrist: "腕表",
  card_guard: "压牌器",
} as const;
const slot = ref<ItemSlot>("headwear");
const changes = ref<Partial<Record<ItemSlot, EquippedItemView | null>>>({});
const candidates = computed(() =>
  economy.catalog.filter((item) => item.slot === slot.value),
);
// undefined 沿用当前穿戴，null 表示预览该部位的默认造型。
const equipment = computed(() => [
  ...(props.hero.equippedItems ?? []).filter(
    (i) => changes.value[i.slot] === undefined,
  ),
  ...Object.values(changes.value).filter((v): v is EquippedItemView => !!v),
]);
const current = computed(() =>
  equipment.value.find((i) => i.slot === slot.value),
);
function choose(item?: CatalogItem) {
  changes.value[slot.value] = item
    ? { ...item, instanceId: "preview-" + item.id, itemId: item.id }
    : null;
}
watch(
  () => [equipment.value, props.hero],
  () =>
    emit("change", {
      ...props.hero,
      isBroke: false,
      equippedItems: equipment.value,
    }),
  { immediate: true },
);
if (!economy.catalog.length) void economy.fetchCatalog();
</script>
<style scoped>
.fitting {
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: absolute;
  right: 4%;
  top: 50%;
  transform: translateY(-50%);
  width: 36%;
  max-height: 94%;
  overflow: auto;
  padding: clamp(14px, 2.3vw, 36px);
  z-index: 32;
  color: #fff6e8;
  background: var(--desk-panel, #152334f5);
  border: 1px solid #fff3;
  border-radius: 18px;
  box-shadow: 0 18px 48px #0b0a2344;
}
header,
nav,
footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
h2,
p {
  margin: 0;
}
h2 {
  font-size: clamp(20px, 2.1vw, 32px);
}
small {
  color: var(--desk-gold, #ffcf74);
}
button {
  background: #26374a;
  border: 1px solid #ffffff28;
  color: #fff6e8;
  cursor: pointer;
  border-radius: 10px;
  min-height: 42px;
  padding: 6px 12px;
  font-size: 13px;
}
button:hover {
  border-color: #ffcf74;
}
button[aria-pressed="true"] {
  background: #ffcf74;
  color: #211b2c;
}
button[aria-pressed="true"] small {
  color: inherit;
}
nav button {
  flex: 1;
  white-space: nowrap;
  padding-inline: 5px;
}
.options {
  display: grid;
  gap: 8px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.options button {
  min-height: 72px;
  display: grid;
  align-content: center;
  gap: 3px;
}
p {
  font-size: 12px;
  color: #d5cedf;
}
@media (max-width: 740px) and (orientation: portrait) {
  .fitting {
    inset: auto 3% 2%;
    width: auto;
    max-height: 45%;
    transform: none;
  }
}
@media (max-width: 960px), (max-height: 560px) {
  .fitting {
    padding: 10px;
    gap: 8px;
    border-radius: 16px;
  }
  .options button {
    min-height: 46px;
  }
  button {
    font-size: 12px;
    min-height: 34px;
    padding: 3px 6px;
  }
}
</style>
