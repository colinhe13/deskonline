import * as THREE from "three";
import type { ItemSlot } from "../stores/economy";
import {
  AVATAR_SETBACK,
  CAMERA_FOV,
  CAMERA_PITCH_BASE,
  CAMERA_PITCH_PEEK,
} from "./layout";
import { MAX_DOWN_TILT, tableFrame } from "./camera";
import { heroSeat } from "./model";
import { cardBackTexture, cardFaceTexture, plateTexture } from "./artwork";
import { mesh, oval, finish, cylinder, buildLounge } from "./lounge";
import { playerHand, playerTorso, bendCard } from "./hero";
import {
  createCashScene,
  potCenter,
  reservePoint,
  AWARD_START,
  AWARD_END,
} from "./cashScene";
import { displayPledge, pledgeLayout } from "./pledges";
import { projectBets } from "./betLabels";
import { createStacks } from "./stacks";
import {
  smooth,
  continuous,
  payoutRoutes,
  cashPushed,
  checked,
} from "./motion";
import {
  coatColor,
  tableItem,
  wearable,
  disposeProps,
  dress,
  animateAvatar,
  type AvatarMotion,
} from "./wardrobe";
import {
  avatarAssetUrl,
  avatarPresetById,
  avatarPresetForHair,
  type AvatarPresetDef,
} from "./avatars";
import {
  getAvatarStoreStats,
  subscribeAvatar,
  type AvatarLease,
} from "./avatarAssets";
import type {
  BetLabel,
  SeatAnchor,
  Table3DAvatarStats,
  Table3DCameraState,
  Table3DCard,
  Table3DLabelStats,
  Table3DModel,
  Table3DSceneHandle,
  Table3DSceneOptions,
  Table3DSeat,
} from "./types";

// 本地原创资产：GLB 角色由 web/scripts/table3d/build-avatars.mjs 生成；
// 环境贴图（海湾天际线 / 桌面印字）运行时用 Canvas 烘焙并只创建一次。
// 本模块只负责“按快照显示”，不持有房间状态，也不发送任何消息。

const CARD_W = 0.21,
  CARD_H = 0.292;

// 纸牌由圆角正面、极薄切边和翻转时的独立牌背组成。UV 按整张纸的尺寸映射。
function cardGeometry(back = false, border = 0) {
  const w = CARD_W / 2 + border,
    h = CARD_H / 2 + border,
    r = 0.0105 + border;
  const path = new THREE.Shape();
  path.moveTo(-w + r, -h);
  path.lineTo(w - r, -h);
  path.quadraticCurveTo(w, -h, w, -h + r);
  path.lineTo(w, h - r);
  path.quadraticCurveTo(w, h, w - r, h);
  path.lineTo(-w + r, h);
  path.quadraticCurveTo(-w, h, -w, h - r);
  path.lineTo(-w, -h + r);
  path.quadraticCurveTo(-w, -h, -w + r, -h);
  const geometry = new THREE.ShapeGeometry(path, 4);
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++)
    uv.setXY(
      i,
      0.5 + position.getX(i) / (2 * w),
      0.5 + position.getY(i) / (2 * h),
    );
  if (back) return geometry.translate(0, 0, -0.001);
  if (border) return geometry;
  // 同一材质绘制切边，避免给每张牌增加绘制批次。
  const n = position.count,
    indices = Array.from(geometry.index!.array);
  const xyz = Array.from(position.array),
    coords = Array.from(uv.array);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    xyz.push(position.getX(i), position.getY(i), -0.001);
    coords.push(uv.getX(i), uv.getY(i));
    indices.push(i, j, i + n, j, j + n, i + n);
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(coords, 2));
  geometry.setIndex(indices);
  geometry.deleteAttribute("normal");
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * 只释放几何与材质；贴图按生命周期分组释放：
 * 每轮重建的贴图由 `releaseRoundTextures()` 回收，跨轮共享的牌背/环境贴图只在整体 dispose 时释放。
 */
function disposeNode(node: THREE.Object3D): void {
  node.traverse((child) => {
    if (child.userData.sharedStack) return;
    const mesh = child as THREE.Mesh;
    if (!mesh.geometry?.userData.sharedCard) mesh.geometry?.dispose();
    const material = mesh.material;
    const list = Array.isArray(material)
      ? material
      : material
        ? [material]
        : [];
    for (const item of list) item.dispose();
  });
}

