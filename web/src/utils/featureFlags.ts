// 功能开关。语音需要 HTTPS（浏览器安全上下文），当前部署为 HTTP+IP，暂时关闭。
// 上线 HTTPS 后将 VOICE_ENABLED 改为 true 即可重新启用。
export const VOICE_ENABLED = false;

// 桌面 3D（B 片）：默认关闭，关闭时只渲染经典桌，不加载场景包、不建 WebGL 上下文。
// 本地试玩用 `VITE_TABLE_3D=1 npm run dev` 显式打开；生产构建由 `web/.env.production` 打开
// （VITE_TABLE_3D=1）。打开后仍先显示经典桌，需手动点「3D 视角」切换。
export const TABLE_3D_ENABLED: boolean = import.meta.env.VITE_TABLE_3D === "1";
