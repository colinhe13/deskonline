/* global Buffer, console */
// 本地原创 GLB 角色资产生成器（纯 Node，无三方依赖）。
// 产物：web/public/table3d/avatars/{xiaoxia,azhe,leon,generic}.glb
//       + manifest.json + thumbnails/*.svg
// 特点：
// - 手写 glTF 2.0 二进制容器（12 字节头 + JSON chunk + BIN chunk）；
// - 四套共用同一副骨架命名（skins / joints / inverseBindMatrices / JOINTS_0 / WEIGHTS_0）；
// - 眼、眉、嘴各为独立关节 + 独立网格节点；
// - 输出完全确定（无时间戳、无随机数），可重复运行且幂等。
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "../../public/table3d/avatars");
const THUMB_DIR = join(OUT_DIR, "thumbnails");

const AVATAR_VERSION = "1.0.0";
const GENERATOR = "web/scripts/table3d/build-avatars.mjs";

// ---------------------------------------------------------------------------
// 颜色工具（glTF baseColorFactor 为线性空间）
// ---------------------------------------------------------------------------
function hexToRgb(hex) {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16) / 255,
    parseInt(value.slice(2, 4), 16) / 255,
    parseInt(value.slice(4, 6), 16) / 255,
  ];
}
function srgbToLinear(channel) {
  return channel <= 0.04045
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
}
function hexToLinear(hex) {
  return hexToRgb(hex).map((c) => Number(srgbToLinear(c).toFixed(5)));
}
function darkenHex(hex, factor) {
  const [r, g, b] = hexToRgb(hex);
  const toHex = (c) =>
    Math.round(Math.min(1, Math.max(0, c * factor)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// ---------------------------------------------------------------------------
// 骨架：四套完全一致的挂点（世界坐标，原点在座位地面，+Z 朝向桌心）
// ---------------------------------------------------------------------------
const JOINTS = [
  ["root", null, [0, 0, 0]],
  ["torso", "root", [0, 0.3, -0.02]],
  ["neck", "torso", [0, 0.61, 0.02]],
  ["head", "neck", [0, 0.79, 0.02]],
  ["eye_L", "head", [0.078, 0.815, 0.19]],
  ["eye_R", "head", [-0.078, 0.815, 0.19]],
  ["brow_L", "head", [0.078, 0.895, 0.195]],
  ["brow_R", "head", [-0.078, 0.895, 0.195]],
  ["mouth", "head", [0, 0.74, 0.205]],
  ["nose", "head", [0, 0.775, 0.222]],
  ["ear_L", "head", [0.238, 0.79, 0.01]],
  ["ear_R", "head", [-0.238, 0.79, 0.01]],
  ["blush_L", "head", [0.135, 0.758, 0.185]],
  ["blush_R", "head", [-0.135, 0.758, 0.185]],
  ["hair_top", "head", [0, 0.94, -0.01]],
  ["hair_side_L", "head", [0.22, 0.8, -0.02]],
  ["hair_side_R", "head", [-0.22, 0.8, -0.02]],
  ["hair_bun_L", "head", [0.155, 1.09, -0.03]],
  ["hair_bun_R", "head", [-0.155, 1.09, -0.03]],
  ["accessory_glasses", "head", [0, 0.815, 0.235]],
  ["accessory_sunglasses", "head", [0, 0.815, 0.235]],
  ["accessory_headphones", "head", [0, 0.8, 0.0]],
  ["accessory_earring_L", "head", [0.25, 0.7, 0.03]],
  ["accessory_earring_R", "head", [-0.25, 0.7, 0.03]],
  ["accessory_hairpin", "head", [0.125, 0.975, 0.18]],
  ["shoulder_L", "torso", [0.205, 0.55, 0.0]],
  ["shoulder_R", "torso", [-0.205, 0.55, 0.0]],
  ["elbow_L", "shoulder_L", [0.24, 0.34, 0.14]],
  ["elbow_R", "shoulder_R", [-0.24, 0.34, 0.14]],
  ["wrist_L", "elbow_L", [0.2, 0.13, 0.29]],
  ["wrist_R", "elbow_R", [-0.2, 0.13, 0.29]],
  ["thumb_L", "wrist_L", [0.14, 0.1, 0.35]],
  ["thumb_R", "wrist_R", [-0.14, 0.1, 0.35]],
  ["finger_L_1", "wrist_L", [0.157, 0.1, 0.405]],
  ["finger_L_2", "wrist_L", [0.186, 0.1, 0.41]],
  ["finger_L_3", "wrist_L", [0.215, 0.1, 0.41]],
  ["finger_L_4", "wrist_L", [0.244, 0.1, 0.405]],
  ["finger_R_1", "wrist_R", [-0.157, 0.1, 0.405]],
  ["finger_R_2", "wrist_R", [-0.186, 0.1, 0.41]],
  ["finger_R_3", "wrist_R", [-0.215, 0.1, 0.41]],
  ["finger_R_4", "wrist_R", [-0.244, 0.1, 0.405]],
];
const JOINT_NAMES = JOINTS.map(([name]) => name);
const JOINT_INDEX = new Map(JOINT_NAMES.map((name, i) => [name, i]));
const JOINT_WORLD = new Map(JOINTS.map(([name, , pos]) => [name, pos]));

// ---------------------------------------------------------------------------
// 几何生成器：输出 { pos, nor, idx }（顶点位置在模型绑定空间）
// ---------------------------------------------------------------------------
function applyRot(rot, [x, y, z]) {
  return [
    rot[0] * x + rot[1] * y + rot[2] * z,
    rot[3] * x + rot[4] * y + rot[5] * z,
    rot[6] * x + rot[7] * y + rot[8] * z,
  ];
}
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function rotAxis([ax, ay, az], angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    c + ax * ax * t,
    ax * ay * t - az * s,
    ax * az * t + ay * s,
    ay * ax * t + az * s,
    c + ay * ay * t,
    ay * az * t - ax * s,
    az * ax * t - ay * s,
    az * ay * t + ax * s,
    c + az * az * t,
  ];
}
function rotX(a) {
  return rotAxis([1, 0, 0], a);
}
function rotY(a) {
  return rotAxis([0, 1, 0], a);
}
function rotZ(a) {
  return rotAxis([0, 0, 1], a);
}
function normalize3([x, y, z]) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}
function alignY(dir) {
  const [dx, dy, dz] = normalize3(dir);
  if (Math.hypot(dx, dz) < 1e-6) {
    return dy >= 0 ? IDENTITY : rotX(Math.PI);
  }
  const axis = normalize3([dz, 0, -dx]);
  return rotAxis(axis, Math.acos(Math.max(-1, Math.min(1, dy))));
}

function emptyGeo() {
  return { pos: [], nor: [], idx: [] };
}

/** 椭球（可旋转），段数按体积给默认值以控制面数与体积。 */
function ellipsoid({
  rx,
  ry,
  rz,
  center = [0, 0, 0],
  rot = IDENTITY,
  segU = 12,
  segV = 8,
}) {
  const geo = emptyGeo();
  const row = segU + 1;
  for (let v = 0; v <= segV; v++) {
    const phi = (v / segV) * Math.PI;
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    for (let u = 0; u <= segU; u++) {
      const theta = (u / segU) * Math.PI * 2;
      const dx = sp * Math.cos(theta);
      const dy = cp;
      const dz = sp * Math.sin(theta);
      const lp = [dx * rx, dy * ry, dz * rz];
      const ln = normalize3([dx / rx, dy / ry, dz / rz]);
      const rp = applyRot(rot, lp);
      const rn = applyRot(rot, ln);
      geo.pos.push(rp[0] + center[0], rp[1] + center[1], rp[2] + center[2]);
      geo.nor.push(rn[0], rn[1], rn[2]);
    }
  }
  for (let v = 0; v < segV; v++) {
    for (let u = 0; u < segU; u++) {
      const a = v * row + u;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      geo.idx.push(a, b, c, b, d, c);
    }
  }
  return geo;
}

/** 沿 Y 轴的圆台/圆柱（含上下盖）。 */
function cylinder({
  rTop,
  rBottom,
  h,
  center = [0, 0, 0],
  rot = IDENTITY,
  seg = 14,
}) {
  const geo = emptyGeo();
  const half = h / 2;
  const row = seg + 1;
  for (let ring = 0; ring < 2; ring++) {
    const y = ring === 0 ? half : -half;
    const r = ring === 0 ? rTop : rBottom;
    for (let i = 0; i <= seg; i++) {
      const theta = (i / seg) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const lp = [cos * r, y, sin * r];
      const ln = normalize3([cos * h, rTop - rBottom, sin * h]);
      const rp = applyRot(rot, lp);
      const rn = applyRot(rot, ln);
      geo.pos.push(rp[0] + center[0], rp[1] + center[1], rp[2] + center[2]);
      geo.nor.push(rn[0], rn[1], rn[2]);
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = i;
    const b = i + 1;
    const c = row + i;
    const d = row + i + 1;
    geo.idx.push(a, b, c, b, d, c);
  }
  // 顶盖（+Y 法线）
  const topCenter = geo.pos.length / 3;
  {
    const rp = applyRot(rot, [0, half, 0]);
    const rn = applyRot(rot, [0, 1, 0]);
    geo.pos.push(rp[0] + center[0], rp[1] + center[1], rp[2] + center[2]);
    geo.nor.push(rn[0], rn[1], rn[2]);
  }
  const topStart = geo.pos.length / 3;
  for (let i = 0; i <= seg; i++) {
    const theta = (i / seg) * Math.PI * 2;
    const rp = applyRot(rot, [
      Math.cos(theta) * rTop,
      half,
      Math.sin(theta) * rTop,
    ]);
    const rn = applyRot(rot, [0, 1, 0]);
    geo.pos.push(rp[0] + center[0], rp[1] + center[1], rp[2] + center[2]);
    geo.nor.push(rn[0], rn[1], rn[2]);
  }
  for (let i = 0; i < seg; i++) {
    geo.idx.push(topCenter, topStart + i + 1, topStart + i);
  }
  // 底盖（-Y 法线）
  const bottomCenter = geo.pos.length / 3;
  {
    const rp = applyRot(rot, [0, -half, 0]);
    const rn = applyRot(rot, [0, -1, 0]);
    geo.pos.push(rp[0] + center[0], rp[1] + center[1], rp[2] + center[2]);
    geo.nor.push(rn[0], rn[1], rn[2]);
  }
  const bottomStart = geo.pos.length / 3;
  for (let i = 0; i <= seg; i++) {
    const theta = (i / seg) * Math.PI * 2;
    const rp = applyRot(rot, [
      Math.cos(theta) * rBottom,
      -half,
      Math.sin(theta) * rBottom,
    ]);
    const rn = applyRot(rot, [0, -1, 0]);
    geo.pos.push(rp[0] + center[0], rp[1] + center[1], rp[2] + center[2]);
    geo.nor.push(rn[0], rn[1], rn[2]);
  }
  for (let i = 0; i < seg; i++) {
    geo.idx.push(bottomCenter, bottomStart + i, bottomStart + i + 1);
  }
  return geo;
}

/** 圆环（默认 XY 平面、环绕 Z 轴；arc 为部分圆弧）。 */
function torus({
  R,
  r,
  center = [0, 0, 0],
  rot = IDENTITY,
  segR = 18,
  segT = 8,
  arcStart = 0,
  arcEnd = Math.PI * 2,
}) {
  const geo = emptyGeo();
  const row = segR + 1;
  for (let v = 0; v <= segT; v++) {
    const phi = (v / segT) * Math.PI * 2;
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    for (let u = 0; u <= segR; u++) {
      const theta = arcStart + ((arcEnd - arcStart) * u) / segR;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      const rr = R + r * cp;
      const lp = [rr * ct, rr * st, r * sp];
      const ln = [cp * ct, cp * st, sp];
      const rp = applyRot(rot, lp);
      const rn = applyRot(rot, ln);
      geo.pos.push(rp[0] + center[0], rp[1] + center[1], rp[2] + center[2]);
      geo.nor.push(rn[0], rn[1], rn[2]);
    }
  }
  for (let v = 0; v < segT; v++) {
    for (let u = 0; u < segR; u++) {
      const a = v * row + u;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      geo.idx.push(a, b, c, b, d, c);
    }
  }
  return geo;
}

/** 两点之间的胶囊状肢体（沿线段方向的椭球）。 */
function limb(
  p0,
  p1,
  { rx = 0.07, rz = rx, overhang = 0.035, segU = 10, segV = 7 } = {},
) {
  const dir = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const len = Math.hypot(...dir);
  const center = [
    (p0[0] + p1[0]) / 2,
    (p0[1] + p1[1]) / 2,
    (p0[2] + p1[2]) / 2,
  ];
  return ellipsoid({
    rx,
    ry: len / 2 + overhang,
    rz,
    center,
    rot: alignY(dir),
    segU,
    segV,
  });
}

/** 两点之间的细圆杆（眼镜腿/镜桥/发夹等）。 */
function bar(p0, p1, radius, seg = 7) {
  const dir = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const len = Math.hypot(...dir);
  const center = [
    (p0[0] + p1[0]) / 2,
    (p0[1] + p1[1]) / 2,
    (p0[2] + p1[2]) / 2,
  ];
  return cylinder({
    rTop: radius,
    rBottom: radius,
    h: len,
    center,
    rot: alignY(dir),
    seg,
  });
}

// ---------------------------------------------------------------------------
// 预设定义（与运行时 web/src/table3d/avatars.ts 及 manifest.json 保持一致）
// ---------------------------------------------------------------------------
const PRESETS = [
  {
    id: "xiaoxia",
    name: "小夏",
    seatIndexes: [0],
    colors: {
      skin: "#f4cba4",
      hair: "#5a2334",
      top: "#1c9480",
      cuff: "#167565",
      inner: "#f2ede3",
      accent: "#e2b646",
      dark: "#2a2432",
      blush: "#e98d82",
      iris: "#2a1a1c",
      brow: "#3d1524",
      mouth: "#5a2b2b",
      eyeWhite: "#fbf7ef",
    },
    accessories: [
      "accessory_glasses",
      "accessory_earring_L",
      "accessory_earring_R",
      "accessory_hairpin",
    ],
    traits: [
      "双丸子头",
      "金色圆框眼镜",
      "青绿卫衣白内搭",
      "金色耳环",
      "金色发夹",
    ],
  },
  {
    id: "azhe",
    name: "阿哲",
    seatIndexes: [1],
    colors: {
      skin: "#7d4a2e",
      hair: "#1c1719",
      top: "#e2762b",
      cuff: "#c45f1c",
      inner: "#efe7da",
      accent: "#c9ced6",
      dark: "#17151b",
      blush: "#96543c",
      iris: "#1a1210",
      brow: "#151011",
      mouth: "#4a2418",
      eyeWhite: "#fbf7ef",
    },
    accessories: ["accessory_headphones"],
    traits: ["深肤色", "黑色短卷发", "头戴耳机", "橙色卫衣"],
  },
  {
    id: "leon",
    name: "Leon",
    seatIndexes: [2],
    colors: {
      skin: "#f2c8a2",
      hair: "#cfd3db",
      top: "#6a49b8",
      cuff: "#54379e",
      inner: "#efe7da",
      accent: "#d8b964",
      dark: "#26232c",
      blush: "#e39a8e",
      iris: "#3a3440",
      brow: "#aeb3bd",
      mouth: "#5a2b2b",
      eyeWhite: "#fbf7ef",
    },
    accessories: ["accessory_sunglasses"],
    traits: ["银色侧分", "墨镜", "紫色卫衣"],
  },
  {
    id: "generic",
    name: "通用角色",
    seatIndexes: [],
    colors: {
      skin: "#e3b78d",
      hair: "#3a2f2a",
      top: "#6c7a8e",
      cuff: "#58657a",
      inner: "#e9e2d7",
      accent: "#b9bfc9",
      dark: "#2a2a30",
      blush: "#d99082",
      iris: "#2a2220",
      brow: "#2e2521",
      mouth: "#54302a",
      eyeWhite: "#fbf7ef",
    },
    accessories: [],
    traits: ["普通发型", "无可选配饰", "低精度通用角色"],
  },
];

const MATERIAL_ORDER = [
  "skin",
  "skin_dark",
  "blush",
  "eye_white",
  "iris",
  "brow",
  "mouth",
  "hair",
  "top",
  "cuff",
  "inner",
  "accent",
  "dark",
];
const MATERIAL_ROUGHNESS = {
  skin: 0.72,
  skin_dark: 0.8,
  blush: 0.95,
  eye_white: 0.35,
  iris: 0.3,
  brow: 0.9,
  mouth: 0.8,
  hair: 0.82,
  top: 0.88,
  cuff: 0.9,
  inner: 0.85,
  accent: 0.38,
  dark: 0.45,
};

function materialSpec(name, colors) {
  const hex =
    name === "skin_dark"
      ? darkenHex(colors.skin, 0.82)
      : name === "eye_white"
        ? colors.eyeWhite
        : name === "skin"
          ? colors.skin
          : colors[name];
  const [r, g, b] = hexToLinear(hex);
  return {
    name,
    pbrMetallicRoughness: {
      baseColorFactor: [r, g, b, 1],
      metallicFactor: name === "accent" ? 0.55 : 0,
      roughnessFactor: MATERIAL_ROUGHNESS[name],
    },
  };
}

// ---------------------------------------------------------------------------
// 角色部件构建
// ---------------------------------------------------------------------------
function createAvatarBuilder() {
  const nodes = new Map();
  const nodeOrder = [];
  function add(nodeName, jointName, material, geo) {
    const jointIdx = JOINT_INDEX.get(jointName);
    if (jointIdx === undefined) throw new Error(`unknown joint ${jointName}`);
    if (!nodes.has(nodeName)) {
      nodes.set(nodeName, { name: nodeName, prims: new Map() });
      nodeOrder.push(nodeName);
    }
    const node = nodes.get(nodeName);
    if (!node.prims.has(material)) {
      node.prims.set(material, {
        pos: [],
        nor: [],
        joints: [],
        idx: [],
      });
    }
    const prim = node.prims.get(material);
    const base = prim.pos.length / 3;
    const vertexCount = geo.pos.length / 3;
    for (let i = 0; i < geo.pos.length; i++) prim.pos.push(geo.pos[i]);
    for (let i = 0; i < geo.nor.length; i++) prim.nor.push(geo.nor[i]);
    for (let i = 0; i < vertexCount; i++) prim.joints.push(jointIdx);
    for (let i = 0; i < geo.idx.length; i++) prim.idx.push(geo.idx[i] + base);
  }
  return { nodes, nodeOrder, add };
}

function buildAvatarParts(B, preset) {
  const id = preset.id;
  // ---- 躯干（卫衣）+ 白内搭 + 口袋 ----
  B.add(
    "part_torso",
    "torso",
    "top",
    ellipsoid({
      rx: 0.235,
      ry: 0.215,
      rz: 0.18,
      center: [0, 0.43, -0.02],
      segU: 16,
      segV: 11,
    }),
  );
  B.add(
    "part_torso",
    "torso",
    "top",
    ellipsoid({
      rx: 0.25,
      ry: 0.155,
      rz: 0.19,
      center: [0, 0.29, 0.0],
      segU: 16,
      segV: 10,
    }),
  );
  B.add(
    "part_torso",
    "torso",
    "inner",
    ellipsoid({
      rx: 0.105,
      ry: 0.115,
      rz: 0.03,
      center: [0, 0.465, 0.132],
      segU: 12,
      segV: 9,
    }),
  );
  B.add(
    "part_torso",
    "torso",
    "cuff",
    ellipsoid({
      rx: 0.11,
      ry: 0.055,
      rz: 0.032,
      center: [0, 0.295, 0.182],
      segU: 12,
      segV: 7,
    }),
  );
  if (id === "xiaoxia") {
    // 卫衣抽绳（参考帧 f_2 的白色细绳）
    B.add(
      "part_torso",
      "torso",
      "inner",
      bar([0.04, 0.545, 0.14], [0.036, 0.41, 0.17], 0.008, 6),
    );
    B.add(
      "part_torso",
      "torso",
      "inner",
      bar([-0.04, 0.545, 0.14], [-0.036, 0.41, 0.17], 0.008, 6),
    );
  }
  // ---- 坐姿下摆 ----
  B.add(
    "part_lap",
    "torso",
    "cuff",
    ellipsoid({
      rx: 0.25,
      ry: 0.13,
      rz: 0.19,
      center: [0, 0.12, 0.0],
      segU: 14,
      segV: 8,
    }),
  );

  // ---- 脖子 / 头 ----
  B.add(
    "part_neck",
    "neck",
    "skin",
    ellipsoid({
      rx: 0.07,
      ry: 0.06,
      rz: 0.07,
      center: [0, 0.63, 0.01],
      segU: 10,
      segV: 7,
    }),
  );
  B.add(
    "part_head",
    "head",
    "skin",
    ellipsoid({
      rx: 0.235,
      ry: 0.215,
      rz: 0.205,
      center: [0, 0.79, 0.02],
      segU: 20,
      segV: 14,
    }),
  );

  // ---- 耳朵 ----
  for (const side of ["L", "R"]) {
    const sx = side === "L" ? 1 : -1;
    B.add(
      `part_ear_${side}`,
      `ear_${side}`,
      "skin",
      ellipsoid({
        rx: 0.036,
        ry: 0.056,
        rz: 0.032,
        center: [sx * 0.24, 0.79, 0.012],
        segU: 10,
        segV: 8,
      }),
    );
    B.add(
      `part_ear_${side}`,
      `ear_${side}`,
      "skin_dark",
      ellipsoid({
        rx: 0.018,
        ry: 0.032,
        rz: 0.018,
        center: [sx * 0.258, 0.79, 0.03],
        segU: 8,
        segV: 6,
      }),
    );
  }

  // ---- 五官：眼 / 眉 / 嘴都是独立节点 + 独立关节 ----
  for (const side of ["L", "R"]) {
    const sx = side === "L" ? 1 : -1;
    B.add(
      `part_eye_${side}`,
      `eye_${side}`,
      "eye_white",
      ellipsoid({
        rx: 0.044,
        ry: 0.057,
        rz: 0.033,
        center: [sx * 0.078, 0.815, 0.19],
        segU: 12,
        segV: 9,
      }),
    );
    B.add(
      `part_eye_${side}`,
      `eye_${side}`,
      "iris",
      ellipsoid({
        rx: 0.027,
        ry: 0.035,
        rz: 0.015,
        center: [sx * 0.082, 0.812, 0.213],
        segU: 10,
        segV: 8,
      }),
    );
    B.add(
      `part_eye_${side}`,
      `eye_${side}`,
      "eye_white",
      ellipsoid({
        rx: 0.009,
        ry: 0.011,
        rz: 0.006,
        center: [sx * 0.072, 0.828, 0.224],
        segU: 6,
        segV: 5,
      }),
    );
    B.add(
      `part_brow_${side}`,
      `brow_${side}`,
      "brow",
      ellipsoid({
        rx: 0.04,
        ry: 0.012,
        rz: 0.014,
        center: [sx * 0.08, 0.9, 0.196],
        rot: rotZ(sx * 0.14),
        segU: 10,
        segV: 6,
      }),
    );
    B.add(
      `part_blush_${side}`,
      `blush_${side}`,
      "blush",
      ellipsoid({
        rx: 0.046,
        ry: 0.025,
        rz: 0.013,
        center: [sx * 0.132, 0.757, 0.183],
        rot: rotY(sx * 0.3),
        segU: 10,
        segV: 6,
      }),
    );
  }
  // 微笑弧
  B.add(
    "part_mouth",
    "mouth",
    "mouth",
    torus({
      R: 0.033,
      r: 0.0085,
      center: [0, 0.757, 0.207],
      segR: 12,
      segT: 6,
      arcStart: Math.PI + 0.35,
      arcEnd: Math.PI * 2 - 0.35,
    }),
  );
  // 鼻子
  B.add(
    "part_nose",
    "nose",
    "skin_dark",
    ellipsoid({
      rx: 0.02,
      ry: 0.015,
      rz: 0.02,
      center: [0, 0.777, 0.222],
      segU: 8,
      segV: 6,
    }),
  );

  // ---- 发型（统一挂点：hair_top / hair_side_L/R / hair_bun_L/R） ----
  B.add(
    "part_hair_top",
    "hair_top",
    "hair",
    ellipsoid({
      rx: 0.255,
      ry: 0.2,
      rz: 0.225,
      center: [0, 0.865, -0.02],
      segU: 18,
      segV: 12,
    }),
  );
  if (id === "xiaoxia") {
    // 双丸子头
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        `part_hair_bun_${side}`,
        `hair_bun_${side}`,
        "hair",
        ellipsoid({
          rx: 0.108,
          ry: 0.1,
          rz: 0.105,
          center: [sx * 0.158, 1.1, -0.03],
          segU: 14,
          segV: 10,
        }),
      );
      B.add(
        `part_hair_bun_${side}`,
        `hair_bun_${side}`,
        "hair",
        ellipsoid({
          rx: 0.068,
          ry: 0.07,
          rz: 0.07,
          center: [sx * 0.185, 1.135, -0.015],
          segU: 10,
          segV: 7,
        }),
      );
      // 鬓发长条
      B.add(
        `part_hair_side_${side}`,
        `hair_side_${side}`,
        "hair",
        ellipsoid({
          rx: 0.05,
          ry: 0.135,
          rz: 0.065,
          center: [sx * 0.232, 0.74, 0.055],
          segU: 10,
          segV: 8,
        }),
      );
    }
    // 刘海
    B.add(
      "part_hair_top",
      "hair_top",
      "hair",
      ellipsoid({
        rx: 0.115,
        ry: 0.06,
        rz: 0.055,
        center: [0, 0.955, 0.155],
        segU: 12,
        segV: 7,
      }),
    );
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        "part_hair_top",
        "hair_top",
        "hair",
        ellipsoid({
          rx: 0.075,
          ry: 0.07,
          rz: 0.058,
          center: [sx * 0.125, 0.93, 0.14],
          segU: 10,
          segV: 7,
        }),
      );
    }
    // 金色发夹（两根）
    B.add(
      "part_hairpin",
      "accessory_hairpin",
      "accent",
      bar([0.085, 0.975, 0.172], [0.17, 0.995, 0.135], 0.009, 6),
    );
    B.add(
      "part_hairpin",
      "accessory_hairpin",
      "accent",
      bar([0.09, 0.945, 0.182], [0.175, 0.965, 0.145], 0.009, 6),
    );
    // 金色圆框眼镜
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        "part_glasses",
        "accessory_glasses",
        "accent",
        torus({
          R: 0.08,
          r: 0.011,
          center: [sx * 0.08, 0.815, 0.238],
          segR: 18,
          segT: 7,
        }),
      );
      B.add(
        "part_glasses",
        "accessory_glasses",
        "accent",
        bar([sx * 0.16, 0.828, 0.23], [sx * 0.24, 0.842, 0.03], 0.009, 6),
      );
    }
    B.add(
      "part_glasses",
      "accessory_glasses",
      "accent",
      bar([-0.025, 0.825, 0.238], [0.025, 0.825, 0.238], 0.01, 6),
    );
    // 金色耳环
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        `part_earring_${side}`,
        `accessory_earring_${side}`,
        "accent",
        torus({
          R: 0.032,
          r: 0.008,
          center: [sx * 0.252, 0.7, 0.035],
          segR: 14,
          segT: 6,
        }),
      );
    }
  } else if (id === "azhe") {
    // 黑色短卷发：一串小卷球
    const curlsTop = [
      [0, 1.015, 0.115, 0.078],
      [0.11, 1.0, 0.1, 0.072],
      [-0.11, 1.0, 0.1, 0.072],
      [0.2, 0.94, 0.045, 0.066],
      [-0.2, 0.94, 0.045, 0.066],
      [0, 1.06, -0.03, 0.082],
      [0.135, 1.04, -0.075, 0.075],
      [-0.135, 1.04, -0.075, 0.075],
      [0, 0.95, -0.16, 0.082],
      [0.14, 0.89, -0.14, 0.075],
      [-0.14, 0.89, -0.14, 0.075],
      [0.055, 0.945, 0.155, 0.052],
      [-0.055, 0.945, 0.155, 0.052],
    ];
    for (const [x, y, z, r] of curlsTop) {
      B.add(
        "part_hair_top",
        "hair_top",
        "hair",
        ellipsoid({
          rx: r,
          ry: r,
          rz: r,
          center: [x, y, z],
          segU: 10,
          segV: 7,
        }),
      );
    }
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        `part_hair_side_${side}`,
        `hair_side_${side}`,
        "hair",
        ellipsoid({
          rx: 0.062,
          ry: 0.062,
          rz: 0.062,
          center: [sx * 0.225, 0.845, -0.01],
          segU: 10,
          segV: 7,
        }),
      );
      B.add(
        `part_hair_side_${side}`,
        `hair_side_${side}`,
        "hair",
        ellipsoid({
          rx: 0.048,
          ry: 0.055,
          rz: 0.05,
          center: [sx * 0.22, 0.78, 0.03],
          segU: 9,
          segV: 6,
        }),
      );
    }
    // 头戴耳机：头梁 + 大耳罩
    B.add(
      "part_headphones",
      "accessory_headphones",
      "dark",
      torus({
        R: 0.272,
        r: 0.024,
        center: [0, 0.8, -0.005],
        segR: 20,
        segT: 8,
        arcStart: 0.08 * Math.PI,
        arcEnd: 0.92 * Math.PI,
      }),
    );
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        "part_headphones",
        "accessory_headphones",
        "dark",
        cylinder({
          rTop: 0.072,
          rBottom: 0.072,
          h: 0.07,
          center: [sx * 0.272, 0.79, 0.01],
          rot: rotZ(Math.PI / 2),
          seg: 16,
        }),
      );
      B.add(
        "part_headphones",
        "accessory_headphones",
        "accent",
        torus({
          R: 0.048,
          r: 0.01,
          center: [sx * 0.31, 0.79, 0.01],
          rot: rotY(Math.PI / 2),
          segR: 14,
          segT: 6,
        }),
      );
      B.add(
        "part_headphones",
        "accessory_headphones",
        "dark",
        cylinder({
          rTop: 0.066,
          rBottom: 0.066,
          h: 0.035,
          center: [sx * 0.245, 0.79, 0.01],
          rot: rotZ(Math.PI / 2),
          seg: 14,
        }),
      );
    }
  } else if (id === "leon") {
    // 银色侧分：大背头 + 侧分刘海 + 后脑勺
    B.add(
      "part_hair_top",
      "hair_top",
      "hair",
      ellipsoid({
        rx: 0.215,
        ry: 0.1,
        rz: 0.19,
        center: [0.03, 1.005, 0.0],
        rot: rotZ(-0.12),
        segU: 14,
        segV: 9,
      }),
    );
    B.add(
      "part_hair_top",
      "hair_top",
      "hair",
      ellipsoid({
        rx: 0.11,
        ry: 0.075,
        rz: 0.082,
        center: [0.14, 0.925, 0.125],
        rot: rotZ(-0.25),
        segU: 12,
        segV: 8,
      }),
    );
    B.add(
      "part_hair_top",
      "hair_top",
      "hair",
      ellipsoid({
        rx: 0.065,
        ry: 0.055,
        rz: 0.062,
        center: [-0.165, 0.935, 0.1],
        segU: 10,
        segV: 7,
      }),
    );
    B.add(
      "part_hair_top",
      "hair_top",
      "hair",
      ellipsoid({
        rx: 0.19,
        ry: 0.15,
        rz: 0.115,
        center: [0, 0.83, -0.13],
        segU: 14,
        segV: 9,
      }),
    );
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        `part_hair_side_${side}`,
        `hair_side_${side}`,
        "hair",
        ellipsoid({
          rx: 0.05,
          ry: 0.095,
          rz: 0.065,
          center: [sx * 0.232, 0.81, 0.015],
          segU: 10,
          segV: 7,
        }),
      );
    }
    // 墨镜
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        "part_sunglasses",
        "accessory_sunglasses",
        "dark",
        ellipsoid({
          rx: 0.064,
          ry: 0.045,
          rz: 0.022,
          center: [sx * 0.08, 0.815, 0.227],
          segU: 12,
          segV: 8,
        }),
      );
      B.add(
        "part_sunglasses",
        "accessory_sunglasses",
        "dark",
        bar([sx * 0.14, 0.828, 0.212], [sx * 0.238, 0.842, 0.03], 0.008, 6),
      );
    }
    B.add(
      "part_sunglasses",
      "accessory_sunglasses",
      "dark",
      bar([-0.028, 0.822, 0.235], [0.028, 0.822, 0.235], 0.01, 6),
    );
  } else {
    // generic：普通短发 + 刘海
    B.add(
      "part_hair_top",
      "hair_top",
      "hair",
      ellipsoid({
        rx: 0.185,
        ry: 0.075,
        rz: 0.075,
        center: [0, 0.955, 0.13],
        segU: 12,
        segV: 7,
      }),
    );
    for (const side of ["L", "R"]) {
      const sx = side === "L" ? 1 : -1;
      B.add(
        `part_hair_side_${side}`,
        `hair_side_${side}`,
        "hair",
        ellipsoid({
          rx: 0.042,
          ry: 0.09,
          rz: 0.052,
          center: [sx * 0.226, 0.8, 0.03],
          segU: 9,
          segV: 7,
        }),
      );
    }
  }

  // ---- 手臂（上臂 + 前臂 + 袖口 + 手/手指）----
  for (const side of ["L", "R"]) {
    const sx = side === "L" ? 1 : -1;
    const shoulder = JOINT_WORLD.get(`shoulder_${side}`);
    const elbow = JOINT_WORLD.get(`elbow_${side}`);
    const wrist = JOINT_WORLD.get(`wrist_${side}`);
    B.add(
      `part_upperarm_${side}`,
      `shoulder_${side}`,
      "top",
      ellipsoid({
        rx: 0.088,
        ry: 0.088,
        rz: 0.09,
        center: [shoulder[0], shoulder[1] - 0.01, shoulder[2]],
        segU: 11,
        segV: 8,
      }),
    );
    B.add(
      `part_upperarm_${side}`,
      `shoulder_${side}`,
      "top",
      limb(shoulder, elbow, {
        rx: 0.078,
        rz: 0.078,
        overhang: 0.045,
        segU: 11,
        segV: 8,
      }),
    );
    B.add(
      `part_forearm_${side}`,
      `elbow_${side}`,
      "top",
      limb(elbow, wrist, {
        rx: 0.07,
        rz: 0.07,
        overhang: 0.045,
        segU: 11,
        segV: 8,
      }),
    );
    const cuffT = 0.78;
    const cuffCenter = [
      elbow[0] + (wrist[0] - elbow[0]) * cuffT,
      elbow[1] + (wrist[1] - elbow[1]) * cuffT,
      elbow[2] + (wrist[2] - elbow[2]) * cuffT,
    ];
    const forearmDir = [
      wrist[0] - elbow[0],
      wrist[1] - elbow[1],
      wrist[2] - elbow[2],
    ];
    B.add(
      `part_cuff_${side}`,
      `elbow_${side}`,
      "cuff",
      cylinder({
        rTop: 0.074,
        rBottom: 0.074,
        h: 0.075,
        center: cuffCenter,
        rot: alignY(forearmDir),
        seg: 14,
      }),
    );
    // 手掌 + 拇指 + 四指（多关节加权到同一网格里）
    B.add(
      `part_hand_${side}`,
      `wrist_${side}`,
      "skin",
      ellipsoid({
        rx: 0.062,
        ry: 0.036,
        rz: 0.078,
        center: [sx * 0.2, 0.105, 0.335],
        segU: 12,
        segV: 8,
      }),
    );
    B.add(
      `part_hand_${side}`,
      `thumb_${side}`,
      "skin",
      ellipsoid({
        rx: 0.022,
        ry: 0.024,
        rz: 0.048,
        center: [sx * 0.138, 0.1, 0.37],
        rot: rotY(sx * 0.28),
        segU: 8,
        segV: 6,
      }),
    );
    const fingerZ = [0.438, 0.445, 0.445, 0.437];
    const fingerX = [0.157, 0.186, 0.215, 0.244];
    for (let i = 0; i < 4; i++) {
      B.add(
        `part_hand_${side}`,
        `finger_${side}_${i + 1}`,
        "skin",
        ellipsoid({
          rx: 0.018,
          ry: 0.02,
          rz: 0.044,
          center: [sx * fingerX[i], 0.098, fingerZ[i]],
          segU: 8,
          segV: 6,
        }),
      );
    }
  }
}

