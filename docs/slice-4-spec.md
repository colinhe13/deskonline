# 切片 4 详细实施规格：3D Three.js 牌桌双轨表现补齐（穿戴、实体押物上桌、大额筹码砖、落魄态）

> **给执行 Worker 的必读说明**：
> 本切片所有 3D 几何体尺寸、材质颜色、骨骼/桌面坐标与内存回收规则均已精确给出，请**严格照参数实现，不要自行猜测坐标或大幅改动比例**。
> 同时必须严格守住既有 3D 测试红线：不改现有 4 个 `.glb` 与 `manifest.json`，不改 `status.ts` 输出格式，不破坏 `table3d.scene.memory.test.ts` 的零贴图/零材质泄漏断言。

---

## 0. 严格范围边界（严禁越界）

- **本切片必须完成**：
  1. 扩展 `Table3DSeat`、`Table3DModel` 与 `buildTable3DModel`（全部新增字段保持可选 `?`，保证所有既有 3D 测试夹具零报错），并将 `equippedItems`（自动排除本手已在底池 `pledgedItems` 中的 `instanceId`）、`isBroke`、`pledgedItems`、`myUserId` 从 `TableSurface.vue` 透传进 3D 模型。
  2. 新建纯数据模块 `web/src/table3d/chips.ts`：实现 5 档面额筹码拆解（含 `100,000` 黑金长方筹码方砖 Plaque + `25,000` / `5,000` / `1,000` / `500` + 小额兜底），用于 3D 底池与玩家下注区渲染。
  3. 新建 3D 道具构建模块 `web/src/table3d/props.ts`：用程序化低模圆润卡通 PBR 几何体精确实现全部 14 件可抵押物品的 3D 实体模型（支持穿戴态与底池托盘态），风格贴合现有黄昏包间与 chibi 角色。
  4. 升级 `web/src/table3d/scene.ts`：
     - 角色 3D 穿戴（帽子、墨镜、外套材质改色+领口饰件、右手腕手表、桌前压牌器）+ 本人第一人称压牌器/手表/袖口联动；
     - 押物上桌时从角色身上自动卸下，在 3D 牌桌中央「押物展示弧区」带绒布金边托盘实体摆放（可夺回战利品带青绿高亮光环，最多整齐排布 8 件不穿模）；
     - AI 夺宝穿戴与 3D 胸前名牌「战利品 / 夺自 XXX」与「吃土中」标识；
     - 破产落魄态（素色旧灰 T 恤材质、隐藏所有内置与商店饰品、轻微垂肩低头姿态、名牌「吃土中」徽标）；
     - 暴露只读可观测统计 `economy3DStats()` 供自动化回归测试断言，且所有每轮重建节点均通过 `clearGroup` / `disposeNode` 彻底释放，确保 `table3d.scene.memory.test.ts` 0 泄漏。
- **本切片严禁改动**：
  - 不改任何服务端文件（`server/` 0 改动）。
  - 不改 `web/public/table3d/avatars/*.glb`、`manifest.json`、`web/scripts/table3d/build-avatars.mjs`。
  - 不改 `web/src/table3d/status.ts`（保持 `table3d.status.test.ts` 精确断言不变）。

---

## 1. 数据模型透传（`types.ts`、`model.ts`、`TableSurface.vue`）

### 1.1 更新 `web/src/table3d/types.ts`

1. 引入 `EquippedItemView`（来自 `../stores/economy`）和 `PledgedItemInPot`（来自 `../stores/game`）。
2. `Table3DSeat` 新增可选字段：
   ```ts
   equippedItems?: EquippedItemView[];
   isBroke?: boolean;
   isAi?: boolean;
   ```
3. `Table3DModel` 新增可选字段：
   ```ts
   myUserId?: string | null;
   pledgedItems?: PledgedItemInPot[];
   ```
