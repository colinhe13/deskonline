/* global Buffer, console */
// 本地原创 GLB 角色资产生成器（Node + Three.js）。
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

import { handMesh } from "../../src/table3d/handMesh.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "../../public/table3d/avatars");
const THUMB_DIR = join(OUT_DIR, "thumbnails");

const AVATAR_VERSION = "1.5.0";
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
  ["torso", "root", [0, 0.12, 0]],
  ["neck", "torso", [0, 0.42, 0]],
  ["head", "neck", [0, 0.783, 0.013]],
  ["eye_L", "head", [0.137, 0.747, 0.331]],
  ["eye_R", "head", [-0.137, 0.747, 0.331]],
  ["brow_L", "head", [0.134, 0.856, 0.321]],
  ["brow_R", "head", [-0.134, 0.856, 0.321]],
  ["mouth", "head", [0, 0.614, 0.324]],
  ["nose", "head", [0, 0.697, 0.343]],
  ["ear_L", "head", [0.352, 0.726, 0.011]],
  ["ear_R", "head", [-0.352, 0.726, 0.011]],
  ["blush_L", "head", [0.219, 0.689, 0.268]],
  ["blush_R", "head", [-0.219, 0.689, 0.268]],
  ["hair_top", "head", [0, 1, 0]],
  ["hair_side_L", "head", [0.31, 0.806, -0.112]],
  ["hair_side_R", "head", [-0.31, 0.806, -0.112]],
  ["hair_bun_L", "head", [0.302, 1.073, -0.098]],
  ["hair_bun_R", "head", [-0.302, 1.073, -0.098]],
  ["accessory_glasses", "head", [0, 0.75, 0.37]],
  ["accessory_sunglasses", "head", [0, 0.75, 0.37]],
  ["accessory_headphones", "head", [0, 0.8, 0.0]],
  ["accessory_earring_L", "head", [0.38, 0.615, 0.059]],
  ["accessory_earring_R", "head", [-0.38, 0.615, 0.059]],
  ["accessory_hairpin", "head", [0.27, 1, 0.24]],
  ["shoulder_L", "torso", [0.327, 0.29, 0.127]],
  ["shoulder_R", "torso", [-0.327, 0.29, 0.127]],
  ["elbow_L", "shoulder_L", [0.368, 0.188, 0.211]],
  ["elbow_R", "shoulder_R", [-0.368, 0.188, 0.211]],
  ["wrist_L", "elbow_L", [0.226, 0.15, 0.412]],
  ["wrist_R", "elbow_R", [-0.226, 0.15, 0.412]],
  ["thumb_L", "wrist_L", [0.132, 0.12, 0.51]],
  ["thumb_R", "wrist_R", [-0.132, 0.12, 0.51]],
  ["finger_L_1", "wrist_L", [0.148, 0.118, 0.53]],
  ["finger_L_2", "wrist_L", [0.186, 0.118, 0.53]],
  ["finger_L_3", "wrist_L", [0.224, 0.118, 0.53]],
  ["finger_L_4", "wrist_L", [0.262, 0.118, 0.53]],
  ["finger_R_1", "wrist_R", [-0.148, 0.118, 0.53]],
  ["finger_R_2", "wrist_R", [-0.186, 0.118, 0.53]],
  ["finger_R_3", "wrist_R", [-0.224, 0.118, 0.53]],
  ["finger_R_4", "wrist_R", [-0.262, 0.118, 0.53]],
];
// 头部各部件使用同一套原始坐标。绑定点和顶点同步下移，保留五官与配饰的局部偏移。
const HEAD_DROP = 0.05;
const headJoints = new Set(["head"]);
for (const [joint, parent, pos] of JOINTS) {
  if (headJoints.has(parent)) headJoints.add(joint);
  if (headJoints.has(joint)) pos[1] -= HEAD_DROP;
}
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
// 沿轮廓二次切角，保留端点。只用于发束、袖山等外轮廓，不给细小五官加面。
function smooth(rows) {
  const curve = [rows[0]];
  for (let i = 1; i < rows.length; i++)
    for (const t of [0.25, 0.75])
      curve.push(rows[i].map((v, j) => v * t + rows[i - 1][j] * (1 - t)));
  curve.push(rows.at(-1));
  return curve;
}
function loft(rows, forward = false, steps = 18) {
  const geo = emptyGeo();
  const point = ([x, y, z, w, h], c, s) =>
    forward ? [x + w * c, y + h * s, z] : [x + w * c, y, z + h * s];
  for (let i = 0; i < rows.length; i++) {
    const [, , , w, h] = rows[i];
    for (let k = 0; k < steps; k++) {
      const a = (Math.PI * 2 * k) / steps,
        c = Math.cos(a),
        s = Math.sin(a);
      const start = point(rows[Math.max(0, i - 1)], c, s);
      const end = point(rows[Math.min(rows.length - 1, i + 1)], c, s);
      const [dx, dy, dz] = end.map((v, j) => v - start[j]);
      const u = -w * s,
        v = h * c;
      geo.pos.push(...point(rows[i], c, s));
      geo.nor.push(
        ...normalize3(
          forward
            ? [v * dz, -u * dz, u * dy - v * dx]
            : [-v * dy, v * dx - u * dz, u * dy],
        ),
      );
      if (i === 0) continue;
      const l = (i - 1) * steps + k,
        r = (i - 1) * steps + ((k + 1) % steps);
      geo.idx.push(l, r, l + steps, r, r + steps, l + steps);
    }
  }
  return geo;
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
// 发型只更换头发。所有基础部件使用相同的衬衫和肤色，配饰由库存挂载。
const colors = {
  skin: "#f6ba90",
  top: "#92918d",
  cuff: "#777975",
  hair: "#34263b",
  inner: "#fff1d8",
  accent: "#e6b569",
  dark: "#262137",
  blush: "#f19c7f",
  glint: "#755046",
  iris: "#211f32",
  brow: "#382537",
  mouth: "#673535",
  eyeWhite: "#fffbf3",
};
const PRESETS = [
  ["xiaoxia", "双丸子"],
  ["azhe", "卷发"],
  ["leon", "侧分"],
  ["generic", "短发"],
].map(([id, name]) => ({
  id,
  name,
  colors,
  accessories: [],
  traits: [name, "素色短袖"],
}));

const MATERIAL_ORDER = [
  "skin",
  "skin_dark",
  "blush",
  "eye_white",
  "iris",
  "glint",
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
  glint: 0.46,
  brow: 0.9,
  mouth: 0.8,
  hair: 0.59,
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
    const drop = headJoints.has(jointName) ? HEAD_DROP : 0;
    for (let i = 0; i < geo.pos.length; i++)
      prim.pos.push(geo.pos[i] - (i % 3 === 1 ? drop : 0));
    for (let i = 0; i < geo.nor.length; i++) prim.nor.push(geo.nor[i]);
    for (let i = 0; i < vertexCount; i++) prim.joints.push(jointIdx);
    for (let i = 0; i < geo.idx.length; i++) prim.idx.push(geo.idx[i] + base);
  }
  return { nodes, nodeOrder, add };
}