// ---------------------------------------------------------------------------
// glTF 2.0 装配与 GLB 打包
// ---------------------------------------------------------------------------
function buildPresetGlb(preset) {
  const B = createAvatarBuilder();
  buildAvatarParts(B, preset);

  const usedMaterials = MATERIAL_ORDER.filter((name) =>
    [...B.nodes.values()].some((node) => node.prims.has(name)),
  );
  const materialDefs = usedMaterials.map((name) =>
    materialSpec(name, preset.colors),
  );
  const materialIndex = new Map(usedMaterials.map((name, i) => [name, i]));

  const chunks = [];
  let byteLength = 0;
  const bufferViews = [];
  const accessors = [];

  function pad4() {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      byteLength += pad;
    }
  }
  function pushView(buf, target) {
    pad4();
    const offset = byteLength;
    chunks.push(buf);
    byteLength += buf.length;
    const view = { buffer: 0, byteOffset: offset, byteLength: buf.length };
    if (target) view.target = target;
    bufferViews.push(view);
    return bufferViews.length - 1;
  }
  function floatAccessor(values, type, count, withMinMax) {
    const f32 = Float32Array.from(values);
    const buf = Buffer.alloc(f32.length * 4);
    for (let i = 0; i < f32.length; i++) buf.writeFloatLE(f32[i], i * 4);
    const view = pushView(buf, 34962);
    const accessor = { bufferView: view, componentType: 5126, count, type };
    if (withMinMax) {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < f32.length; i += 3) {
        for (let c = 0; c < 3; c++) {
          if (f32[i + c] < min[c]) min[c] = f32[i + c];
          if (f32[i + c] > max[c]) max[c] = f32[i + c];
        }
      }
      accessor.min = min;
      accessor.max = max;
    }
    accessors.push(accessor);
    return accessors.length - 1;
  }
  function jointAccessor(joints) {
    const buf = Buffer.alloc(joints.length * 4);
    for (let i = 0; i < joints.length; i++) buf.writeUInt8(joints[i], i * 4);
    const view = pushView(buf, 34962);
    accessors.push({
      bufferView: view,
      componentType: 5121,
      count: joints.length,
      type: "VEC4",
      normalized: false,
    });
    return accessors.length - 1;
  }
  function weightAccessor(count) {
    const buf = Buffer.alloc(count * 4 * 4);
    for (let i = 0; i < count; i++) buf.writeFloatLE(1, i * 16);
    const view = pushView(buf, 34962);
    accessors.push({
      bufferView: view,
      componentType: 5126,
      count,
      type: "VEC4",
    });
    return accessors.length - 1;
  }
  function indexAccessor(indices) {
    const buf = Buffer.alloc(indices.length * 2);
    for (let i = 0; i < indices.length; i++) {
      if (indices[i] > 65535) throw new Error("index overflow");
      buf.writeUInt16LE(indices[i], i * 2);
    }
    const view = pushView(buf, 34963);
    accessors.push({
      bufferView: view,
      componentType: 5123,
      count: indices.length,
      type: "SCALAR",
    });
    return accessors.length - 1;
  }
  function ibmAccessor() {
    const buf = Buffer.alloc(JOINTS.length * 16 * 4);
    for (let j = 0; j < JOINTS.length; j++) {
      const world = JOINT_WORLD.get(JOINT_NAMES[j]);
      const base = j * 64;
      // 列主序单位矩阵，平移列取 -world
      const m = [
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        -world[0],
        -world[1],
        -world[2],
        1,
      ];
      for (let i = 0; i < 16; i++) buf.writeFloatLE(m[i], base + i * 4);
    }
    const view = pushView(buf);
    accessors.push({
      bufferView: view,
      componentType: 5126,
      count: JOINTS.length,
      type: "MAT4",
    });
    return accessors.length - 1;
  }

  // 网格与网格节点
  const meshes = [];
  const meshNodes = [];
  let triangles = 0;
  let vertices = 0;
  for (const nodeName of B.nodeOrder) {
    const node = B.nodes.get(nodeName);
    const primitives = [];
    for (const [materialName, prim] of node.prims) {
      const vertexCount = prim.pos.length / 3;
      const indexCount = prim.idx.length;
      vertices += vertexCount;
      triangles += indexCount / 3;
      primitives.push({
        attributes: {
          POSITION: floatAccessor(prim.pos, "VEC3", vertexCount, true),
          NORMAL: floatAccessor(prim.nor, "VEC3", vertexCount, false),
          JOINTS_0: jointAccessor(prim.joints),
          WEIGHTS_0: weightAccessor(vertexCount),
        },
        indices: indexAccessor(prim.idx),
        material: materialIndex.get(materialName),
        mode: 4,
      });
    }
    meshes.push({ name: nodeName, primitives });
    meshNodes.push({
      name: nodeName,
      mesh: meshes.length - 1,
      skin: 0,
    });
  }

  // 节点：0 = 容器 Avatar；1..J = 关节；之后为网格节点
  const JOINT_BASE = 1;
  const MESH_BASE = JOINT_BASE + JOINTS.length;
  const jointChildren = new Map();
  const nodeDefs = [];
  nodeDefs.push({
    name: "Avatar",
    children: [JOINT_BASE, ...meshNodes.map((_, i) => MESH_BASE + i)],
  });
  for (let i = 0; i < JOINTS.length; i++) {
    const [name, parent, world] = JOINTS[i];
    const parentWorld = parent ? JOINT_WORLD.get(parent) : [0, 0, 0];
    const local = [
      world[0] - parentWorld[0],
      world[1] - parentWorld[1],
      world[2] - parentWorld[2],
    ];
    const node = {
      name,
      translation: local,
    };
    if (parent) {
      const list = jointChildren.get(parent) ?? [];
      list.push(JOINT_BASE + i);
      jointChildren.set(parent, list);
    }
    nodeDefs.push(node);
  }
  for (let i = 0; i < JOINTS.length; i++) {
    const children = jointChildren.get(JOINT_NAMES[i]);
    if (children) nodeDefs[JOINT_BASE + i].children = children;
  }
  for (const meshNode of meshNodes) nodeDefs.push(meshNode);

  const ibm = ibmAccessor();

  const binBuffer = Buffer.concat(chunks);
  const gltf = {
    asset: { version: "2.0", generator: "table3d-avatars (local original)" },
    scene: 0,
    scenes: [{ name: "AvatarScene", nodes: [0] }],
    nodes: nodeDefs,
    meshes,
    materials: materialDefs,
    skins: [
      {
        name: "AvatarRig",
        inverseBindMatrices: ibm,
        joints: JOINTS.map((_, i) => JOINT_BASE + i),
        skeleton: JOINT_BASE,
      },
    ],
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuffer.length }],
  };
  const glb = packGlb(gltf, binBuffer);
  return {
    glb,
    triangles,
    vertices,
    parts: B.nodeOrder,
    materials: usedMaterials,
  };
}

