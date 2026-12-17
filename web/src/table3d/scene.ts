import * as THREE from "three";
import { SUIT_SYMBOLS } from "../utils/cards";
import {
  CAMERA_DISTANCE,
  CAMERA_FOV,
  TABLE_HALF_A,
  TABLE_HALF_B,
} from "./layout";
import {
  avatarAssetUrl,
  avatarPresetById,
  avatarPresetForSeat,
  type AvatarPresetDef,
} from "./avatars";
import {
  getAvatarStoreStats,
  subscribeAvatar,
  type AvatarLease,
} from "./avatarAssets";
import { CHIP_TIERS, decomposeChips, type ChipTierKey } from "./chips";
import {
  BROKE_OUTFIT_STYLE,
  createItemPropMesh,
  outerwearStyleForItem,
} from "./props";
import type {
  SeatAnchor,
  Table3DAvatarStats,
  Table3DCameraState,
  Table3DEconomyStats,
  Table3DCard,
  Table3DLabelStats,
  Table3DModel,
  Table3DSceneHandle,
  Table3DSceneOptions,
  Table3DSeat,
} from "./types";

// 本地原创资产：GLB 角色由 web/scripts/table3d/build-avatars.mjs 生成；
// 环境贴图（黄昏天际线 / 桌面印字）运行时用 Canvas 烘焙并只创建一次。
// 本模块只负责“按快照显示”，不持有房间状态，也不发送任何消息。

const FELT_COLOR = 0x136458;
const FELT_EDGE = 0x042a2b;
const RAIL_COLOR = 0x2b1d16;
const RAIL_TRIM = 0xd8b678;
const TABLE_TOP_Y = 0.06;
const CARD_W = 0.21;
const CARD_H = 0.292;
const CHIP_RADIUS = 0.058;
const HERO_OUTWARD_OFFSET = 0.14;

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function toTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function cardFaceTexture(card: Table3DCard): THREE.CanvasTexture {
  const canvas = createCanvas(168, 240);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f7f3ea";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#d7cdb9";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);
    const red = card.suit === "hearts" || card.suit === "diamonds";
    ctx.fillStyle = red ? "#c8382f" : "#22201c";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 78px system-ui, sans-serif";
    ctx.fillText(card.rank, canvas.width / 2, canvas.height / 2 - 18);
    ctx.font = "64px system-ui, sans-serif";
    ctx.fillText(
      SUIT_SYMBOLS[card.suit] ?? "?",
      canvas.width / 2,
      canvas.height / 2 + 58,
    );
  }
  return toTexture(canvas);
}

function cardBackTexture(): THREE.CanvasTexture {
  const canvas = createCanvas(168, 240);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#2b3550";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#7f93bd";
    ctx.lineWidth = 3;
    for (let i = -canvas.height; i < canvas.width; i += 18) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + canvas.height, canvas.height);
      ctx.stroke();
    }
    ctx.strokeStyle = "#e8dcc2";
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);
  }
  return toTexture(canvas);
}

function plateTexture(seat: Table3DSeat): THREE.CanvasTexture {
  const canvas = createCanvas(512, 192);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // 名牌只为在座玩家生成（空位/预约位不会调用这里，见 renderSeats 的 F2 分支）。
    ctx.fillStyle = "rgba(16, 20, 34, 0.86)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = seat.isCurrent
      ? "#74efd1"
      : seat.isBroke
        ? "#e09f5a"
        : "#4b5570";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = seat.isMe ? "#ffcf74" : "#f4efe4";
    ctx.font = "bold 54px system-ui, sans-serif";
    ctx.fillText((seat.username ?? "玩家").slice(0, 8), 24, 60);
    ctx.fillStyle = "#d7dfef";
    ctx.font = "44px system-ui, sans-serif";
    ctx.fillText(seat.chips.toLocaleString("en-US"), 24, 130);
    const badges: string[] = [];
    if (seat.isDealer) badges.push("D");
    if (seat.folded) badges.push("弃牌");
    if (seat.allIn) badges.push("全下");
    if (seat.isWinner) badges.push("赢家");
    if (seat.isCurrent) badges.push("思考中");
    if (seat.reserved) badges.push("待入座");
    if (seat.pendingLeave) badges.push("本手后离场");
    if (seat.autoManaged) badges.push("托管");
    if (seat.isBroke) badges.push("吃土中");
    const firstOwner = seat.equippedItems?.find(
      (item) => !!item.originalOwnerName,
    )?.originalOwnerName;
    if (firstOwner) badges.push(`夺自${firstOwner.slice(0, 4)}`);
    if (badges.length) {
      ctx.textAlign = "right";
      ctx.fillStyle = "#74efd1";
      ctx.font = "38px system-ui, sans-serif";
      ctx.fillText(badges.join(" · "), canvas.width - 24, 60);
    }
    if (seat.bet > 0) {
      ctx.textAlign = "right";
      ctx.fillStyle = "#ffcf74";
      ctx.font = "44px system-ui, sans-serif";
      ctx.fillText(
        `下注 ${seat.bet.toLocaleString("en-US")}`,
        canvas.width - 24,
        130,
      );
    }
  }
  return toTexture(canvas);
}