4. 新增只读可观测统计接口 `Table3DEconomyStats` 并作为可选方法 `economy3DStats?: () => Table3DEconomyStats;` 挂到 `Table3DSceneHandle`：
   ```ts
   export interface Table3DEconomyStats {
     wornPropCount: number;        // 场景内已挂载的随身饰品 3D 节点数（含压牌器与本人第一人称表/压牌器）
     potPledgedPropCount: number;  // 底池押物展示区渲染的 3D 物品数（最多 8）
     reclaimablePotCount: number;  // 底池押物中标记为“本人可夺回”的高亮托盘数
     brokeSeatCount: number;       // 处于落魄态的在座玩家数
     plaqueCount: number;          // 当前渲染的 100,000 黑金筹码方砖总数（底池+下注线）
     chipMeshCount: number;        // 当前渲染的圆形筹码总数（底池+下注线）
   }
   ```

### 1.2 更新 `web/src/table3d/model.ts`

1. `Table3DModelInput` 新增可选字段 `pledgedItems?: PledgedItemInPot[]`。
2. 在 `buildTable3DModel(input)` 内：
   - 构建 `pledgedIds = new Set((input.pledgedItems ?? []).map((i) => i.instanceId))`。
   - 对每个已占座位：
     - `equippedItems = (seat.equippedItems ?? []).filter((item) => !pledgedIds.has(item.instanceId))`（确保押上桌的穿戴件立刻从 3D 角色身上“卸下”！）。
     - `isBroke = !!seat.isBroke`
     - `isAi = !!seat.isAi`
   - 返回模型中附带 `myUserId: input.myUserId`、`pledgedItems: (input.pledgedItems ?? []).map((item) => ({ ...item }))`。

### 1.3 更新 `web/src/components/table/TableSurface.vue`

在 `buildTable3DModel({ ... })` 调用中补充传递：
```ts
pledgedItems: props.pokerState?.pledgedItems ?? [],
```

---

## 2. 新建高额桌筹码与方砖拆解模块（`web/src/table3d/chips.ts`）

纯函数模块（不依赖 Three.js，便于单测）：

```ts
export type ChipTierKey =
  | "plaque_100k"
  | "chip_25k"
  | "chip_5k"
  | "chip_1k"
  | "chip_500"
  | "chip_small";

export interface ChipTierSpec {
  key: ChipTierKey;
  value: number;
  isPlaque: boolean;
  color: number;
  trimColor: number;
}

export const CHIP_TIERS: readonly ChipTierSpec[] = [
  { key: "plaque_100k", value: 100_000, isPlaque: true, color: 0x181a24, trimColor: 0xe6b95c },
  { key: "chip_25k", value: 25_000, isPlaque: false, color: 0x1e9c6e, trimColor: 0xe8f5ee },
  { key: "chip_5k", value: 5_000, isPlaque: false, color: 0xe0702b, trimColor: 0xfff0d9 },
  { key: "chip_1k", value: 1_000, isPlaque: false, color: 0xe8c46a, trimColor: 0x3b2d14 },
  { key: "chip_500", value: 500, isPlaque: false, color: 0x7b5cc4, trimColor: 0xf1ebff },
  { key: "chip_small", value: 50, isPlaque: false, color: 0xdfe3ea, trimColor: 0x4c7fbf },
];

export interface ChipStackBucket {
  tier: ChipTierSpec;
  count: number;
}
```

实现 `decomposeChips(amount: number, opts?: { maxPlaques?: number; maxPerChipStack?: number }): ChipStackBucket[]`：
- 若 `!Number.isFinite(amount) || amount <= 0`，返回 `[]`。
- 贪心从高面额往下拆解（`100_000` → `25_000` → `5_000` → `1_000` → `500`）：
  - `plaque_100k`：`count = Math.min(opts?.maxPlaques ?? 6, Math.floor(rem / 100_000))`（`rem %= 100_000`）
  - `chip_25k` / `chip_5k` / `chip_1k` / `chip_500`：各自 `Math.min(opts?.maxPerChipStack ?? 10, Math.floor(rem / tier.value))`，`rem %= tier.value`。
- 若拆完后结果为空（例如历史小额测试 `amount = 400`、`100`）：用 `chip_small` 生成 `Math.min(opts?.maxPerChipStack ?? 10, Math.max(1, Math.round(amount / 50)))` 枚兜底，确保小额场景也有正常筹码堆。

---

## 3. 新建 3D 道具几何构建模块（`web/src/table3d/props.ts`）

