/// <reference types="node" />
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AVATAR_PRESETS } from "../table3d/avatars";

/**
 * B2 资产结构断言：
 * - 四个 GLB 存在且 GLB 头合法（magic glTF / version 2 / 长度自洽）；
 * - manifest.json 字段完整（4 预设 + 挂点清单 + 版本 + 来源 + 互斥 + 缩略图）；
 * - 四套挂点命名集合一致（且等于 manifest.attachmentPoints）；
 * - 眼/眉/嘴确为独立节点（独立关节 + 独立网格节点 + JOINTS_0 只指向自身关节），
 *   不是烘进同一网格；
 * - 真骨骼：skins / joints / inverseBindMatrices / JOINTS_0 / WEIGHTS_0 齐全。
 */

const AVATAR_DIR = fileURLToPath(
  new URL("../../public/table3d/avatars", import.meta.url),
);

interface GltfJson {
  nodes: { name?: string; mesh?: number; skin?: number; children?: number[] }[];
  meshes: {
    name?: string;
    primitives: {
      attributes: Record<string, number>;
      indices?: number;
      material?: number;
    }[];
  }[];
  skins: {
    joints: number[];
    inverseBindMatrices: number;
    skeleton?: number;
  }[];
  accessors: {
    bufferView: number;
    componentType: number;
    count: number;
    type: string;
    min?: number[];
    max?: number[];
  }[];
  bufferViews: { buffer: number; byteOffset: number; byteLength: number }[];
  materials: { name?: string }[];
  scenes: { nodes: number[] }[];
}

interface ParsedGlb {
  bytes: Buffer;
  json: GltfJson;
  bin: Buffer;
}

function parseGlb(file: string): ParsedGlb {
  const bytes = readFileSync(join(AVATAR_DIR, file));
  expect(bytes.length).toBeGreaterThan(64);
  expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
  expect(bytes.readUInt32LE(4)).toBe(2);
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);
  const jsonLength = bytes.readUInt32LE(12);
  expect(bytes.readUInt32LE(16)).toBe(0x4e4f534a); // "JSON"
  const json = JSON.parse(
    bytes.toString("utf8", 20, 20 + jsonLength),
  ) as GltfJson;
  const binHeader = 20 + jsonLength;
  const binLength = bytes.readUInt32LE(binHeader);
  expect(bytes.readUInt32LE(binHeader + 4)).toBe(0x004e4942); // "BIN\0"
  expect(bytes.length).toBe(binHeader + 8 + binLength);
  const bin = bytes.subarray(binHeader + 8, binHeader + 8 + binLength);
  return { bytes, json, bin };
}

function readJoints(parsed: ParsedGlb, accessorIndex: number): number[] {
  const accessor = parsed.json.accessors[accessorIndex];
  const view = parsed.json.bufferViews[accessor.bufferView];
  const out: number[] = [];
  const base = view.byteOffset;
  for (let i = 0; i < accessor.count; i++) {
    out.push(parsed.bin.readUInt8(base + i * 4));
  }
  return out;
}

function readWeights(parsed: ParsedGlb, accessorIndex: number): number[][] {
  const accessor = parsed.json.accessors[accessorIndex];
  const view = parsed.json.bufferViews[accessor.bufferView];
  const out: number[][] = [];
  for (let i = 0; i < accessor.count; i++) {
    const base = view.byteOffset + i * 16;
    out.push([
      parsed.bin.readFloatLE(base),
      parsed.bin.readFloatLE(base + 4),
      parsed.bin.readFloatLE(base + 8),
      parsed.bin.readFloatLE(base + 12),
    ]);
  }
  return out;
}

function jointNamesOf(parsed: ParsedGlb): string[] {
  const skin = parsed.json.skins[0];
  return skin.joints.map((nodeIndex) => {
    const node = parsed.json.nodes[nodeIndex];
    return node.name ?? "";
  });
}

const REQUIRED_ATTACHMENTS = [
  "head",
  "ear_L",
  "ear_R",
  "nose",
  "eye_L",
  "eye_R",
  "brow_L",
  "brow_R",
  "mouth",
  "shoulder_L",
  "shoulder_R",
  "elbow_L",
  "elbow_R",
  "wrist_L",
  "wrist_R",
  "finger_L_1",
  "finger_L_2",
  "finger_L_3",
  "finger_L_4",
  "finger_R_1",
  "finger_R_2",
  "finger_R_3",
  "finger_R_4",
];