function buildAvatarParts(B, preset) {
  const { id } = preset,
    xia = id === "xiaoxia",
    afro = id === "azhe",
    leon = id === "leon";
  // 统一使用毡面附近的坐标系。袖口、眼镜、眼睛分别跟随腕、头与独立眼部关节。
  const add = (joint, material, geo, part = joint) =>
    B.add("part_" + part, joint, material, geo);
  function oval(
    joint,
    material,
    center,
    radii,
    rot = IDENTITY,
    segments = 14,
    part = joint,
  ) {
    const [rx, ry, rz] = radii;
    add(
      joint,
      material,
      ellipsoid({
        center,
        rx,
        ry,
        rz,
        rot,
        segU: segments,
        segV: Math.ceil(segments * 0.72),
      }),
      part,
    );
  }
  function stroke(joint, material, points, r, part = joint) {
    for (let i = 1; i < points.length; i++)
      add(joint, material, bar(points[i - 1], points[i], r, 9), part);
  }
  // 插肩薄衫、翻领和门襟。颈部保留负空间，肩线自然下落。
  add(
    "torso",
    "top",
    loft(
      [
        [0, 0.377, -0.013, 0.108, 0.109],
        [0, 0.353, -0.015, 0.197, 0.132],
        [0, 0.319, -0.014, 0.292, 0.151],
        [0, 0.26, -0.012, 0.317, 0.165],
        [0, 0.13, -0.018, 0.284, 0.163],
        [0, -0.04, -0.033, 0.255, 0.165],
        [0, -0.27, -0.046, 0.266, 0.176],
        [0, -0.272, -0.046, 0.001, 0.001],
      ],
      false,
      28,
    ),
  );
  add(
    "neck",
    "skin",
    loft([
      [0, 0.53, 0, 0.097, 0.099],
      [0, 0.418, 0, 0.079, 0.083],
      [0, 0.355, 0, 0.092, 0.095],
    ]),
  );
  // 圆领包边低于下巴，穿外套时随袖口一起隐藏。
  add(
    "torso",
    "cuff",
    loft(
      [
        [0, 0.385, 0, 0.086, 0.089],
        [0, 0.382, 0, 0.102, 0.112],
        [0, 0.367, 0, 0.143, 0.122],
        [0, 0.359, 0, 0.15, 0.117],
      ],
      false,
      24,
    ),
  );
  // 圆润面颊和收窄的下颌。
  add(
    "head",
    "skin",
    loft(
      [
        [0, 1.15, 0, 0.01, 0.01],
        [0, 1.105, 0, 0.197, 0.175],
        [0, 1, 0, 0.3, 0.283],
        [0, 0.87, 0.008, 0.354, 0.328],
        [0, 0.765, 0.012, 0.36, 0.339],
        [0, 0.686, 0.022, 0.347, 0.329],
        [0, 0.618, 0.03, 0.316, 0.299],
        [0, 0.559, 0.042, 0.266, 0.245],
        [0, 0.514, 0.064, 0.184, 0.178],
        [0, 0.487, 0.082, 0.093, 0.097],
        [0, 0.481, 0.091, 0.001, 0.001],
      ],
      false,
      40,
    ),
  );
  add(
    "nose",
    "skin",
    loft(
      [
        [0, 0.73, 0.331, 0.008, 0.004],
        [0, 0.682, 0.35, 0.019, 0.019],
        [0, 0.673, 0.352, 0.021, 0.016],
        [0, 0.667, 0.343, 0.009, 0.01],
      ],
      false,
      12,
    ),
  );
  // 连续发壳贴合后脑，额前用宽发片给出明确的分缝与发梢。卷发的波纹沿发壳生长。
  const cap = loft(
    smooth([
      [0, 1.238, -0.035, 0.018, 0.016],
      [0, 1.218, -0.035, 0.145, 0.135],
      [0, 1.16, -0.038, 0.262, 0.237],
      [0, 1.061, -0.043, 0.348, 0.306],
      [0, 0.95, -0.048, 0.385, 0.343],
      [0, 0.825, -0.071, 0.385, 0.329],
      [0, 0.734, -0.114, 0.354, 0.261],
      [0, 0.612, -0.147, 0.299, 0.186],
      [0, 0.548, -0.153, 0.217, 0.123],
      [0, 0.517, -0.157, 0.034, 0.018],
    ]),
    false,
    32,
  );
  add("hair_top", "hair", cap);
  function lock(rows) {
    add("hair_top", "hair", loft(smooth(rows), false, 12));
  }
  if (afro) {
    for (let i = 0; i < 9; i++) {
      const angle = (i - 4) * 0.341,
        x = Math.sin(angle),
        z = Math.cos(angle),
        peak = 1.264 - 0.082 * x * x + 0.028 * Math.cos(3 * i);
      const low = 0.944 - 0.129 * x * x + 0.024 * Math.sin(4 * i);
      lock([
        [x * 0.14, peak, 0.11 * z, 0.06, 0.07],
        [x * 0.274 + 0.035, peak - 0.045, 0.212 * z, 0.138, 0.118],
        [x * 0.328 + 0.013, 1.058, 0.301 * z, 0.128, 0.114],
        [x * 0.332 - 0.016, low + 0.062, 0.32 * z, 0.098, 0.081],
        [x * 0.318 - 0.06, low, 0.31 * z, 0.051, 0.041],
        [x * 0.309 - 0.083, low - 0.01, 0.298 * z, 0.009, 0.009],
      ]);
    }
  } else {
    // 短发向上梳，侧分和双髻沿额头两侧收束。
    const part = xia ? 0 : leon ? 0.154 : -0.143;
    for (const sign of [-1, 1]) {
      const wide = sign * part < 0;
      const end = leon ? 0.67 : xia ? 0.725 : 0.762;
      const z = wide ? 0.359 : 0.306;
      lock([
        [part * 0.6, 1.221, 0.046, 0.037, 0.036],
        [part * 0.63 + sign * 0.05, 1.185, 0.143, wide ? 0.211 : 0.145, 0.118],
        [part + sign * 0.122, 1.094, 0.211, wide ? 0.226 : 0.14, 0.128],
        [
          part * 0.55 + sign * 0.21,
          0.996,
          z - 0.105,
          wide ? 0.186 : 0.115,
          0.113,
        ],
        [sign * 0.284, 0.89, 0.202, 0.097, 0.095],
        [sign * 0.328, end + 0.047, 0.157, 0.049, 0.051],
        [sign * 0.334, end, 0.144, 0.005, 0.006],
      ]);
      if (wide || xia) {
        const tip = xia ? 0.24 : leon ? 0.283 : 0.22;
        lock([
          [part, 1.206, 0.125, 0.036, 0.031],
          [part + sign * 0.047, 1.153, 0.236, 0.148, 0.108],
          [part + sign * 0.135, 1.083, 0.304, 0.172, 0.082],
          [part * 0.48 + sign * 0.156, 0.984, 0.328, 0.139, 0.058],
          [sign * tip, 0.941, 0.291, 0.069, 0.038],
          [sign * (tip + 0.058), leon ? 0.855 : 0.909, 0.246, 0.004, 0.004],
        ]);
      }
    }
  }
  for (const sign of [-1, 1]) {
    const s = sign === 1 ? "L" : "R";
    const side = (name) => name + "_" + s;

    oval(
      side("ear"),
      "skin",
      [sign * 0.352, 0.726, 0.011],
      [0.071, 0.085, 0.06],
    );
    oval(
      side("ear"),
      "skin_dark",
      [sign * 0.377, 0.724, 0.053],
      [0.029, 0.048, 0.021],
    );
    // 扁平弧面眼白和深色上睑随同一眼骨眨动，缩小后仍有清楚的明暗分界。
    const eye = side("eye"),
      tilt = rotY(0.39 * sign),
      x = 0.139 * sign;
    oval(eye, "eye_white", [x, 0.748, 0.325], [0.078, 0.057, 0.016], tilt, 20);
    oval(
      eye,
      "iris",
      [x - 0.002 * sign, 0.749, 0.341],
      [0.043, 0.055, 0.011],
      tilt,
      18,
    );
    oval(eye, "glint", [x, 0.724, 0.349], [0.029, 0.023, 0.006], tilt, 12);
    oval(eye, "iris", [x, 0.754, 0.352], [0.026, 0.036, 0.006], tilt, 14);
    oval(
      eye,
      "eye_white",
      [x - 0.012, 0.769, 0.359 + sign * 0.005],
      [0.012, 0.013, 0.005],
      tilt,
      10,
    );
    const arc = (joint, material, rows) => {
      // 沿眉眼横向放样，末端收尖；左侧反向遍历以保持法线朝外。
      const path = sign === 1 ? rows.slice().reverse() : rows;
      const g = loft(
        path.map(([u, y, z, h]) => [y, sign * u, z, h, h * 0.72]),
        false,
        10,
      );
      for (const data of [g.pos, g.nor])
        for (let i = 0; i < data.length; i += 3) {
          const temp = data[i];
          data[i] = data[i + 1];
          data[i + 1] = temp;
        }
      g.idx.reverse();
      add(joint, material, g);
    };
    arc(eye, "iris", [
      [0.066, 0.76, 0.35, 0.002],
      [0.089, 0.788, 0.345, 0.008],
      [0.132, 0.803, 0.333, 0.012],
      [0.178, 0.802, 0.314, 0.012],
      [0.201, 0.793, 0.301, 0.009],
      [0.218, 0.796, 0.287, 0.001],
    ]);
    arc(side("brow"), "brow", [
      [0.069, 0.855, 0.34, 0.004],
      [0.083, 0.858, 0.335, 0.014],
      [0.145, 0.878, 0.312, 0.016],
      [0.178, 0.877, 0.298, 0.011],
      [0.223, 0.856, 0.276, 0.001],
    ]);
    oval(
      side("blush"),
      "blush",
      [sign * 0.224, 0.675, 0.273],
      [0.043, 0.013, 0.006],
      rotY(sign * 0.69),
      12,
    );
    if (xia) {
      add(
        side("hair_side"),
        "hair",
        loft([
          [sign * 0.271, 1.102, -0.046, 0.041, 0.048],
          [sign * 0.314, 0.954, -0.047, 0.084, 0.159],
          [sign * 0.341, 0.757, -0.094, 0.052, 0.132],
          [sign * 0.29, 0.622, -0.138, 0.043, 0.083],
          [sign * 0.282, 0.558, -0.143, 0.005, 0.008],
        ]),
      );
      add(
        side("hair_bun"),
        "hair",
        loft(
          smooth([
            [sign * 0.346, 1.307, -0.151, 0.008, 0.01],
            [sign * 0.358, 1.28, -0.141, 0.094, 0.106],
            [sign * 0.359, 1.218, -0.133, 0.144, 0.147],
            [sign * 0.348, 1.145, -0.122, 0.152, 0.158],
            [sign * 0.324, 1.082, -0.112, 0.118, 0.128],
            [sign * 0.301, 1.043, -0.108, 0.073, 0.077],
            [sign * 0.268, 1.008, -0.1, 0.008, 0.01],
          ]),
          false,
          20,
        ),
      );
    }
    // 袖山连至肘尖，短袖下露出前臂。腕骨运行时压低贴桌，末端按压低后的坐标对齐。
    const arm = (joint, mat, rows) =>
      add(
        side(joint),
        mat,
        loft(smooth(rows.map(([x, ...rest]) => [sign * x, ...rest])), true, 14),
      );
    arm("shoulder", "top", [
      [0.222, 0.233, -0.082, 0.01, 0.02],
      [0.239, 0.233, -0.033, 0.086, 0.085],
      [0.265, 0.218, 0.05, 0.092, 0.09],
      [0.304, 0.192, 0.119, 0.083, 0.093],
      [0.328, 0.162, 0.19, 0.081, 0.081],
      [0.332, 0.151, 0.223, 0.07, 0.072],
      [0.329, 0.149, 0.237, 0.006, 0.009],
    ]);
    arm("elbow", "cuff", [
      [0.33, 0.156, 0.184, 0.082, 0.085],
      [0.327, 0.147, 0.22, 0.085, 0.081],
      [0.32, 0.142, 0.238, 0.081, 0.079],
      [0.32, 0.142, 0.24, 0.001, 0.001],
    ]);
    arm("elbow", "skin", [
      [0.322, 0.14, 0.209, 0.06, 0.061],
      [0.317, 0.134, 0.251, 0.068, 0.065],
      [0.273, 0.107, 0.323, 0.061, 0.056],
      [0.241, 0.088, 0.385, 0.055, 0.047],
      [0.225, 0.081, 0.412, 0.051, 0.039],
      [0.217, 0.077, 0.435, 0.038, 0.03],
    ]);
    // 共用腕骨带动整只手，避免推筹和敲桌时指根从掌面脱开。
    const hand = handMesh(sign, false);
    add(
      side("wrist"),
      "skin",
      {
        pos: hand.attributes.position.array,
        nor: hand.attributes.normal.array,
        idx: hand.index.array,
      },
      side("hand"),
    );
  }
  stroke(
    "mouth",
    "mouth",
    [
      [-0.069, 0.628, 0.329],
      [-0.047, 0.614, 0.329],
      [-0.023, 0.608, 0.328],
      [0, 0.606, 0.328],
      [0.028, 0.61, 0.33],
      [0.052, 0.62, 0.332],
      [0.071, 0.635, 0.333],
    ],
    0.0075,
  );
}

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
  // 所有顶点刚性绑定到单个关节。相同顶点数可安全复用完全相同的权重流。
  const weights = new Map();
  function weightAccessor(count) {
    if (weights.has(count)) return weights.get(count);
    const buf = Buffer.alloc(count * 4 * 4);
    for (let i = 0; i < count; i++) buf.writeFloatLE(1, i * 16);
    const view = pushView(buf, 34962);
    accessors.push({
      bufferView: view,
      componentType: 5126,
      count,
      type: "VEC4",
    });
    weights.set(count, accessors.length - 1);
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
      // 仅改变下颌轮廓。权重属于各自的实例，复用同一个 GLB 的玩家也能选不同脸型。
      let targets;
      if (nodeName === "part_head") {
        targets = [-0.21, 0.27].map((width) => {
          const delta = prim.pos.map((v, index) => {
            const axis = index % 3,
              y = prim.pos[index - axis + 1];
            const jaw = Math.min(
              1,
              Math.max(0, (0.675 - HEAD_DROP - y) / 0.17),
            );
            return axis === 0 ? v * jaw * jaw * width : 0;
          });
          return { POSITION: floatAccessor(delta, "VEC3", vertexCount, true) };
        });
      }
      primitives.push({
        targets,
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
    meshes.push({
      name: nodeName,
      primitives,
      ...(nodeName === "part_head"
        ? { weights: [0, 0], extras: { targetNames: ["oval", "square"] } }
        : {}),
    });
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
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">`,
    `<rect width="160" height="160" rx="24" fill="#241f35"/>`,
    `<path d="M36 160Q36 128 70 124H90Q124 128 124 160" fill="${c.top}"/><path d="M71 115h18v16H71Z" fill="${c.skin}"/>`,
    `<ellipse cx="80" cy="60" rx="44" ry="33" fill="${c.hair}"/>`,
    hairExtras,
    `<circle cx="80" cy="82" r="38" fill="${c.skin}"/>`,
    `<circle cx="42" cy="84" r="7" fill="${c.skin}"/><circle cx="118" cy="84" r="7" fill="${c.skin}"/>`,
    `<ellipse cx="64" cy="80" rx="7" ry="10" fill="${c.eyeWhite}"/><ellipse cx="96" cy="80" rx="7" ry="10" fill="${c.eyeWhite}"/>`,
    ...[64, 96].map(
      (x) =>
        `<ellipse cx="${x}" cy="80" rx="6" ry="9" fill="${c.iris}"/><ellipse cx="${x}" cy="85" rx="4" ry="2" fill="${c.glint}"/><circle cx="${x - 2}" cy="77" r="2.5" fill="white"/>`,
    ),
    `<rect x="54" y="62" width="18" height="4" rx="2" fill="${c.brow}" transform="rotate(-8 63 64)"/>`,
    `<rect x="88" y="62" width="18" height="4" rx="2" fill="${c.brow}" transform="rotate(8 97 64)"/>`,
    `<ellipse cx="55" cy="98" rx="8" ry="4" fill="${c.blush}" opacity="0.8"/><ellipse cx="105" cy="98" rx="8" ry="4" fill="${c.blush}" opacity="0.8"/>`,
    `<path d="M70 100 Q80 110 90 100" fill="none" stroke="${c.mouth}" stroke-width="3.5" stroke-linecap="round"/>`,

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
    hairMapping: {
      buns: "xiaoxia",
      curls: "azhe",
      parted: "leon",
      short: "generic",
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
