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
        top: 0x2e5285,
        cuff: 0xf4f0df,
        accent: 0xe4423c,
        roughness: 0.87,
        metalness: 0,
      };
    case "outerwear_royal":
      return {
        top: 0x9e1530,
        cuff: 0xe5ab48,
        accent: 0xffcf77,
        roughness: 0.45,
        metalness: 0.08,
      };
    case "outerwear_jade":
      return {
        top: 0x12685e,
        cuff: 0x163e42,
        accent: 0xeeb956,
        roughness: 0.51,
        metalness: 0.05,
      };
    case "outerwear_leather":
      return {
        top: 0x1f2229,
        cuff: 0x17191f,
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

function buildCardGuard(group: THREE.Group, itemId: string): void {
  if (itemId === "card_guard_brass") {
    addMesh(
      group,
      new THREE.CylinderGeometry(0.044, 0.046, 0.014, 20),
      std(0xc99a3b, { metalness: 0.78, roughness: 0.28 }),
      { position: [0, 0.007, 0], name: "card-guard-base" },
    );
    addMesh(
      group,
      new THREE.TorusGeometry(0.032, 0.004, 8, 20),
      std(0xebd083, { metalness: 0.85, roughness: 0.22 }),
      {
        position: [0, 0.015, 0],
        rotation: [Math.PI / 2, 0, 0],
        name: "card-guard-ring",
      },
    );
    return;
  }

  if (itemId === "card_guard_silver") {
    addMesh(
      group,
      new THREE.BoxGeometry(0.056, 0.056, 0.056),
      std(0xdce2ec, { metalness: 0.85, roughness: 0.2 }),
      {
        position: [0, 0.028, 0],
        rotation: [0, 0.35, 0],
        name: "card-guard-dice",
      },
    );
    const cos = Math.cos(0.35);
    const sin = Math.sin(0.35);
    for (const d of [-0.016, 0, 0.016]) {
      addMesh(
        group,
        new THREE.CylinderGeometry(0.006, 0.006, 0.004, 10),
        std(0x1e2230, { roughness: 0.45 }),
        {
          position: [d * (cos + sin), 0.057, d * (cos - sin)],
          name: "card-guard-pip",
        },
      );
    }
    return;
  }

  if (itemId === "card_guard_gold") {
    addMesh(
      group,
      new THREE.CylinderGeometry(0.05, 0.052, 0.018, 8),
      std(0xf2c14e, { metalness: 0.9, roughness: 0.18 }),
      { position: [0, 0.009, 0], name: "card-guard-coin" },
    );
    addMesh(
      group,
      new THREE.TorusKnotGeometry(0.018, 0.005, 24, 6, 2, 3),
      std(0xffe28a, { metalness: 0.92, roughness: 0.16 }),
      {
        position: [0, 0.022, 0],
        rotation: [Math.PI / 2, 0, 0],
        name: "card-guard-dragon",
      },
    );
  }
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

function buildEyewear(group: THREE.Group, itemId: string): void {
  const specs: Record<
    string,
    {
      frame: number;
      frameRoughness: number;
      frameMetalness: number;
      frameTube: number;
      lens: number;
      lensRoughness: number;
      lensMetalness: number;
      doubleBridge?: boolean;
      rivets?: boolean;
    }
  > = {
    eyewear_aviator: {
      frame: 0xd6dce5,
      frameRoughness: 0.2,
      frameMetalness: 0.85,
      frameTube: 0.0045,
      lens: 0x18382c,
      lensRoughness: 0.15,
      lensMetalness: 0.35,
      doubleBridge: true,
    },
    eyewear_designer: {
      frame: 0x17181d,
      frameRoughness: 0.45,
      frameMetalness: 0,
      frameTube: 0.009,
      lens: 0x0e1016,
      lensRoughness: 0.1,
      lensMetalness: 0.45,
      rivets: true,
    },
    eyewear_gold: {
      frame: 0xf0c75e,
      frameRoughness: 0.16,
      frameMetalness: 0.9,
      frameTube: 0.004,
      lens: 0x6b3a16,
      lensRoughness: 0.12,
      lensMetalness: 0.4,
    },
  };
  const spec = specs[itemId];
  if (!spec) return;

  for (const side of [-1, 1]) {
    const x = side * 0.078;
    addMesh(
      group,
      new THREE.TorusGeometry(0.053, spec.frameTube, 8, 18),
      std(spec.frame, {
        metalness: spec.frameMetalness,
        roughness: spec.frameRoughness,
      }),
      {
        position: [x, 0, 0],
        scale: [1, 0.68, 1],
        name: side < 0 ? "eyewear-frame-left" : "eyewear-frame-right",
      },
    );
    addMesh(
      group,
      new THREE.SphereGeometry(0.047, 14, 10),
      std(spec.lens, {
        metalness: spec.lensMetalness,
        roughness: spec.lensRoughness,
      }),
      {
        position: [x, 0, 0],
        scale: [1, 0.68, 0.22],
        name: side < 0 ? "eyewear-lens-left" : "eyewear-lens-right",
      },
    );
    addMesh(
      group,
      new THREE.BoxGeometry(0.012, 0.012, 0.15),
      std(spec.frame, {
        metalness: spec.frameMetalness,
        roughness: spec.frameRoughness,
      }),
      {
        position: [side * 0.155, 0.006, -0.075],
        name: side < 0 ? "eyewear-temple-left" : "eyewear-temple-right",
      },
    );
  }

  const bridgeMat = () =>
    std(spec.frame, {
      metalness: spec.frameMetalness,
      roughness: spec.frameRoughness,
    });
  if (spec.doubleBridge) {
    addMesh(
      group,
      new THREE.BoxGeometry(0.05, 0.008, 0.012),
      bridgeMat(),
      { position: [0, 0.014, 0], name: "eyewear-bridge-upper" },
    );
    addMesh(
      group,
      new THREE.BoxGeometry(0.05, 0.008, 0.012),
      bridgeMat(),
      { position: [0, -0.012, 0], name: "eyewear-bridge-lower" },
    );
  } else {
    addMesh(
      group,
      new THREE.BoxGeometry(0.05, 0.012, 0.014),
      bridgeMat(),
      { position: [0, 0.006, 0], name: "eyewear-bridge" },
    );
  }

  if (spec.rivets) {
    for (const side of [-1, 1]) {
      addMesh(
        group,
        new THREE.SphereGeometry(0.007, 10, 8),
        std(0xe08a3c, { metalness: 0.65, roughness: 0.3 }),
        {
          position: [side * 0.132, 0.018, 0.004],
          name: "eyewear-rivet",
        },
      );
    }
  }
}

function buildOuterwearWorn(group: THREE.Group, itemId: string): void {
  const style = outerwearStyleForItem(itemId);
  if (!style) return;

  if (itemId === "outerwear_leather") {
    for (const side of [-1, 1]) {
      addMesh(
        group,
        new THREE.BoxGeometry(0.115, 0.035, 0.065),
        std(0x1f2229, { roughness: 0.38, metalness: 0.18 }),
        {
          position: [side * 0.07, 0, 0.03],
          rotation: [0, -side * 0.22, side * 0.55],
          name: side < 0 ? "leather-lapel-left" : "leather-lapel-right",
        },
      );
    }
    addMesh(
      group,
      new THREE.BoxGeometry(0.012, 0.105, 0.012),
      std(0xcbd2dc, { metalness: 0.8, roughness: 0.25 }),
      { position: [0, -0.015, 0.072], name: "leather-zipper" },
    );
    return;
  }

  if (itemId === "outerwear_suit") {
    for (const side of [-1, 1]) {
      addMesh(
        group,
        new THREE.BoxGeometry(0.12, 0.04, 0.068),
        std(0x1c2d4a, { roughness: 0.65, metalness: 0.08 }),
        {
          position: [side * 0.072, 0, 0.03],
          rotation: [0, -side * 0.22, side * 0.55],
          name: side < 0 ? "suit-lapel-left" : "suit-lapel-right",
        },
      );
    }
    addMesh(
      group,
      new THREE.SphereGeometry(0.013, 10, 8),
      std(0xe6be63, { metalness: 0.8, roughness: 0.25 }),
      { position: [0.088, 0.022, 0.086], name: "suit-pin" },
    );
    return;
  }

  if (itemId === "outerwear_cashmere") {
    addMesh(
      group,
      new THREE.TorusGeometry(0.145, 0.038, 10, 20),
      std(0xf4eee2, { roughness: 0.95 }),
      {
        position: [0, 0, 0.02],
        rotation: [Math.PI / 2, 0, 0],
        name: "cashmere-collar",
      },
    );
    addMesh(
      group,
      new THREE.BoxGeometry(0.075, 0.19, 0.026),
      std(0xb89365, { roughness: 0.92 }),
      {
        position: [0.105, -0.105, 0.065],
        rotation: [0.05, 0.12, -0.12],
        name: "cashmere-scarf",
      },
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
    { name: "watch-band" },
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
      new THREE.TorusGeometry(0.014, 0.004, 8, 18),
      std(0xffcf5c, {
        metalness: 0.8,
        roughness: 0.18,
        emissive: 0x5c4208,
        emissiveIntensity: 0.45,
      }),
      { position: [0, 0, 0.012], name: "watch-tourbillon" },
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
  if (itemId.startsWith("card_guard_")) {
    buildCardGuard(group, itemId);
  } else if (itemId.startsWith("hat_")) {
    buildHat(group, itemId);
    group.scale.setScalar(mode === "pot" ? 0.42 : 1);
  } else if (itemId.startsWith("eyewear_")) {
    const content = new THREE.Group();
    buildEyewear(content, itemId);
    if (mode === "pot") content.position.y = 0.04;
    group.add(content);
    group.scale.setScalar(mode === "pot" ? 0.48 : 1);
  } else if (itemId.startsWith("outerwear_")) {
    if (mode === "pot") buildOuterwearPot(group, itemId);
    else buildOuterwearWorn(group, itemId);
  } else if (itemId.startsWith("wrist_")) {
    buildWrist(group, itemId, mode);
  }
  return group;
}
