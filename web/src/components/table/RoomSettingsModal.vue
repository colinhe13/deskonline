<template>
  <div class="modal-overlay game-shade" @click.self="$emit('close')">
    <div
      class="modal game-panel"
      role="dialog"
      aria-modal="true"
      aria-label="房间设置"
    >
      <h2><GameIcon name="settings" />房间设置</h2>
      <form class="panel-settings" @submit.prevent="save">
        <label>
          最大人数
          <select v-model.number="form.maxPlayers">
            <option v-for="n in [2, 3, 4, 5, 6, 7, 8, 9]" :key="n" :value="n">
              {{ n }}
            </option>
          </select>
        </label>
        <label>
          小盲注
          <input v-model.number="form.smallBlind" type="number" min="1" />
        </label>
        <label>
          大盲注
          <input v-model.number="form.bigBlind" type="number" min="2" />
        </label>
        <label>
          最小带入
          <input v-model.number="form.minBuyIn" type="number" min="1" />
        </label>
        <label>
          最大带入
          <input v-model.number="form.maxBuyIn" type="number" min="1" />
        </label>
        <p class="hint">修改设置后，所有玩家需要重新确认带入金额。</p>
        <div class="modal-actions">
          <button type="button" class="btn-ghost" @click="$emit('close')">
            取消
          </button>
          <button type="submit" class="btn-primary">保存</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import GameIcon from "../common/GameIcon.vue";
import { reactive } from "vue";

export interface SettingsForm {
  maxPlayers: number;
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number;
  maxBuyIn: number;
}

const props = defineProps<{ settings: SettingsForm }>();
const emit = defineEmits<{ close: []; save: [form: SettingsForm] }>();

const form = reactive<SettingsForm>({ ...props.settings });

function save() {
  emit("save", { ...form });
}
</script>