仅在 3D 动态分包内引入 Three.js。严格遵循以下精确几何体、尺寸与色板，**所有 mesh 的 geometry 和 material 均挂在该 group 下以便 `disposeNode` 统一释放**（不要创建 CanvasTexture，全部使用轻量 PBR `MeshStandardMaterial`，0 贴图开销！）：

### 3.1 导出外套色板查询函数 `outerwearPalette(itemId: string)`

```ts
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
    case "outerwear_leather":
      return { top: 0x1f2229, cuff: 0x17191f, accent: 0xcbd2dc, roughness: 0.38, metalness: 0.18 };
    case "outerwear_suit":
      return { top: 0x1c2d4a, cuff: 0x152238, accent: 0xe6be63, roughness: 0.65, metalness: 0.08 };
    case "outerwear_cashmere":
      return { top: 0xb89365, cuff: 0x9e7b4f, accent: 0xf4eee2, roughness: 0.92, metalness: 0 };
    default:
      return null;
  }
}
```

### 3.2 导出 `createItemPropMesh(itemId: string, mode: "worn" | "pot"): THREE.Group`

按以下 5 大类精确构建（单位：米，适配 chibi 角色头半径 `0.22`、桌牌宽 `0.21`）：

1. **压牌器（`card_guard_*`）**：
   - `card_guard_brass`（黄铜定制压牌器）：
     - 底座币：`CylinderGeometry(0.044, 0.046, 0.014, 20)`，颜色 `0xc99a3b`（`metalness: 0.78, roughness: 0.28`），位置 `(0, 0.007, 0)`；
     - 顶面金环：`TorusGeometry(0.032, 0.004, 8, 20)`，`rotation.x = Math.PI / 2`，位置 `(0, 0.015, 0)`，颜色 `0xebd083`（`metalness: 0.85, roughness: 0.22`）。
   - `card_guard_silver`（纯银骰子压牌器）：
     - 骰子主体：`BoxGeometry(0.056, 0.056, 0.056)`，颜色 `0xdce2ec`（`metalness: 0.85, roughness: 0.2`），位置 `(0, 0.028, 0)`，`rotation.y = 0.35`；
     - 顶面黑曜点数：3 个小扁圆柱 `CylinderGeometry(0.006, 0.006, 0.004, 10)` 沿对角排布在 `y = 0.057`，颜色 `0x1e2230`。
   - `card_guard_gold`（纯金龙纹压牌器）：
     - 八角金币：`CylinderGeometry(0.05, 0.052, 0.018, 8)`，颜色 `0xf2c14e`（`metalness: 0.9, roughness: 0.18`），位置 `(0, 0.009, 0)`；
     - 顶部龙纹浮雕球环：`TorusKnotGeometry(0.018, 0.005, 24, 6, 2, 3)`，`rotation.x = Math.PI / 2`，位置 `(0, 0.022, 0)`，颜色 `0xffe28a`（`metalness: 0.92, roughness: 0.16`）。

2. **帽子（`hat_*`）**：`pot` 模式整体缩放 `0.42` 以整齐落在托盘上；`worn` 模式比例 `1.0`：
   - `hat_cap`（潮牌鸭舌帽）：
     - 帽冠半球：`SphereGeometry(0.225, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)`，颜色 `0x1f3458`（`roughness: 0.82`），位置 `(0, 0, 0)`；
     - 帽檐（朝 `+Z` 向前伸出）：`CylinderGeometry(0.16, 0.18, 0.018, 16)`，`scale.set(1.05, 1, 1.35)`，位置 `(0, 0.012, 0.145)`，`rotation.x = 0.08`，颜色 `0x172744`；
     - 正面金徽标：`BoxGeometry(0.055, 0.036, 0.012)`，位置 `(0, 0.095, 0.215)`，颜色 `0xe8c46a`（`metalness: 0.75, roughness: 0.28`）。
   - `hat_fedora`（经典爵士礼帽）：
     - 椭圆宽檐：`CylinderGeometry(0.31, 0.32, 0.016, 24)`，`scale.set(1.0, 1, 1.12)`，颜色 `0x222026`（`roughness: 0.85`），位置 `(0, 0.008, 0)`；
     - 帽筒：`CylinderGeometry(0.165, 0.205, 0.18, 20)`，颜色 `0x28262e`（`roughness: 0.82`），位置 `(0, 0.10, 0)`；
     - 酒红金边帽带：`CylinderGeometry(0.206, 0.209, 0.034, 20)`，颜色 `0x8c2432`（`roughness: 0.6`），位置 `(0, 0.035, 0)`。