const INDEPENDENT_FACE = ["eye_L", "eye_R", "brow_L", "brow_R", "mouth"];

const FILES = ["xiaoxia", "azhe", "leon", "generic"] as const;

describe("B2 资产结构：四个 GLB 头合法且 manifest 字段完整", () => {
  it("四个 .glb 存在、magic=glTF、version=2、单 skin 真骨骼", () => {
    for (const id of FILES) {
      const file = join(AVATAR_DIR, `${id}.glb`);
      expect(existsSync(file), `${id}.glb 应存在`).toBe(true);
      const parsed = parseGlb(`${id}.glb`);
      const { json } = parsed;
      expect(json.scenes[0].nodes).toEqual([0]);
      expect(json.skins).toHaveLength(1);
      expect(json.skins[0].joints.length).toBeGreaterThanOrEqual(40);
      expect(json.accessors[json.skins[0].inverseBindMatrices].type).toBe(
        "MAT4",
      );
      expect(json.accessors[json.skins[0].inverseBindMatrices].count).toBe(
        json.skins[0].joints.length,
      );
      expect(json.materials.length).toBeGreaterThan(6);
      // 每个图元都必须带 JOINTS_0/WEIGHTS_0/NORMAL/POSITION，且权重总和为 1
      let primitiveCount = 0;
      for (const mesh of json.meshes) {
        for (const primitive of mesh.primitives) {
          primitiveCount += 1;
          expect(primitive.attributes.POSITION).toBeTypeOf("number");
          expect(primitive.attributes.NORMAL).toBeTypeOf("number");
          expect(primitive.attributes.JOINTS_0).toBeTypeOf("number");
          expect(primitive.attributes.WEIGHTS_0).toBeTypeOf("number");
          const weights = readWeights(parsed, primitive.attributes.WEIGHTS_0);
          for (const w of weights) {
            expect(w[0]).toBeCloseTo(1, 6);
            expect(w[1] + w[2] + w[3]).toBe(0);
          }
          const joints = readJoints(parsed, primitive.attributes.JOINTS_0);
          expect(joints.length).toBe(
            json.accessors[primitive.attributes.POSITION].count,
          );
          for (const j of joints) {
            expect(j).toBeLessThan(json.skins[0].joints.length);
          }
        }
      }
      expect(primitiveCount).toBeGreaterThan(20);
    }
  });

  it("manifest.json 含 4 预设、座号映射、挂点清单、版本、来源、互斥、缩略图", () => {
    const manifest = JSON.parse(
      readFileSync(join(AVATAR_DIR, "manifest.json"), "utf8"),
    ) as {
      version: string;
      source: string;
      license: string;
      generator: string;
      seatMapping: Record<string, string>;
      attachmentPoints: string[];
      faceIndependentNodes: { joints: string[]; meshNodes: string[] };
      mutualExclusion: { slot: string; excludes: string[]; reason: string }[];
      skeleton: {
        kind: string;
        joints: string[];
        attributes: string[];
        inverseBindMatrices: boolean;
      };
      presets: {
        id: string;
        name: string;
        file: string;
        seatIndexes: number[];
        version: string;
        source: string;
        license: string;
        attachmentPoints: string[];
        faceIndependentNodes: string[];
        equippedAccessories: string[];
        parts: string[];
        palette: Record<string, string>;
        thumbnail: string;
        bytes: number;
        triangles: number;
      }[];
    };
    expect(manifest.version).toBe("1.1.0");
    expect(manifest.generator).toContain("build-avatars.mjs");
    expect(manifest.source).toContain("本地原创");
    expect(manifest.license).toContain("原创");
    expect(manifest.seatMapping).toEqual({
      0: "xiaoxia",
      1: "azhe",
      2: "leon",
      default: "generic",
    });
    expect(manifest.skeleton.kind).toBe("skinned");
    expect(manifest.skeleton.attributes).toEqual(["JOINTS_0", "WEIGHTS_0"]);
    expect(manifest.skeleton.inverseBindMatrices).toBe(true);
    expect(manifest.faceIndependentNodes.joints).toEqual(INDEPENDENT_FACE);
    expect(manifest.mutualExclusion.length).toBeGreaterThan(0);
    for (const rule of manifest.mutualExclusion) {
      expect(rule.slot.length).toBeGreaterThan(0);
      expect(rule.excludes.length).toBeGreaterThan(0);
      expect(rule.reason.length).toBeGreaterThan(0);
    }
    expect(manifest.presets.map((p) => p.id)).toEqual([...FILES]);
    expect(manifest.presets.map((p) => p.seatIndexes)).toEqual([
      [0],
      [1],
      [2],
      [],
    ]);
    for (const preset of manifest.presets) {
      expect(preset.version).toBe("1.1.0");
      expect(preset.source).toContain("本地原创");
      expect(preset.license).toContain("原创");
      expect(preset.attachmentPoints).toEqual(manifest.attachmentPoints);
      expect(preset.faceIndependentNodes).toEqual(INDEPENDENT_FACE);
      // 每只手合并为一张连续网格，不再为腕、拇指单独增加绘制节点。
      expect(preset.parts.length).toBeGreaterThanOrEqual(20);
      expect(preset.parts).toEqual(
        expect.arrayContaining(["part_hand_L", "part_hand_R"]),
      );
      expect(
        preset.parts.some((name) => /^part_(thumb|wrist)_/.test(name)),
      ).toBe(false);
      expect(preset.triangles).toBeGreaterThan(1000);
      // 缩略图引用必须落到真实文件
      const thumbFile = join(AVATAR_DIR, preset.thumbnail);
      expect(existsSync(thumbFile), `缺缩略图 ${preset.thumbnail}`).toBe(true);
      expect(statSync(thumbFile).size).toBeGreaterThan(200);
      // bytes 与实际 GLB 大小一致
      expect(preset.bytes).toBe(statSync(join(AVATAR_DIR, preset.file)).size);
      // 互斥关系：装备了 slot 就不能同时装备其 excludes 里的任一项
      for (const rule of manifest.mutualExclusion) {
        if (!preset.equippedAccessories.includes(rule.slot)) continue;
        const conflicts = rule.excludes.filter((name) =>
          preset.equippedAccessories.includes(name),
        );
        expect(conflicts, `${preset.id} 违反互斥 ${rule.reason}`).toEqual([]);
      }
    }
  });

  it("manifest 的调色板与运行时 avatars.ts 的预设表逐项一致", () => {
    const manifest = JSON.parse(
      readFileSync(join(AVATAR_DIR, "manifest.json"), "utf8"),
    ) as { presets: { id: string; palette: Record<string, string> }[] };
    for (const runtimePreset of AVATAR_PRESETS) {
      const entry = manifest.presets.find((p) => p.id === runtimePreset.id);
      expect(entry, `manifest 缺 ${runtimePreset.id}`).toBeDefined();
      expect(entry!.palette).toEqual(runtimePreset.palette);
    }
  });
});

