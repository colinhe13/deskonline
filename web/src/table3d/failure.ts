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

/**
 * 在**下载场景分包之前**判断 WebGL 2 是否可用：用一次性的探测画布，
 * 探测完立即释放（`loseContext` + 归零尺寸），不会占用真实画布，
 * 因此“无 WebGL”时真正零下载。
 */
export function probeWebglSupport(): boolean {
  if (typeof document === "undefined") return false;
  let canvas: HTMLCanvasElement | null = null;
  let context: { getExtension?: (name: string) => unknown } | null = null;
  try {
    canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    // 与 Three.js WebGLRenderer 一致，只有 WebGL 1 的设备直接进入经典桌。
    context = canvas.getContext("webgl2");
    return !!context;
  } catch {
    return false;
  } finally {
    if (canvas) {
      const lose = context?.getExtension?.("WEBGL_lose_context") as
        { loseContext?: () => void } | undefined;
      lose?.loseContext?.();
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/** 检查画布能否创建 Three.js 需要的 WebGL 2 上下文。 */
export function probeWebgl(canvas: HTMLCanvasElement): boolean {
  try {
    return !!canvas.getContext("webgl2");
  } catch {
    return false;
  }
}