3. **墨镜（`eyewear_*`）**：`pot` 模式整体缩放 `0.48`（底面平放托盘）；`worn` 模式比例 `1.0`：
   - 统一结构：左镜片 + 右镜片（中心 `x = ±0.078`）、鼻梁横杆（`x = 0`）、左/右镜腿（`x = ±0.155`, 沿 `-Z` 伸展 `0.15`）：
   - `eyewear_aviator`：银金属细框 `0xd6dce5`（`metalness: 0.85, roughness: 0.2`）+ 经典墨绿镜片 `0x18382c`（`roughness: 0.15, metalness: 0.35`）+ 双鼻梁；
   - `eyewear_designer`：哑光黑厚框 `0x17181d`（`roughness: 0.45`）+ 深炭亮镜片 `0x0e1016`（`roughness: 0.1, metalness: 0.45`）+ 镜角橙金铆钉 `0xe08a3c`；
   - `eyewear_gold`：18K 香槟金细框 `0xf0c75e`（`metalness: 0.9, roughness: 0.16`）+ 琥珀茶色镜片 `0x6b3a16`（`roughness: 0.12, metalness: 0.4`）。

4. **外套（`outerwear_*`）**：
   - `worn` 模式（精致翻领/围领饰件，贴合颈部 `[0, 0.56, 0.04]` 不与手臂穿模）：
     - `outerwear_leather`：两侧 V 型银拉链皮翻领（2 个倾斜薄盒 `0x1f2229` + 银色拉链条 `0xcbd2dc`）；
     - `outerwear_suit`：午夜蓝戗驳领（2 个对称倾斜盒 `0x1c2d4a`）+ 暖金领针小球 `0xe6be63`；
     - `outerwear_cashmere`：环绕颈部的象牙白羊绒围领圆环 `TorusGeometry(0.145, 0.038, 10, 20)`（`0xf4eee2, roughness: 0.95`）+ 驼色下垂围巾片 `0xb89365`。
   - `pot` 模式（叠好的高定折叠外套迷你实体，尺寸 `0.12 × 0.042 × 0.095`）：
     - 主体折叠衣身（用对应 `outerwearStyleForItem` 颜色与粗糙度）+ 顶部装饰领口/金扣细节，一目了然是折好拍在桌上的外套！

5. **手表（`wrist_*`）**：`worn` 模式整体绕手腕贴合（半径约 `0.056`）；`pot` 模式缩放 `1.15` 端正立于托盘：
   - 统一结构：表带环 `TorusGeometry(0.052, 0.011, 8, 20)` + 表壳 `CylinderGeometry(0.032, 0.032, 0.016, 18)` + 表盘面 + 表冠：
   - `wrist_mechanical`：精钢表带 `0xc8cfd9`（`metalness: 0.85, roughness: 0.22`）+ 银白表盘 `0xf2f4f8` + 蓝钢指针 `0x224b9c`；
   - `wrist_submariner`：间金表带 `0xd8be6e`（`metalness: 0.88, roughness: 0.2`）+ 祖母绿潜航者表圈 `0x0f6b48`（`metalness: 0.45, roughness: 0.22`）+ 黑表盘 `0x111419`；
   - `wrist_tourbillon`：玫瑰金酒桶表壳 `0xd9937a`（`metalness: 0.9, roughness: 0.16`）+ 镂空深黑表盘 `0x14131c` + 中心鎏金陀飞轮环 `0xffcf5c`（`emissive: 0x5c4208, emissiveIntensity: 0.45`）。

---

## 4. 升级 3D 场景渲染（`web/src/table3d/scene.ts`）

### 4.1 角色穿戴、材质覆盖与破产落魄态

在 `AvatarSlot` 中新增：
- `wearableGroup: THREE.Group`（挂载到 `slot.group`，每轮在 `renderSeats` 中用 `clearGroup(slot.wearableGroup)` 重建并挂载对应饰品）
- `baseMaterialColors: Map<THREE.Material, { color: number; roughness: number; metalness: number }>`（首次拿到 `lease` 或 `placeholder` 时缓存原始 `"top"` / `"cuff"` 材质参数，以便卸下外套或解除破产态时精确恢复原色！）

