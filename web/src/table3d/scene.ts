import * as THREE from "three";
import {
  AVATAR_SETBACK,
  CAMERA_FOV,
  CAMERA_PITCH_BASE,
  CAMERA_PITCH_PEEK,
} from "./layout";
import { tableFrame } from "./camera";
import { heroSeat } from "./model";
import { cardBackTexture, cardFaceTexture, plateTexture } from "./artwork";
import { mesh, oval, finish, cylinder, buildLounge } from "./lounge";
import { playerHand, bendCard } from "./hero";
import { createStacks } from "./stacks";
import {
  smooth,
  cashLayout,
  continuous,
  payoutRoutes,
  cashPushed,
  checked,
} from "./motion";
import {
  coatColor,
  skinColor,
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
  avatarPresetForSeat,
  type AvatarPresetDef,
} from "./avatars";
import {
  getAvatarStoreStats,
  subscribeAvatar,
  type AvatarLease,
} from "./avatarAssets";
import type {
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
// 环境贴图（黄昏天际线 / 桌面印字）运行时用 Canvas 烘焙并只创建一次。
// 本模块只负责“按快照显示”，不持有房间状态，也不发送任何消息。

const CARD_W = 0.21,
  CARD_H = 0.292;
/**
 * 只释放几何与材质；贴图按生命周期分组释放：
 * 每轮重建的贴图由 `releaseRoundTextures()` 回收，跨轮共享的牌背/环境贴图只在整体 dispose 时释放。
 */
function disposeNode(node: THREE.Object3D): void {
  node.traverse((child) => {
    if (child.userData.sharedStack) return;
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
  renderer.setClearColor(0x19182b, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x19182b);
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.025, 40);
  camera.rotation.order = "YXZ";
  scene.add(new THREE.HemisphereLight(0xfff3ff, 0xffd6ac, 1.65));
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
  const key = sun(0xffe4c5, 2.06, -2.8, 5, 2);
  sun(0x9cafff, 2.4, 3, 2, -4);
  sun(0xff8154, 1.68, -2, 1, -4);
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
  function preview(seat: Table3DSeat | null) {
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
  // ---- 角色挂载槽：按座号固定预设，加载中/失败用占位人偶兜底 ----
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
    const spectator = model.mySeatIndex === null;
    const close = smooth(peek);
    const frame = tableFrame(
      camera.aspect,
      model.maxPlayers,
      spectator,
      overview,
      cameraState.yaw,
    );
    // 全景下同步放大公共牌、翻牌背面和阴影，收近看手牌时恢复比例。
    const wide = spectator ? 1 : overview;
    community.scale.setScalar(1 + 0.28 * wide * (1 - close));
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
      -mix(frame.pitch - lift, CAMERA_PITCH_PEEK) -
        dip * 0.125 * (1 - close) * Math.max(0, 1 - 2 * Math.abs(yaw)),
      -yaw,
      0,
    );
    camera.updateMatrixWorld();
  }

  function cardMesh(card?: Table3DCard, back = false, board = false) {
    const mat = new THREE.MeshBasicMaterial({
      map: card ? trackRound(cardFaceTexture(card, board)) : backTexture,
      side: back ? THREE.BackSide : THREE.FrontSide,
    });
    const obj = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H), mat);
    obj.rotation.x = -Math.PI / 2;
    return obj;
  }

  // 只在原桌连续开出下一手时发牌。两圈依座次从小盲开始，不向前端补造任何牌值。
  function deal() {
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
    const step = Math.min(104, 1030 / (seats.length * 2));
    for (const [i, seat] of seats.entries()) {
      const cards = seat.isMe ? heroGroup : seatGroup.children[seat.seatIndex];
      if (!cards) continue;
      const local = cards.worldToLocal(origin.clone());
      const order = (i - first + seats.length) % seats.length;
      for (const obj of cards.children) {
        if (obj.userData.dealIndex === undefined) continue;
        const start = step * (order + seats.length * obj.userData.dealIndex);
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
        seat.userId ? (near ? 0.025 : 1.51) : 0.01,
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
      const upholstery = finish(0x2b2236);
      oval(group, upholstery, 0, 0.11, -0.475, 0.47, 0.58, 0.135);
      oval(group, upholstery, 0, -0.305, -0.224, 0.464, 0.134, 0.427);
      cylinder(
        group,
        finish(0x49384a, 0.38, 0.35),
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
      const count = revealed.length || seat.cardBacks || (folding ? 2 : 0);
      for (let i = 0; i < count; i++) {
        const obj = cardMesh(revealed[i]);
        const sign = i === 0 ? -1 : 1;
        obj.position.set(sign * 0.068, 0.007 + i * 0.004, 0.56);
        obj.rotation.z = -sign * 0.138;
        obj.scale.setScalar(0.88);
        obj.userData.dealIndex = i;
        group.add(obj);
        if (revealed[i]) {
          obj.rotation.z = 0;
          // 翻开后朝向观看者，两张牌的横向间距也转换至观察方向。
          obj.position.x = sign * 0.103 * Math.cos(rotationY);
          obj.position.z += sign * 0.103 * Math.sin(rotationY);
          obj.rotation.order = "YXZ";
          obj.rotation.y = -rotationY;
          if (old?.cardBacks) {
            const back = cardMesh(undefined, true);
            back.scale.copy(obj.scale);
            group.add(back);
            motions.push((ms) => {
              const t = smooth((ms - i * 68) / 365);
              obj.rotation.x = -Math.PI / 2 + Math.PI * (1 - t);
              obj.position.y = 0.009 + 0.15 * Math.sin(t * Math.PI);
              back.position.copy(obj.position);
              back.quaternion.copy(obj.quaternion);
            });
          }
        }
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
    // 底池已经包含本轮投入和押物，只把已收的现金摆在中央。
    const { potCash, streetCash } = cashLayout(model);
    const previous = prev && cashLayout(prev);
    const sweep =
      prev &&
      previous &&
      prev.phase !== model.phase &&
      model.phase !== "settled" &&
      potCash > previous.potCash &&
      prev.seats.every((s) => !s.userId || model.seats[s.seatIndex].bet === 0);
    if (model.handNumber !== paidHand || model.phase !== "settled")
      paidHand = undefined;
    const payout = payoutRoutes(model);
    const animatePayout = !!payout && !!prev && paidHand === undefined;
    if (payout) paidHand = model.handNumber;
    const closed = paidHand !== undefined;
    const pot = stacks.stack(
      chipGroup,
      closed && !animatePayout ? 0 : potCash,
      0,
      -0.317,
    );
    // 到账数字始终来自新快照。运动中的筹码不参与余额、下注或底池计算。
    function award(group: THREE.Group, userId: string | undefined) {
      const recipient = model.seats.find(
        (s) => s.userId && s.userId === userId,
      );
      const start = group.position.clone();
      const target = recipient
        ? new THREE.Vector3(
            recipient.pose.x * 0.75,
            0.02,
            recipient.pose.z * 0.75,
          )
        : start;
      motions.push((ms) => {
        const t = smooth((ms - 610) / 535);
        group.visible = t < 1;
        group.position.lerpVectors(start, target, t);
        group.scale.setScalar(1 - smooth((t - 0.76) / 0.24));
      });
    }
    if (animatePayout && payout) {
      motions.push((ms) => {
        pot.visible = ms < 610;
      });
      for (const [userId, amount] of payout.cash) {
        if (!amount) continue;
        const pile = stacks.stack(chipGroup, amount, 0, -0.317);
        pile.name = "payout-" + userId;
        award(pile, userId);
        motions.push((ms) => {
          if (ms < 610) pile.visible = false;
        });
      }
    }
    if (sweep) {
      const existing = stacks.stack(chipGroup, previous.potCash, 0, -0.317);
      motions.push((ms) => {
        existing.visible = ms < 755;
        pot.visible = !existing.visible;
      });
    }
    const items = [...(model.pledgedItems ?? [])]
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
    for (const [i, item] of items.entries()) {
      if (closed && !animatePayout) break;
      const prop = new THREE.Group();
      prop.name = "pledge-tray";
      const reclaim =
        !!item.originalOwnerId &&
        item.originalOwnerId === model.myUserId &&
        item.pledgedByUserId !== model.myUserId;
      prop.userData.reclaimable = reclaim;
      cylinder(prop, finish(0x241b2e), 0, 0.006, 0, 0.085, 0.012, 0.091);
      const trim = finish(reclaim ? 0x74efd1 : 0xe3b667, 0.3, 0.43);
      if (reclaim) trim.emissive.setHex(0x289879);
      mesh(
        prop,
        new THREE.TorusGeometry(0.086, reclaim ? 0.009 : 0.005, 8, 24),
        trim,
        0,
        0.014,
        0,
      ).rotation.x = Math.PI / 2;
      const itemMesh = tableItem(item);
      const bounds = new THREE.Box3().setFromObject(itemMesh);
      const size = bounds.getSize(new THREE.Vector3());
      const scale = Math.min(
        1.5,
        0.158 / size.x,
        0.13 / size.y,
        0.158 / size.z,
      );
      itemMesh.scale.multiplyScalar(scale);
      itemMesh.position.set(
        0,
        0.016 - bounds.min.y * scale,
        -(bounds.min.z + size.z / 2) * scale,
      );
      prop.add(itemMesh);
      // 八个托盘沿底池后方一字弧排，避开中央公共牌和对座下注线。
      const x = (i - (items.length - 1) / 2) * 0.194;
      prop.position.set(x, 0, -0.518 + 0.24 * x * x);
      chipGroup.add(prop);
      if (animatePayout) {
        award(prop, payout?.items.get(item.instanceId));
        continue;
      }
      const owner = model.seats.find((s) => s.userId === item.pledgedByUserId);
      if (
        prev &&
        owner &&
        !prev.pledgedItems?.some((p) => p.instanceId === item.instanceId)
      ) {
        const target = prop.position.clone();
        const start = new THREE.Vector3(
          owner.pose.x * 0.72,
          0.018,
          owner.pose.z * 0.72,
        );
        motions.push((ms) =>
          prop.position.lerpVectors(start, target, smooth(ms / 525)),
        );
      }
    }
    for (const seat of model.seats) {
      if (!seat.userId) continue;
      const group = new THREE.Group();
      group.position.set(seat.pose.x, 0, seat.pose.z);
      group.rotation.y = seat.pose.rotationY;
      chipGroup.add(group);
      const reserve = stacks.stack(
        group,
        seat.chips,
        seat.isMe ? -0.58 : -0.404,
        seat.isMe ? 0.365 : 0.323,
      );
      reserve.scale.setScalar(seat.isMe ? 1 : 0.85);
      const guard = seat.equippedItems?.find((i) => i.slot === "card_guard");
      if (guard && !seat.isBroke) {
        const prop = tableItem(guard);
        prop.userData.worn = true;
        const clear = seat.folded || (!!seat.cards.length && !seat.isMe);
        prop.position.set(
          seat.isMe ? 0.13 : clear ? 0.24 : 0,
          0.02,
          seat.isMe ? 0.65 : 0.56,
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
          if (seat.isMe) {
            dip = Math.sin(Math.PI * t);
            right.root.visible = t < 1 && peek < 0.1;
            right.root.position.set(
              0.25,
              0.059 + 0.05 * tap,
              1.81 - 0.82 * dip,
            );
            right.root.rotation.x = -0.18 * tap;
          }
        });
      }
      const amount = streetCash.get(seat.seatIndex) ?? 0;
      const paid = old ? cashPushed(old, seat) : 0;
      const pushed = sweep ? paid : Math.min(amount, paid);
      const posted = sweep
        ? (previous.streetCash.get(seat.seatIndex) ?? 0)
        : amount - pushed;
      if (!posted && !pushed) continue;
      const x = seat.isMe ? -0.25 : 0.221;
      const existing = stacks.stack(group, posted, x, 0.856);
      existing.scale.setScalar(0.84);
      const bet = stacks.stack(group, pushed, x, 0.856);
      bet.scale.setScalar(0.84);
      if (sweep) {
        // 同步收回各家的实物，移到桌心时再切换为新底池。
        const end = group.worldToLocal(new THREE.Vector3(0, 0, -0.317));
        motions.push((ms) => {
          if (ms < 500) return;
          const t = smooth((ms - 500) / 255);
          for (const pile of [existing, bet]) {
            pile.position.set(
              x * (1 - t) + end.x * t,
              0.018 * Math.sin(t * Math.PI),
              0.856 * (1 - t) + end.z * t,
            );
            pile.visible = t < 1;
          }
        });
      }
      if (!pushed) continue;
      const combined =
        posted && !sweep ? stacks.stack(group, amount, x, 0.856) : null;
      combined?.scale.setScalar(0.84);
      motions.push((elapsed) => {
        const slide = smooth((elapsed - 140) / 360);
        const reach =
          smooth(elapsed / 140) * (1 - smooth((elapsed - 500) / 300));
        if (!sweep || elapsed < 500) bet.position.z = 0.49 + 0.366 * slide;
        if (combined) {
          combined.visible = slide === 1;
          existing.visible = bet.visible = !combined.visible;
        }
        if (slot) slot.reach = reach * (0.064 + slide * 0.368);
        if (seat.isMe) {
          dip = reach;
          right.root.visible = elapsed < 800 && peek < 0.1;
          right.root.position.set(
            0.232,
            0.094 + 0.112 * (1 - reach),
            1.96 - reach * (0.71 + slide * 0.366),
          );
        }
      });
    }
    return sweep ? 680 : 0;
  }

  function renderCards(prev: Table3DModel | undefined, delay: number) {
    heroSurfaces.length = 0;
    for (const [i, card] of model.communityCards.entries()) {
      const obj = cardMesh(card, false, true);
      obj.scale.setScalar(1.21);
      obj.position.set((i - 2) * 0.286, 0.008, 0.099);
      community.add(obj);
      const shadow = stacks.shadow(community, obj.position.x, 0.11, 0.36, 0.47);
      if (prev && i >= prev.communityCards.length) {
        const back = cardMesh(undefined, true);
        back.scale.copy(obj.scale);
        community.add(back);
        motions.push((elapsed) => {
          const t = smooth(
            (elapsed - delay - (i - prev.communityCards.length) * 70) / 340,
          );
          obj.visible = back.visible = shadow.visible = elapsed >= delay;
          obj.rotation.y = Math.PI * (1 - t);
          obj.rotation.order = "XYZ";
          obj.position.y = 0.008 + 0.115 * Math.sin(Math.PI * t);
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
    for (const [i, card] of hero.cards.entries()) {
      const geometry = new THREE.PlaneGeometry(CARD_W, CARD_H, 4, 32);
      bendCard(
        geometry,
        cameraState.pitch > CAMERA_PITCH_BASE ? smooth(peek) : 0,
      );
      const front = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ map: trackRound(cardFaceTexture(card)) }),
      );
      const back = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ map: backTexture, side: THREE.BackSide }),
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
      ? avatarPresetForSeat(hero.seatIndex).palette
      : avatarPresetById("generic").palette;
    clearGroup(watchBand);
    const watch = hero?.equippedItems?.find((i) => i.slot === "wrist");
    if (watch && !hero?.isBroke) {
      const prop = wearable(watch, "first-person");
      prop.position.set(0, 0.132, 0.211);
      watchBand.add(prop);
    }
    const skin = skinColor(hero, palette.skin);
    for (const hand of [left, right]) {
      hand.root.visible = false;
      hand.skin.color.set(skin);
      hand.nail.color.set(skin).lerp(new THREE.Color(0xffffff), 0.23);
      hand.coat.color.set(coatColor(hero, palette.top));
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
    const phoneHand =
      phonePortrait &&
      model.mySeatIndex !== null &&
      !["waiting", "settled"].includes(model.phase);
    const detailed = compact && !fullTable && phonePortrait && height >= 235;
    const pixel = compact
      ? Math.min(
          detailed ? Math.min(76, height * 0.255) : 58,
          (width * 0.86) / (fullTable ? Math.max(1, model.maxPlayers - 1) : 3),
        )
      : Math.min(
          148,
          width *
            (fullTable && model.maxPlayers >= 7
              ? 0.85 / model.maxPlayers
              : model.maxPlayers >= 5
                ? 0.18
                : 0.29),
          height * 0.22,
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
        pos.z < -0.1 && peek < 0.36 && Math.abs(pos.x) < (width * scale) / 2;
      // 仅对画面内的座位做边缘留白，转出画面的玩家随镜头消失。
      if (plate.visible) {
        const bound = Math.max(0, (width - pixel) / 2 - 4) * scale;
        pos.x = THREE.MathUtils.clamp(pos.x, -bound, bound);
        const top = phoneHand
          ? 46
          : height < 420
            ? width < 460
              ? 67
              : 42
            : width < 768
              ? 94
              : 58;
        pos.y = Math.min(
          pos.y + (detailed ? 10 * scale : 0),
          (height / 2 - top - (pixel * ratio) / 2) * scale,
        );
      }
      pos.applyMatrix4(camera.matrixWorld);
      plate.scale.set(pixel * scale, pixel * scale * ratio, 1);
      plate.quaternion.copy(camera.quaternion);
    }
  }
  function animate() {
    const now = performance.now();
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
      for (const front of heroSurfaces)
        bendCard(front.geometry, hold ? smooth(peek) : 0);
      refreshCamera();
    }
    for (const front of heroSurfaces) front.visible = hold && peek > 0.28;
    left.root.visible = hold;
    left.root.position.set(
      -0.61 + 0.212 * peek,
      0.086 + 0.116 * peek,
      1.745 - 0.78 * smooth(peek),
    );
    left.root.rotation.set(0.23 * peek, 0.12 * (1 - peek), -0.34 * peek);
    const elapsed = now - changedAt;
    const oldDip = dip;
    for (const motion of motions) motion(elapsed);
    if (oldDip !== dip) refreshCamera();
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
      const newDeal =
        !reduced &&
        model.phase === "settled" &&
        next.phase === "preflop" &&
        next.handNumber === model.handNumber + 1 &&
        model.mySeatIndex === next.mySeatIndex &&
        model.maxPlayers === next.maxPlayers &&
        model.seats.every((s, i) => s.userId === next.seats[i]?.userId);
      const prev = !reduced && continuous(model, next) ? model : undefined;
      model = next;
      if (!prev) peek = 0;
      rebuild(prev);
      if (newDeal) deal();
    },
    setGaze(seatIndex, yaw) {
      const slot = avatarSlots.get(seatIndex);
      if (slot)
        slot.gaze =
          yaw === null
            ? undefined
            : { target: yaw, until: performance.now() + 5000 };
    },
    setCamera(next: Table3DCameraState) {
      cameraState = next;
      if (next.pitch === CAMERA_PITCH_BASE) {
        for (const front of heroSurfaces) front.visible = false;
      }
      refreshCamera();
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
          vector
            .set(0, 0.79, 0)
            .applyMatrix4(avatar.group.matrixWorld)
            .applyMatrix4(camera.matrixWorldInverse);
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
    resize(wPixels: number, hPixels: number) {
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
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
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
      ])
        group.visible = !fitting;
      for (const slot of avatarSlots.values())
        slot.group.visible = fitting ? slot === fitting : true;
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
      stacks.dispose();
      releaseRoundTextures();
      for (const texture of sharedTextures) {
        texture.dispose();
        sharedDisposed += 1;
      }
      sharedTextures.length = 0;
      disposeNode(root);
      key.shadow.dispose();
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
