<template>
  <div class="login-page">
    <ThemeToggle class="theme-slot" />
    <div class="login-card">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">♠</span>
        <h1>Texas Poker</h1>
      </div>
      <p class="brand-sub">和朋友安静地打一局牌</p>
      <form @submit.prevent="handleSubmit">
        <div class="field">
          <input
            v-model="username"
            type="text"
            placeholder="用户名"
            autocomplete="username"
            autofocus
          />
        </div>
        <div class="field">
          <input
            v-model="password"
            type="password"
            placeholder="密码"
            autocomplete="current-password"
          />
        </div>
        <div v-if="isRegister" class="field">
          <input
            v-model="registerCode"
            type="password"
            placeholder="注册口令"
            autocomplete="off"
          />
        </div>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button type="submit" :disabled="loading" class="submit-btn">
          <span v-if="loading" class="btn-spinner" aria-hidden="true"></span>
          {{ loading ? "" : isRegister ? "注册" : "登录" }}
        </button>
      </form>
      <p class="toggle">
        <a href="#" @click.prevent="isRegister = !isRegister">
          {{ isRegister ? "已有账号？去登录" : "没有账号？去注册" }}
        </a>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useRoute } from "vue-router";
import { useAuthStore } from "../stores/auth";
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
  position: absolute;
  top: 1rem;
  right: 1rem;
}
.login-page {
  min-height: 100dvh;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  background:
    radial-gradient(90% 60% at 50% -10%, var(--bg-1) 0%, var(--glow-fade) 60%),
    var(--bg-0);
}

.login-card {
  width: 90%;
  max-width: 380px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  padding: 2.75rem 2.25rem;
  box-shadow: var(--shadow-lg);
  animation: card-in 0.45s var(--ease-out) both;
}

@keyframes card-in {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.brand {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
}
.brand-mark {
  font-size: 1.3rem;
  color: var(--text);
}
.login-card h1 {
  text-align: center;
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text);
}
.brand-sub {
  text-align: center;
  color: var(--text-3);
  font-size: var(--fs-sm);
  margin: 0.5rem 0 2rem;
}

.field {
  margin-bottom: 0.9rem;
}
.field input {
  width: 100%;
  padding: 0.75rem 0.9rem;
  background: var(--bg-1);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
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

.submit-btn {
  width: 100%;
  padding: 0.75rem;
  margin-top: 0.5rem;
  background: var(--btn-solid);
  color: var(--on-solid);
  font-weight: 500;
  border: none;
  border-radius: var(--radius-md);
  font-size: var(--fs-md);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  box-shadow: var(--shadow-sm);
  transition:
    transform var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}
.submit-btn:hover:not(:disabled) {
  background: var(--btn-solid-hover);
  transform: translateY(-1px);
  box-shadow: var(--shadow-md);
}
.submit-btn:active:not(:disabled) {
  transform: translateY(0) scale(0.98);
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
  color: var(--accent);
  text-decoration: none;
  font-size: var(--fs-sm);
  transition: color var(--dur-fast);
}
.toggle a:hover {
  color: var(--accent-strong);
}
@media (max-width: 480px) {
  .login-card {
    padding: 2rem 1.5rem;
  }
}
</style>
