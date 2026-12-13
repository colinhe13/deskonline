<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal">
      <h2>房间设置</h2>
      <form @submit.prevent="save">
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

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  z-index: var(--z-modal);
}
.modal {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  padding: 1.75rem 1.5rem;
  width: 90%;
  max-width: 360px;
  box-shadow: var(--shadow-lg);
}
.modal h2 {
  margin-bottom: 1rem;
  color: var(--text);
  font-weight: 600;
  letter-spacing: 0.02em;
}
.modal label {
  display: block;
  margin-bottom: 0.75rem;
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.modal input,
.modal select {
  display: block;
  width: 100%;
  margin-top: 0.3rem;
  padding: 0.55rem;
  background: var(--bg-1);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: var(--fs-md);
  color: var(--text);
  transition:
    border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}
.modal input:focus,
.modal select:focus {
  outline: none;
  background: var(--surface-2);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}
.hint {
  font-size: var(--fs-xs);
  color: var(--text-3);
  margin: 0.5rem 0;
}
.modal-actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 1rem;
}
.modal-actions button {
  flex: 1;
  min-height: 44px;
  padding: 0.6rem;
  border: none;
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: var(--fs-sm);
  font-weight: 500;
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.btn-ghost {
  background: transparent;
  color: var(--text-2);
  border: 1px solid var(--border-strong) !important;
}
.btn-ghost:hover {
  color: var(--text);
  background: var(--bg-1);
}
.btn-primary {
  background: var(--btn-solid);
  color: var(--on-solid);
  box-shadow: var(--shadow-sm);
}
.btn-primary:hover {
  background: var(--btn-solid-hover);
}
</style>
