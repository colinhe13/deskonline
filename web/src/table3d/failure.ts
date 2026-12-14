import type { Table3DFailureReason } from "./types";

/** 故障回退文案（§6.1：自动切经典桌并给出可继续游戏的提示）。 */
export const TABLE_3D_FALLBACK_MESSAGE = "已切换到经典牌桌，可继续游戏";

/** 首次可用时限：超过 5 秒仍未就绪即回退，不循环重试。 */
export const SCENE_LOAD_TIMEOUT_MS = 5000;

export function classifySceneError(error: unknown): Table3DFailureReason {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/webgl|context|getcontext/i.test(message)) return "no-webgl";
  return "init-failed";
}

export function fallbackReasonFromContextLoss(): Table3DFailureReason {
  return "context-lost";
}

/** 画面是否真的可用：getContext 返回 null 或抛错都视为无 WebGL。 */
export function probeWebgl(canvas: HTMLCanvasElement): boolean {
  try {
    const context =
      canvas.getContext("webgl2") ??
      canvas.getContext("webgl") ??
      canvas.getContext("experimental-webgl");
    return !!context;
  } catch {
    return false;
  }
}
