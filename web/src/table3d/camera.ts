import {
  CAMERA_PITCH_BASE,
  CAMERA_PITCH_PEEK,
  CAMERA_YAW_LIMIT,
} from "./layout";
import type { Table3DCameraState } from "./types";

/** 回正动画时长（§3.3-3：约 200 毫秒）。 */
export const CAMERA_RESET_MS = 200;
/** 拖动灵敏度：基于 CSS 像素，桌面拖动 100px 约 8°，窄屏适当缩短行程。 */
export const YAW_PER_PIXEL = 0.0014;
/** 键盘转头步长。 */
export const YAW_KEY_STEP = (8 * Math.PI) / 180;

export function clampYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return 0;
  return Math.min(CAMERA_YAW_LIMIT, Math.max(-CAMERA_YAW_LIMIT, yaw));
}

/** 右拖（正 dx）向右转：与拖动方向同向。 */
export function yawAfterDrag(
  yaw: number,
  deltaXPx: number,
  width = 960,
): number {
  const scale = Math.min(1.55, Math.max(0.8, 960 / Math.max(1, width)));
  return clampYaw(yaw + deltaXPx * YAW_PER_PIXEL * scale);
}

export function yawRadius(yaw: number): number {
  return Math.abs(clampYaw(yaw)) / CAMERA_YAW_LIMIT;
}

function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/** 回正插值：from → 0，t 为已用时间（毫秒）。 */
export function resetYawAt(
  fromYaw: number,
  elapsedMs: number,
  targetYaw = 0,
): number {
  const progress = easeOutCubic(elapsedMs / CAMERA_RESET_MS);
  return clampYaw(targetYaw + (fromYaw - targetYaw) * (1 - progress));
}

export function cameraState(yaw: number, peeking: boolean): Table3DCameraState {
  return {
    yaw: clampYaw(yaw),
    pitch: peeking ? CAMERA_PITCH_PEEK : CAMERA_PITCH_BASE,
  };
}

/** 键盘：ArrowLeft/ArrowRight 转头，Home 回正。输入控件获得焦点时返回 null。 */
export function yawFromKey(
  key: string,
  yaw: number,
): { yaw: number; reset: boolean } | null {
  switch (key) {
    case "ArrowLeft":
      return { yaw: clampYaw(yaw - YAW_KEY_STEP), reset: false };
    case "ArrowRight":
      return { yaw: clampYaw(yaw + YAW_KEY_STEP), reset: false };
    case "Home":
      return { yaw, reset: true };
    default:
      return null;
  }
}

// 多人桌只略放大转角，同一拖动手势在不同房型下保持接近的手感。
export function yawScale(maxPlayers: number, spectator: boolean) {
  return spectator
    ? 0.75
    : 1 + 0.024 * Math.max(0, Math.min(5, maxPlayers - 4));
}

// 取景和座位导航使用同一视点。以桌宽限制焦距，竖屏增加俯角，避免两侧裁切。
export function tableFrame(
  aspect: number,
  count: number,
  spectator: boolean,
  overview: number,
) {
  const wide = spectator ? 1 : overview;
  // 五人桌开始出现贴近横轴的侧座，镜头提前退让出头发和耳饰的宽度。
  const crowded = count <= 4 ? 0 : Math.min(1, 0.62 + (count - 5) * 0.21);
  const portrait = Math.min(1, Math.max(0, (1.42 - aspect) / 0.9));
  const y =
    1.49 +
    1.27 * crowded +
    (spectator ? 2.35 - 0.68 * crowded : 1.24) * wide +
    1.15 * portrait;
  const z = 2.68 + 0.32 * crowded + 0.44 * wide + 0.48 * portrait;
  const pitch = Math.atan2(y - 0.31, z) - 0.034 * (1 - wide);
  const focal = Math.min(
    0.88,
    aspect * (0.646 - 0.158 * crowded + 0.052 * wide + 0.086 * portrait),
  );
  return {
    y,
    z,
    pitch,
    fov: Math.min(114, (360 / Math.PI) * Math.atan(0.5 / focal)),
  };
}