在 `applySlotAppearance(slot: AvatarSlot, seat: Table3DSeat)` 中（在 `renderSeats` 以及 `subscribeAvatar` 异步加载完成回调里**都要调用**，防止加载完成瞬间丢失穿搭/落魄态！）：
1. **隐藏/显示内置 GLB 配饰**：
   - 遍历 `slot.lease.root`，对名称匹配 `part_glasses` / `part_sunglasses` / `part_headphones` / `part_earring_L` / `part_earring_R` / `part_hairpin` 的节点：
     - 若 `seat.isBroke === true`：全部设为 `visible = false`；
     - 否则若 `seat.equippedItems` 包含 `slot === "eyewear"`：仅隐藏 `part_glasses` 和 `part_sunglasses`（避免双层眼镜穿模）；
     - 否则若 `seat.equippedItems` 包含 `slot === "headwear"`：隐藏 `part_hairpin` 和 `part_headphones`；
     - 否则恢复 `visible = true`。
2. **上衣/袖口材质覆写（外套 or 破产旧 T 恤）**：
   - 若 `seat.isBroke === true`：用 `BROKE_OUTFIT_STYLE` 覆写名为 `"top"` / `"cuff"` 的材质（placeholder 则覆写 `placeholderMaterials[0]`）。
   - 否则若 `seat.equippedItems` 中有 `slot === "outerwear"`：用 `outerwearStyleForItem(item.itemId)` 覆写 `"top"` / `"cuff"` 材质。
   - 否则从 `baseMaterialColors` 恢复默认色板与粗糙度。
3. **破产垂肩低头姿态**：
   - `slot.group.position.y = seat.isBroke ? -0.045 : 0;`
   - `slot.group.rotation.x = seat.isBroke ? 0.12 : 0;`
4. **挂载随身 3D 道具到 `slot.wearableGroup`**（`seat.isBroke` 为 true 时不挂载任何饰品）：
   - 先 `clearGroup(slot.wearableGroup)`；
   - 遍历 `seat.equippedItems ?? []`：
     - `slot === "headwear"`：`prop = createItemPropMesh(item.itemId, "worn")`，`prop.position.set(0, 0.99, 0.01)`，`prop.rotation.x = -0.06`；
     - `slot === "eyewear"`：`prop = createItemPropMesh(item.itemId, "worn")`，`prop.position.set(0, 0.815, 0.238)`；
     - `slot === "outerwear"`：`prop = createItemPropMesh(item.itemId, "worn")`，`prop.position.set(0, 0.56, 0.04)`；
     - `slot === "wrist"`：`prop = createItemPropMesh(item.itemId, "worn")`，`prop.position.set(-0.20, 0.145, 0.285)`；
     - `slot === "card_guard"`：不挂在人物身上，而是挂在 `seatGroup` 该座位的桌毡前方 `(0, TABLE_TOP_Y + 0.012, 0.34)`！
   - 注意同步更新 `wornPropCount` 计数，并在 `disposeAvatarSlot` 中也 `clearGroup(slot.wearableGroup)`。

### 4.2 本人第一人称穿戴与落魄态同步（`heroRig` & `hand`）

新增 `heroPropGroup = new THREE.Group()` 挂在 `heroRig` 下（在 `rebuild()` 每次先 `clearGroup(heroPropGroup)`，在 `dispose()` 中清理）：
1. 读取 `hero = model.mySeatIndex === null ? null : model.seats.find((s) => s.seatIndex === model.mySeatIndex)`。
2. **袖口颜色**：
   - 若 `hero?.isBroke`：`handCuffMaterial.color.setHex(BROKE_OUTFIT_STYLE.cuff)`，`handCuffMaterial.roughness = BROKE_OUTFIT_STYLE.roughness`；
   - 否则若 `hero` 穿戴了 `outerwear`：采用对应 `outerwearStyle.cuff` 与 `roughness`；
   - 否则沿用 `heroPreset.palette.cuff` 与 `roughness = 0.85`。
