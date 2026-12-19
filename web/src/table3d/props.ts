import * as THREE from "three";
import { ornament } from "./ornaments";

export interface OuterwearStyle {
  top: number;
  cuff: number;
  accent: number;
  roughness: number;
  metalness: number;
}

export const BROKE_OUTFIT_STYLE: OuterwearStyle = {
  top: 0x7a7874,
  cuff: 0x696763,
  accent: 0x5c5a56,
  roughness: 0.95,
  metalness: 0,
};

export function outerwearStyleForItem(itemId: string): OuterwearStyle | null {
  switch (itemId) {
    case "outerwear_sailor":
      return {
        top: 0x204235,
        cuff: 0x1f392e,
        accent: 0xc8a668,
        roughness: 0.87,
        metalness: 0,
      };
    case "outerwear_royal":
      return {
        top: 0xeee0c5,
        cuff: 0xdbcdb2,
        accent: 0x302524,
        roughness: 0.45,
        metalness: 0.08,
      };
    case "outerwear_jade":
      return {
        top: 0x731e31,
        cuff: 0x571e2a,
        accent: 0x29252b,
        roughness: 0.51,
        metalness: 0.05,
      };
    case "outerwear_leather":
      return {
        top: 0x493127,
        cuff: 0x38261d,
        accent: 0xcbd2dc,
        roughness: 0.38,
        metalness: 0.18,
      };
    case "outerwear_suit":
      return {
        top: 0x1c2d4a,
        cuff: 0x152238,
        accent: 0xe6be63,
        roughness: 0.65,
        metalness: 0.08,
      };
    case "outerwear_cashmere":
      return {
        top: 0xb89365,
        cuff: 0x9e7b4f,
        accent: 0xf4eee2,
        roughness: 0.92,
        metalness: 0,
      };
    default:
      return null;
  }
}

function std(
  color: number,
  options: Omit<THREE.MeshStandardMaterialParameters, "color"> = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, ...options });
}

function addMesh(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.MeshStandardMaterial,
  opts: {
    position?: [number, number, number];
    rotation?: [number, number, number];
    scale?: [number, number, number];
    name?: string;
  } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  if (opts.name) mesh.name = opts.name;
  if (opts.position) mesh.position.set(...opts.position);
  if (opts.rotation) mesh.rotation.set(...opts.rotation);
  if (opts.scale) mesh.scale.set(...opts.scale);
  group.add(mesh);
  return mesh;
}

function buildHat(group: THREE.Group, itemId: string): void {
  if (itemId === "hat_cap") {
    addMesh(
      group,
      new THREE.SphereGeometry(
        0.225,
        18,
        12,
        0,
        Math.PI * 2,
        0,
        Math.PI * 0.56,
      ),
      std(0x1f3458, { roughness: 0.82 }),
      { position: [0, 0, 0], name: "cap-crown" },
    );
    addMesh(
      group,
      new THREE.CylinderGeometry(0.16, 0.18, 0.018, 16),
      std(0x172744, { roughness: 0.8 }),
      {
        position: [0, 0.012, 0.145],
        rotation: [0.08, 0, 0],
        scale: [1.05, 1, 1.35],
        name: "cap-brim",
      },
    );
    addMesh(
      group,
      new THREE.BoxGeometry(0.055, 0.036, 0.012),
      std(0xe8c46a, { metalness: 0.75, roughness: 0.28 }),
      { position: [0, 0.095, 0.215], name: "cap-badge" },
    );
    return;
  }

  if (itemId === "hat_fedora") {
    addMesh(
      group,
      new THREE.CylinderGeometry(0.31, 0.32, 0.016, 24),
      std(0x222026, { roughness: 0.85 }),
      {
        position: [0, 0.008, 0],
        scale: [1.0, 1, 1.12],
        name: "fedora-brim",
      },
    );
    addMesh(
      group,
      new THREE.CylinderGeometry(0.165, 0.205, 0.18, 20),
      std(0x28262e, { roughness: 0.82 }),
      { position: [0, 0.1, 0], name: "fedora-crown" },
    );
    addMesh(
      group,
      new THREE.CylinderGeometry(0.206, 0.209, 0.034, 20),
      std(0x8c2432, { roughness: 0.6 }),
      { position: [0, 0.035, 0], name: "fedora-band" },
    );
  }
}

function buildOuterwearPot(group: THREE.Group, itemId: string): void {
  const style = outerwearStyleForItem(itemId);
  if (!style) return;
  addMesh(
    group,
    new THREE.BoxGeometry(0.12, 0.042, 0.095),
    std(style.top, {
      roughness: style.roughness,
      metalness: style.metalness,
    }),
    { position: [0, 0.021, 0], name: "folded-outerwear-body" },
  );
  addMesh(
    group,
    new THREE.BoxGeometry(0.095, 0.006, 0.052),
    std(style.cuff, {
      roughness: style.roughness,
      metalness: style.metalness,
    }),
    { position: [0, 0.04, 0.006], name: "folded-outerwear-collar" },
  );
  addMesh(
    group,
    new THREE.SphereGeometry(0.0075, 10, 8),
    std(style.accent, { metalness: 0.7, roughness: 0.28 }),
    { position: [0, 0.043, 0.02], name: "folded-outerwear-button" },
  );
}