describe("B2 统一挂点命名：四套挂点集合完全一致", () => {
  it("四套 joints 名称集合相同，并覆盖全部必选挂点", () => {
    const manifest = JSON.parse(
      readFileSync(join(AVATAR_DIR, "manifest.json"), "utf8"),
    ) as { attachmentPoints: string[] };
    const sets = FILES.map((id) => jointNamesOf(parseGlb(`${id}.glb`)));
    const baseline = [...sets[0]].sort();
    for (let i = 1; i < sets.length; i++) {
      expect([...sets[i]].sort(), `${FILES[i]} 挂点与 xiaoxia 不一致`).toEqual(
        baseline,
      );
    }
    expect([...manifest.attachmentPoints].sort()).toEqual(baseline);
    expect(new Set(baseline).size).toBe(baseline.length);
    for (const required of REQUIRED_ATTACHMENTS) {
      expect(baseline, `缺统一挂点 ${required}`).toContain(required);
    }
    // 四套都包含三套预设配饰的挂点（即使本预设未装备）
    for (const accessory of [
      "accessory_glasses",
      "accessory_sunglasses",
      "accessory_headphones",
      "accessory_earring_L",
      "accessory_earring_R",
      "accessory_hairpin",
    ]) {
      expect(baseline).toContain(accessory);
    }
  });

  it("四套各自装备的配饰区别（小夏眼镜/阿哲耳机/Leon 墨镜/通用无配饰）", () => {
    const expected: Record<string, string[]> = {
      xiaoxia: [
        "part_glasses",
        "part_earring_L",
        "part_earring_R",
        "part_hairpin",
      ],
      azhe: ["part_headphones"],
      leon: ["part_sunglasses"],
      generic: [],
    };
    const accessoryParts = [
      "part_glasses",
      "part_sunglasses",
      "part_headphones",
      "part_earring_L",
      "part_earring_R",
      "part_hairpin",
    ];
    for (const id of FILES) {
      const { json } = parseGlb(`${id}.glb`);
      const meshNames = new Set(
        json.meshes.map((mesh) => mesh.name ?? "").filter(Boolean),
      );
      const found = accessoryParts.filter((name) => meshNames.has(name));
      expect(found, `${id} 配饰部件`).toEqual(
        [...expected[id]].sort(
          (a, b) => accessoryParts.indexOf(a) - accessoryParts.indexOf(b),
        ),
      );
    }
  });
});

