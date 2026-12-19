import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const gold = 0xffc35f,
  cream = 0xfff3d8,
  ruby = 0xe22b55,
  jade = 0x28ba95,
  sea = 0x2d5a99;
const tau = Math.PI * 2;

// 零件使用局部坐标。同色几何合批，九人桌上珍珠、花瓣和镶边无需逐颗绘制。
function atelier(group: T.Group) {
  const parts = new Map<number, T.BufferGeometry[]>();
  function add(
    color: number,
    geometry: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
  ) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.translate(x, y, z);
    if (!parts.has(color)) parts.set(color, []);
    parts.get(color)!.push(g);
  }
  function oval(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h = w,
    d = w,
    angle = 0,
  ) {
    add(
      c,
      new T.SphereGeometry(1, 14, 10).scale(w, h, d).rotateZ(angle),
      x,
      y,
      z,
    );
  }
  function gem(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h = w,
    d = w,
  ) {
    add(c, new T.OctahedronGeometry(1).scale(w, h, d), x, y, z);
  }
  function disc(
    c: number,
    y: number,
    top: number,
    bottom: number,
    height: number,
    n = 28,
  ) {
    add(c, new T.CylinderGeometry(top, bottom, height, n), 0, y, 0);
  }
  function hoop(
    c: number,
    x: number,
    y: number,
    z: number,
    r: number,
    t: number,
    rx = 0,
    rz = 0,
  ) {
    add(c, new T.TorusGeometry(r, t, 7, 32).rotateX(rx).rotateZ(rz), x, y, z);
  }
  function plate(c: number, points: number[][], z: number, depth: number) {
    const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
    add(
      c,
      new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false }),
      0,
      0,
      z,
    );
  }
  function star(c: number, x: number, y: number, z: number, r: number) {
    plate(
      c,
      Array.from({ length: 10 }, (_, i) => {
        const a = (i * tau) / 10,
          b = i % 2 ? r * 0.5 : r;
        return [x + Math.sin(a) * b, y + Math.cos(a) * b];
      }),
      z,
      r * 0.18,
    );
  }
  function crown(r: number, y: number) {
    disc(gold, y, r, r, 0.23 * r);
    disc(0x98213d, y + 0.03 * r, r * 1.01, r * 1.01, 0.115 * r);
    for (let i = 0; i < 10; i++) {
      const a = (tau * i) / 10,
        x = Math.sin(a) * r,
        z = Math.cos(a) * r;
      const h = r * (i % 2 ? 0.33 : 0.55);
      add(
        gold,
        new T.ConeGeometry(r * 0.315, h, 4).rotateY(a),
        x,
        y + h / 2,
        z,
      );
      oval(cream, x, y + h, z, r * 0.069);
      gem(
        i % 2 ? 0x3ccfc7 : ruby,
        x * 1.14,
        y + h * 0.27,
        z * 1.14,
        r * 0.12,
        r * 0.19,
      );
    }
  }
  function finish() {
    for (const [color, geos] of parts) {
      const metal = color === gold;
      const jewel = color === ruby || color === jade || color === 0x60d6ff;
      const material = new T.MeshStandardMaterial({
        color,
        metalness: metal ? 0.56 : 0.12,
        roughness: metal || jewel ? 0.25 : 0.54,
        emissive: color,
        emissiveIntensity: metal ? 0.21 : jewel ? 0.16 : 0.035,
      });
      group.add(new T.Mesh(mergeGeometries(geos), material));
      for (const geo of geos) geo.dispose();
    }
  }
  return { add, oval, gem, disc, hoop, plate, star, crown, finish };
}
type Tools = ReturnType<typeof atelier>;
function guard(id: string, { oval, gem, disc, hoop, crown, add }: Tools) {
  // 统一落在 y=0，底座不超出一张手牌的短边。
  disc(gold, 0.005, 0.055, 0.051, 0.01);
  disc(0x251b34, 0.012, 0.051, 0.053, 0.008);
  hoop(gold, 0, 0.016, 0, 0.049, 0.0025, Math.PI / 2);
  switch (id) {
    case "card_guard_lotus":
      for (let i = 0; i < 16; i++) {
        const a = (i * tau) / 8 + (i >= 8 ? 0.39 : 0),
          inner = i >= 8;
        const r = inner ? 0.014 : 0.027;
        add(
          inner ? 0x94f4d8 : jade,
          new T.SphereGeometry(1, 12, 8)
            .scale(0.012, 0.012, 0.026)
            .rotateX(inner ? -1 : -0.48)
            .rotateY(a),
          Math.sin(a) * r,
          inner ? 0.038 : 0.027,
          Math.cos(a) * r,
        );
      }
      oval(cream, 0, 0.055, 0, 0.017);
      break;
    case "card_guard_orbit":
      disc(gold, 0.03, 0.01, 0.02, 0.03);
      oval(sea, 0, 0.057, 0, 0.037);
      hoop(0x60d6ff, 0, 0.057, 0, 0.036, 0.003, 1.55, 0.32);
      hoop(gold, 0, 0.057, 0, 0.052, 0.004, 1.46, 0.32);
      hoop(cream, 0, 0.057, 0, 0.062, 0.0017, 1.46, 0.32);
      oval(0x60d6ff, 0.059, 0.077, 0, 0.008);
      break;
    case "card_guard_crown":
      oval(0xb1123c, 0, 0.028, 0, 0.041, 0.02, 0.041);
      crown(0.034, 0.036);
      break;
    case "card_guard_lantern":
      disc(gold, 0.024, 0.04, 0.03, 0.014, 6);
      disc(0xff6633, 0.052, 0.032, 0.032, 0.05, 6);
      for (let i = 0; i < 6; i++) {
        const a = (i * tau) / 6;
        add(
          gold,
          new T.CylinderGeometry(0.003, 0.003, 0.053, 6),
          0.033 * Math.sin(a),
          0.052,
          0.033 * Math.cos(a),
        );
        gem(
          0xffde77,
          0.033 * Math.sin(a + 0.524),
          0.052,
          0.033 * Math.cos(a + 0.524),
          0.008,
          0.019,
        );
      }
      disc(gold, 0.085, 0.01, 0.046, 0.021, 6);
      oval(ruby, 0, 0.1, 0, 0.007);
      break;
    case "card_guard_fox":
      oval(cream, 0, 0.036, -0.01, 0.032, 0.029, 0.031);
      oval(cream, 0, 0.065, 0.005, 0.043, 0.031, 0.034);
      for (const s of [-1, 1]) {
        add(
          cream,
          new T.ConeGeometry(0.019, 0.044, 12).rotateZ(-s * 0.32),
          s * 0.026,
          0.09,
          0.003,
        );
        gem(ruby, s * 0.027, 0.091, 0.016, 0.008, 0.014, 0.006);
        oval(0x352239, s * 0.016, 0.065, 0.036, 0.0038, 0.005, 0.003);
        oval(0xe96b54, s * 0.029, 0.059, 0.03, 0.007, 0.002, 0.002, -s * 0.45);
        oval(cream, s * 0.016, 0.023, 0.021, 0.01);
      }
      oval(0x432631, 0, 0.06, 0.04, 0.004, 0.003, 0.003);
      oval(gold, 0, 0.038, 0.027, 0.009);
      break;
  }
}
function hat(id: string, { oval, star, crown, disc, add, plate }: Tools) {
  if (id === "hat_crown") {
    crown(0.224, 0.023);
    return;
  }
  if (id === "hat_beret") {
    oval(0xbd2047, -0.018, 0.064, 0, 0.291, 0.13, 0.255, 0.19);
    disc(0x86203d, 0.003, 0.25, 0.244, 0.039);
    oval(0x952041, -0.04, 0.195, 0, 0.018, 0.026, 0.018);
    for (let i = 0; i < 6; i++) {
      const a = (i * tau) / 6;
      oval(
        cream,
        0.144 + 0.032 * Math.cos(a),
        0.069 + 0.032 * Math.sin(a),
        0.208,
        0.022,
        0.015,
        0.013,
        a,
      );
    }
    oval(gold, 0.144, 0.069, 0.221, 0.018);
    return;
  }
  disc(0x362763, 0.008, 0.347, 0.35, 0.023);
  disc(gold, 0.01, 0.352, 0.352, 0.007);
  disc(0x493580, 0.105, 0.125, 0.23, 0.185);
  add(
    0x493580,
    new T.ConeGeometry(0.129, 0.224, 24).rotateZ(0.48),
    -0.05,
    0.28,
    0,
  );
  disc(0x944d99, 0.047, 0.218, 0.237, 0.044);
  disc(gold, 0.073, 0.21, 0.216, 0.009);
  star(gold, -0.14, 0.35, 0.012, 0.052);
  const moon: number[][] = [];
  for (let i = 0; i <= 20; i++) {
    const angle = (0.25 + i * 0.075) * Math.PI;
    moon.push([0.053 * Math.cos(angle), 0.136 + 0.053 * Math.sin(angle)]);
  }
  for (let i = 0; i <= 16; i++) {
    const angle = (1.5 - i / 16) * Math.PI;
    moon.push([
      0.037 + 0.045 * Math.cos(angle),
      0.136 + 0.037 * Math.sin(angle),
    ]);
  }
  plate(gold, moon, 0.192, 0.009);
  for (const s of [-1, 1]) star(cream, s * 0.106, 0.108, 0.179, 0.022);
}
function glasses(id: string, { plate, star, add }: Tools) {
  for (const s of [-1, 1]) {
    const x = s * 0.075;
    if (id === "eyewear_star") {
      star(gold, x, 0, 0, 0.08);
      star(0x4e4ca3, x, 0, 0.015, 0.062);
    } else {
      for (const outer of [true, false]) {
        const r = outer ? 0.0043 : 0.00365;
        plate(
          outer ? 0xffae89 : 0xc32a5b,
          Array.from({ length: 40 }, (_, i) => {
            const t = (tau * i) / 40;
            return [
              x + r * 16 * Math.sin(t) ** 3,
              r *
                (5 +
                  13 * Math.cos(t) -
                  5 * Math.cos(2 * t) -
                  2 * Math.cos(3 * t) -
                  Math.cos(4 * t)),
            ];
          }),
          outer ? 0 : 0.011,
          0.011,
        );
      }
    }
    add(
      cream,
      new T.BoxGeometry(0.024, 0.005, 0.003).rotateZ(0.7),
      x - 0.018,
      0.022,
      0.028,
    );
    add(
      gold,
      new T.BoxGeometry(0.008, 0.008, 0.158).rotateY(-s * 0.24),
      s * 0.147,
      0.01,
      -0.074,
    );
  }
  add(gold, new T.BoxGeometry(0.064, 0.009, 0.01), 0, 0.004, 0);
}
function coat(id: string, { plate, gem, oval, add, hoop }: Tools) {
  for (const side of [-1, 1]) {
    const x = side * 0.165;
    if (id === "outerwear_sailor") {
      plate(
        cream,
        [
          [0, -0.071],
          [x, 0.028],
          [x * 0.75, 0.039],
          [0, -0.038],
        ],
        0.007,
        0.016,
      );
      plate(
        0xcd2a39,
        [
          [0, -0.05],
          [side * 0.062, -0.142],
          [side * 0.017, -0.127],
        ],
        0.03,
        0.01,
      );
    } else if (id === "outerwear_royal") {
      oval(
        gold,
        side * 0.183,
        -0.015,
        -0.035,
        0.062,
        0.021,
        0.08,
        -side * 0.24,
      );
      for (let j = 0; j < 5; j++)
        oval(
          gold,
          side * (0.144 + j * 0.02),
          -0.045,
          0.024,
          0.006,
          0.025 + j * 0.003,
          0.006,
        );
      plate(
        gold,
        [
          [0, -0.086],
          [x, 0.023],
          [x * 0.82, 0.035],
          [0, -0.066],
        ],
        0.019,
        0.012,
      );
      plate(
        0x69132e,
        [
          [0, -0.064],
          [x * 0.8, 0.038],
          [side * 0.063, 0.026],
        ],
        0.018,
        0.009,
      );
    } else {
      for (let j = 0; j < 3; j++)
        hoop(gold, side * 0.022, -0.032 - j * 0.053, 0.009, 0.014, 0.0035);
    }
  }
  if (id === "outerwear_sailor") oval(0xe94042, 0, -0.052, 0.033, 0.027);
  else if (id === "outerwear_royal") {
    gem(gold, 0, -0.051, 0.04, 0.039, 0.05, 0.019);
    gem(0x60d6ff, 0, -0.051, 0.052, 0.027, 0.035, 0.016);
  } else {
    add(
      0x146357,
      new T.CylinderGeometry(0.104, 0.118, 0.043, 24),
      0,
      0.048,
      -0.13,
    );
    hoop(gold, 0, 0.07, -0.13, 0.105, 0.004, Math.PI / 2);
    for (let i = 0; i < 3; i++) oval(jade, 0, -0.033 - i * 0.053, 0.018, 0.013);
  }
}
function earrings(id: string, worn: boolean, { hoop, oval, star, gem }: Tools) {
  for (const s of [-1, 1]) {
    const x = s * (worn ? 0.389 : 0.05);
    oval(gold, x, 0, 0, 0.017);
    if (id === "earring_star") {
      hoop(gold, x, -0.055, 0, 0.044, 0.006);
      star(gold, x, -0.103, 0.01, 0.043);
    } else if (id === "earring_ruby") {
      for (let i = 1; i < 4; i++) oval(cream, x, -i * 0.021, 0, 0.011);
      gem(ruby, x, -0.109, 0, 0.033, 0.049, 0.025);
      oval(gold, x, -0.065, 0, 0.014);
    } else {
      hoop(gold, x, -0.03, 0, 0.022, 0.005);
      oval(cream, x, -0.073, 0, 0.03);
    }
  }
}
function bracelet(id: string, { hoop, oval }: Tools) {
  if (id === "wrist_pearl") {
    for (let i = 0; i < 16; i++) {
      const a = (tau * i) / 16;
      oval(
        i % 4 ? cream : 0x60d6ff,
        0.056 * Math.sin(a),
        0.056 * Math.cos(a),
        0,
        0.011,
      );
    }
  } else {
    hoop(jade, 0, 0, 0, 0.055, 0.013);
    for (const s of [-1, 1]) hoop(gold, 0, 0, s * 0.011, 0.056, 0.004);
  }
}
export function ornament(group: T.Group, id: string, worn: boolean) {
  const tools = atelier(group);
  switch (id) {
    case "card_guard_lotus":
    case "card_guard_orbit":
    case "card_guard_crown":
    case "card_guard_lantern":
    case "card_guard_fox":
      guard(id, tools);
      break;
    case "hat_crown":
    case "hat_moon":
    case "hat_beret":
      hat(id, tools);
      if (!worn) group.scale.setScalar(0.42);
      break;
    case "outerwear_jade":
    case "outerwear_sailor":
    case "outerwear_royal":
      if (!worn) return false;
      coat(id, tools);
      break;
    case "eyewear_star":
    case "eyewear_rose":
      glasses(id, tools);
      if (!worn) group.scale.setScalar(0.48);
      break;
    case "earring_pearl":
    case "earring_star":
    case "earring_ruby":
      earrings(id, worn, tools);
      break;
    case "wrist_jade":
    case "wrist_pearl":
      bracelet(id, tools);
      break;
    default:
      return false;
  }
  tools.finish();
  if (worn && id.startsWith("wrist_")) {
    for (const mesh of group.children) {
      mesh.rotation.x = 1.12;
      mesh.position.set(0, -0.026, -0.054);
    }
  }
  return true;
}