/** 确定性伪随机（环境贴图每次结果一致，便于复现与测试）。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 烘焙黄昏天际线（紫橙渐变 + 三层楼群剪影 + 亮窗）。固定背景只建一次。 */
function skylineTexture(): THREE.CanvasTexture {
  const canvas = createCanvas(2048, 512);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0, "#1a1436");
    grad.addColorStop(0.32, "#3a2149");
    grad.addColorStop(0.56, "#7c3a55");
    grad.addColorStop(0.78, "#c96858");
    grad.addColorStop(1, "#f0a35f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const stars = mulberry32(20261215);
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(255, 240, 220, ${(0.12 + stars() * 0.38).toFixed(2)})`;
      const sx = Math.floor(stars() * canvas.width);
      const sy = Math.floor(stars() * canvas.height * 0.4);
      ctx.fillRect(sx, sy, 2, 2);
    }
    const layers = [
      {
        color: "#3a2c5b",
        base: 0.74,
        minH: 50,
        maxH: 140,
        gapMin: 8,
        gapMax: 26,
        seed: 11,
        alpha: 0.32,
      },
      {
        color: "#2a2046",
        base: 0.84,
        minH: 80,
        maxH: 220,
        gapMin: 10,
        gapMax: 32,
        seed: 23,
        alpha: 0.5,
      },
      {
        color: "#1b1630",
        base: 0.97,
        minH: 130,
        maxH: 330,
        gapMin: 14,
        gapMax: 40,
        seed: 37,
        alpha: 0.78,
      },
    ];
    for (const layer of layers) {
      const rand = mulberry32(layer.seed);
      let x = -16;
      while (x < canvas.width) {
        const w = 40 + Math.floor(rand() * 54);
        const h = layer.minH + rand() * (layer.maxH - layer.minH);
        const top = canvas.height * layer.base - h;
        ctx.fillStyle = layer.color;
        ctx.fillRect(x, top, w, canvas.height - top);
        const cols = Math.max(1, Math.floor((w - 8) / 13));
        const rows = Math.max(1, Math.floor((h - 10) / 17));
        for (let c = 0; c < cols; c++) {
          for (let r = 0; r < rows; r++) {
            if (rand() > 0.44) continue;
            const cool = rand() > 0.82;
            const alpha = (layer.alpha * (0.55 + rand() * 0.45)).toFixed(2);
            ctx.fillStyle = cool
              ? `rgba(160, 210, 255, ${alpha})`
              : `rgba(255, 206, 120, ${alpha})`;
            ctx.fillRect(x + 5 + c * 13, top + 7 + r * 17, 6, 8);
          }
        }
        x +=
          w + layer.gapMin + Math.floor(rand() * (layer.gapMax - layer.gapMin));
      }
    }
  }
  return toTexture(canvas);
}

/** 桌面毡面印字：对比度刻意低于牌面与筹码（方案 §3.2）。 */
function feltPrintTexture(): THREE.CanvasTexture {
  const canvas = createCanvas(1024, 512);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(255, 246, 232, 0.11)";
    ctx.font = "bold 132px Georgia, 'Times New Roman', serif";
    ctx.fillText("DeskOnline", canvas.width / 2, 205);
    ctx.fillStyle = "rgba(255, 246, 232, 0.085)";
    ctx.font = "500 34px Georgia, 'Times New Roman', serif";
    ctx.fillText("T E X A S   H O L D ' E M", canvas.width / 2, 325);
  }
  return toTexture(canvas);
}

/**
 * 只释放几何与材质；贴图按生命周期分组释放：
 * 每轮重建的贴图由 `releaseRoundTextures()` 回收，跨轮共享的牌背/环境贴图只在整体 dispose 时释放。
 */
function disposeNode(
  node: THREE.Object3D,
  skipMaterials?: ReadonlySet<THREE.Material>,
): void {
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    const list = Array.isArray(material)
      ? material
      : material
        ? [material]
        : [];
    for (const item of list) {
      if (skipMaterials?.has(item)) continue;
      item.dispose();
    }
  });
}

interface MaterialBase {
  color: number;
  roughness: number;
  metalness: number;
}

interface AvatarSlot {
  seatIndex: number;
  presetId: string;
  group: THREE.Group;
  wearableGroup: THREE.Group;
  baseMaterialColors: Map<THREE.Material, MaterialBase>;
  seatAnchorGroup: THREE.Group | null;
  cardGuardGroup: THREE.Group | null;
  lastSeat: Table3DSeat | null;
  placeholder: THREE.Group | null;
  placeholderMaterials: THREE.MeshStandardMaterial[];
  folded: boolean;
  state: "loading" | "ready" | "failed";
  cancel: (() => void) | null;
  lease: AvatarLease | null;
  token: number;
}

export function createTable3DScene(
  options: Table3DSceneOptions,
): Table3DSceneHandle {
  const { canvas } = options;
  const renderer = options.createRenderer
    ? options.createRenderer(canvas)
    : new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: "low-power",
      });
  renderer.setClearColor(0x19182b, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x19182b);
  scene.fog = new THREE.Fog(0x1a1430, 10, 26);

  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.1, 40);

  scene.add(new THREE.HemisphereLight(0xfff1d6, 0x1a2036, 1.15));
  const keyLight = new THREE.DirectionalLight(0xffd9a8, 1.35);
  keyLight.position.set(1.4, 3.2, 2.2);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x8fb6ff, 0.5);
  rimLight.position.set(-2.4, 1.6, -2.2);
  scene.add(rimLight);
  const lamp = new THREE.PointLight(0xffcf74, 12, 7);
  lamp.position.set(0, 2.1, 0.2);
  scene.add(lamp);
  const sideLamp = new THREE.PointLight(0xffb877, 8, 9);
  sideLamp.position.set(-2.2, 2.4, -1.5);
  scene.add(sideLamp);

  const root = new THREE.Group();
  scene.add(root);
  // 共享材质（backMaterial / chipMaterials / chipTierMaterials）不随 rebuild
  // 释放，只在场景整体 dispose() 时统一 dispose。
  const sharedMaterials = new Set<THREE.Material>();

  // 贴图分两组：每轮重建创建的（卡面/名牌）与跨轮共享的（牌背/环境）。
  const roundTextures: THREE.Texture[] = [];
  const sharedTextures: THREE.Texture[] = [];
  let roundCreated = 0;
  let roundDisposed = 0;
  let sharedDisposed = 0;

  function trackRound(texture: THREE.CanvasTexture): THREE.CanvasTexture {
    roundTextures.push(texture);
    roundCreated += 1;
    return texture;
  }

  /**
   * 释放「本轮创建」的贴图（卡面 / 座位名牌）。
   * 跨轮共享的牌背/环境贴图与 chipMaterials 不在这里处理，避免每次重建抖动。
   */
  function releaseRoundTextures(): void {
    for (const texture of roundTextures) {
      texture.dispose();
      roundDisposed += 1;
    }
    roundTextures.length = 0;
  }

  // ---- 黄昏包间环境（静态，只建一次；方案 §3.2） ----
  const envGroup = new THREE.Group();
  root.add(envGroup);
  const skylineMap = skylineTexture();
  const feltPrintMap = feltPrintTexture();
  sharedTextures.push(skylineMap, feltPrintMap);

  const backdrop = new THREE.Mesh(
    new THREE.CylinderGeometry(7.8, 7.8, 4.8, 48, 1, true),
    new THREE.MeshBasicMaterial({
      map: skylineMap,
      side: THREE.BackSide,
      fog: false,
    }),
  );
  backdrop.position.y = 1.5;
  envGroup.add(backdrop);

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(7.7, 48),
    new THREE.MeshStandardMaterial({ color: 0x1b1626, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  envGroup.add(floor);

  // 下半墙深色护墙板 + 墙沿细金线
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(7.5, 7.5, 1.05, 48, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0x241a2c,
      roughness: 0.9,
      side: THREE.BackSide,
    }),
  );
  wall.position.y = 0.525;
  envGroup.add(wall);
  const wallTrimMat = new THREE.MeshStandardMaterial({
    color: RAIL_TRIM,
    metalness: 0.6,
    roughness: 0.4,
  });
  const wallTrim = new THREE.Mesh(
    new THREE.TorusGeometry(7.48, 0.035, 6, 64),
    wallTrimMat,
  );
  wallTrim.rotation.x = Math.PI / 2;
  wallTrim.position.y = 1.07;
  envGroup.add(wallTrim);
  const wallTrimLow = new THREE.Mesh(
    new THREE.TorusGeometry(7.48, 0.02, 5, 64),
    wallTrimMat,
  );
  wallTrimLow.rotation.x = Math.PI / 2;
  wallTrimLow.position.y = 0.14;
  envGroup.add(wallTrimLow);

  // 窗框：竖向窗棂 + 横档（位于天际线之前）
  const mullionMat = new THREE.MeshStandardMaterial({
    color: 0x120f1c,
    roughness: 0.8,
  });
  const mullionGeo = new THREE.BoxGeometry(0.16, 2.9, 0.12);
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const mullion = new THREE.Mesh(mullionGeo, mullionMat);
    mullion.position.set(
      Math.sin(angle) * 7.34,
      1.07 + 1.45,
      Math.cos(angle) * 7.34,
    );
    mullion.rotation.y = angle;
    envGroup.add(mullion);
  }
  const transom = new THREE.Mesh(
    new THREE.TorusGeometry(7.34, 0.045, 6, 64),
    mullionMat,
  );
  transom.rotation.x = Math.PI / 2;
  transom.position.y = 1.95;
  envGroup.add(transom);
  const cornice = new THREE.Mesh(
    new THREE.TorusGeometry(7.34, 0.07, 6, 64),
    mullionMat,
  );
  cornice.rotation.x = Math.PI / 2;
  cornice.position.y = 3.8;
  envGroup.add(cornice);

  // 暖色吊灯（灯罩 + 灯泡；暖主光/冷轮廓光沿用现有配置）
  const lampCordMat = new THREE.MeshStandardMaterial({
    color: 0x120f1c,
    roughness: 0.9,
  });
  const shadeMat = new THREE.MeshStandardMaterial({
    color: 0xe8d5b0,
    roughness: 0.6,
    emissive: 0x3a2612,
    emissiveIntensity: 0.6,
    side: THREE.DoubleSide,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe2ad,
    emissive: 0xffc36b,
    emissiveIntensity: 1.8,
    roughness: 0.4,
  });
  // 吊灯挂在窗墙前（相机默认俯视 24°，放低到 1.8 左右才能进入画面）
  const pendantPositions: [number, number, number][] = [
    [-2.5, 1.78, -4.2],
    [0.15, 1.82, -4.8],
    [2.6, 1.78, -4.2],
  ];
  for (const [px, py, pz] of pendantPositions) {
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 4.2 - py, 6),
      lampCordMat,
    );
    cord.position.set(px, py + (4.2 - py) / 2 + 0.12, pz);
    envGroup.add(cord);
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.34, 0.26, 18, 1, true),
      shadeMat,
    );
    shade.position.set(px, py, pz);
    envGroup.add(shade);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 12, 10),
      bulbMat,
    );
    bulb.position.set(px, py - 0.09, pz);
    envGroup.add(bulb);
  }

  // 少量绿植（盆 + 叶片），放在桌侧
  const potMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a3d,
    roughness: 0.85,
  });
  const leafMats = [
    new THREE.MeshStandardMaterial({ color: 0x1f5e46, roughness: 0.8 }),
    new THREE.MeshStandardMaterial({ color: 0x2a7355, roughness: 0.8 }),
  ];
  const leafGeo = new THREE.SphereGeometry(1, 8, 6);
  const potGeo = new THREE.CylinderGeometry(0.3, 0.22, 0.5, 16);
  const potRimGeo = new THREE.TorusGeometry(0.3, 0.035, 6, 20);
  const plants: { x: number; z: number; scale: number }[] = [
    { x: 2.95, z: 0.35, scale: 1.15 },
    { x: -3.05, z: -0.75, scale: 0.85 },
  ];
  const zAxis = new THREE.Vector3(0, 0, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const plant of plants) {
    const pot = new THREE.Mesh(potGeo, potMat);
    pot.position.set(plant.x, 0.25 * plant.scale, plant.z);
    pot.scale.setScalar(plant.scale);
    envGroup.add(pot);
    const rim = new THREE.Mesh(potRimGeo, potMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(plant.x, 0.5 * plant.scale, plant.z);
    rim.scale.setScalar(plant.scale);
    envGroup.add(rim);
    const leafRand = mulberry32(101 + Math.round((plant.x + 10) * 10));
    for (let i = 0; i < 9; i++) {
      const azimuth = (i / 9) * Math.PI * 2 + leafRand() * 0.5;
      const tilt = 0.32 + leafRand() * 0.5;
      const length = (0.34 + leafRand() * 0.2) * plant.scale;
      const leaf = new THREE.Mesh(leafGeo, leafMats[i % leafMats.length]);
      leaf.scale.set(0.085 * plant.scale, length, 0.03 * plant.scale);
      const tiltQ = new THREE.Quaternion().setFromAxisAngle(zAxis, tilt);
      const turnQ = new THREE.Quaternion().setFromAxisAngle(yAxis, -azimuth);
      leaf.quaternion.copy(turnQ).multiply(tiltQ);
      const ax = Math.sin(tilt) * Math.cos(azimuth);
      const ay = Math.cos(tilt);
      const az = Math.sin(tilt) * Math.sin(azimuth);
      leaf.position.set(
        plant.x + ax * length * 0.85,
        0.45 * plant.scale + ay * length * 0.85,
        plant.z + az * length * 0.85,
      );
      envGroup.add(leaf);
    }
  }

  // 桌面毡面印字：低对比，不抢牌面与筹码
  const feltPrint = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.75),
    new THREE.MeshBasicMaterial({
      map: feltPrintMap,
      transparent: true,
      depthWrite: false,
      fog: false,
    }),
  );
  feltPrint.rotation.x = -Math.PI / 2;
  feltPrint.position.set(0, TABLE_TOP_Y + 0.0025, 0.44);
  envGroup.add(feltPrint);

  // 桌面竖向分层：毡面在 TABLE_TOP_Y，桌沿是更低的椭圆环，卡牌/筹码浮在毡面之上。
  const felt = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 0.08, 72),
    new THREE.MeshStandardMaterial({ color: FELT_COLOR, roughness: 0.95 }),
  );
  felt.scale.set(TABLE_HALF_A, 1, TABLE_HALF_B);
  felt.position.y = TABLE_TOP_Y - 0.04;
  root.add(felt);

  const railMaterial = new THREE.MeshStandardMaterial({
    color: RAIL_COLOR,
    roughness: 0.75,
  });
  const rail = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.09, 10, 96),
    railMaterial,
  );
  rail.scale.set(TABLE_HALF_A, TABLE_HALF_B, 1);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = TABLE_TOP_Y - 0.04;
  root.add(rail);

  // 桌沿上的一条细金线（保留）
  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.008, 6, 96),
    new THREE.MeshStandardMaterial({
      color: RAIL_TRIM,
      metalness: 0.6,
      roughness: 0.4,
    }),
  );
  trim.scale.set(TABLE_HALF_A - 0.05, TABLE_HALF_B - 0.05, 1);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = TABLE_TOP_Y + 0.002;
  root.add(trim);

  // 下注线：一圈更暗的内环，帮助区分“本轮下注”和公共牌区。
  const betLine = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.006, 4, 96),
    new THREE.MeshStandardMaterial({ color: FELT_EDGE, roughness: 1 }),
  );
  betLine.scale.set(TABLE_HALF_A * 0.62, TABLE_HALF_B * 0.62, 1);
  betLine.rotation.x = Math.PI / 2;
  betLine.position.y = TABLE_TOP_Y + 0.001;
  root.add(betLine);

  const backTexture = cardBackTexture();
  sharedTextures.push(backTexture);
  // 他人牌背共用一份材质（只表达“有几张”，不表达牌值）。
  const backMaterial = new THREE.MeshStandardMaterial({
    map: backTexture,
    roughness: 0.7,
  });
  sharedMaterials.add(backMaterial);

  const community = new THREE.Group();
  community.position.set(0, TABLE_TOP_Y + 0.004, 0.06);
  root.add(community);
  const heroGroup = new THREE.Group();
  // 本人底牌放在靠内一侧，避免被页底操作条压住（看牌时仍可完整读到）。
  // 本人底牌与手挂在「跟随视角偏航」的架子上：转头时仍在画面下方，不会甩到侧面。
  const heroRig = new THREE.Group();
  root.add(heroRig);
  heroGroup.position.set(0, TABLE_TOP_Y + 0.004, TABLE_HALF_B - 0.78);
  heroRig.add(heroGroup);
  const heroPropGroup = new THREE.Group();
  heroRig.add(heroPropGroup);
  const seatGroup = new THREE.Group();
  root.add(seatGroup);
  const plateGroup = new THREE.Group();
  root.add(plateGroup);
  const pledgeGroup = new THREE.Group();
  root.add(pledgeGroup);
  const chipGroup = new THREE.Group();
  root.add(chipGroup);

  // 本人第一人称手部（圆润卡通手，参考帧 f_10.5：肤色手掌、手指并拢、袖口）。
  // 肤色与袖口在 rebuild() 里按本人座位预设同步（与第三人称同套外观）。
  const handSkinMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4cba4,
    roughness: 0.78,
  });
  const handCuffMaterial = new THREE.MeshStandardMaterial({
    color: 0x167565,
    roughness: 0.85,
  });
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    handSkinMaterial,
  );
  palm.scale.set(0.155, 0.05, 0.118);
  palm.position.set(0, TABLE_TOP_Y + 0.083, 0);
  hand.add(palm);
  const fingerLengths = [0.86, 1, 0.96, 0.82];
  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.024, 0.078, 4, 8),
      handSkinMaterial,
    );
    finger.rotation.x = Math.PI / 2;
    finger.scale.set(1, fingerLengths[i], 1);
    finger.position.set(-0.108 + i * 0.072, TABLE_TOP_Y + 0.079, -0.12);
    hand.add(finger);
  }
  const thumb = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.024, 0.05, 4, 8),
    handSkinMaterial,
  );
  thumb.rotation.set(Math.PI / 2, 0, 0.55);
  thumb.position.set(0.142, TABLE_TOP_Y + 0.076, -0.03);
  hand.add(thumb);
  const wristCuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.112, 0.128, 0.085, 18),
    handCuffMaterial,
  );
  wristCuff.rotation.x = Math.PI / 2;
  wristCuff.position.set(0, TABLE_TOP_Y + 0.082, 0.155);
  hand.add(wristCuff);
  // 手放在牌的左外侧（参考帧 f_10.5 的构图）：默认视角在左下、看牌下俯时仍留在画面内，
  // 且与底牌不重叠（x 方向错开），不会遮住牌面。
  hand.position.set(-0.36, 0, 1.02);
  heroRig.add(hand);

  const chipMaterials = [0xd64b3f, 0xe8c46a, 0x4c7fbf, 0xdfe3ea].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
  );
  for (const material of chipMaterials) sharedMaterials.add(material);

  const chipTierMaterials = new Map<
    ChipTierKey,
    { main: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial }
  >();
  for (const tier of CHIP_TIERS) {
    const main = new THREE.MeshStandardMaterial({
      color: tier.color,
      roughness: tier.isPlaque ? 0.35 : 0.45,
      metalness: tier.isPlaque ? 0.5 : 0.15,
    });
    const trim = new THREE.MeshStandardMaterial({
      color: tier.trimColor,
      roughness: tier.isPlaque ? 0.28 : 0.4,
      metalness: tier.isPlaque ? 0.8 : 0.55,
    });
    sharedMaterials.add(main);
    sharedMaterials.add(trim);
    chipTierMaterials.set(tier.key, { main, trim });
  }

  let plaqueCount = 0;
  let chipMeshCount = 0;
  let potPledgedPropCount = 0;
  let reclaimablePotCount = 0;

  // F2：所有座位（含空位/预约/本人）都有不可见锚点用于点击投影；
  // 可见名牌只挂在有人的非本人座位上。
  const seatAnchors: { seatIndex: number; anchor: THREE.Object3D }[] = [];
  const visiblePlates: { seatIndex: number; plate: THREE.Mesh }[] = [];
  let renderedReservedRings = 0;

  let disposed = false;
  let model: Table3DModel = options.model;
  let cameraState: Table3DCameraState = { yaw: 0, pitch: 0.36 };

  // ---- 角色挂载槽：按座号固定预设，加载中/失败用占位人偶兜底 ----
  const avatarGroup = new THREE.Group();
  root.add(avatarGroup);
  const avatarSlots = new Map<number, AvatarSlot>();
  let avatarTokenSeq = 0;

  function applySlotOpacity(slot: AvatarSlot): void {
    const opacity = slot.folded ? 0.42 : 1;
    if (slot.lease) {
      slot.lease.setOpacity(opacity);
      return;
    }
    for (const material of slot.placeholderMaterials) {
      material.opacity = opacity;
      material.transparent = slot.folded;
    }
  }

  function disposePlaceholder(slot: AvatarSlot): void {
    if (!slot.placeholder) return;
    const placeholder = slot.placeholder;
    slot.placeholder = null;
    for (const material of slot.placeholderMaterials) {
      slot.baseMaterialColors.delete(material);
    }
    placeholder.removeFromParent();
    disposeNode(placeholder);
  }

  function createPlaceholder(preset: AvatarPresetDef): {
    group: THREE.Group;
    materials: THREE.MeshStandardMaterial[];
  } {
    const group = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(preset.palette.top),
      roughness: 0.8,
    });
    const headMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(preset.palette.skin),
      roughness: 0.85,
    });
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.16, 0.3, 6, 12),
      bodyMaterial,
    );
    body.position.y = 0.36;
    group.add(body);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 16, 12),
      headMaterial,
    );
    head.position.y = 0.66;
    group.add(head);
    return { group, materials: [bodyMaterial, headMaterial] };
  }

  function disposeSeatCardGuard(slot: AvatarSlot): void {
    if (!slot.cardGuardGroup) return;
    const guard = slot.cardGuardGroup;
    slot.cardGuardGroup = null;
    guard.removeFromParent();
    disposeNode(guard);
  }

  function disposeAvatarSlot(slot: AvatarSlot): void {
    slot.cancel?.();
    slot.cancel = null;
    disposeSeatCardGuard(slot);
    clearGroup(slot.wearableGroup);
    slot.wearableGroup.removeFromParent();
    slot.baseMaterialColors.clear();
    slot.lease?.release();
    slot.lease = null;
    slot.group.removeFromParent();
    disposePlaceholder(slot);
  }

  function getAvatarSlot(seat: Table3DSeat): AvatarSlot {
    const preset = avatarPresetForSeat(seat.seatIndex);
    let slot = avatarSlots.get(seat.seatIndex);
    if (slot && slot.presetId !== preset.id) {
      disposeAvatarSlot(slot);
      avatarSlots.delete(seat.seatIndex);
      slot = undefined;
    }
    if (slot) return slot;
    const url = avatarAssetUrl(preset);
    const placeholder = createPlaceholder(preset);
    const group = new THREE.Group();
    group.add(placeholder.group);
    const wearableGroup = new THREE.Group();
    wearableGroup.name = "wearable-group";
    group.add(wearableGroup);
    const token = ++avatarTokenSeq;
    const seatIndex = seat.seatIndex;
    const created: AvatarSlot = {
      seatIndex,
      presetId: preset.id,
      group,
      wearableGroup,
      baseMaterialColors: new Map(),
      seatAnchorGroup: null,
      cardGuardGroup: null,
      lastSeat: seat,
      placeholder: placeholder.group,
      placeholderMaterials: placeholder.materials,
      folded: false,
      state: "loading",
      cancel: null,
      lease: null,
      token,
    };
    avatarSlots.set(seatIndex, created);
    avatarGroup.add(group);
    let settled = false;
    const cancel = subscribeAvatar(url, (lease) => {
      settled = true;
      const current = avatarSlots.get(seatIndex);
      if (
        !current ||
        current !== created ||
        current.token !== token ||
        disposed
      ) {
        lease?.release();
        return;
      }
      current.cancel = null;
      if (!lease) {
        current.state = "failed";
        return;
      }
      current.state = "ready";
      current.lease = lease;
      current.group.add(lease.root);
      disposePlaceholder(current);
      applySlotOpacity(current);
      applySlotAppearance(current, current.lastSeat ?? seat);
    });
    if (!settled) created.cancel = cancel;
    return created;
  }

  function clearGroup(group: THREE.Group): void {
    for (const child of [...group.children]) {
      group.remove(child);
      disposeNode(child, sharedMaterials);
    }
  }

  const BUILTIN_ACCESSORY_NAMES = [
    "part_glasses",
    "part_sunglasses",
    "part_headphones",
    "part_earring_L",
    "part_earring_R",
    "part_hairpin",
  ] as const;

  function accessoryNameOf(name: string): string | null {
    for (const target of BUILTIN_ACCESSORY_NAMES) {
      if (name === target || name.startsWith(`${target}_`)) return target;
    }
    return null;
  }

  function cacheMaterialBase(
    slot: AvatarSlot,
    material: THREE.MeshStandardMaterial,
  ): void {
    if (slot.baseMaterialColors.has(material)) return;
    slot.baseMaterialColors.set(material, {
      color: material.color.getHex(),
      roughness: material.roughness,
      metalness: material.metalness,
    });
  }

  function restoreMaterialBase(
    slot: AvatarSlot,
    material: THREE.MeshStandardMaterial,
  ): void {
    const base = slot.baseMaterialColors.get(material);
    if (!base) return;
    material.color.setHex(base.color);
    material.roughness = base.roughness;
    material.metalness = base.metalness;
  }

  function applySlotAppearance(slot: AvatarSlot, seat: Table3DSeat): void {
    slot.lastSeat = seat;
    const equipped = seat.equippedItems ?? [];
    const isBroke = seat.isBroke === true;
    const hasEyewear = equipped.some((item) => item.slot === "eyewear");
    const hasHeadwear = equipped.some((item) => item.slot === "headwear");

    if (slot.lease) {
      slot.lease.root.traverse((obj) => {
        const target = accessoryNameOf(obj.name);
        if (!target) return;
        let hide = false;
        if (isBroke) {
          hide = true;
        } else {
          if (
            hasEyewear &&
            (target === "part_glasses" || target === "part_sunglasses")
          ) {
            hide = true;
          }
          if (
            hasHeadwear &&
            (target === "part_hairpin" || target === "part_headphones")
          ) {
            hide = true;
          }
        }
        obj.visible = !hide;
      });
    }

    const topMaterials: THREE.MeshStandardMaterial[] = [];
    const cuffMaterials: THREE.MeshStandardMaterial[] = [];
    if (slot.lease) {
      slot.lease.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const material = mesh.material;
        const list = Array.isArray(material)
          ? material
          : material
            ? [material]
            : [];
        for (const raw of list) {
          const mat = raw as THREE.MeshStandardMaterial;
          if (!mat || !mat.isMeshStandardMaterial) continue;
          if (mat.name === "top") {
            cacheMaterialBase(slot, mat);
            topMaterials.push(mat);
          } else if (mat.name === "cuff") {
            cacheMaterialBase(slot, mat);
            cuffMaterials.push(mat);
          }
        }
      });
    } else if (slot.placeholder) {
      const top = slot.placeholderMaterials[0];
      if (top) {
        cacheMaterialBase(slot, top);
        topMaterials.push(top);
      }
    }

    const outerItem = equipped.find((item) => item.slot === "outerwear");
    const outerStyle = outerItem
      ? outerwearStyleForItem(outerItem.itemId)
      : null;
    if (isBroke) {
      for (const mat of topMaterials) {
        mat.color.setHex(BROKE_OUTFIT_STYLE.top);
        mat.roughness = BROKE_OUTFIT_STYLE.roughness;
        mat.metalness = BROKE_OUTFIT_STYLE.metalness;
      }
      for (const mat of cuffMaterials) {
        mat.color.setHex(BROKE_OUTFIT_STYLE.cuff);
        mat.roughness = BROKE_OUTFIT_STYLE.roughness;
        mat.metalness = BROKE_OUTFIT_STYLE.metalness;
      }
    } else if (outerStyle) {
      for (const mat of topMaterials) {
        mat.color.setHex(outerStyle.top);
        mat.roughness = outerStyle.roughness;
        mat.metalness = outerStyle.metalness;
      }
      for (const mat of cuffMaterials) {
        mat.color.setHex(outerStyle.cuff);
        mat.roughness = outerStyle.roughness;
        mat.metalness = outerStyle.metalness;
      }
    } else {
      for (const mat of topMaterials) restoreMaterialBase(slot, mat);
      for (const mat of cuffMaterials) restoreMaterialBase(slot, mat);
    }

    slot.group.position.y = isBroke ? -0.045 : 0;
    slot.group.rotation.x = isBroke ? 0.12 : 0;

    clearGroup(slot.wearableGroup);
    disposeSeatCardGuard(slot);
    if (isBroke) return;

    for (const item of equipped) {
      if (item.slot === "card_guard") continue;
      let prop: THREE.Group;
      if (item.slot === "headwear") {
        prop = createItemPropMesh(item.itemId, "worn");
        prop.position.set(0, 0.99, 0.01);
        prop.rotation.x = -0.06;
      } else if (item.slot === "eyewear") {
        prop = createItemPropMesh(item.itemId, "worn");
        prop.position.set(0, 0.815, 0.238);
      } else if (item.slot === "outerwear") {
        prop = createItemPropMesh(item.itemId, "worn");
        prop.position.set(0, 0.56, 0.04);
      } else if (item.slot === "wrist") {
        prop = createItemPropMesh(item.itemId, "worn");
        prop.position.set(-0.2, 0.145, 0.285);
      } else {
        continue;
      }
      slot.wearableGroup.add(prop);
    }

    const guards = equipped.filter((item) => item.slot === "card_guard");
    if (guards.length > 0 && slot.seatAnchorGroup) {
      const holder = new THREE.Group();
      holder.name = "seat-card-guard";
      holder.position.set(0, TABLE_TOP_Y + 0.012, 0.34);
      for (const item of guards) {
        holder.add(createItemPropMesh(item.itemId, "worn"));
      }
      slot.seatAnchorGroup.add(holder);
      slot.cardGuardGroup = holder;
    }
  }

  function refreshCamera(): void {
    const { pitch, yaw } = cameraState;
    const horizontal = Math.cos(pitch) * CAMERA_DISTANCE;
    camera.position.set(
      Math.sin(yaw) * horizontal,
      Math.sin(pitch) * CAMERA_DISTANCE + 0.32,
      Math.cos(yaw) * horizontal,
    );
    camera.lookAt(0, 0.2, 0);
    camera.updateMatrixWorld();
    heroRig.rotation.y = yaw;
    hand.visible = true;
  }

  function cardMesh(card: Table3DCard | undefined): THREE.Mesh {
    let material: THREE.MeshStandardMaterial;
    if (card) {
      const texture = trackRound(cardFaceTexture(card));
      material = new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.65,
      });
    } else {
      material = new THREE.MeshStandardMaterial({
        map: backTexture,
        roughness: 0.7,
      });
    }
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(CARD_W, CARD_H),
      material,
    );
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }

  function renderSeats(): void {
    for (const slot of avatarSlots.values()) {
      disposeSeatCardGuard(slot);
      slot.seatAnchorGroup = null;
    }
    clearGroup(seatGroup);
    clearGroup(plateGroup);
    seatAnchors.length = 0;
    visiblePlates.length = 0;
    renderedReservedRings = 0;
    const activeSeats = new Set<number>();
    for (const seat of model.seats) {
      // 每个座位都保留不可见锚点：空位不画牌子后，原名牌位置仍可点击选座。
      const anchor = new THREE.Object3D();
      anchor.name = `seat-anchor-${seat.seatIndex}`;
      anchor.position.set(seat.pose.x, 0.56, seat.pose.z);
      plateGroup.add(anchor);
      seatAnchors.push({ seatIndex: seat.seatIndex, anchor });
      // 本人座位不画模型与名牌：相机就在这个位置，避免自己挡住视野。
      if (seat.isMe) continue;
      const group = new THREE.Group();
      group.position.set(seat.pose.x, 0, seat.pose.z);
      group.rotation.y = seat.pose.rotationY;
      if (seat.userId) {
        // 角色模型（坐姿 chibi，GLB 骨骼资产）：按座号固定预设，加载中/失败用占位人偶。
        activeSeats.add(seat.seatIndex);
        const slot = getAvatarSlot(seat);
        slot.seatAnchorGroup = group;
        slot.lastSeat = seat;
        slot.group.position.set(
          seat.pose.x - Math.sin(seat.pose.rotationY) * HERO_OUTWARD_OFFSET,
          0,
          seat.pose.z - Math.cos(seat.pose.rotationY) * HERO_OUTWARD_OFFSET,
        );
        slot.group.rotation.y = seat.pose.rotationY;
        slot.folded = seat.folded;
        applySlotOpacity(slot);
        applySlotAppearance(slot, seat);
        // 他人牌背：只用计数，不含任何牌值（未授权的牌不下发到客户端）。
        if (seat.cardBacks > 0) {
          for (let i = 0; i < seat.cardBacks; i++) {
            const back = new THREE.Mesh(
              new THREE.PlaneGeometry(CARD_W * 0.82, CARD_H * 0.82),
              backMaterial,
            );
            back.rotation.x = -Math.PI / 2;
            back.position.set(
              (i - (seat.cardBacks - 1) / 2) * CARD_W * 0.9,
              TABLE_TOP_Y + 0.004,
              -0.42,
            );
            group.add(back);
          }
        }
      } else {
        // 空位照样占位：只画一圈淡环，不按在线人数重排。
        if (seat.reserved) renderedReservedRings += 1;
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.16, 0.008, 6, 28),
          new THREE.MeshStandardMaterial({
            color: seat.reserved ? 0x74efd1 : 0x4b5570,
            transparent: true,
            opacity: 0.8,
          }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = TABLE_TOP_Y;
        group.add(ring);
      }
      seatGroup.add(group);

      // 空位 / 预约位：不画文字名牌（F2），只保留上面的淡环（预约位 0x74efd1）。
      if (!seat.userId) continue;

      const texture = trackRound(plateTexture(seat));
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(0.52, 0.2),
        new THREE.MeshStandardMaterial({
          map: texture,
          transparent: true,
          roughness: 0.9,
        }),
      );
      // 名牌放在胸口高度（低于脸部与眼睛，不挡表情）
      plate.position.set(seat.pose.x, 0.56, seat.pose.z);
      plateGroup.add(plate);
      visiblePlates.push({ seatIndex: seat.seatIndex, plate });
    }
    // 空位/本人座位/换人后不再需要的角色槽：释放克隆并回收缓存
    for (const [seatIndex, slot] of [...avatarSlots]) {
      if (!activeSeats.has(seatIndex)) {
        disposeAvatarSlot(slot);
        avatarSlots.delete(seatIndex);
      }
    }
  }

  function addPlaqueAt(x: number, z: number, index: number): void {
    const mats = chipTierMaterials.get("plaque_100k");
    if (!mats) return;
    const baseY = TABLE_TOP_Y + 0.009 + index * 0.02;
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.155, 0.018, 0.092),
      mats.main,
    );
    base.position.set(x, baseY, z);
    chipGroup.add(base);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.006, 0.022),
      mats.trim,
    );
    band.position.set(x, baseY + 0.008, z);
    chipGroup.add(band);
    plaqueCount += 1;
  }

  function addRoundChipAt(
    tierKey: ChipTierKey,
    x: number,
    z: number,
    index: number,
  ): void {
    const mats = chipTierMaterials.get(tierKey);
    if (!mats) return;
    const chipY = TABLE_TOP_Y + 0.008 + index * 0.018;
    const chip = new THREE.Mesh(
      new THREE.CylinderGeometry(CHIP_RADIUS, CHIP_RADIUS, 0.016, 20),
      mats.main,
    );
    chip.position.set(x, chipY, z);
    chipGroup.add(chip);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(CHIP_RADIUS * 0.82, 0.007, 6, 20),
      mats.trim,
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(x, chipY + 0.006, z);
    chipGroup.add(rim);
    chipMeshCount += 1;
  }

  function renderChips(): void {
    clearGroup(chipGroup);
    plaqueCount = 0;
    chipMeshCount = 0;
    const potBuckets = decomposeChips(model.pot, {
      maxPlaques: 6,
      maxPerChipStack: 10,
    });
    potBuckets.forEach((bucket, col) => {
      const x = 0.36 + col * 0.145;
      const z = -0.56;
      for (let i = 0; i < bucket.count; i++) {
        if (bucket.tier.isPlaque) addPlaqueAt(x, z, i);
        else addRoundChipAt(bucket.tier.key, x, z, i);
      }
    });
    for (const seat of model.seats) {
      if (!seat.userId || seat.bet <= 0) continue;
      const buckets = decomposeChips(seat.bet, {
        maxPlaques: 3,
        maxPerChipStack: 8,
      });
      const baseX = seat.pose.x * 0.62;
      const baseZ = seat.pose.z * 0.62;
      buckets.forEach((bucket, idx) => {
        const offset =
          buckets.length > 1 ? (idx - (buckets.length - 1) / 2) * 0.08 : 0;
        const x = baseX + offset;
        for (let i = 0; i < bucket.count; i++) {
          if (bucket.tier.isPlaque) addPlaqueAt(x, baseZ, i);
          else addRoundChipAt(bucket.tier.key, x, baseZ, i);
        }
      });
    }
  }

  function renderPledgedItems(): void {
    clearGroup(pledgeGroup);
    potPledgedPropCount = 0;
    reclaimablePotCount = 0;
    const items = [...(model.pledgedItems ?? [])]
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
    if (items.length === 0) return;
    const positions: { x: number; z: number }[] = [];
    if (items.length <= 4) {
      const n = items.length;
      for (let i = 0; i < n; i++) {
        const ratio = n === 1 ? 0.5 : i / (n - 1);
        const t = n === 1 ? 0 : ratio * 2 - 1;
        positions.push({
          x: -0.74 + ratio * 0.76,
          z: -0.5 + Math.abs(t) * 0.06,
        });
      }
    } else {
      const placeRow = (count: number, z: number) => {
        for (let i = 0; i < count; i++) {
          const ratio = count === 1 ? 0.5 : i / (count - 1);
          positions.push({ x: -0.78 + ratio * 0.82, z });
        }
      };
      placeRow(4, -0.4);
      placeRow(items.length - 4, -0.64);
    }

    items.forEach((item, index) => {
      const pos = positions[index];
      const holder = new THREE.Group();
      holder.position.set(pos.x, 0, pos.z);
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.086, 0.092, 0.01, 20),
        new THREE.MeshStandardMaterial({ color: 0x1e1c2e, roughness: 0.85 }),
      );
      base.position.set(0, TABLE_TOP_Y + 0.005, 0);
      holder.add(base);
      const isReclaimable =
        !!item.originalOwnerId &&
        item.originalOwnerId === model.myUserId &&
        item.pledgedByUserId !== model.myUserId;
      const ringMat = isReclaimable
        ? new THREE.MeshStandardMaterial({
            color: 0x74efd1,
            emissive: 0x2b8f7a,
            emissiveIntensity: 0.7,
          })
        : new THREE.MeshStandardMaterial({
            color: 0xd8b678,
            metalness: 0.65,
            roughness: 0.35,
          });
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.088, 0.005, 8, 24),
        ringMat,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, TABLE_TOP_Y + 0.011, 0);
      holder.add(ring);
      if (isReclaimable) reclaimablePotCount += 1;
      const prop = createItemPropMesh(item.itemId, "pot");
      prop.position.set(0, TABLE_TOP_Y + 0.012, 0);
      prop.rotation.y = 0.25;
      holder.add(prop);
      potPledgedPropCount += 1;
      pledgeGroup.add(holder);
    });
  }

  function renderCards(): void {
    clearGroup(community);
    clearGroup(heroGroup);
    const slotGap = CARD_W + 0.05;
    for (let i = 0; i < 5; i++) {
      const mesh = cardMesh(model.communityCards[i]);
      mesh.position.set((i - 2) * slotGap, 0, 0);
      community.add(mesh);
    }
    const hero =
      model.mySeatIndex === null
        ? null
        : model.seats.find((seat) => seat.seatIndex === model.mySeatIndex);
    const cards = hero?.cards ?? [];
    for (let i = 0; i < 2; i++) {
      const mesh = cardMesh(cards[i]);
      mesh.rotation.z = (i === 0 ? -1 : 1) * 0.12;
      mesh.position.set((i - 0.5) * (CARD_W + 0.04), 0, 0);
      heroGroup.add(mesh);
    }
  }

  function renderHeroAppearance(hero: Table3DSeat | null): void {
    clearGroup(heroPropGroup);
    handCuffMaterial.roughness = 0.85;
    handCuffMaterial.metalness = 0;
    if (!hero) return;
    if (hero.isBroke) {
      handCuffMaterial.color.setHex(BROKE_OUTFIT_STYLE.cuff);
      handCuffMaterial.roughness = BROKE_OUTFIT_STYLE.roughness;
      return;
    }
    const outer = hero.equippedItems?.find(
      (item) => item.slot === "outerwear",
    );
    const outerStyle = outer ? outerwearStyleForItem(outer.itemId) : null;
    if (outerStyle) {
      handCuffMaterial.color.setHex(outerStyle.cuff);
      handCuffMaterial.roughness = outerStyle.roughness;
    }
    for (const item of hero.equippedItems ?? []) {
      if (item.slot === "card_guard") {
        const guard = createItemPropMesh(item.itemId, "worn");
        guard.position.set(
          0.29,
          TABLE_TOP_Y + 0.008,
          TABLE_HALF_B - 0.78,
        );
        heroPropGroup.add(guard);
      } else if (item.slot === "wrist") {
        const watch = createItemPropMesh(item.itemId, "worn");
        watch.position.set(-0.36, TABLE_TOP_Y + 0.088, 1.02 + 0.105);
        watch.rotation.y = Math.PI / 2;
        heroPropGroup.add(watch);
      }
    }
  }

  function rebuild(): void {
    // 全量重建前先回收上一轮的贴图，否则每个快照都会永久留下一批 GPU 贴图。
    releaseRoundTextures();
    // 第一人称手部继承本人座位预设的肤色与袖口颜色（与第三人称同套外观）。
    const heroPreset =
      model.mySeatIndex === null
        ? avatarPresetById("generic")
        : avatarPresetForSeat(model.mySeatIndex);
    handSkinMaterial.color.set(heroPreset.palette.skin);
    handCuffMaterial.color.set(heroPreset.palette.cuff);
    handCuffMaterial.roughness = 0.85;
    handCuffMaterial.metalness = 0;
    renderSeats();
    renderChips();
    renderPledgedItems();
    renderCards();
    const hero =
      model.mySeatIndex === null
        ? null
        : (model.seats.find(
            (seat) => seat.seatIndex === model.mySeatIndex,
          ) ?? null);
    renderHeroAppearance(hero);
    refreshCamera();
  }

  function billboardPlates(): void {
    for (const entry of visiblePlates) {
      entry.plate.lookAt(camera.position);
    }
  }

  rebuild();

  const onContextLost = () => options.onContextLost();
  canvas.addEventListener("webglcontextlost", onContextLost, false);

  return {
    update(next: Table3DModel) {
      model = next;
      rebuild();
    },
    setCamera(next: Table3DCameraState) {
      cameraState = next;
      refreshCamera();
    },
    hitAnchors(): SeatAnchor[] {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      const vector = new THREE.Vector3();
      return seatAnchors.map((entry) => {
        entry.anchor.getWorldPosition(vector);
        vector.project(camera);
        return {
          seatIndex: entry.seatIndex,
          x: ((vector.x + 1) / 2) * rect.width,
          y: ((1 - vector.y) / 2) * rect.height,
          radius: 46,
        };
      });
    },
    resize(width: number, height: number) {
      const w = Math.max(1, Math.floor(width));
      const h = Math.max(1, Math.floor(height));
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // 窄屏（竖屏）加大竖直视角，避免左右玩家被裁出画面。
      camera.fov =
        camera.aspect >= 1
          ? CAMERA_FOV
          : Math.min(76, CAMERA_FOV + (1 - camera.aspect) * 26);
      camera.updateProjectionMatrix();
      refreshCamera();
    },
    render() {
      billboardPlates();
      renderer.render(scene, camera);
    },
    textureStats() {
      return {
        roundLive: roundTextures.length,
        roundCreated,
        roundDisposed,
        sharedLive: sharedTextures.length,
        sharedCreated: sharedTextures.length + sharedDisposed,
        sharedDisposed,
      };
    },
    avatarStats(): Table3DAvatarStats {
      const store = getAvatarStoreStats();
      let loadedSeats = 0;
      let placeholderSeats = 0;
      let failedSeats = 0;
      const presetBySeat: Record<number, string> = {};
      for (const slot of avatarSlots.values()) {
        presetBySeat[slot.seatIndex] = slot.presetId;
        if (slot.state === "ready") {
          loadedSeats += 1;
        } else {
          placeholderSeats += 1;
          if (slot.state === "failed") failedSeats += 1;
        }
      }
      return {
        requests: store.requests,
        loads: store.loads,
        failures: store.failures,
        activeClones: store.activeClones,
        cachedEntries: store.cachedEntries,
        loadingEntries: store.loadingEntries,
        failedEntries: store.failedEntries,
        loadedSeats,
        placeholderSeats,
        failedSeats,
        presetBySeat,
        disposedGeometries: store.disposedGeometries,
        disposedMaterials: store.disposedMaterials,
        disposedTextures: store.disposedTextures,
        disposedSkeletons: store.disposedSkeletons,
      };
    },
    labelStats(): Table3DLabelStats {
      return {
        occupiedSeats: model.seats.filter((seat) => !!seat.userId).length,
        renderedPlates: visiblePlates.length,
        // 空位/预约位在 renderSeats 中直接 continue，从不创建文字名牌（F2）。
        emptySeatPlates: 0,
        reservedSeats: renderedReservedRings,
        anchors: seatAnchors.length,
      };
    },
    economy3DStats(): Table3DEconomyStats {
      let wornPropCount = heroPropGroup.children.length;
      for (const slot of avatarSlots.values()) {
        wornPropCount += slot.wearableGroup.children.length;
        if (slot.cardGuardGroup) {
          wornPropCount += slot.cardGuardGroup.children.length;
        }
      }
      return {
        wornPropCount,
        potPledgedPropCount,
        reclaimablePotCount,
        brokeSeatCount: model.seats.filter(
          (seat) => !!seat.userId && seat.isBroke === true,
        ).length,
        plaqueCount,
        chipMeshCount,
      };
    },
    dispose() {
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onContextLost, false);
      for (const slot of [...avatarSlots.values()]) disposeAvatarSlot(slot);
      avatarSlots.clear();
      clearGroup(community);
      clearGroup(heroGroup);
      clearGroup(heroPropGroup);
      clearGroup(seatGroup);
      clearGroup(plateGroup);
      clearGroup(pledgeGroup);
      clearGroup(chipGroup);
      releaseRoundTextures();
      for (const texture of sharedTextures) {
        texture.dispose();
        sharedDisposed += 1;
      }
      sharedTextures.length = 0;
      root.remove(envGroup);
      disposeNode(envGroup, sharedMaterials);
      railMaterial.dispose();
      handSkinMaterial.dispose();
      handCuffMaterial.dispose();
      for (const material of sharedMaterials) material.dispose();
      sharedMaterials.clear();
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