function buildWrist(
  group: THREE.Group,
  itemId: string,
  mode: "worn" | "pot",
): void {
  const specs: Record<
    string,
    {
      band: number;
      bandMetalness: number;
      bandRoughness: number;
      caseColor: number;
      dial: number;
      hand: number;
      bezel?: number;
      tourbillon?: boolean;
    }
  > = {
    wrist_mechanical: {
      band: 0xc8cfd9,
      bandMetalness: 0.85,
      bandRoughness: 0.22,
      caseColor: 0xc8cfd9,
      dial: 0xf2f4f8,
      hand: 0x224b9c,
    },
    wrist_submariner: {
      band: 0xd8be6e,
      bandMetalness: 0.88,
      bandRoughness: 0.2,
      caseColor: 0xd8be6e,
      dial: 0x111419,
      hand: 0xd8be6e,
      bezel: 0x0f6b48,
    },
    wrist_tourbillon: {
      band: 0xd9937a,
      bandMetalness: 0.9,
      bandRoughness: 0.16,
      caseColor: 0xd9937a,
      dial: 0x14131c,
      hand: 0xffcf5c,
      tourbillon: true,
    },
  };
  const spec = specs[itemId];
  if (!spec) return;

  const content = new THREE.Group();
  if (mode === "pot") content.position.y = 0.063;
  group.add(content);
  group.scale.setScalar(mode === "pot" ? 1.15 : 1);

  addMesh(
    content,
    new THREE.TorusGeometry(0.052, 0.011, 8, 20),
    std(spec.band, {
      metalness: spec.bandMetalness,
      roughness: spec.bandRoughness,
    }),
    {
      name: "watch-band",
      rotation: [1.12, 0, 0],
      position: [0, -0.026, -0.054],
    },
  );
  addMesh(
    content,
    new THREE.CylinderGeometry(0.032, 0.032, 0.016, 18),
    std(spec.caseColor, {
      metalness: spec.bandMetalness,
      roughness: spec.bandRoughness,
    }),
    {
      position: [0, 0, 0],
      rotation: [Math.PI / 2, 0, 0],
      name: "watch-case",
    },
  );
  addMesh(
    content,
    new THREE.CylinderGeometry(0.026, 0.026, 0.003, 18),
    std(spec.dial, {
      roughness: itemId === "wrist_tourbillon" ? 0.12 : 0.32,
      metalness: itemId === "wrist_tourbillon" ? 0.4 : 0.1,
    }),
    {
      position: [0, 0, 0.0095],
      rotation: [Math.PI / 2, 0, 0],
      name: "watch-dial",
    },
  );
  addMesh(
    content,
    new THREE.BoxGeometry(0.004, 0.018, 0.002),
    std(spec.hand, { metalness: 0.35, roughness: 0.3 }),
    {
      position: [0, 0.007, 0.0125],
      name: "watch-hand-hour",
    },
  );
  addMesh(
    content,
    new THREE.BoxGeometry(0.003, 0.023, 0.002),
    std(spec.hand, { metalness: 0.35, roughness: 0.3 }),
    {
      position: [0.006, 0.005, 0.0125],
      rotation: [0, 0, -0.55],
      name: "watch-hand-minute",
    },
  );
  addMesh(
    content,
    new THREE.CylinderGeometry(0.006, 0.006, 0.012, 10),
    std(spec.caseColor, {
      metalness: spec.bandMetalness,
      roughness: spec.bandRoughness,
    }),
    {
      position: [0.038, 0, 0],
      rotation: [0, 0, Math.PI / 2],
      name: "watch-crown",
    },
  );

  // 十二个时标合用一组几何和材质。
  const ticks = new THREE.BufferGeometry();
  const vertices: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const point = (x: number, y: number) =>
      vertices.push(
        x * Math.cos(a) - y * Math.sin(a),
        x * Math.sin(a) + y * Math.cos(a),
        0.0112,
      );
    const start = i % 3 === 0 ? 0.018 : 0.021;
    const w = i % 3 === 0 ? 0.0015 : 0.0008;
    point(-w, start);
    point(w, start);
    point(w, 0.024);
    point(w, 0.024);
    point(-w, 0.024);
    point(-w, start);
  }
  ticks.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  ticks.computeVertexNormals();
  addMesh(content, ticks, std(spec.hand), { name: "watch-indices" });

  if (spec.bezel !== undefined) {
    addMesh(
      content,
      new THREE.TorusGeometry(0.032, 0.006, 8, 20),
      std(spec.bezel, { metalness: 0.45, roughness: 0.22 }),
      { position: [0, 0, 0.006], name: "watch-bezel" },
    );
  }

  if (spec.tourbillon) {
    addMesh(
      content,
      new THREE.TorusGeometry(0.008, 0.002, 8, 18),
      std(0xffcf5c, {
        metalness: 0.8,
        roughness: 0.18,
        emissive: 0x5c4208,
        emissiveIntensity: 0.45,
      }),
      { position: [0, -0.011, 0.012], name: "watch-tourbillon" },
    );
  }
}

export function createItemPropMesh(
  itemId: string,
  mode: "worn" | "pot",
): THREE.Group {
  const group = new THREE.Group();
  group.name = `prop-${itemId}-${mode}`;

  if (ornament(group, itemId, mode === "worn")) return group;
  if (itemId.startsWith("hat_")) {
    buildHat(group, itemId);
    group.scale.setScalar(mode === "pot" ? 0.42 : 1);
  } else if (itemId.startsWith("outerwear_") && mode === "pot") {
    buildOuterwearPot(group, itemId);
  } else if (itemId.startsWith("wrist_")) {
    buildWrist(group, itemId, mode);
  }
  return group;
}
