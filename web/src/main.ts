import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import router from "./router";
import { useTheme } from "./composables/useTheme";
import "./styles/tokens.css";
import "./styles/base.css";

useTheme();

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.mount("#app");
