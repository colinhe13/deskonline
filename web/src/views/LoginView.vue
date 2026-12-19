<template>
  <GameStage>
    <template #tools><ThemeToggle class="theme-slot" /></template>
    <form @submit.prevent="handleSubmit">
      <div class="field">
        <GameIcon name="user" /><input
          v-model="username"
          type="text"
          placeholder="用户名"
          aria-label="用户名"
          autocomplete="username"
        />
      </div>
      <div class="field">
        <GameIcon name="lock" /><input
          v-model="password"
          type="password"
          placeholder="密码"
          aria-label="密码"
          :autocomplete="isRegister ? 'new-password' : 'current-password'"
        />
      </div>
      <div v-if="isRegister" class="field">
        <GameIcon name="key" /><input
          v-model="registerCode"
          type="password"
          placeholder="注册口令"
          aria-label="注册口令"
          autocomplete="off"
        />
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="submit" :disabled="loading" class="submit-btn play-cta">
        <span v-if="loading" class="btn-spinner" aria-hidden="true"></span>
        {{ loading ? "请稍候" : isRegister ? "注册" : "登录"
        }}<GameIcon v-if="!loading" name="arrow" />
      </button>
    </form>
    <p class="toggle">
      <a href="#" @click.prevent="isRegister = !isRegister">
        {{ isRegister ? "已有账号？去登录" : "没有账号？去注册" }}
      </a>
    </p>
  </GameStage>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useRoute } from "vue-router";
import { useAuthStore } from "../stores/auth";
import GameIcon from "../components/common/GameIcon.vue";
import GameStage from "../components/common/GameStage.vue";
import ThemeToggle from "../components/common/ThemeToggle.vue";

const auth = useAuthStore();
const route = useRoute();
const username = ref("");
const password = ref("");
const registerCode = ref("");
const isRegister = ref(false);
const loading = ref(false);
const error = ref(
  route.query.reason === "replaced"
    ? "账号已在其他设备登录"
    : route.query.reason === "invalid"
      ? "登录状态已失效，请重新登录"
      : "",
);

async function handleSubmit() {
  error.value = "";
  if (!username.value || !password.value) {
    error.value = "请填写用户名和密码";
    return;
  }
  if (isRegister.value && !registerCode.value) {
    error.value = "请填写注册口令";
    return;
  }
  loading.value = true;
  try {
    if (isRegister.value) {
      await auth.register(username.value, password.value, registerCode.value);
    } else {
      await auth.login(username.value, password.value);
    }
  } catch (err: unknown) {
    const e = err as { response?: { data?: { error?: string } } };
    const code = e.response?.data?.error;
    if (code === "USERNAME_TAKEN") error.value = "用户名已被占用";
    else if (code === "INVALID_CREDENTIALS") error.value = "用户名或密码错误";
    else if (code === "REGISTER_CODE_INVALID") error.value = "注册口令不正确";
    else if (code === "VALIDATION_ERROR")
      error.value = "输入格式不正确（用户名3-32位字母数字下划线，密码至少6位）";
    else error.value = "网络错误，请重试";
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.theme-slot {
  margin-left: auto;
}
.field input {
  font-weight: 600;
}
.field .game-icon {
  position: absolute;
  left: 17px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--menu-accent);
  pointer-events: none;
}
.field {
  position: relative;
  margin-bottom: 0.9rem;
}
.field input {
  width: 100%;
  padding: 0.9rem 18px 0.9rem 50px;
  background: var(--bg-1);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  font-size: var(--fs-md);
  color: var(--text);
  transition:
    border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}
.field input::placeholder {
  color: var(--text-3);
}
.field input:focus {
  outline: none;
  background: var(--surface-2);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.submit-btn:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.btn-spinner {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid var(--accent-ring);
  border-top-color: var(--on-solid);
  animation: spin 0.7s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.error {
  color: var(--danger);
  font-size: var(--fs-sm);
  margin-bottom: 0.6rem;
  text-align: center;
}

.toggle {
  text-align: center;
  margin-top: 1.4rem;
}
.toggle a {
  color: var(--menu-accent);
  text-decoration: none;
  font-size: var(--fs-sm);
  transition: color var(--dur-fast);
}
.toggle a:hover {
  color: var(--accent-strong);
}
</style>
