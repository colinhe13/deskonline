// 3D 角色资产加载、克隆与引用计数缓存（仅在 3D 场景动态分包内使用）。
// - 只在此处用 GLTFLoader 真加载 GLB；
// - 克隆一律走 three 的 SkeletonUtils.clone（SkinnedMesh 不能 mesh.clone，会共享骨骼）；
// - 多个座位共用同一 GLB 时只请求一次；释放到 0 引用时释放几何/材质/贴图/骨架并清缓存；
// - 失败会被记住，不循环重试；调用方拿到 null 后继续用占位角色兜底。
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";

export interface AvatarStoreStats {
  requests: number;
  loads: number;
  failures: number;
  cachedEntries: number;
  loadingEntries: number;
  failedEntries: number;
  activeClones: number;
  disposedGeometries: number;
  disposedMaterials: number;
  disposedTextures: number;
  disposedSkeletons: number;
}

export interface AvatarLease {
  readonly url: string;
  readonly root: THREE.Object3D;
  setOpacity(opacity: number): void;
  release(): void;
}

type AvatarListener = (lease: AvatarLease | null) => void;

interface AvatarEntry {
  url: string;
  status: "loading" | "ready" | "failed";
  gltf: GLTF | null;
  refs: number;
  listeners: Set<AvatarListener>;
}

const entries = new Map<string, AvatarEntry>();
const counters = {
  requests: 0,
  loads: 0,
  failures: 0,
  disposedGeometries: 0,
  disposedMaterials: 0,
  disposedTextures: 0,
  disposedSkeletons: 0,
};
let activeClones = 0;

function collectTextures(materials: Set<THREE.Material>): Set<THREE.Texture> {
  const textures = new Set<THREE.Texture>();
  for (const material of materials) {
    for (const value of Object.values(
      material as unknown as Record<string, unknown>,
    )) {
      const maybe = value as THREE.Texture | null;
      if (maybe && maybe.isTexture) textures.add(maybe);
    }
  }
  return textures;
}

function collectMaterials(root: THREE.Object3D): Set<THREE.Material> {
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material;
    const list = Array.isArray(material)
      ? material
      : material
        ? [material]
        : [];
    for (const item of list) materials.add(item);
  });
  return materials;
}

/** 释放共享源（GLB 原始 gltf.scene）的几何/材质/贴图/骨架。 */
function disposeSource(gltf: GLTF): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const skeletons = new Set<THREE.Skeleton>();
  gltf.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh & {
      isSkinnedMesh?: boolean;
      skeleton?: THREE.Skeleton;
    };
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.isSkinnedMesh && mesh.skeleton) skeletons.add(mesh.skeleton);
  });
  const materials = collectMaterials(gltf.scene);
  const textures = collectTextures(materials);
  for (const geometry of geometries) {
    geometry.dispose();
    counters.disposedGeometries += 1;
  }
  for (const material of materials) {
    material.dispose();
    counters.disposedMaterials += 1;
  }
  for (const texture of textures) {
    texture.dispose();
    counters.disposedTextures += 1;
  }
  for (const skeleton of skeletons) {
    skeleton.dispose();
    counters.disposedSkeletons += 1;
  }
}

function maybeDisposeEntry(entry: AvatarEntry): void {
  if (entry.status !== "ready") return;
  if (entry.refs > 0 || entry.listeners.size > 0) return;
  if (entries.get(entry.url) !== entry) return;
  entries.delete(entry.url);
  if (entry.gltf) {
    disposeSource(entry.gltf);
    entry.gltf = null;
  }
}

