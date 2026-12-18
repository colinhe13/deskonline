// 功能开关。语音需要 HTTPS（浏览器安全上下文），当前部署为 HTTP+IP，暂时关闭。
// 上线 HTTPS 后将 VOICE_ENABLED 改为 true 即可重新启用。
export const VOICE_ENABLED = false;

// 默认进入 3D；部署环境显式设置为 0 时仅加载经典桌。
export const TABLE_3D_ENABLED: boolean = import.meta.env.VITE_TABLE_3D !== "0";