function packGlb(jsonObj, binBuffer) {
  const jsonBuf = Buffer.from(JSON.stringify(jsonObj), "utf8");
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  const jsonChunk = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (binBuffer.length % 4)) % 4;
  const binChunk = Buffer.concat([binBuffer, Buffer.alloc(binPad, 0)]);
  const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binChunk.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"
  return Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binChunk]);
}

// ---------------------------------------------------------------------------
// 缩略图（SVG，本地原创草图；仅作资产清单引用）
// ---------------------------------------------------------------------------
function thumbnailSvg(preset) {
  const c = preset.colors;
  const id = preset.id;
  const hairExtras =
    id === "xiaoxia"
      ? `<circle cx="42" cy="34" r="17" fill="${c.hair}"/><circle cx="118" cy="34" r="17" fill="${c.hair}"/>`
      : id === "azhe"
        ? `<circle cx="52" cy="30" r="13" fill="${c.hair}"/><circle cx="80" cy="24" r="14" fill="${c.hair}"/><circle cx="108" cy="30" r="13" fill="${c.hair}"/>`
        : id === "leon"
          ? `<ellipse cx="88" cy="34" rx="40" ry="16" fill="${c.hair}"/>`
          : "";
  const accessory =
    id === "xiaoxia"
      ? `<circle cx="64" cy="80" r="15" fill="none" stroke="${c.accent}" stroke-width="4"/><circle cx="96" cy="80" r="15" fill="none" stroke="${c.accent}" stroke-width="4"/><line x1="79" y1="80" x2="81" y2="80" stroke="${c.accent}" stroke-width="4"/><circle cx="120" cy="98" r="6" fill="none" stroke="${c.accent}" stroke-width="3"/>`
      : id === "azhe"
        ? `<path d="M40 72 A40 40 0 0 1 120 72" fill="none" stroke="${c.dark}" stroke-width="8"/><rect x="30" y="70" width="16" height="26" rx="8" fill="${c.dark}"/><rect x="114" y="70" width="16" height="26" rx="8" fill="${c.dark}"/>`
        : id === "leon"
          ? `<rect x="50" y="70" width="26" height="18" rx="7" fill="${c.dark}"/><rect x="84" y="70" width="26" height="18" rx="7" fill="${c.dark}"/><line x1="76" y1="79" x2="84" y2="79" stroke="${c.dark}" stroke-width="4"/>`
          : "";
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">`,
    `<rect width="160" height="160" rx="24" fill="#241f35"/>`,
    `<ellipse cx="80" cy="156" rx="54" ry="34" fill="${c.top}"/>`,
    `<ellipse cx="80" cy="150" rx="26" ry="22" fill="${c.inner}"/>`,
    `<ellipse cx="80" cy="60" rx="44" ry="33" fill="${c.hair}"/>`,
    hairExtras,
    `<circle cx="80" cy="82" r="38" fill="${c.skin}"/>`,
    `<circle cx="42" cy="84" r="7" fill="${c.skin}"/><circle cx="118" cy="84" r="7" fill="${c.skin}"/>`,
    `<ellipse cx="64" cy="80" rx="7" ry="10" fill="${c.eyeWhite}"/><ellipse cx="96" cy="80" rx="7" ry="10" fill="${c.eyeWhite}"/>`,
    `<circle cx="65" cy="82" r="4" fill="${c.iris}"/><circle cx="95" cy="82" r="4" fill="${c.iris}"/>`,
    `<rect x="54" y="62" width="18" height="4" rx="2" fill="${c.brow}" transform="rotate(-8 63 64)"/>`,
    `<rect x="88" y="62" width="18" height="4" rx="2" fill="${c.brow}" transform="rotate(8 97 64)"/>`,
    `<ellipse cx="55" cy="98" rx="8" ry="4" fill="${c.blush}" opacity="0.8"/><ellipse cx="105" cy="98" rx="8" ry="4" fill="${c.blush}" opacity="0.8"/>`,
    `<path d="M70 100 Q80 110 90 100" fill="none" stroke="${c.mouth}" stroke-width="3.5" stroke-linecap="round"/>`,
    accessory,
    `</svg>`,
  ].join("");
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------
function writeManifest(presetEntries) {
  const manifest = {
    schemaVersion: 1,
    version: AVATAR_VERSION,
    generator: GENERATOR,
    source: "本地原创脚本生成（纯 Node 手写 glTF 2.0），无外部素材",
    license: "项目内原创资产，随仓库提交；仅用于本项目",
    seatMapping: {
      0: "xiaoxia",
      1: "azhe",
      2: "leon",
      default: "generic",
    },
    attachmentPoints: JOINT_NAMES,
    faceIndependentNodes: {
      joints: ["eye_L", "eye_R", "brow_L", "brow_R", "mouth"],
      meshNodes: [
        "part_eye_L",
        "part_eye_R",
        "part_brow_L",
        "part_brow_R",
        "part_mouth",
      ],
    },
    mutualExclusion: [
      {
        slot: "accessory_glasses",
        excludes: ["accessory_sunglasses"],
        reason: "圆框眼镜与墨镜互斥",
      },
      {
        slot: "accessory_headphones",
        excludes: ["accessory_earring_L", "accessory_earring_R"],
        reason: "头戴耳机与耳环互斥",
      },
    ],
    skeleton: {
      kind: "skinned",
      rig: "shared-rig-v1",
      jointCount: JOINT_NAMES.length,
      joints: JOINT_NAMES,
      attributes: ["JOINTS_0", "WEIGHTS_0"],
      inverseBindMatrices: true,
    },
    presets: presetEntries,
  };
  writeFileSync(
    join(OUT_DIR, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return manifest;
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(THUMB_DIR, { recursive: true });
  const presetEntries = [];
  const summary = [];
  for (const preset of PRESETS) {
    const result = buildPresetGlb(preset);
    writeFileSync(join(OUT_DIR, `${preset.id}.glb`), result.glb);
    writeFileSync(join(THUMB_DIR, `${preset.id}.svg`), thumbnailSvg(preset));
    presetEntries.push({
      id: preset.id,
      name: preset.name,
      file: `${preset.id}.glb`,
      seatIndexes: preset.seatIndexes,
      version: AVATAR_VERSION,
      source: "本地原创脚本生成",
      license: "项目内原创资产",
      skeleton: "shared-rig-v1",
      attachmentPoints: JOINT_NAMES,
      faceIndependentNodes: ["eye_L", "eye_R", "brow_L", "brow_R", "mouth"],
      equippedAccessories: preset.accessories,
      parts: result.parts,
      materials: result.materials,
      palette: {
        skin: preset.colors.skin,
        top: preset.colors.top,
        cuff: preset.colors.cuff,
        hair: preset.colors.hair,
        inner: preset.colors.inner,
        accent: preset.colors.accent,
      },
      traits: preset.traits,
      thumbnail: `thumbnails/${preset.id}.svg`,
      bytes: result.glb.length,
      triangles: result.triangles,
      vertices: result.vertices,
    });
    summary.push(
      `${preset.id}.glb  ${String(result.glb.length).padStart(7)} bytes  ${String(
        result.triangles,
      ).padStart(
        5,
      )} tris  ${String(result.vertices).padStart(5)} verts  ${result.parts.length} nodes`,
    );
  }
  writeManifest(presetEntries);
  console.log("table3d avatars built ->", OUT_DIR);
  for (const line of summary) console.log(" ", line);
}

main();
