import * as THREE from "three";
import { SUIT_SYMBOLS } from "../utils/cards";
import {
  CAMERA_DISTANCE,
  CAMERA_FOV,
  TABLE_HALF_A,
  TABLE_HALF_B,
} from "./layout";
import type {
  SeatAnchor,
  Table3DCameraState,
  Table3DCard,
  Table3DModel,
  Table3DSceneHandle,
  Table3DSceneOptions,
  Table3DSeat,
} from "./types";

// 本地原创简模：几何与纹理全部运行时生成，无外部资源、无网络请求。
// 本模块只负责“按快照显示”，不持有房间状态，也不发送任何消息。

const FELT_COLOR = 0x136458;
const FELT_EDGE = 0x042a2b;
const RAIL_COLOR = 0x2b1d16;
const RAIL_TRIM = 0xd8b678;
const TABLE_TOP_Y = 0.06;
const CARD_W = 0.21;
const CARD_H = 0.292;
const CHIP_RADIUS = 0.058;
const SEAT_COLORS = [
  0x8fa4bd, 0xa9bfa4, 0xc6b3a3, 0xb6acc7, 0xc2bb9f, 0x9fb6ba,
];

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
    ctx.fillStyle = seat.userId
      ? "rgba(16, 20, 34, 0.86)"
      : "rgba(16, 20, 34, 0.45)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = seat.isCurrent ? "#74efd1" : "#4b5570";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = seat.isMe ? "#ffcf74" : "#f4efe4";
    ctx.font = "bold 54px system-ui, sans-serif";
    ctx.fillText((seat.username ?? "空位").slice(0, 8), 24, 60);
    ctx.fillStyle = "#d7dfef";
    ctx.font = "44px system-ui, sans-serif";
    ctx.fillText(seat.userId ? String(seat.chips) : "—", 24, 130);
    const badges: string[] = [];
    if (seat.isDealer) badges.push("D");
    if (seat.folded) badges.push("弃牌");
    if (seat.allIn) badges.push("全下");
    if (seat.isWinner) badges.push("赢家");
    if (seat.isCurrent) badges.push("思考中");
    if (seat.reserved) badges.push("待入座");
    if (seat.pendingLeave) badges.push("本手后离场");
    if (seat.autoManaged) badges.push("托管");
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
      ctx.fillText(`下注 ${seat.bet}`, canvas.width - 24, 130);
    }
  }
  return toTexture(canvas);
}

/**
 * 只释放几何与材质；贴图按生命周期分组释放：
 * 每轮重建的贴图由 `releaseRoundTextures()` 回收，跨轮共享的牌背贴图只在整体 dispose 时释放。
 */
