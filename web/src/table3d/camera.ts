import {
  AVATAR_SETBACK,
  CAMERA_DISTANCE,
  seatPose,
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

// 眼睛关节约在桌面以上 0.75。留少量高度看清牌面，入座后视点不随桌型或屏幕升降。
const SEATED_EYE_HEIGHT = 0.85;

// 取景和座位导航共用视点。只有全景和观战模式拉高镜头。
export function tableFrame(
  aspect: number,
  count: number,
  spectator: boolean,
  overview: number,
) {
  const wide = spectator ? 1 : overview;
  // 按最近侧座、头发和耳饰的实际宽度留出画面边距。窄屏只向后退，不升高。
  const seatedDistance = CAMERA_DISTANCE + Math.max(0, 0.78 - aspect) * 2;
  const side = seatPose(1, count);
  const depth =
    seatedDistance - side.z + AVATAR_SETBACK * Math.cos(side.rotationY);
  const halfWidth =
    Math.abs(side.x - AVATAR_SETBACK * Math.sin(side.rotationY)) + 0.55;
  const seatedFocal = Math.min(
    0.86,
    aspect * Math.min(0.64, (0.45 * depth) / halfWidth),
  );

  // 保留全景和观战原有的俯视构图。
  const crowded = count <= 4 ? 0 : Math.min(1, 0.62 + (count - 5) * 0.21);
  const portrait = Math.min(1, Math.max(0, (1.42 - aspect) / 0.9));
  const wideHeight =
    (spectator ? 3.84 + 0.59 * crowded : 2.73 + 1.27 * crowded) +
    1.15 * portrait;
  const wideDistance = 3.12 + 0.32 * crowded + 0.48 * portrait;
  const widePitch = Math.atan2(wideHeight - 0.31, wideDistance);
  const wideFocal = Math.min(
    0.88,
    aspect * (0.698 - 0.158 * crowded + 0.086 * portrait),
  );

  const mix = (low: number, high: number) => low + (high - low) * wide;
  const focal = mix(seatedFocal, wideFocal);
  return {
    y: mix(SEATED_EYE_HEIGHT, wideHeight),
    z: mix(seatedDistance, wideDistance),
    pitch: mix(CAMERA_PITCH_BASE, widePitch),
    fov: (360 / Math.PI) * Math.atan(0.5 / focal),
  };
}
