import {
  CAMERA_PITCH_BASE,
  CAMERA_PITCH_PEEK,
  CAMERA_YAW_LIMIT,
} from "./layout";
import type { Table3DCameraState } from "./types";

/** 回正动画时长（§3.3-3：约 200 毫秒）。 */
export const CAMERA_RESET_MS = 200;
/** 拖动灵敏度：每 CSS 像素转过的弧度（约 0.32°/px）。 */
export const YAW_PER_PIXEL = 0.0056;
/** 键盘转头步长。 */
export const YAW_KEY_STEP = (8 * Math.PI) / 180;

export function clampYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return 0;
  return Math.min(CAMERA_YAW_LIMIT, Math.max(-CAMERA_YAW_LIMIT, yaw));
}

/** 右拖（正 dx）向右转：与拖动方向同向。 */
export function yawAfterDrag(yaw: number, deltaXPx: number): number {
  return clampYaw(yaw + deltaXPx * YAW_PER_PIXEL);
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

/** 多人桌近邻更靠后，保留同样的拖动行程，扩大实际转头范围。 */
export function yawScale(maxPlayers: number, spectator: boolean) {
  return spectator
    ? 0.75
    : maxPlayers >= 5
      ? Math.min(1.77, 1 + (maxPlayers - 4) * 0.2)
      : 1;
}