function disposeNode(node: THREE.Object3D): void {
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    const list = Array.isArray(material)
      ? material
      : material
        ? [material]
        : [];
    for (const item of list) item.dispose();
  });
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
  scene.fog = new THREE.Fog(0x19182b, 6.5, 13);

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

  const root = new THREE.Group();
  scene.add(root);

  // 贴图分两组：每轮重建创建的（卡面/名牌）与跨轮共享的（牌背）。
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
   * 跨轮共享的牌背贴图与 chipMaterials 不在这里处理，避免每次重建抖动。
   */
  function releaseRoundTextures(): void {
    for (const texture of roundTextures) {
      texture.dispose();
      roundDisposed += 1;
    }
    roundTextures.length = 0;
  }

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

  // 桌沿上的一条细金线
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
  const seatGroup = new THREE.Group();
  root.add(seatGroup);
  const plateGroup = new THREE.Group();
  root.add(plateGroup);
  const chipGroup = new THREE.Group();
  root.add(chipGroup);

  // 本人手部（本地原创简模：手掌 + 四指）
  const handMaterial = new THREE.MeshStandardMaterial({
    color: 0xc99a72,
    roughness: 0.85,
  });
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.05, 0.18),
    handMaterial,
  );
  palm.position.set(0, TABLE_TOP_Y + 0.06, 0);
  hand.add(palm);
  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.026, 0.09, 4, 8),
      handMaterial,
    );
    finger.rotation.x = Math.PI / 2;
    finger.position.set(-0.095 + i * 0.065, TABLE_TOP_Y + 0.072, -0.085);
    hand.add(finger);
  }
  // 手放在牌的外侧（离相机更近，屏幕更靠下），看牌时不遮住底牌牌面。
  hand.position.set(0, 0, TABLE_HALF_B - 0.24);
  heroRig.add(hand);

  const chipMaterials = [0xd64b3f, 0xe8c46a, 0x4c7fbf, 0xdfe3ea].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
  );

  const seatMeshes: {
    seatIndex: number;
    plate: THREE.Mesh;
  }[] = [];

  let model: Table3DModel = options.model;
  let cameraState: Table3DCameraState = { yaw: 0, pitch: 0.36 };

  function clearGroup(group: THREE.Group): void {
    for (const child of [...group.children]) {
      group.remove(child);
      disposeNode(child);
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
    clearGroup(seatGroup);
    clearGroup(plateGroup);
    seatMeshes.length = 0;
    for (const seat of model.seats) {
      // 本人座位不画模型与名牌：相机就在这个位置，避免自己挡住视野。
      if (seat.isMe) continue;
      const group = new THREE.Group();
      group.position.set(seat.pose.x, 0, seat.pose.z);
      group.rotation.y = seat.pose.rotationY;
      if (seat.userId) {
        const body = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.16, 0.3, 6, 12),
          new THREE.MeshStandardMaterial({
            color: SEAT_COLORS[seat.seatIndex % SEAT_COLORS.length],
            roughness: 0.8,
            transparent: seat.folded,
            opacity: seat.folded ? 0.45 : 1,
          }),
        );
        body.position.y = 0.36;
        group.add(body);
        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.115, 20, 16),
          new THREE.MeshStandardMaterial({ color: 0x2a2431, roughness: 0.9 }),
        );
        head.position.y = 0.66;
        group.add(head);
        if (seat.isMe) {
          const marker = new THREE.Mesh(
            new THREE.TorusGeometry(0.2, 0.012, 6, 32),
            new THREE.MeshStandardMaterial({ color: 0xffcf74 }),
          );
          marker.rotation.x = Math.PI / 2;
          marker.position.y = 0.02;
          group.add(marker);
        }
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

      const texture = trackRound(plateTexture(seat));
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(0.52, 0.2),
        new THREE.MeshStandardMaterial({
          map: texture,
          transparent: true,
          roughness: 0.9,
        }),
      );
      plate.position.set(seat.pose.x, 0.74, seat.pose.z);
      plateGroup.add(plate);
      seatMeshes.push({ seatIndex: seat.seatIndex, plate });
    }
  }

  function renderChips(): void {
    clearGroup(chipGroup);
    const potStack = Math.min(18, Math.max(0, Math.round(model.pot / 50)));
    for (let i = 0; i < potStack; i++) {
      const chip = new THREE.Mesh(
        new THREE.CylinderGeometry(CHIP_RADIUS, CHIP_RADIUS, 0.016, 20),
        chipMaterials[i % chipMaterials.length],
      );
      chip.position.set(
        0.28 + (i % 3) * 0.02,
        TABLE_TOP_Y + 0.01 + i * 0.017,
        -0.62,
      );
      chipGroup.add(chip);
    }
    for (const seat of model.seats) {
      if (!seat.userId || seat.bet <= 0) continue;
      const count = Math.min(10, Math.max(1, Math.round(seat.bet / 25)));
      for (let i = 0; i < count; i++) {
        const chip = new THREE.Mesh(
          new THREE.CylinderGeometry(CHIP_RADIUS, CHIP_RADIUS, 0.016, 20),
          chipMaterials[(seat.seatIndex + i) % chipMaterials.length],
        );
        chip.position.set(
          seat.pose.x * 0.62,
          TABLE_TOP_Y + 0.01 + i * 0.017,
          seat.pose.z * 0.62,
        );
        chipGroup.add(chip);
      }
    }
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

  function rebuild(): void {
    // 全量重建前先回收上一轮的贴图，否则每个快照都会永久留下一批 GPU 贴图。
    releaseRoundTextures();
    renderSeats();
    renderChips();
    renderCards();
    refreshCamera();
  }

  function billboardPlates(): void {
    for (const entry of seatMeshes) {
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
      return seatMeshes.map((entry) => {
        entry.plate.getWorldPosition(vector);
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
    dispose() {
      canvas.removeEventListener("webglcontextlost", onContextLost, false);
      clearGroup(community);
      clearGroup(heroGroup);
      clearGroup(seatGroup);
      clearGroup(plateGroup);
      clearGroup(chipGroup);
      releaseRoundTextures();
      for (const texture of sharedTextures) {
        texture.dispose();
        sharedDisposed += 1;
      }
      sharedTextures.length = 0;
      railMaterial.dispose();
      handMaterial.dispose();
      for (const material of chipMaterials) material.dispose();
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