3. **本人第一人称压牌器**：
   - 若 `!hero?.isBroke`，且 `hero?.equippedItems` 中有 `slot === "card_guard"`：
     - `guard = createItemPropMesh(item.itemId, "worn")`，放于 `heroPropGroup` 中 `(0.29, TABLE_TOP_Y + 0.008, TABLE_HALF_B - 0.78)`（紧贴本人两张底牌右侧，绝不遮挡看牌），`wornPropCount += 1`。
4. **本人第一人称手表**：
   - 若 `!hero?.isBroke`，且 `hero?.equippedItems` 中有 `slot === "wrist"`：
     - `watch = createItemPropMesh(item.itemId, "worn")`，放于 `heroPropGroup` 中 `(-0.36, TABLE_TOP_Y + 0.088, 1.02 + 0.105)`（精确套在左手掌与袖口之间！），`watch.rotation.y = Math.PI / 2`，`wornPropCount += 1`。

### 4.3 3D 名牌（`plateTexture`）更新

在 `plateTexture(seat)` 中：
- 筹码与下注金额用千分位格式化（`seat.chips.toLocaleString("en-US")`）；
- `seat.isBroke` 为 true 时：
  - 外框色改用 `#e09f5a`（若非当前行动者）；
  - `badges` 追加 `"吃土中"`；
- 若 `seat.equippedItems?.some((i) => !!i.originalOwnerName)`：
  - 取首位原主昵称，在 `badges` 追加 `` `夺自${firstOwner.slice(0, 4)}` ``（简短防溢出）。

### 4.4 3D 底池押物实体展示弧区（`pledgeGroup`）

1. 在场景初始化创建 `const pledgeGroup = new THREE.Group(); root.add(pledgeGroup);`（并在 `dispose()` 中 `clearGroup(pledgeGroup)`）。
2. 新建 `renderPledgedItems()`，在 `rebuild()` 中调用：
   - 先 `clearGroup(pledgeGroup)`，重置 `potPledgedPropCount = 0`、`reclaimablePotCount = 0`。
   - 取 `items = [...(model.pledgedItems ?? [])].sort((a, b) => b.value - a.value).slice(0, 8)`（最多整齐展示 8 件，高价优先，彻底防穿模）。
   - 坐标布局（位于公共牌 `z = 0.06` 后方、底池筹码 `x >= 0.34` 左侧，绝不重叠）：
     - 若 `items.length <= 4`：单排，在 `x ∈ [-0.74, +0.02]` 等距分布，`z = -0.50 + Math.abs(t) * 0.06`（轻微弧形）；
     - 若 `5 <= items.length <= 8`：前排 4 件（`z = -0.40`）、后排剩余件（`z = -0.64`），每排在 `x ∈ [-0.78, +0.04]` 等距分布。
   - 每件押物生成一个组合 `holder = new THREE.Group()`：
     - **绒布金边展示托盘**：
       - 底盘 `CylinderGeometry(0.086, 0.092, 0.010, 20)`，颜色 `0x1e1c2e`（`roughness: 0.85`），位置 `(0, TABLE_TOP_Y + 0.005, 0)`；
       - 外圈光环 `TorusGeometry(0.088, 0.005, 8, 24)`，`rotation.x = Math.PI / 2`，位置 `(0, TABLE_TOP_Y + 0.011, 0)`：
         - 判断 `isReclaimable = !!item.originalOwnerId && item.originalOwnerId === model.myUserId && item.pledgedByUserId !== model.myUserId`；
         - 若 `isReclaimable`：颜色 `0x74efd1` + `emissive: 0x2b8f7a, emissiveIntensity: 0.7`（醒目复仇夺回光环！），`reclaimablePotCount += 1`；
         - 否则：颜色 `0xd8b678`（`metalness: 0.65, roughness: 0.35`）。
     - **押物 3D 实体**：`prop = createItemPropMesh(item.itemId, "pot")`，放在 `(0, TABLE_TOP_Y + 0.012, 0)`，轻微朝向视角（`rotation.y = 0.25`）。
     - `potPledgedPropCount += 1`，`pledgeGroup.add(holder)`。

### 4.5 3D 5 档面额筹码与 10 万黑金方砖（升级 `renderChips`）