function cloneLease(entry: AvatarEntry): AvatarLease {
  const source = entry.gltf!;
  const root = cloneSkeleton(source.scene);
  // 每个克隆独占一份材质（整手/弃牌半透明不影响其他座位），几何与贴图共用。
  const clonedMaterials = new Map<THREE.Material, THREE.Material>();
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & {
      isSkinnedMesh?: boolean;
      skeleton?: THREE.Skeleton;
    };
    if (mesh.isMesh) {
      const sourceMaterial = mesh.material;
      const cloneOne = (material: THREE.Material) => {
        let cloned = clonedMaterials.get(material);
        if (!cloned) {
          cloned = material.clone();
          clonedMaterials.set(material, cloned);
        }
        return cloned;
      };
      mesh.material = Array.isArray(sourceMaterial)
        ? sourceMaterial.map(cloneOne)
        : cloneOne(sourceMaterial);
      if (mesh.isSkinnedMesh && mesh.skeleton) {
        skeletons.add(mesh.skeleton);
      }
    }
  });
  entry.refs += 1;
  activeClones += 1;
  let released = false;
  return {
    url: entry.url,
    root,
    setOpacity(opacity: number) {
      if (released) return;
      const transparent = opacity < 0.999;
      for (const material of clonedMaterials.values()) {
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.needsUpdate = true;
        }
        material.opacity = opacity;
        material.depthWrite = !transparent;
      }
    },
    release() {
      if (released) return;
      released = true;
      activeClones -= 1;
      for (const skeleton of skeletons) {
        skeleton.dispose();
        counters.disposedSkeletons += 1;
      }
      for (const material of clonedMaterials.values()) {
        material.dispose();
        counters.disposedMaterials += 1;
      }
      root.removeFromParent();
      entry.refs -= 1;
      maybeDisposeEntry(entry);
    },
  };
}

function settleEntry(entry: AvatarEntry): void {
  const listeners = [...entry.listeners];
  entry.listeners.clear();
  if (entry.status === "failed") {
    for (const listener of listeners) listener(null);
    return;
  }
  for (const listener of listeners) {
    if (!entry.gltf) {
      listener(null);
      continue;
    }
    listener(cloneLease(entry));
  }
  maybeDisposeEntry(entry);
}

/**
 * 订阅一个 GLB 资产的可用克隆。
 * - 首次调用触发且只触发一次真实请求；
 * - 已就绪时同步回调；加载中则等待一次回调；
 * - 失败时回调 null（不重试）；
 * - 返回取消函数：在回调前取消会从监听表移除；回调后的释放由 `lease.release()` 负责。
 */
export function subscribeAvatar(
  url: string,
  listener: AvatarListener,
): () => void {
  let entry = entries.get(url);
  if (!entry) {
    const created: AvatarEntry = {
      url,
      status: "loading",
      gltf: null,
      refs: 0,
      listeners: new Set(),
    };
    entry = created;
    entries.set(url, created);
    counters.requests += 1;
    try {
      const loader = new GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          if (created.status !== "loading") return;
          created.status = "ready";
          created.gltf = gltf;
          counters.loads += 1;
          settleEntry(created);
        },
        undefined,
        () => {
          if (created.status !== "loading") return;
          created.status = "failed";
          counters.failures += 1;
          settleEntry(created);
        },
      );
    } catch {
      // 某些环境（无 fetch / 非法相对 URL）会同步抛错，等价于加载失败。
      created.status = "failed";
      counters.failures += 1;
      settleEntry(created);
    }
  }
  const active = entry;
  if (active.status === "ready") {
    const lease = cloneLease(active);
    listener(lease);
    return () => lease.release();
  }
  if (active.status === "failed") {
    listener(null);
    return () => undefined;
  }
  active.listeners.add(listener);
  return () => {
    active.listeners.delete(listener);
    maybeDisposeEntry(active);
  };
}

export function getAvatarStoreStats(): AvatarStoreStats {
  let cachedEntries = 0;
  let loadingEntries = 0;
  let failedEntries = 0;
  for (const entry of entries.values()) {
    if (entry.status === "ready") cachedEntries += 1;
    else if (entry.status === "loading") loadingEntries += 1;
    else failedEntries += 1;
  }
  return {
    requests: counters.requests,
    loads: counters.loads,
    failures: counters.failures,
    cachedEntries,
    loadingEntries,
    failedEntries,
    activeClones,
    disposedGeometries: counters.disposedGeometries,
    disposedMaterials: counters.disposedMaterials,
    disposedTextures: counters.disposedTextures,
    disposedSkeletons: counters.disposedSkeletons,
  };
}

/** 仅测试使用：释放全部缓存并把计数归零。 */
export function resetAvatarStore(): void {
  for (const entry of [...entries.values()]) {
    if (entry.status === "ready" && entry.gltf) disposeSource(entry.gltf);
    entry.listeners.clear();
    entry.gltf = null;
  }
  entries.clear();
  activeClones = 0;
  counters.requests = 0;
  counters.loads = 0;
  counters.failures = 0;
  counters.disposedGeometries = 0;
  counters.disposedMaterials = 0;
  counters.disposedTextures = 0;
  counters.disposedSkeletons = 0;
}