interface AvatarSlot extends AvatarMotion {
  seatIndex: number;
  presetId: string;
  group: THREE.Group;
  placeholder: THREE.Group | null;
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
  renderer.setClearColor(0xa1e5fc, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa1e5fc);
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.025, 40);
  camera.rotation.order = "YXZ";
  scene.add(new THREE.HemisphereLight(0xf1fbff, 0xffeddf, 1.83));
  function sun(
    color: number,
    intensity: number,
    x: number,
    y: number,
    z: number,
  ) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    scene.add(light);
    return light;
  }
  const key = sun(0xfff1da, 2.1, -2.8, 5, 2);
  sun(0x9be8ff, 1.92, 3, 2, -4);
  sun(0xffbb83, 1.22, -2, 1, -4);
  if (renderer.shadowMap && window.innerWidth >= 900) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    key.castShadow = true;
    Object.assign(key.shadow.camera, {
      left: -3,
      right: 3,
      bottom: -3,
      top: 3,
      near: 0.2,
      far: 12,
    });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.00028;
    key.shadow.normalBias = 0.004;
  }
  const root = new THREE.Group();
  scene.add(root);
  const roundTextures: THREE.Texture[] = [];
  const sharedTextures: THREE.Texture[] = [];
  let roundCreated = 0,
    roundDisposed = 0,
    sharedDisposed = 0;
  function trackRound(texture: THREE.CanvasTexture) {
    roundTextures.push(texture);
    roundCreated++;
    return texture;
  }
  function releaseRoundTextures() {
    for (const map of roundTextures) {
      map.dispose();
      roundDisposed++;
    }
    roundTextures.length = 0;
  }
  buildLounge(root, sharedTextures);
  const stacks = createStacks(sharedTextures);
  const cash = createCashScene(stacks);
  let cachedBets: BetLabel[] | undefined;
  const pledgePositions = new Map<string, THREE.Vector3>();
  root.add(cash.root);
  const backTexture = cardBackTexture();
  sharedTextures.push(backTexture);
  const community = new THREE.Group(),
    heroGroup = new THREE.Group(),
    seatGroup = new THREE.Group(),
    plateGroup = new THREE.Group(),
    chipGroup = new THREE.Group();
  const watchBand = new THREE.Group();
  const left = playerHand(-1),
    right = playerHand(1);
  left.root.add(watchBand);
  const body = playerTorso(left.coat, left.cuff);
  root.add(body);
  root.add(
    community,
    heroGroup,
    seatGroup,
    plateGroup,
    chipGroup,
    left.root,
    right.root,
  );
  // 试穿沿用这张桌的灯光、模型缓存与渲染器，独立机位不改动玩家视角。
  const portrait = new THREE.PerspectiveCamera(46, 1, 0.025, 40);
  const fittingProps = new THREE.Group();
  root.add(fittingProps);
  let fitting: AvatarSlot | undefined;
  let focus: ItemSlot | undefined;
  function preview(seat: Table3DSeat | null, slot?: ItemSlot) {
    focus = slot;
    clearGroup(fittingProps);
    if (!seat || !seat.isMe || seat.userId !== heroSeat(model)?.userId) {
      if (fitting) {
        disposeAvatarSlot(fitting);
        avatarSlots.delete(fitting.seatIndex);
        fitting = undefined;
      }
      return;
    }
    fitting = getAvatarSlot(seat);
    fitting.group.position.set(0, 0, -1.717);
    fitting.seat = { ...seat, pose: { x: 0, z: -1.53, rotationY: 0 } };
    dress(fitting);
    const guard = seat.equippedItems?.find((i) => i.slot === "card_guard");
    if (guard) {
      const prop = tableItem(guard);
      prop.position.set(0, 0.012, -1.038);
      fittingProps.add(prop);
    }
    const back = cardMesh();
    back.position.set(0, 0.008, -1.038);
    fittingProps.add(back);
  }
  function framePortrait() {
    const stacked = window.matchMedia?.(
      "(max-width:740px) and (orientation:portrait)",
    )?.matches;
    const area = stacked ? 0.53 : 1;
    portrait.position.set(
      0,
      0.95,
      -1.717 +
        Math.max(2.48 / area, 1.65 / (camera.aspect * (stacked ? 1 : 0.57))),
    );
    portrait.lookAt(0, 0.55, -1.717);
    // 查看压牌器时将镜头移至牌背上方，保持牌桌上的实际物品尺寸。
    if (focus === "card_guard") {
      const distance = Math.max(
        0.48 / area,
        0.36 / (camera.aspect * (stacked ? 1 : 0.57)),
      );
      portrait.position.set(0, distance * 0.65, -1.038 + distance * 0.76);
      portrait.lookAt(0, 0.055, -1.038);
    }
    portrait.setViewOffset(
      width,
      height,
      stacked ? 0 : width * 0.192,
      stacked ? height * 0.235 : 0,
      width,
      height,
    );
  }
  const heroSurfaces: THREE.Mesh<THREE.PlaneGeometry>[] = [];
  const seatAnchors: { seatIndex: number; anchor: THREE.Object3D }[] = [];
  const visiblePlates: {
    seatIndex: number;
    plate: THREE.Mesh;
    anchor: THREE.Object3D;
    map: THREE.CanvasTexture;
  }[] = [];
  let renderedReservedRings = 0;
  let disposed = false,
    model = options.model;
  let cameraState: Table3DCameraState = { yaw: 0, pitch: CAMERA_PITCH_BASE };
  const reduced =
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
  let phonePortrait = false;
  let dip = 0,
    overview = 0;
  let peek = 0,
    previousFrame = performance.now(),
    height = 720,
    width = 1280;
  const motions: ((elapsed: number) => void)[] = [];
  let changedAt = 0;
  // ---- 角色挂载槽：按账号发型选择预设，加载中/失败用占位人偶兜底 ----
  const avatarGroup = new THREE.Group();
  root.add(avatarGroup);
  const avatarSlots = new Map<number, AvatarSlot>();
  let avatarTokenSeq = 0;

  function disposePlaceholder(slot: AvatarSlot): void {
    if (!slot.placeholder) return;
    const placeholder = slot.placeholder;
    slot.placeholder = null;
    placeholder.removeFromParent();
    disposeNode(placeholder);
  }

  function createPlaceholder(preset: AvatarPresetDef) {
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
    return group;
  }

  function disposeAvatarSlot(slot: AvatarSlot): void {
    slot.cancel?.();
    slot.cancel = null;
    slot.undoDress?.();
    slot.lease?.release();
    slot.lease = null;
    slot.group.removeFromParent();
    disposePlaceholder(slot);
  }

  function getAvatarSlot(seat: Table3DSeat): AvatarSlot {
    const preset = avatarPresetForHair(seat.avatar?.hair, seat.avatar?.gender);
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
    group.add(placeholder);
    const token = ++avatarTokenSeq;
    const seatIndex = seat.seatIndex;
    const created: AvatarSlot = {
      seatIndex,
      seat,
      reach: 0,
      tap: 0,
      foldProgress: 1,
      presetId: preset.id,
      group,
      placeholder: placeholder,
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
      dress(current);
    });
    if (!settled) created.cancel = cancel;
    return created;
  }

  function clearGroup(group: THREE.Group): void {
    for (const child of [...group.children]) {
      group.remove(child);
      disposeNode(child);
    }
  }

  // 按住看牌时先回到座位正前方，松开后恢复原来的取景和方位。
  function refreshCamera() {
    cachedBets = undefined;
    const spectator = model.mySeatIndex === null;
    const close = smooth(peek);
    const frame = tableFrame(
      camera.aspect,
      model.maxPlayers,
      spectator,
      overview,
      cameraState.yaw,
    );
    // 竖屏四人桌的镜头最远。复用全景留给五张牌的空位，翻牌背面、阴影随牌组缩放。
    const wide = spectator ? 1 : overview;
    // 九人桌的默认朝向略偏左。窄长屏下给最右一张牌保留边距，转头时不重新缩放。
    let boardBoost = 0;
    if (phonePortrait) {
      if (model.maxPlayers === 4) boardBoost = 0.28;
      else if (model.maxPlayers === 9)
        boardBoost = THREE.MathUtils.clamp(camera.aspect - 0.79, 0.01, 0.11);
      else boardBoost = 0.1;
    }
    community.scale.setScalar(
      1 + (boardBoost + (0.28 - boardBoost) * wide) * (1 - close),
    );
    // 身体固定在眼位后方，低头时自然看到衣领，避免躯干随俯仰滑动。
    if (!spectator && !overview) body.position.z = frame.z + 0.23;
    const yaw = frame.yaw * (1 - close);
    const mix = (base: number, target: number) =>
      base + (target - base) * close;
    const fov = mix(
      frame.fov,
      Math.min(78, CAMERA_FOV + Math.max(0, 1 - camera.aspect) * 30),
    );
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const pitch = cameraState.tilt ?? 0;
    // 眼位固定后，低头的最大角度按指尖方向和可见画幅计算，保留双手和桌沿。
    const fingers = Math.atan2(frame.y - 0.119, frame.z - 1.32);
    const downScale = Math.min(
      0.78,
      (fingers +
        THREE.MathUtils.degToRad(frame.fov) * 0.31 -
        CAMERA_PITCH_BASE) /
        MAX_DOWN_TILT,
    );
    const tilt = pitch * (pitch > 0 ? downScale : 1) * (1 - wide);
    // 自由抬头、低头与左右转动共用固定眼位。只有主动看牌才推近镜头。
    camera.position.set(
      mix(frame.x, 0),
      mix(frame.y, 1.095),
      mix(frame.z, 1.82),
    );
    // 很矮的竖屏把视线略抬起，让额头与顶部名签分离。保持眼高与全景构图。
    const lift =
      phonePortrait && !spectator
        ? THREE.MathUtils.clamp((305 - height) / 1000, 0, 0.11) * (1 - wide)
        : 0;
    camera.rotation.set(
      -mix(frame.pitch - lift + tilt, CAMERA_PITCH_PEEK) -
        dip * 0.125 * (1 - close) * Math.max(0, 1 - 2 * Math.abs(yaw)),
      -yaw,
      0,
    );
    camera.updateMatrixWorld();
  }

  // 同桌平放的牌共享几何，只有会弯曲的本人手牌使用独立网格。
  const paper = cardGeometry(),
    reverse = cardGeometry(true),
    highlight = cardGeometry(false, 0.009);
  for (const geometry of [paper, reverse, highlight])
    geometry.userData.sharedCard = true;
  function cardMesh(card?: Table3DCard, back = false) {
    const mat = new THREE.MeshBasicMaterial({
      map: card ? trackRound(cardFaceTexture(card)) : backTexture,
      alphaTest: 0.45,
      side: back ? THREE.BackSide : THREE.FrontSide,
    });
    const obj = new THREE.Mesh(back ? reverse : paper, mat);
    obj.rotation.x = -Math.PI / 2;
    return obj;
  }

  // 换手时只带走上一手实际可见的牌。盖着的手牌不读取牌值。
  function collectCards() {
    const pile = new THREE.Group();
    pile.name = "muck";
    const moving: { obj: THREE.Mesh; card?: Table3DCard }[] = [];
    for (const parent of [community, seatGroup, heroGroup])
      parent.traverseVisible((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (
          obj.userData.publicFace ||
          obj.name === "private-back" ||
          (obj.userData.dealIndex !== undefined && obj.name !== "private-face")
        ) {
          moving.push({ obj, card: obj.userData.publicFace });
        }
      });
    // 在旧材质释放前，把位置、方向和可公开的牌值拷贝出来。
    const source = moving.map(({ obj, card }) => ({
      pos:
        obj.name === "private-back"
          ? obj.localToWorld(new THREE.Vector3(0, 0, 0.146))
          : obj.getWorldPosition(new THREE.Vector3()),
      size: obj.getWorldScale(new THREE.Vector3()).x,
      rotation: obj.name === "private-back" ? 0 : obj.rotation.z,
      yaw: obj.name === "private-back" || card ? 0 : obj.parent!.rotation.y,
      card,
    }));
    return () => {
      heroGroup.add(pile);
      source.forEach(({ pos, size, rotation, yaw, card }, i) => {
        const mesh = cardMesh(card);
        const back = card ? cardMesh(undefined, true) : undefined;
        pile.add(mesh);
        if (back) pile.add(back);
        const point = new THREE.Vector3(-0.78, 0.03 + i * 0.002, -0.26);
        motions.push((ms) => {
          const t = smooth((ms - 3 * i) / 330);
          mesh.position.lerpVectors(pos, point, t);
          mesh.position.y += (card ? 0.19 : 0.06) * Math.sin(t * Math.PI);
          mesh.rotation.set(
            -Math.PI / 2 + (card ? Math.PI * t : 0),
            yaw * (1 - t),
            rotation * (1 - t),
            "YXZ",
          );
          mesh.scale.setScalar(
            (size + (0.9 - size) * t) * (1 - smooth((ms - 408) / 72)),
          );
          if (back) {
            back.position.copy(mesh.position);
            back.quaternion.copy(mesh.quaternion);
            back.scale.copy(mesh.scale);
          }
          pile.visible = ms < 480;
        });
      });
    };
  }

  // 只在原桌连续开出下一手时发牌。两圈依座次从小盲开始，不向前端补造任何牌值。
  function deal(delay = 0) {
    const seats = model.seats.filter(
      (s) =>
        s.userId && (s.cardBacks === 2 || (s.isMe && s.cards.length === 2)),
    );
    const first = seats.findIndex((s) => s.isSmallBlind);
    const dealer = seats.find((s) => s.isDealer);
    if (first < 0 || !dealer || seats.length < 2) return;
    const origin = new THREE.Vector3(
      dealer.pose.x * 0.54,
      0.043,
      dealer.pose.z * 0.54,
    );
    const step = Math.min(104, (1030 - delay) / (seats.length * 2));
    for (const [i, seat] of seats.entries()) {
      const cards = seat.isMe ? heroGroup : seatGroup.children[seat.seatIndex];
      if (!cards) continue;
      const local = cards.worldToLocal(origin.clone());
      const order = (i - first + seats.length) % seats.length;
      for (const obj of cards.children) {
        if (obj.userData.dealIndex === undefined) continue;
        const start =
          delay + step * (order + seats.length * obj.userData.dealIndex);
        const end = obj.position.clone();
        motions.push((ms) => {
          const t = smooth((ms - start) / 240);
          if (seat.isMe && peek > 0) {
            obj.position.copy(end);
            return;
          }
          obj.position.lerpVectors(local, end, t);
          if (ms < start) obj.position.y = -1;
          else obj.position.y += 0.064 * Math.sin(t * Math.PI);
        });
      }
    }
  }

  // 只在收到公开牌值后翻面。独立记下开翻时间，重复快照不会重播。
  const boardFlips = new Map<number, number>();
  const flips = new Map<number, number>();
  function publicPair(
    parent: THREE.Group,
    seat: Table3DSeat,
    old?: Table3DSeat,
  ) {
    const hero = seat.isMe;
    const angle = hero ? 0 : seat.pose.rotationY;
    if (
      old &&
      !old.publicCards &&
      (hero || old.cardBacks) &&
      !flips.has(seat.seatIndex)
    )
      flips.set(seat.seatIndex, changedAt);
    const started = flips.get(seat.seatIndex);
    for (const [i, card] of seat.cards.entries()) {
      const sign = i ? 1 : -1;
      const face = cardMesh(card);
      face.userData.publicFace = card;
      face.name = seat.isWinner ? "winner-card" : "public-card";
      face.scale.setScalar(hero ? 1 : 0.88);
      parent.add(face);
      if (seat.isWinner) {
        const rim = new THREE.Mesh(
          highlight,
          new THREE.MeshBasicMaterial({ color: 0xffcf54 }),
        );
        rim.position.z = -0.002;
        face.add(rim);
      }
      const back =
        started === undefined ? undefined : cardMesh(undefined, true);
      if (back) {
        back.scale.copy(face.scale);
        parent.add(back);
      }
      const fromX = hero ? -0.171 + i * 0.13 : sign * 0.068;
      const fromZ = hero ? 1.04 + i * 0.012 : 0.56;
      const spacing = sign * (hero ? 0.122 : 0.108);
      const animateFlip = (ms: number) => {
        const t =
          started === undefined
            ? 1
            : smooth((changedAt + ms - started - i * 75) / 490);
        const height =
          (hero ? 0.01 + i * 0.012 : 0.007 + i * 0.004) +
          (0.175 + 0.025 * (1 - t)) * Math.sin(Math.PI * t);
        face.position.set(
          THREE.MathUtils.lerp(fromX, spacing * Math.cos(angle), t),
          height,
          THREE.MathUtils.lerp(
            fromZ,
            (hero ? 1.04 : 0.56) + spacing * Math.sin(angle),
            t,
          ),
        );
        face.rotation.set(
          Math.PI * (0.5 - t),
          -angle * t,
          hero ? 0 : sign * 0.138 * (1 - t),
          "YXZ",
        );
        if (back) {
          back.position.copy(face.position);
          back.quaternion.copy(face.quaternion);
        }
      };
      animateFlip(0);
      if (back) motions.push(animateFlip);
    }
  }
  function renderSeats(prev?: Table3DModel) {
    clearGroup(seatGroup);
    clearGroup(plateGroup);
    seatAnchors.length = 0;
    visiblePlates.length = 0;
    renderedReservedRings = 0;
    const activeSeats = new Set<number>();
    for (const seat of model.seats) {
      const { x, z, rotationY } = seat.pose;
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      group.rotation.y = rotationY;
      seatGroup.add(group);
      // 投影锚点即点击区域，空座用实际圆环中心。
      const anchor = new THREE.Object3D();
      anchor.name = "seat-anchor-" + seat.seatIndex;
      const near = z > 0.82;
      anchor.position.set(
        0,
        seat.userId ? (near ? 0.025 : 1.418) : 0.01,
        seat.userId ? (near ? -0.35 : -0.14) : 0.26,
      );
      group.add(anchor);
      seatAnchors.push({ seatIndex: seat.seatIndex, anchor });
      if (seat.isMe) continue;
      if (!seat.userId) {
        if (seat.reserved) renderedReservedRings++;
        const ring = mesh(
          group,
          new THREE.TorusGeometry(0.134, 0.008, 6, 32),
          new THREE.MeshBasicMaterial({
            color: seat.reserved ? 0x74efd1 : 0x4b5570,
            transparent: true,
            opacity: seat.reserved ? 1 : 0.53,
          }),
          0,
          0.008,
          0.26,
        );
        ring.rotation.x = Math.PI / 2;
      }
      if (!seat.userId) continue;
      activeSeats.add(seat.seatIndex);
      const slot = getAvatarSlot(seat);
      slot.group.position.set(
        x - Math.sin(rotationY) * AVATAR_SETBACK,
        0,
        z - Math.cos(rotationY) * AVATAR_SETBACK,
      );
      slot.group.rotation.y = rotationY;
      if (
        slot.seat.userId !== seat.userId ||
        seat.connected === false ||
        slot.seat.relativeIndex !== seat.relativeIndex
      )
        slot.gaze = undefined;
      slot.seat = seat;
      dress(slot);
      const upholstery = finish(0x193550);
      oval(group, upholstery, 0, 0.11, -0.475, 0.47, 0.58, 0.135);
      oval(group, upholstery, 0, -0.305, -0.224, 0.464, 0.134, 0.427);
      cylinder(
        group,
        finish(0x37647a, 0.38, 0.35),
        0,
        -0.615,
        -0.24,
        0.171,
        0.48,
        0.24,
      );
      stacks.shadow(group, 0, -0.24, 1.57, 1.3).position.y = -0.854;
      stacks.shadow(group, 0, 0.17, 0.97, 0.55);
      const old = prev?.seats.find(
        (s) => s.userId === seat.userId && s.seatIndex === seat.seatIndex,
      );
      const folding = !!old?.cardBacks && seat.folded && !old.folded;
      const revealed =
        model.phase === "showdown" || model.phase === "settled"
          ? seat.cards
          : [];
      if (revealed.length) publicPair(group, seat, old);
      const count = revealed.length ? 0 : seat.cardBacks || (folding ? 2 : 0);
      for (let i = 0; i < count; i++) {
        const obj = cardMesh();
        const sign = i === 0 ? -1 : 1;
        obj.position.set(sign * 0.068, 0.007 + i * 0.004, 0.56);
        obj.rotation.z = -sign * 0.138;
        obj.scale.setScalar(0.88);
        obj.userData.dealIndex = i;
        group.add(obj);
        if (folding)
          motions.push((elapsed) => {
            const t = smooth(elapsed / 420);
            obj.position.z = 0.56 + t * 0.42;
            obj.rotation.z = -sign * 0.138 - t * 0.47;
            obj.visible = t < 1;
            slot.foldProgress = t;
          });
      }
      const map = trackRound(plateTexture(seat));
      const plate = mesh(
        plateGroup,
        new THREE.PlaneGeometry(),
        new THREE.MeshBasicMaterial({
          map,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
        0,
        0,
        0,
      );
      plate.name = "nameplate";
      plate.renderOrder = 10;
      anchor.getWorldPosition(plate.position);
      visiblePlates.push({ seatIndex: seat.seatIndex, plate, anchor, map });
    }
    for (const [seatIndex, slot] of avatarSlots)
      if (slot !== fitting && !activeSeats.has(seatIndex)) {
        disposeAvatarSlot(slot);
        avatarSlots.delete(seatIndex);
      }
  }

  // 同手结算可能先收到结果，再收到 settled。仅两者齐备时播放一次。
  let paidHand: number | undefined;
  function renderChips(prev?: Table3DModel) {
    cash.update(model, !reduced);
    pledgePositions.clear();
    const sweep = prev && prev.phase !== model.phase;
    if (model.handNumber !== paidHand || model.phase !== "settled")
      paidHand = undefined;
    const payout = payoutRoutes(model);
    const animatePayout = !!payout && !!prev && paidHand === undefined;
    if (payout) paidHand = model.handNumber;
    const closed = paidHand !== undefined;
    function award(
      group: THREE.Group,
      start: THREE.Vector3,
      userId: string | undefined,
    ) {
      const recipient = model.seats.find((s) => s.userId === userId);
      const target = recipient ? reservePoint(recipient) : potCenter;
      motions.push((ms) => {
        if (ms < AWARD_START) return;
        const t = smooth((ms - AWARD_START) / (AWARD_END - AWARD_START));
        group.visible = t < 1;
        group.position.lerpVectors(start, target, t);
        group.position.y += 0.22 * Math.sin(Math.PI * t);
      });
    }
    if (!closed || animatePayout) {
      const old = prev && pledgeLayout(prev);
      const layout = pledgeLayout(model);
      // 最后一位玩家押物后可能直接换街，服务器只下发一次快照。
      const skipped =
        prev &&
        sweep &&
        model.pledgedItems?.some(
          (item) => item.street === prev.phase && !old?.has(item.instanceId),
        )
          ? pledgeLayout({ ...model, phase: prev.phase })
          : undefined;
      for (const [id, display] of layout) {
        const { item } = display;
        const reclaim =
          !!item.originalOwnerId &&
          item.originalOwnerId === model.myUserId &&
          item.pledgedByUserId !== model.myUserId;
        const { group, update } = displayPledge(
          display,
          old?.get(id) ?? skipped?.get(id),
          !!prev,
          reclaim,
          !!skipped?.has(id) && !old?.has(id),
        );
        chipGroup.add(group);
        if (!display.pooled)
          pledgePositions.set(item.pledgedByUserId, group.position);
        if (update)
          motions.push((ms) => {
            const { x, z } = group.position;
            update(ms);
            if (x !== group.position.x || z !== group.position.z)
              cachedBets = undefined;
          });
        if (animatePayout)
          award(group, display.position, payout?.items.get(id));
      }
    }
    for (const seat of model.seats) {
      if (!seat.userId) continue;
      const group = new THREE.Group();
      group.position.set(seat.pose.x, 0, seat.pose.z);
      group.rotation.y = seat.pose.rotationY;
      chipGroup.add(group);
      const guard = seat.equippedItems?.find((i) => i.slot === "card_guard");
      if (guard && !seat.isBroke) {
        const prop = tableItem(guard);
        prop.userData.worn = true;
        // 护牌器放在手牌外侧，给翻面和推筹分别留出通道。
        const bounds = new THREE.Box3().setFromObject(prop);
        prop.position.set(
          seat.isMe ? 0.23 : -0.32,
          0.003 - bounds.min.y,
          seat.isMe ? 0.85 : 0.62,
        );
        group.add(prop);
      }
      if (seat.isDealer) {
        cylinder(group, finish(0xfff4d7), 0.39, 0.017, 0.43, 0.074, 0.033);
        const d = new THREE.Group();
        group.add(d);
        d.position.set(0.39, 0.036, 0.43);
        d.rotation.y = -seat.pose.rotationY;
        const ink = finish(0x201731);
        mesh(d, new THREE.BoxGeometry(0.011, 0.003, 0.07), ink, -0.014, 0, 0);
        const curve = mesh(
          d,
          new THREE.TorusGeometry(0.035, 0.006, 6, 24, Math.PI),
          ink,
          -0.014,
          0,
          0,
        );
        curve.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
      }
      const old = prev?.seats[seat.seatIndex];
      const slot = avatarSlots.get(seat.seatIndex);
      if (old && prev?.phase === model.phase && checked(old, seat)) {
        motions.push((ms) => {
          const t = smooth(ms / 590);
          const tap = Math.abs(Math.sin(2 * Math.PI * t));
          if (slot) slot.tap = tap;
          if (seat.isMe && t < 1) {
            dip = Math.sin(Math.PI * t);

            right.root.position.set(
              0.388,
              0.119 + 0.05 * tap,
              1.51 - 0.52 * dip,
            );
            right.root.rotation.x = -0.18 * tap;
          }
        });
      }
      const paid = old ? cashPushed(old, seat) : 0;
      if (!paid) continue;
      motions.push((elapsed) => {
        const slide = smooth(elapsed / 330);
        const reach =
          smooth(elapsed / 120) * (1 - smooth((elapsed - 330) / 245));
        if (slot) slot.reach = reach * (0.064 + slide * 0.368);
        if (seat.isMe && reach > 0) {
          dip = reach;
          right.root.position.set(
            0.388,
            0.119 + 0.055 * reach,
            1.51 - reach * (0.31 + slide * 0.31),
          );
        }
      });
    }
    return sweep ? 465 : 0;
  }

  function renderCards(prev: Table3DModel | undefined, delay: number) {
    heroSurfaces.length = 0;
    for (const [i, card] of model.communityCards.entries()) {
      const obj = cardMesh(card);
      obj.name = "board-card-" + i;
      obj.userData.publicFace = card;
      obj.scale.setScalar(1.21);
      obj.position.set((i - 2) * 0.286, 0.008, 0.099);
      community.add(obj);
      const shadow = stacks.shadow(community, obj.position.x, 0.11, 0.36, 0.47);
      if (prev && i >= prev.communityCards.length)
        boardFlips.set(
          i,
          changedAt + delay + (i - prev.communityCards.length) * 95,
        );
      const start = boardFlips.get(i);
      if (start !== undefined && changedAt < start + 460) {
        const back = cardMesh(undefined, true);
        back.scale.copy(obj.scale);
        community.add(back);
        motions.push((elapsed) => {
          // 按绝对时间延续进度，换装或名牌更新不会让半空中的牌直接落桌。
          const ms = changedAt + elapsed - start;
          const t = smooth(ms / 460);
          obj.visible = back.visible = shadow.visible = ms >= 0;
          const turn = Math.PI * (1 - t),
            lift = Math.sin(turn);
          obj.rotation.y = turn;
          // 翻过长边时，牌心至少抬起投影半宽，随后向桌面缓落。
          obj.position.y =
            0.008 +
            lift * ((CARD_W * obj.scale.x) / 2 + 0.018 + 0.017 * (1 - t));
          obj.position.x = (i - 2) * 0.286 - 0.043 * lift;
          shadow.position.x = obj.position.x;
          shadow.scale.x = 0.36 - 0.22 * lift;
          back.position.copy(obj.position);
          back.quaternion.copy(obj.quaternion);
        });
      }
    }
    const hero = heroSeat(model);
    if (!hero?.isMe) return;
    if (
      hero.folded &&
      prev &&
      !heroSeat(prev)?.folded &&
      heroSeat(prev)?.cards.length
    ) {
      for (const sign of [-1, 1]) {
        const card = cardMesh();
        heroGroup.add(card);
        motions.push((ms) => {
          const t = smooth(ms / 460);
          card.position.set(
            -0.1 + sign * 0.068 - t * 0.25,
            0.009 + sign * 0.003,
            1.035 - 0.57 * t,
          );
          card.rotation.z = t * 0.41;
          card.visible = t < 1;
        });
      }
    }
    if (hero.folded || !hero.cards.length) return;
    if (hero.publicCards) {
      publicPair(
        heroGroup,
        hero,
        prev ? (heroSeat(prev) ?? undefined) : undefined,
      );
      return;
    }
    for (const [i, card] of hero.cards.entries()) {
      const geometry = new THREE.PlaneGeometry(CARD_W, CARD_H, 4, 32);
      bendCard(geometry, cardBend());
      const front = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
          map: trackRound(cardFaceTexture(card)),
          alphaTest: 0.45,
        }),
      );
      const back = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
          map: backTexture,
          side: THREE.BackSide,
          alphaTest: 0.45,
        }),
      );
      front.userData.dealIndex = back.userData.dealIndex = i;
      front.name = "private-face";
      back.name = "private-back";
      front.visible = false;
      front.position.set(
        -0.171 + i * 0.13,
        0.01 + i * 0.012,
        0.894 + i * 0.012,
      );
      front.rotation.y = 0.021 - i * 0.028;
      back.position.copy(front.position);
      back.rotation.copy(front.rotation);
      heroGroup.add(front, back);
      heroSurfaces.push(front);
    }
  }
  function rebuild(prev?: Table3DModel) {
    motions.length = 0;
    dip = 0;
    changedAt = performance.now();
    for (const slot of avatarSlots.values()) {
      slot.reach = 0;
      slot.tap = 0;
      slot.foldProgress = 1;
    }
    // 实例缓冲按轮回收，筹码的共享几何和材质在整桌销毁时释放。
    chipGroup.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    disposeProps(chipGroup);
    chipGroup.clear();
    clearGroup(community);
    clearGroup(heroGroup);
    releaseRoundTextures();
    const hero = heroSeat(model);
    const palette = hero
      ? avatarPresetForHair(hero.avatar?.hair, hero.avatar?.gender).palette
      : avatarPresetById("generic").palette;
    clearGroup(watchBand);
    const watch = hero?.equippedItems?.find((i) => i.slot === "wrist");
    if (watch && !hero?.isBroke) {
      const prop = wearable(watch, "first-person");
      prop.position.set(0, 0.132, 0.211);
      watchBand.add(prop);
    }
    const wearingCoat =
      !hero?.isBroke &&
      !!hero?.equippedItems?.some((i) => i.slot === "outerwear");
    body.getObjectByName("shirt-trim")!.visible = wearingCoat;
    const skin = palette.skin;
    for (const hand of [left, right]) {
      hand.root.visible = false;
      hand.skin.color.set(skin);
      hand.coat.color.set(coatColor(hero, palette.top));
      hand.setJacket(wearingCoat);
      hand.cuff.color.set(coatColor(hero, palette.cuff, "cuff"));
    }
    renderSeats(prev);
    right.root.rotation.x = 0;
    const delay = renderChips(prev);
    renderCards(prev, delay);
    refreshCamera();
  }
  // 让名牌平行于画面并按 CSS 像素定宽，距离变化不会把文字缩成一条线。
  function billboardPlates() {
    const fullTable = overview > 0.5 || model.mySeatIndex === null;
    const compact =
      width < (fullTable ? 125 * (model.maxPlayers - 1) : 640) || height < 440;
    const phoneHand = phonePortrait && model.mySeatIndex !== null;
    const detailed = compact && !fullTable && phonePortrait && height >= 235;
    const pixel = compact
      ? Math.min(
          detailed ? Math.min(80, height * 0.255) : 58,
          (width * 0.86) / (fullTable ? Math.max(1, model.maxPlayers - 1) : 3),
        )
      : Math.min(
          164,
          width *
            (fullTable && model.maxPlayers >= 7
              ? 0.85 / model.maxPlayers
              : model.maxPlayers >= 5
                ? 0.18
                : 0.29),
          height * 0.24,
        );
    const ratio = compact ? (detailed ? 220 : 120) / 312 : 232 / 640;
    const unit = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
    for (const { plate, anchor, map } of visiblePlates) {
      map.repeat.set(
        compact ? 312 / 640 : 1,
        compact ? (detailed ? 220 : 120) / 460 : 232 / 460,
      );
      map.offset.y = compact ? (detailed ? 0 : 100 / 460) : 228 / 460;
      anchor.getWorldPosition(plate.position);
      const pos = plate.position.applyMatrix4(camera.matrixWorldInverse);
      const scale = -pos.z * unit;
      plate.visible =
        pos.z < -0.1 &&
        (fullTable || (cameraState.tilt ?? 0) < 0.68) &&
        peek < 0.36 &&
        Math.abs(pos.x) < (width * scale) / 2;
      // 仅对画面内的座位做边缘留白，转出画面的玩家随镜头消失。
      if (plate.visible) {
        const bound = Math.max(0, (width - pixel) / 2 - 4) * scale;
        pos.x = THREE.MathUtils.clamp(pos.x, -bound, bound);
        // 顶部播报不推挤镜头，名牌始终留在播报区域下方。
        const top = phoneHand ? 77 : height < 420 ? 74 : 94;
        pos.y = Math.min(
          pos.y + (detailed ? (model.maxPlayers === 4 ? 24 : 18) * scale : 0),
          (height / 2 - top - (pixel * ratio) / 2) * scale,
        );
      }
      pos.applyMatrix4(camera.matrixWorld);
      plate.scale.set(pixel * scale, pixel * scale * ratio, 1);
      plate.quaternion.copy(camera.quaternion);
    }
  }
  // 松开立即隐去牌值，牌背保留小弧度随手腕回落，避免弹平。
  function cardBend() {
    return cameraState.pitch > CAMERA_PITCH_BASE
      ? smooth(peek)
      : smooth(peek) * 0.26;
  }
  function animate() {
    const now = performance.now();
    if (cash.render(now)) cachedBets = undefined;
    const hold =
      cameraState.pitch > CAMERA_PITCH_BASE + 0.1 && heroSurfaces.length > 0;
    const prior = peek;
    peek = hold
      ? reduced
        ? 1
        : Math.min(1, peek + (now - previousFrame) / 280)
      : reduced
        ? 0
        : Math.max(0, peek - (now - previousFrame) / 200);
    const target = cameraState.overview ? 1 : 0;
    if (overview !== target) {
      const step = reduced ? 1 : Math.min(1, (now - previousFrame) / 310);
      overview = target
        ? Math.min(1, overview + step)
        : Math.max(0, overview - step);
      refreshCamera();
    }
    const blend = reduced ? 1 : 1 - Math.exp(-(now - previousFrame) / 85);
    previousFrame = now;
    if (prior !== peek || (hold && !heroSurfaces[0].visible)) {
      for (const front of heroSurfaces) bendCard(front.geometry, cardBend());
      refreshCamera();
    }
    for (const front of heroSurfaces) front.visible = hold && peek > 0.28;
    const seated = !!heroSeat(model)?.isMe && !fitting && overview < 0.5;
    body.visible = seated;
    left.root.visible = right.root.visible = seated;
    left.root.position.set(
      -0.388 - 0.043 * smooth(peek),
      0.119 + 0.11 * smooth(peek),
      1.51 - 0.545 * smooth(peek),
    );
    left.root.rotation.set(0.23 * peek, 0, -0.34 * peek);
    right.root.position.set(0.388, 0.119, 1.51);
    right.root.rotation.x = 0;
    const elapsed = now - changedAt;
    const oldDip = dip;
    dip = 0;
    for (const motion of motions) motion(elapsed);
    if (oldDip !== dip) refreshCamera();
    if (seated) {
      left.connectShoulder(body);
      right.connectShoulder(body);
    }
    if (elapsed > 1400) motions.length = 0;
    for (const slot of avatarSlots.values()) {
      if (slot.gaze && now > slot.gaze.until) slot.gaze = undefined;
      animateAvatar(slot, reduced ? 0 : now / 1000, blend);
    }
  }
  rebuild();

  const onContextLost = () => options.onContextLost();
  canvas.addEventListener("webglcontextlost", onContextLost, false);

  return {
    preview,
    update(next: Table3DModel) {
      if (
        fitting &&
        (next.mySeatIndex !== fitting.seatIndex ||
          heroSeat(next)?.userId !== fitting.seat.userId ||
          heroSeat(next)?.isCurrent)
      )
        preview(null);
      if (JSON.stringify(model) === JSON.stringify(next)) return;
      const newDeal =
        !reduced &&
        model.roomId === next.roomId &&
        (model.phase === "settled" || model.phase === "waiting") &&
        next.phase === "preflop" &&
        next.handNumber === model.handNumber + 1 &&
        model.mySeatIndex === next.mySeatIndex &&
        model.maxPlayers === next.maxPlayers &&
        model.seats.every((s, i) => s.userId === next.seats[i]?.userId);
      const collect =
        newDeal && model.phase === "settled" ? collectCards() : null;
      const prev = !reduced && continuous(model, next) ? model : undefined;
      model = next;
      if (!prev) {
        peek = 0;
        flips.clear();
        boardFlips.clear();
      }
      rebuild(prev);
      collect?.();
      if (newDeal) deal(collect ? 430 : 0);
    },
    setGaze(seatIndex, yaw, tilt = 0) {
      const slot = avatarSlots.get(seatIndex);
      if (slot)
        slot.gaze =
          yaw === null
            ? undefined
            : { target: yaw, tilt, until: performance.now() + 5000 };
    },
    setCamera(next: Table3DCameraState) {
      cameraState = next;
      if (next.pitch === CAMERA_PITCH_BASE) {
        for (const front of heroSurfaces) front.visible = false;
      }
      refreshCamera();
    },
    betLabels() {
      if (cachedBets) return cachedBets;
      if (
        model.settlement ||
        ["waiting", "settled", "showdown"].includes(model.phase)
      ) {
        cachedBets = [];
        return cachedBets;
      }
      cachedBets = projectBets(
        model,
        cash.betPositions,
        pledgePositions,
        camera,
        width,
        height,
        community.scale.x,
        overview > 0.5 || model.mySeatIndex === null,
        peek > 0.25,
      );
      return cachedBets;
    },
    hitPledge({ x, y }) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height || fitting) return;
      // 小屏上的表盘或眼镜可能小于手指，以投影中心扩充点按区域，只取最近一件。
      let closest: string | undefined;
      let best = Infinity;
      for (const obj of chipGroup.children) {
        if (!obj.visible || !obj.userData.instanceId) continue;
        const bounds = new THREE.Box3().setFromObject(obj);
        const mid = bounds
          .getCenter(new THREE.Vector3())
          .applyMatrix4(camera.matrixWorldInverse);
        if (mid.z >= -0.01) continue;
        const px =
          (rect.height * camera.projectionMatrix.elements[5]) / (-2 * mid.z);
        const radius = Math.max(
          20,
          (bounds.getSize(new THREE.Vector3()).x * px) / 2,
        );
        mid.applyMatrix4(camera.projectionMatrix);
        const distance = Math.hypot(
          ((mid.x + 1) * rect.width) / 2 - x,
          ((1 - mid.y) * rect.height) / 2 - y,
        );
        if (distance <= radius && distance < best) {
          closest = obj.userData.instanceId;
          best = distance;
        }
      }
      return closest;
    },
    hitAnchors(): SeatAnchor[] {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      const vector = new THREE.Vector3();
      return seatAnchors.map((entry) => {
        const label = visiblePlates.find(
          (p) => p.seatIndex === entry.seatIndex,
        );
        // 名签移到头顶后，脸部保留独立的点击区。只在点击时做投影。
        const avatar = avatarSlots.get(entry.seatIndex);
        let face: SeatAnchor["face"];
        if (avatar && !fitting && peek < 0.36) {
          // 从实际头骨取得中心，换脸型或调整颈长后点击区仍对准人物。
          const head = avatar.lease?.root.getObjectByName("head");
          if (head) head.getWorldPosition(vector);
          else vector.set(0, 0.69, 0).applyMatrix4(avatar.group.matrixWorld);
          vector.applyMatrix4(camera.matrixWorldInverse);
          const depth = -vector.z;
          vector.applyMatrix4(camera.projectionMatrix);
          if (vector.z >= -1 && vector.z <= 1) {
            const radius =
              (0.32 * rect.height * camera.projectionMatrix.elements[5]) /
              (2 * depth);
            face = {
              x: ((vector.x + 1) * rect.width) / 2,
              y: ((1 - vector.y) * rect.height) / 2,
              radius: Math.max(18, radius),
            };
          }
        }
        (label?.plate.visible ? label.plate : entry.anchor).getWorldPosition(
          vector,
        );
        vector.project(camera);
        return {
          seatIndex: entry.seatIndex,
          x: ((vector.x + 1) / 2) * rect.width,
          y: ((1 - vector.y) / 2) * rect.height,
          radius: 46,
          face,
        };
      });
    },
    resize(wPixels: number, hPixels: number, canvasHeight = hPixels) {
      phonePortrait = !!window.matchMedia?.(
        "(orientation: portrait) and (max-width: 768px)",
      )?.matches;
      width = Math.max(wPixels, 1);
      height = Math.max(hPixels, 1);
      const w = Math.max(1, Math.floor(width));
      const h = Math.max(1, Math.floor(height));
      renderer.setPixelRatio(
        Math.min(width < 900 ? 1.5 : 2, window.devicePixelRatio || 1),
      );
      // 只向下延伸近景，操作面板覆盖在延伸区，不改变牌桌焦距和投影中心。
      const full = Math.max(h, Math.floor(canvasHeight));
      renderer.setSize(w, full, false);
      camera.setViewOffset(w, h, 0, 0, w, full);
      refreshCamera();
    },
    render() {
      animate();
      for (const group of [
        community,
        heroGroup,
        seatGroup,
        plateGroup,
        chipGroup,
        cash.root,
      ])
        group.visible = !fitting;
      for (const slot of avatarSlots.values())
        slot.group.visible = fitting
          ? focus !== "card_guard" && slot === fitting
          : true;
      if (fitting) {
        left.root.visible = right.root.visible = false;
        framePortrait();
        renderer.render(scene, portrait);
      } else {
        billboardPlates();
        renderer.render(scene, camera);
      }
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
    economy3DStats() {
      let wornPropCount = 0,
        potPledgedPropCount = 0,
        reclaimablePotCount = 0,
        chipMeshCount = 0;
      root.traverse((o) => {
        if (o.userData.worn) wornPropCount++;
        if (o.name === "pledge-tray") {
          potPledgedPropCount++;
          if (o.userData.reclaimable) reclaimablePotCount++;
        }
        if (o instanceof THREE.InstancedMesh && o.parent?.visible) {
          if (o.name === "chip-stack") chipMeshCount += o.count;
        }
      });
      return {
        wornPropCount,
        potPledgedPropCount,
        reclaimablePotCount,
        chipMeshCount,
        brokeSeatCount: model.seats.filter((s) => s.userId && s.isBroke).length,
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
    dispose() {
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onContextLost, false);
      for (const slot of [...avatarSlots.values()]) disposeAvatarSlot(slot);
      avatarSlots.clear();
      clearGroup(community);
      clearGroup(heroGroup);
      clearGroup(seatGroup);
      clearGroup(plateGroup);
      chipGroup.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
      disposeProps(chipGroup);
      chipGroup.clear();
      cash.dispose();
      stacks.dispose();
      releaseRoundTextures();
      for (const texture of sharedTextures) {
        texture.dispose();
        sharedDisposed += 1;
      }
      sharedTextures.length = 0;
      disposeNode(root);
      for (const geometry of [paper, reverse, highlight]) geometry.dispose();
      key.shadow.dispose();
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