1. 在场景初始化阶段为 `CHIP_TIERS` 预建**共享材质表** `chipTierMaterials`（主色 + 镶边色各 1 份，并在 `dispose()` 中全部 `dispose()`，绝不在每轮 `rebuild` 新建共享贴图！）。
2. `renderChips()` 使用 `decomposeChips(model.pot, { maxPlaques: 6, maxPerChipStack: 10 })` 渲染中央底池（位于 `x = 0.36 + col * 0.145, z = -0.56`）：
   - 对 `bucket.tier.isPlaque === true`（`100,000` 黑金方砖）：
     - 每枚由黑底方砖 `BoxGeometry(0.155, 0.018, 0.092)` + 鎏金中带 `BoxGeometry(0.16, 0.006, 0.022)` 叠放，`y = TABLE_TOP_Y + 0.009 + i * 0.020`，累加 `plaqueCount`。
   - 对圆形筹码：
     - `CylinderGeometry(CHIP_RADIUS, CHIP_RADIUS, 0.016, 20)`，使用对应 `tier` 材质，累加 `chipMeshCount`。
3. 对每个在座且 `seat.bet > 0` 的玩家，同样调用 `decomposeChips(seat.bet, { maxPlaques: 3, maxPerChipStack: 8 })` 摆放在下注线 `(seat.pose.x * 0.62, y, seat.pose.z * 0.62)`（多档时横向微偏移 `±0.08` 避免重叠）。

---

## 5. 测试要求（必须全部补齐并真实覆盖）

1. **新增 `web/src/__tests__/table3d.economy.test.ts`**：
   - **筹码拆解单测（`decomposeChips`）**：
     - `amount = 250,000` → 2 枚 `plaque_100k` + 2 枚 `chip_25k`；
     - `amount = 50,000` → 2 枚 `chip_25k`（0 方砖）；
     - `amount = 1,500` → 1 枚 `chip_1k` + 1 枚 `chip_500`；
     - `amount = 400`（小额兜底）→ `chip_small` 非空；`amount = 0` → 空数组。
   - **3D 数据模型同步单测（`buildTable3DModel`）**：
     - 同一份快照里，某件已穿戴的 `instanceId` 若出现在 `pledgedItems` 中，则该座位的 `equippedItems` 自动将其剔除（卸下上桌），同时 `model.pledgedItems` 保留该物品；
     - `isBroke` 与 `myUserId` 正确透传。
   - **3D 场景渲染与内存回归单测（`createTable3DScene`）**：
     - 有穿戴物品（含帽子/墨镜/外套/手表/压牌器）与 AI 战利品时，`economy3DStats().wornPropCount > 0`；
     - 玩家押上 3 件物品（含 1 件 `originalOwnerId === myUserId` 的战利品）时，`potPledgedPropCount === 3`、`reclaimablePotCount === 1`；
     - 一次押上 10 件物品时，`potPledgedPropCount === 8`（封顶防穿模）；
     - 底池 `350,000` 时，`plaqueCount >= 3`；
     - 座位 `isBroke: true` 时，`brokeSeatCount === 1` 且该座不挂载穿戴道具；
     - **内存零泄漏**：连续 20 次交替切换「满身穿戴 + 8 件押物 + 350,000 大池」与「破产落魄态 + 0 押物」，`textureStats().roundLive` 保持恒定且 `dispose()` 后 `roundLive === 0`、`sharedLive === 0`！
2. **确认全部既有 3D 测试无回归**（`table3d.avatars.*`、`table3d.labels.test.ts`、`table3d.layout.test.ts`、`table3d.model.test.ts`、`table3d.regression.test.ts`、`table3d.scene.memory.test.ts`、`table3d.scene.test.ts`、`table3d.status.test.ts`、`table3d.switch.test.ts`、`table3d.waitingHint.test.ts` 全部通过）。

---

## 6. 完成前必跑验证命令

在向 `t13r` 汇报前，必须亲自执行并确认全部退出码为 `0`：

```bash
cd /Users/colinhe/Projects/personal/deskonline/web
npm test -- --run
npm run build

cd /Users/colinhe/Projects/personal/deskonline/server
npm test -- --run
```

全部通过后，用 `hc send t13r` 汇报改动文件清单与验证结果。
