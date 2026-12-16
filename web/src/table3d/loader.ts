import type { Table3DSceneFactory } from "./types";

/**
 * 动态加载边界：Three.js 场景只能从这里按需 `import()`。
 * 关闭开关或只用经典桌时，这个分支永远不会被打包进首屏、也不会发起请求。
 */
export interface Table3DSceneModule {
  createTable3DScene: Table3DSceneFactory;
}

export async function loadTable3DScene(): Promise<Table3DSceneModule> {
  const module = await import("./scene");
  return { createTable3DScene: module.createTable3DScene };
}
