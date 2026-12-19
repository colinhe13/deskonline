import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const gold = 0xd8ad64,
  silver = 0xe1e2df,
  ivory = 0xf6eedc,
  onyx = 0x16151a,
  claret = 0x701f30,
  green = 0x104937,
  midnight = 0x192e46;
const tau = Math.PI * 2;

// 同材质零件一次合批，轮盘分格、戒面镶钻等细节不逐个增加绘制调用。
function atelier(group: T.Group) {
  const parts = new Map<number, T.BufferGeometry[]>();
  function add(c: number, geometry: T.BufferGeometry, x = 0, y = 0, z = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.translate(x, y, z);
    if (!parts.has(c)) parts.set(c, []);
    parts.get(c)!.push(g);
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
  function disc(
    c: number,
    y: number,
    top: number,
    bottom: number,
    height: number,
    n = 48,
  ) {
    add(c, new T.CylinderGeometry(top, bottom, height, n), 0, y);
  }
  function hoop(
    c: number,
    x: number,
    y: number,
    z: number,
    r: number,
    t: number,
    rx = 0,
    arc = tau,
  ) {
    add(c, new T.TorusGeometry(r, t, 8, 40, arc).rotateX(rx), x, y, z);
  }
  function plate(
    c: number,
    points: number[][],
    z: number,
    depth: number,
    horizontal = false,
  ) {
    const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
    const geo = new T.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: false,
    }).translate(0, 0, z);
    if (horizontal) geo.rotateX(-Math.PI / 2);
    add(c, geo);
  }
  function finish(lensColor?: number) {
    for (const [color, geos] of parts) {
      const metal = color === gold || color === silver;
      const enamel = [onyx, claret, green, midnight].includes(color);
      const material = new T.MeshStandardMaterial({
        color,
        metalness: metal ? 0.48 : 0.04,
        roughness: metal ? 0.24 : enamel ? 0.27 : 0.68,
        emissive: color,
        emissiveIntensity: metal ? 0.21 : 0.032,
      });
      const merged = mergeGeometries(geos);
      if (color === lensColor) {
        // 镜片上缘稍亮，斜向渐变模拟窗光，不为每副眼镜引入贴图。
        const pos = merged.getAttribute("position");
        const colors = new T.Float32BufferAttribute(
          new Float32Array(pos.count * 3),
          3,
        );
        const tint = new T.Color(),
          sky = new T.Color(0xb9cbe2);
        for (let i = 0; i < pos.count; i++) {
          const level = Math.max(
            0,
            (pos.getY(i) + 0.024 - pos.getX(i) * 0.09) * 2.65,
          );
          tint.copy(material.color).lerp(sky, level);
          colors.setXYZ(i, tint.r, tint.g, tint.b);
        }
        merged.setAttribute("color", colors);
        material.color.setHex(0xffffff);
        material.vertexColors = true;
        material.roughness = 0.18;
      }
      group.add(new T.Mesh(merged, material));
      for (const geo of geos) geo.dispose();
    }
  }
  return { add, oval, disc, hoop, plate, finish };
}
type Tools = ReturnType<typeof atelier>;

