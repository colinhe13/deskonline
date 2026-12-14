// 功能开关。语音需要 HTTPS（浏览器安全上下文），当前部署为 HTTP+IP，暂时关闭。
// 上线 HTTPS 后将 VOICE_ENABLED 改为 true 即可重新启用。
export const VOICE_ENABLED = false;

// 桌面 3D（B 片实现）：默认关闭。关闭时桌面容器只渲染经典桌，
// 不加载 Three.js、不出现切换入口；只有显式打开且加载成功才允许切到第一人称简模。
export const TABLE_3D_ENABLED = false;