describe("B2 眼/眉/嘴为独立节点（独立关节 + 独立网格，不烘进同一网格）", () => {
  it("每个五官关节都有同名独立网格节点，JOINTS_0 只指向自身关节", () => {
    for (const id of FILES) {
      const parsed = parseGlb(`${id}.glb`);
      const { json } = parsed;
      const skin = json.skins[0];
      const jointNameToSlot = new Map<string, number>();
      skin.joints.forEach((nodeIndex, slot) => {
        jointNameToSlot.set(json.nodes[nodeIndex].name ?? "", slot);
      });
      const meshNodes = json.nodes.filter(
        (node) => typeof node.mesh === "number",
      );
      const meshNodeNames = meshNodes.map((node) => node.name ?? "");
      expect(new Set(meshNodeNames).size).toBe(meshNodeNames.length);

      for (const face of INDEPENDENT_FACE) {
        const slot = jointNameToSlot.get(face);
        expect(slot, `${id} 缺关节 ${face}`).toBeTypeOf("number");
        const meshNode = json.nodes.find(
          (node) => node.name === `part_${face}`,
        );
        expect(meshNode, `${id} 缺独立网格节点 part_${face}`).toBeDefined();
        expect(meshNode!.mesh).toBeTypeOf("number");
        expect(meshNode!.skin).toBe(0);
        const mesh = json.meshes[meshNode!.mesh!];
        expect(mesh.primitives.length).toBeGreaterThan(0);
        for (const primitive of mesh.primitives) {
          const joints = readJoints(parsed, primitive.attributes.JOINTS_0);
          expect(joints.length).toBeGreaterThan(0);
          for (const j of joints) {
            expect(j, `${id} part_${face} 应只绑定自身关节`).toBe(slot);
          }
        }
      }

      // 头/躯干网格不能夹带五官关节的顶点（否则等于烘进同一网格）
      const faceSlots = new Set(
        INDEPENDENT_FACE.map((name) => jointNameToSlot.get(name)),
      );
      for (const forbidden of ["part_head", "part_torso"]) {
        const node = json.nodes.find((item) => item.name === forbidden);
        expect(node, `${id} 缺 ${forbidden}`).toBeDefined();
        const mesh = json.meshes[node!.mesh!];
        for (const primitive of mesh.primitives) {
          const joints = readJoints(parsed, primitive.attributes.JOINTS_0);
          for (const j of joints) {
            expect(faceSlots.has(j), `${forbidden} 不应包含五官关节`).toBe(
              false,
            );
          }
        }
      }

      // 五官网格节点彼此独立：不存在一个网格同时绑定两个五官关节
      const faceMeshNodes = INDEPENDENT_FACE.map((face) =>
        json.nodes.find((node) => node.name === `part_${face}`),
      );
      const meshIndices = faceMeshNodes.map((node) => node!.mesh!);
      expect(new Set(meshIndices).size).toBe(INDEPENDENT_FACE.length);
    }
  });
});