// 库存沿用首发 ID，所有压牌器都以 y=0 为落点。
function guard(id: string, { add, oval, disc, hoop, plate }: Tools) {
  function spade(r: number, y: number) {
    const s = new T.Shape();
    s.moveTo(0, 1);
    s.bezierCurveTo(-0.24, 0.62, -1, 0.23, -0.92, -0.32);
    s.bezierCurveTo(-0.84, -0.78, -0.32, -0.73, -0.1, -0.48);
    s.lineTo(-0.18, -0.8);
    s.lineTo(-0.4, -0.98);
    s.lineTo(0.4, -0.98);
    s.lineTo(0.18, -0.8);
    s.lineTo(0.1, -0.48);
    s.bezierCurveTo(0.32, -0.73, 0.84, -0.78, 0.92, -0.32);
    s.bezierCurveTo(1, 0.23, 0.24, 0.62, 0, 1);
    add(
      gold,
      new T.ExtrudeGeometry(s, {
        depth: 0.003,
        curveSegments: 8,
        bevelEnabled: false,
      })
        .scale(r, r, 1)
        .rotateX(-Math.PI / 2),
      0,
      y,
    );
  }
  if (id === "card_guard_silver") {
    add(
      silver,
      new RoundedBoxGeometry(0.067, 0.067, 0.067, 2, 0.006),
      0,
      0.03365,
    );
    const faces = [
      [4],
      [0, 8],
      [0, 4, 8],
      [0, 2, 6, 8],
      [0, 2, 4, 6, 8],
      [0, 2, 3, 5, 6, 8],
    ];
    const normals = [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [-1, 0, 0],
      [0, 0, -1],
    ];
    faces.forEach((indices, i) => {
      const q = new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0, 0, 1),
        new T.Vector3(...normals[i]!),
      );
      for (const j of indices)
        add(
          onyx,
          new T.CircleGeometry(0.0049, 12)
            .translate(
              ((j % 3) - 1) * 0.017,
              (Math.floor(j / 3) - 1) * 0.017,
              0.03365,
            )
            .applyQuaternion(q),
          0,
          0.03365,
        );
    });
    return;
  }
  if (id === "card_guard_fox") {
    // 冠军戒平放，保留中空戒圈和上方的黑桃戒面。
    hoop(gold, 0, 0.0455, 0, 0.035, 0.0105);
    for (const side of [-1, 1]) {
      add(
        gold,
        new T.BoxGeometry(0.014, 0.029, 0.035).rotateZ(side * 0.34),
        side * 0.032,
        0.056,
      );
      for (let i = 0; i < 3; i++)
        oval(
          silver,
          side * (0.035 - i * 0.002),
          0.049 + i * 0.007,
          0.018,
          0.003,
        );
    }
    add(gold, new RoundedBoxGeometry(0.074, 0.017, 0.062, 2, 0.008), 0, 0.074);
    add(onyx, new RoundedBoxGeometry(0.053, 0.008, 0.044, 2, 0.004), 0, 0.083);
    for (let i = 0; i < 24; i++) {
      const a = (tau * i) / 24;
      add(
        silver,
        new T.OctahedronGeometry(0.0039),
        0.033 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.6,
        0.082,
        0.027 * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.6,
      );
    }
    spade(0.018, 0.087);
    return;
  }
  if (id === "card_guard_lantern") {
    for (const [i, c] of [gold, onyx, gold, 0x353439, onyx].entries()) {
      const r = 0.048 - i * 0.005;
      add(
        c,
        new T.CylinderGeometry(r, r + 0.003, 0.008, 8)
          .rotateY(Math.PI / 8)
          .scale(1.11, 1, 0.8),
        0,
        0.004 + i * 0.008,
      );
    }
    // 阶梯切面
    add(
      0x37373c,
      new T.CylinderGeometry(0.021, 0.028, 0.006, 8)
        .rotateY(Math.PI / 8)
        .scale(1.11, 1, 0.8),
      0,
      0.043,
    );
    return;
  }
  if (id === "card_guard_crown") {
    disc(0x663325, 0.01, 0.057, 0.052, 0.02);
    hoop(gold, 0, 0.02, 0, 0.054, 0.002, Math.PI / 2);
    disc(onyx, 0.02, 0.05, 0.05, 0.002);
    const step = tau / 26;
    for (let i = 0; i < 26; i++) {
      const a = i * step;
      add(
        i % 13 === 0 ? green : i % 2 ? 0xb6202c : onyx,
        new T.RingGeometry(0.03, 0.05, 4, 1, a, step).rotateX(-Math.PI / 2),
        0,
        0.0215,
      );
      add(
        gold,
        new T.BoxGeometry(0.021, 0.002, 0.0009)
          .translate(0.04, 0, 0)
          .rotateY(a),
        0,
        0.022,
      );
    }
    disc(gold, 0.024, 0.016, 0.03, 0.006);
    disc(0x622f23, 0.028, 0.012, 0.017, 0.006);
    disc(gold, 0.035, 0.004, 0.008, 0.015);
    for (const a of [0.3, Math.PI / 2 + 0.3])
      add(gold, new T.BoxGeometry(0.04, 0.004, 0.004).rotateY(a), 0, 0.041);
    oval(gold, 0, 0.045, 0, 0.005);
    oval(ivory, 0.021, 0.026, 0.034, 0.0048);
    return;
  }
  const octagonal = id === "card_guard_gold",
    brass = id === "card_guard_brass";
  const n = octagonal ? 8 : 48,
    field = octagonal
      ? onyx
      : id === "card_guard_lotus"
        ? green
        : brass
          ? 0x80522a
          : midnight;
  disc(gold, 0.006, 0.056, 0.052, 0.012, n);
  disc(field, 0.012, 0.055, 0.056, 0.006, n);
  disc(gold, 0.016, 0.054, 0.056, 0.005, n);
  disc(field, 0.019, 0.047, 0.047, 0.003, n);
  if (octagonal) {
    spade(0.035, 0.0205);
    return;
  }
  hoop(gold, 0, 0.021, 0, 0.043, 0.0013, Math.PI / 2);
  if (brass) {
    plate(
      gold,
      [
        [0, 0.033],
        [0.024, 0],
        [0, -0.033],
        [-0.024, 0],
      ],
      0.0205,
      0.003,
      true,
    );
    plate(
      field,
      [
        [0, 0.022],
        [0.015, 0],
        [0, -0.022],
        [-0.015, 0],
      ],
      0.0235,
      0.001,
      true,
    );
  } else if (id === "card_guard_lotus") {
    add(
      gold,
      new T.TorusGeometry(0.026, 0.0067, 10, 36, Math.PI).rotateX(Math.PI / 2),
      0,
      0.023,
    );
    for (const side of [-1, 1]) {
      add(
        gold,
        new T.BoxGeometry(0.013, 0.01, 0.027),
        side * 0.026,
        0.024,
        -0.013,
      );
      add(
        gold,
        new T.BoxGeometry(0.019, 0.012, 0.007),
        side * 0.026,
        0.024,
        -0.026,
      );
      for (let i = 0; i < 4; i++) {
        const a = i * 0.5 - 0.65;
        oval(
          onyx,
          side * 0.026 * Math.cos(Math.max(0, a)),
          0.029,
          0.026 * Math.sin(a),
          0.0026,
          0.0015,
          0.0026,
        );
      }
    }
  } else {
    for (let i = 0; i < 8; i++) {
      const a = (tau * i) / 8,
        r = i % 2 ? 0.026 : 0.041;
      const point = (t: number, d: number) => [
        Math.sin(t) * d,
        Math.cos(t) * d,
      ];
      for (const side of [-1, 1])
        plate(
          side > 0 ? gold : silver,
          [[0, 0], point(a, r), point(a + (side * tau) / 16, 0.011)],
          0.0205,
          0.002,
          true,
        );
    }
    oval(gold, 0, 0.023, 0, 0.006, 0.003, 0.006);
  }
}
function hat(id: string, { oval, add, disc }: Tools) {
  if (id === "hat_beret") {
    const wool = 0x684532;
    oval(0x36251f, 0, 0.005, 0.133, 0.222, 0.016, 0.192);
    oval(wool, 0, 0.042, 0.017, 0.278, 0.129, 0.292);
    disc(0x463329, 0.005, 0.256, 0.243, 0.038);
    oval(gold, 0.207, 0.027, 0.192, 0.017, 0.009, 0.009);
    return;
  }
  // 从截面旋出内凹帽顶和微卷帽檐，深色帽带遮住冠檐接缝。
  const straw = id === "hat_moon",
    felt = id === "hat_crown";
  const color = straw ? 0xf1dbac : 0x252324,
    band = straw ? 0x201e1f : 0x674333;
  const brim = straw ? 0.367 : 0.34,
    height = straw ? 0.207 : 0.166;
  const shape = [
    [0, -0.008],
    [brim - 0.022, -0.008],
    [brim, 0.008],
    [brim, 0.017],
    [brim - 0.011, 0.019],
    [brim - 0.026, 0.007],
    [0.244, 0.007],
    [0.219, height - 0.02],
    [0.21, height],
    [0.193, height + 0.004],
    [0.164, height - 0.019],
    [0, height - 0.019],
  ];
  add(
    color,
    new T.LatheGeometry(
      shape.map(([x, y]) => new T.Vector2(x, y)),
      48,
    ).scale(1, 1, 1.045),
  );
  add(
    band,
    new T.CylinderGeometry(0.24, 0.246, 0.045, 48).scale(1, 1, 1.045),
    0,
    0.038,
  );
  if (felt) {
    for (const side of [-1, 1]) {
      add(
        gold,
        new T.BoxGeometry(0.055, 0.006, 0.007).rotateY(0.63),
        0.144,
        0.038 + side * 0.017,
        0.205,
      );
      add(
        gold,
        new T.BoxGeometry(0.006, 0.04, 0.007).rotateY(0.63),
        0.144 + side * 0.021,
        0.038,
        0.205 - side * 0.015,
      );
    }
  } else {
    for (let i = 0; i < 5; i++)
      add(
        0xdbbe89,
        new T.TorusGeometry(0.235 - 0.003 * i, 0.0017, 5, 48)
          .rotateX(Math.PI / 2)
          .scale(1, 1, 1.045),
        0,
        0.082 + i * 0.022,
      );
  }
}
function glasses(id: string, { add, plate, oval }: Tools) {
  const brow = id === "eyewear_star",
    square = id === "eyewear_designer",
    aviator = id === "eyewear_aviator",
    round = id === "eyewear_gold";
  const frame = aviator
    ? silver
    : round || brow
      ? gold
      : square
        ? onyx
        : 0x573323;
  const lens = aviator
    ? 0x19332c
    : brow
      ? 0x414144
      : square
        ? 0x191a1e
        : 0x734127;
  const trim = brow ? onyx : frame;
  for (const s of [-1, 1]) {
    const x = s * 0.077;
    function outline(size: number) {
      const power = round ? 1 : aviator ? 0.91 : square ? 0.53 : 0.73;
      const curve = (v: number) => Math.sign(v) * Math.abs(v) ** power;
      return Array.from({ length: 40 }, (_, i) => {
        const a = (i * tau) / 40,
          u = curve(Math.cos(a)),
          v = curve(Math.sin(a));
        return [
          x +
            s *
              size *
              u *
              (round ? 0.054 : 0.065) *
              (1 + (round ? 0 : 0.073) * v),
          size * v * (round ? 0.051 : aviator ? 0.054 : 0.046) +
            (aviator ? 0.009 : round || square || brow ? 0 : 0.01) * u,
        ];
      });
    }
    const rim = outline(1);
    plate(frame, rim, 0, 0.009);
    plate(
      lens,
      outline(square || (!aviator && !round && !brow) ? 0.836 : 0.91),
      0.009,
      0.002,
    );
    if (brow)
      plate(
        onyx,
        [...rim.slice(2, 19), ...outline(0.78).slice(2, 19).reverse()],
        0.011,
        0.005,
      );
    if (id === "eyewear_rose") {
      for (const i of [3, 6, 13, 19, 24, 33, 37]) {
        const [px, py] = outline(0.92)[i]!;
        oval(0xae682b, px!, py!, 0.009, 0.006, 0.0028, 0.001, (i * tau) / 40);
      }
    }
    const hinge = round ? 0.128 : 0.14;
    add(
      trim,
      new T.BoxGeometry(0.009, 0.011, 0.167).rotateY(-s * 0.25),
      s * (hinge + 0.019),
      0.017,
      -0.076,
    );
    if (!round && !aviator)
      oval(gold, s * 0.133, 0.022, 0.016, 0.005, 0.0028, 0.002);
  }
  add(frame, new T.BoxGeometry(0.054, 0.006, 0.008), 0, 0.009, 0.004);
  if (aviator)
    add(silver, new T.BoxGeometry(0.079, 0.005, 0.009), 0, 0.036, 0.004);
  return lens;
}
function earrings(id: string, worn: boolean, { hoop, oval, add }: Tools) {
  for (const s of [-1, 1]) {
    const x = s * (worn ? 0.383 : 0.05);
    if (id === "earring_pearl") {
      oval(gold, x, 0, 0, 0.026, 0.026, 0.012);
      oval(ivory, x, -0.002, 0.011, 0.023);
    } else if (id === "earring_star") {
      hoop(gold, x, -0.029, 0.006, 0.031, 0.008);
    } else {
      add(silver, new T.OctahedronGeometry(0.015), x, 0, 0.011);
      oval(gold, x, -0.019, 0, 0.006, 0.014, 0.006);
      add(
        gold,
        new RoundedBoxGeometry(0.043, 0.06, 0.018, 1, 0.007),
        x,
        -0.055,
        0.008,
      );
      add(
        0x8d1832,
        new T.CylinderGeometry(0.022, 0.029, 0.012, 8)
          .rotateY(Math.PI / 8)
          .scale(0.68, 1, 0.99)
          .rotateX(Math.PI / 2),
        x,
        -0.055,
        0.018,
      );
    }
  }
}
function bracelet(id: string, { hoop, oval, add }: Tools) {
  if (id === "wrist_pearl") {
    for (let i = 0; i < 17; i++) {
      const a = (tau * i) / 17;
      oval(
        i === 4 ? gold : ivory,
        0.058 * Math.sin(a),
        0.058 * Math.cos(a),
        0,
        0.0108,
      );
    }
  } else {
    hoop(onyx, 0, 0, 0, 0.056, 0.008);
    for (let i = 0; i < 20; i++) {
      const a = (i * tau) / 20;
      for (const side of [-1, 1])
        add(
          gold,
          new T.BoxGeometry(0.017, 0.012, 0.012).rotateZ(-a),
          0.056 * Math.sin(a),
          0.056 * Math.cos(a),
          side * 0.01,
        );
    }
  }
}
function jacket(id: string, { add, plate, oval }: Tools) {
  const white = id === "outerwear_royal",
    wine = id === "outerwear_jade",
    club = id === "outerwear_sailor";
  const leather = id === "outerwear_leather",
    camel = id === "outerwear_cashmere";
  const tie = white || wine,
    dark = leather || camel;
  const lapel = tie
    ? onyx
    : club
      ? 0x294839
      : camel
        ? 0x976844
        : leather
          ? 0x35231e
          : 0x26374b;
  // 翻领和袋巾贴合胸前的曲面。中心向前，外侧随肩线退后。
  function fabric(c: number, xy: number[][], z: number) {
    const shape = new T.Shape(xy.map(([x, y]) => new T.Vector2(x, y)));
    const geo = new T.ExtrudeGeometry(shape, {
      depth: 0.006,
      bevelEnabled: false,
    });
    const pos = geo.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i);
      pos.setZ(i, pos.getZ(i) + z - Math.abs(x) * 0.15 - (y - 0.25) * 0.135);
    }
    geo.computeVertexNormals();
    add(c, geo);
  }
  fabric(
    dark ? onyx : ivory,
    [
      [-0.094, 0.372],
      [0.094, 0.372],
      [0.082, 0.292],
      [0, 0.121],
      [-0.082, 0.292],
    ],
    0.169,
  );
  if (dark)
    add(onyx, new T.CylinderGeometry(0.103, 0.119, 0.051, 28), 0, 0.378);
  for (const s of [-1, 1]) {
    const points = white
      ? [
          [0.092, 0.374],
          [0.132, 0.35],
          [0.154, 0.31],
          [0.151, 0.276],
          [0.111, 0.211],
          [0, 0.106],
          [0.028, 0.178],
        ]
      : [
          [0.091, 0.374],
          [0.185, 0.341],
          [0.145, 0.288],
          [0.209, 0.306],
          [0, 0.106],
          [0.034, 0.17],
        ];
    fabric(
      lapel,
      points.map(([x, y]) => [s * x!, y!]),
      0.181,
    );
    if (!dark) {
      fabric(
        0xfff8e9,
        [
          [s * 0.08, 0.37],
          [0, 0.325],
          [s * 0.04, 0.267],
          [s * 0.091, 0.337],
        ],
        0.188,
      );
    }
    if (tie) {
      plate(
        onyx,
        [
          [0, 0.31],
          [s * 0.077, 0.338],
          [s * 0.073, 0.272],
          [0, 0.292],
        ],
        0.193,
        0.013,
      );
    }
  }
  if (tie) {
    add(
      0x302b2b,
      new RoundedBoxGeometry(0.041, 0.044, 0.028, 1, 0.007),
      0,
      0.303,
      0.201,
    );
    for (let i = 0; i < 3; i++)
      oval(onyx, 0, 0.255 - i * 0.038, 0.182, 0.006, 0.006, 0.004);
  } else if (!dark) {
    fabric(
      claret,
      [
        [0, 0.335],
        [0.027, 0.316],
        [0.014, 0.285],
        [0.028, 0.191],
        [0, 0.133],
        [-0.028, 0.191],
        [-0.014, 0.285],
        [-0.027, 0.316],
      ],
      0.186,
    );
    if (club)
      for (let i = 0; i < 3; i++)
        fabric(
          gold,
          [
            [-0.017, 0.256 - i * 0.037],
            [0.017, 0.274 - i * 0.037],
            [0.017, 0.266 - i * 0.037],
            [-0.017, 0.248 - i * 0.037],
          ],
          0.194,
        );
  } else if (leather) {
    add(silver, new T.BoxGeometry(0.005, 0.138, 0.007), 0, 0.11, 0.201);
    add(silver, new T.BoxGeometry(0.012, 0.023, 0.006), 0, 0.171, 0.206);
  }
  if (!dark) {
    fabric(
      white ? claret : ivory,
      [
        [0.136, 0.191],
        [0.148, 0.215],
        [0.174, 0.204],
        [0.191, 0.224],
        [0.21, 0.201],
      ],
      0.163,
    );
    fabric(
      lapel,
      [
        [0.13, 0.185],
        [0.216, 0.196],
        [0.216, 0.205],
        [0.13, 0.194],
      ],
      0.171,
    );
  }
  if (!leather) oval(club ? gold : onyx, 0, 0.071, 0.155, 0.011, 0.011, 0.006);
}
export function ornament(group: T.Group, id: string, worn: boolean) {
  const tools = atelier(group);
  let lensColor: number | undefined;
  switch (id) {
    case "card_guard_silver":
    case "card_guard_gold":
    case "card_guard_brass":
    case "card_guard_lotus":
    case "card_guard_orbit":
    case "card_guard_fox":
    case "card_guard_crown":
    case "card_guard_lantern":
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
    case "outerwear_cashmere":
    case "outerwear_leather":
    case "outerwear_suit":
      if (!worn) return false;
      jacket(id, tools);
      break;
    case "eyewear_star":
    case "eyewear_rose":
    case "eyewear_gold":
    case "eyewear_aviator":
    case "eyewear_designer":
      lensColor = glasses(id, tools);
      if (!worn) group.scale.setScalar(0.48);
      break;
    case "earring_pearl":
    case "earring_ruby":
    case "earring_star":
      earrings(id, worn, tools);
      break;
    case "wrist_pearl":
    case "wrist_jade":
      bracelet(id, tools);
      break;
    default:
      return false;
  }
  tools.finish(lensColor);
  if (worn && id.startsWith("wrist_")) {
    for (const mesh of group.children) {
      mesh.rotation.x = 1.12;
      mesh.position.set(0, -0.026, -0.054);
    }
  }
  return true;
}
