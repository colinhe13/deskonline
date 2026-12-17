# 切片 1 详细实施规格：高额桌数值重标、总资产与商店/背包、AI 准入、低保与 2D 落魄态

> **给执行 Worker 的必读说明**：
> 请严格按本规格逐项修改，不要遗漏字段名、错误码或测试更新，也不要提前实现切片 2~4 的内容。完成后请跑通文末全部验证命令，再通过 `hc send t13r` 向主控汇报改动文件列表与测试结果。

---

## 0. 严格范围边界（严禁越界）

- **本切片必须完成**：
  1. 数据库 Schema 与 SQL Migration（`UserItem`、`DailyBailout`、`User.points` 默认值改为 `500000`）。
  2. 高额直播桌数值重标（默认盲注 `500/1000`、带入 `50000~300000`、初始积分 `500000`、AI 底仓 `5000000`、每日低保 `50000` × 2 次）。
  3. 经济与物品后端服务 + REST API（商品目录、我的资产与背包、购买、穿戴/卸下、原价回收、领取每日低保）+ 内存缓存（确保 `roomStatePayload` 保持同步）。
  4. 总资产排行榜升级（`total = points + tableChips + itemsValue`，`dailyDelta` 排除商店买卖与低保，新增 `itemsValue`、`isBroke`）。
  5. AI 4 档总资产准入校验与排序展示（`AI_XiaoMei: 0`, `AI_LaoWang: 600000`, `AI_XiaoZhi: 1000000`, `AI_AQiang: 2000000`）。
  6. 前端商店/背包弹窗（大厅 + 牌桌局内均可打开）、每日低保入口、金额千分位格式化、2D 座位穿戴图标与破产「吃土中」态、AI 选择器解锁状态。
- **本切片严禁改动**：
  - 不改 `server/src/poker/engine.ts`、`betting.ts`、`actions.ts` 的核心牌局押物下注逻辑（切片 2）。
  - 不改 `server/src/ai/decision.ts` 的 AI 决策逻辑（切片 3）。
  - 不改 `web/src/table3d/` 和 `web/scripts/table3d/` 的 3D 渲染与模型脚本（切片 4）。

---

## 1. 数据库 Schema 与 Migration

### 1.1 修改 `server/prisma/schema.prisma`

1. `User` 模型修改与补充关系：
   - 将 `points Int @default(10000)` 改为 `points Int @default(500000)`。
   - 在 `User` 关系区新增：
     ```prisma
     items         UserItem[]     @relation("UserOwnedItems")
     dailyBailouts DailyBailout[]
     ```
2. 在文件末尾新增 `UserItem` 和 `DailyBailout` 两个模型（字段同时为切片 2/3 预留，避免后续重复改表）：
   ```prisma
   model UserItem {
     id              String   @id @default(uuid())
     itemId          String   @map("item_id") @db.VarChar(64)
     ownerId         String   @map("owner_id")
     purchasePrice   Int      @map("purchase_price")
     equipped        Boolean  @default(false)
     status          String   @default("owned") @db.VarChar(16) // "owned" | "pledged"
     pledgedRoomId   String?  @map("pledged_room_id") @db.VarChar(32)
     pledgedHandId   String?  @map("pledged_hand_id") @db.VarChar(64)
     originalOwnerId String?  @map("original_owner_id")
     createdAt       DateTime @default(now()) @map("created_at")
     updatedAt       DateTime @updatedAt @map("updated_at")

     owner User @relation("UserOwnedItems", fields: [ownerId], references: [id], onDelete: Cascade)

     @@index([ownerId, status])
     @@index([pledgedRoomId, status])
     @@map("user_items")
   }

   model DailyBailout {
     id          String   @id @default(uuid())
     userId      String   @map("user_id")
     beijingDate String   @map("beijing_date") @db.VarChar(10) // "YYYY-MM-DD"
     amount      Int
     createdAt   DateTime @default(now()) @map("created_at")

     user User @relation(fields: [userId], references: [id], onDelete: Cascade)

     @@index([userId, beijingDate])
     @@map("daily_bailouts")
   }
   ```

### 1.2 新增 Migration SQL 文件

创建 `server/prisma/migrations/20261217130000_add_economy_items_and_bailout/migration.sql`：

```sql
-- Update default starting points to high-stakes scale (500,000)
ALTER TABLE "users" ALTER COLUMN "points" SET DEFAULT 500000;

-- CreateTable
CREATE TABLE "user_items" (
    "id" TEXT NOT NULL,
    "item_id" VARCHAR(64) NOT NULL,
    "owner_id" TEXT NOT NULL,
    "purchase_price" INTEGER NOT NULL,
    "equipped" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(16) NOT NULL DEFAULT 'owned',
    "pledged_room_id" VARCHAR(32),
    "pledged_hand_id" VARCHAR(64),
    "original_owner_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_bailouts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "beijing_date" VARCHAR(10) NOT NULL,
    "amount" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_bailouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_items_owner_id_status_idx" ON "user_items"("owner_id", "status");

-- CreateIndex
CREATE INDEX "user_items_pledged_room_id_status_idx" ON "user_items"("pledged_room_id", "status");

-- CreateIndex
CREATE INDEX "daily_bailouts_user_id_beijing_date_idx" ON "daily_bailouts"("user_id", "beijing_date");

-- AddForeignKey
ALTER TABLE "user_items" ADD CONSTRAINT "user_items_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_bailouts" ADD CONSTRAINT "daily_bailouts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

修改后务必运行：`cd server && npx prisma generate`。

---

## 2. 服务端精确实现清单

### 2.1 新建 `server/src/economy/catalog.ts`

定义全部常量、类型与 14 件人民币真实物价可抵押装饰品目录（严格不包含任何筹码材质）：

```ts
export type ItemSlot =
  | "card_guard"
  | "headwear"
  | "eyewear"
  | "outerwear"
  | "wrist";

export interface ItemCatalogEntry {
  id: string;
  name: string;
  slot: ItemSlot;
  slotLabel: string;
  price: number;
  icon: string;
  description: string;
  pledgeable: true;
}

export const INITIAL_USER_POINTS = 500_000;
export const INITIAL_AI_POINTS = 5_000_000;

export const DEFAULT_SMALL_BLIND = 500;
export const DEFAULT_BIG_BLIND = 1_000;
export const DEFAULT_MIN_BUY_IN = 50_000;
export const DEFAULT_MAX_BUY_IN = 300_000;

export const BAILOUT_THRESHOLD = 50_000;
export const BAILOUT_AMOUNT = 50_000;
export const BAILOUT_DAILY_LIMIT = 2;

export const AI_ASSET_THRESHOLDS: Readonly<Record<string, number>> = {
  AI_XiaoMei: 0,
  AI_LaoWang: 600_000,
  AI_XiaoZhi: 1_000_000,
  AI_AQiang: 2_000_000,
};

export function getAiMinTotalAssets(username: string): number {
  return AI_ASSET_THRESHOLDS[username] ?? 0;
}
```

物品目录 `ITEM_CATALOG: readonly ItemCatalogEntry[]` 固定包含以下 14 件：
1. `card_guard_brass` / `黄铜定制压牌器` / `card_guard` (`压牌器`) / `1000` / icon `"🪙"` / `"复古拉丝黄铜，入门级牌桌镇物"`
2. `card_guard_silver` / `纯银骰子压牌器` / `card_guard` (`压牌器`) / `3000` / icon `"🎲"` / `"925 纯银精雕，压住一手好牌"`
3. `card_guard_gold` / `纯金龙纹压牌器` / `card_guard` (`压牌器`) / `15000` / icon `"🐉"` / `"足金浮雕龙纹，高额桌身份象征"`
4. `hat_cap` / `潮牌鸭舌帽` / `headwear` (`帽子`) / `1500` / icon `"🧢"` / `"低调压低帽檐，藏住微表情"`
5. `hat_fedora` / `经典爵士礼帽` / `headwear` (`帽子`) / `5000` / icon `"🎩"` / `"老派牌手最爱的复古羊毛礼帽"`
6. `eyewear_aviator` / `经典飞行员墨镜` / `eyewear` (`墨镜`) / `2500` / icon `"🕶️"` / `"防眼神泄密的基础款偏光镜"`
7. `eyewear_designer` / `设计师潮牌墨镜` / `eyewear` (`墨镜`) / `6000` / icon `"👓"` / `"手工板材镜框，冷面气场拉满"`
8. `eyewear_gold` / `金丝奢华墨镜` / `eyewear` (`墨镜`) / `18000` / icon `"✨"` / `"18K 镀金镜腿，灯光下自带焦点"`
9. `outerwear_leather` / `机车皮夹克` / `outerwear` (`外套`) / `12000` / icon `"🧥"` / `"头层小牛皮夹克，硬派牌风标配"`
10. `outerwear_suit` / `高定西装外套` / `outerwear` (`外套`) / `35000` / icon `"🤵"` / `"意式剪裁羊毛西装，直播桌正装"`
11. `outerwear_cashmere` / `限量羊绒大衣` / `outerwear` (`外套`) / `68000` / icon `"🧣"` / `"双面阿拉善山羊绒，豪客气场"`
12. `wrist_mechanical` / `入门机械腕表` / `wrist` (`手表`) / `25000` / icon `"⌚"` / `"精钢背透自动机械，看表思考专用"`
13. `wrist_submariner` / `潜航者名表` / `wrist` (`手表`) / `100000` / icon `"⏱️"` / `"经典绿金潜航者，河牌押物硬通货"`
14. `wrist_tourbillon` / `顶奢陀飞轮腕表` / `wrist` (`手表`) / `250000` / icon `"💎"` / `"镂空陀飞轮旗舰，一表顶半桌筹码"`

同时导出：`listCatalog()`、`getCatalogItem(itemId: string)`。

### 2.2 更新 `server/src/points/points.service.ts`

将第 6 行扩展为：
```ts
export type PointsTxType =
  | "buy_in"
  | "refund"
  | "settle"
  | "item_buy"
  | "item_sell"
  | "bailout";
```

### 2.3 新建 `server/src/economy/economy.cache.ts`

为了保持 `LobbyHandler.roomStatePayload(room)` **完全同步**（不要改成 `async`，否则会破坏现有房间广播链与测试），用内存缓存存放每个在座玩家的公开装扮与破产/资产快照：

```ts
import type { ItemSlot } from "./catalog.js";

export interface EquippedItemView {
  instanceId: string;
  itemId: string;
  name: string;
  slot: ItemSlot;
  price: number;
  icon: string;
  originalOwnerName?: string;
}

export interface SeatEconomyCacheEntry {
  equippedItems: EquippedItemView[];
  isBroke: boolean;
  totalAssets: number;
  itemsValue: number;
}
```

提供方法：
- `getSeatEconomy(userId: string): SeatEconomyCacheEntry | undefined`
- `setSeatEconomy(userId: string, entry: SeatEconomyCacheEntry): void`
- `deleteSeatEconomy(userId: string): void`
- `clearEconomyCacheForTests(): void`

### 2.4 新建 `server/src/economy/economy.service.ts`

导出类型：
- `UserInventoryItem`：`{ instanceId: string; itemId: string; name: string; slot: ItemSlot; slotLabel: string; icon: string; purchasePrice: number; equipped: boolean; status: "owned" | "pledged"; originalOwnerId: string | null; createdAt: string }`
- `BailoutStatus`：`{ eligible: boolean; threshold: number; amount: number; usedToday: number; dailyLimit: number; remainingToday: number }`
- `UserAssetSummary`：`{ points: number; tableChips: number; itemsValue: number; itemCount: number; totalAssets: number; isBroke: boolean; bailout: BailoutStatus }`

导出函数（全部走 `prisma.$transaction` 保证原子性）：
1. `beijingDateKey(now: Date = new Date()): string`：按 UTC+8 输出 `"YYYY-MM-DD"`。
2. `getUserAssetSummary(userId: string, tableChips: number, now?: Date): Promise<UserAssetSummary>`：
   - 查询 `prisma.user.findUnique({ where: { id: userId }, select: { id: true, points: true, isAi: true } })`（不存在抛 `USER_NOT_FOUND`）；
   - 查询 `prisma.userItem.findMany({ where: { ownerId: userId, status: { in: ["owned", "pledged"] } }, select: { purchasePrice: true } })`；
   - 查询 `prisma.dailyBailout.count({ where: { userId, beijingDate: beijingDateKey(now) } })`；
   - 计算：
     - `itemsValue = items.reduce((s, i) => s + i.purchasePrice, 0)`
     - `itemCount = items.length`
     - `totalAssets = user.points + tableChips + itemsValue`
     - `isBroke = !user.isAi && user.points + tableChips < BAILOUT_THRESHOLD && itemCount === 0`
     - `remainingToday = Math.max(0, BAILOUT_DAILY_LIMIT - usedToday)`
     - `eligible = isBroke && remainingToday > 0`
3. `listUserInventory(userId: string): Promise<UserInventoryItem[]>`：
   - 查询 `prisma.userItem.findMany({ where: { ownerId: userId }, orderBy: [{ equipped: "desc" }, { createdAt: "desc" }] })`，结合 `getCatalogItem(row.itemId)` 映射返回（忽略未知 `itemId`）。
4. `refreshUserEconomyCache(userId: string, tableChips: number): Promise<SeatEconomyCacheEntry | null>`：
   - 查询用户余额、持有物品（`status: { in: ["owned", "pledged"] }`），提取 `equipped === true && status === "owned"` 的物品组装为 `EquippedItemView[]`（若 `originalOwnerId` 存在可解析其 username 为 `originalOwnerName`），计算 `isBroke` 与 `totalAssets`，写入 `economyCache` 并返回。
   - **重要容错**：如果 `prisma.userItem?.findMany` 在旧测试 mock 中不存在，直接 `return null` 不抛异常。
5. `buyItem(userId: string, itemId: string, tableChips: number)`：
   - 校验 `const catalogItem = getCatalogItem(itemId)`（不存在抛 `INVALID_ITEM`）。
   - 在 `prisma.$transaction` 内：
     - 原子扣款：`tx.user.updateMany({ where: { id: userId, points: { gte: catalogItem.price } }, data: { points: { decrement: catalogItem.price } } })`，若 `count === 0` 抛 `INSUFFICIENT_POINTS`。
     - 读取最新 `points` 并创建 `PointsTransaction`（`delta: -catalogItem.price, balanceAfter, type: "item_buy"`）。
     - 检查用户当前在 `catalogItem.slot` 下是否已有 `equipped: true` 的物品（查该用户全部 `equipped: true` 的 `UserItem`，用 `getCatalogItem(r.itemId)?.slot === catalogItem.slot` 判断）：若没有，则新物品 `equipped = true`；若已有（包括买第 2 件同款），则新物品 `equipped = false`（进背包）。
     - 创建 `UserItem`（`itemId`, `ownerId: userId`, `purchasePrice: catalogItem.price`, `equipped`, `status: "owned"`）。
   - 事务后刷新 `refreshUserEconomyCache(userId, tableChips)`，返回 `{ item, summary, inventory }`。
6. `equipItem(userId: string, instanceId: string, equipped: boolean, tableChips: number)`：
   - 在 `prisma.$transaction` 内：
     - 查询 `tx.userItem.findUnique({ where: { id: instanceId } })`；不存在或 `ownerId !== userId` 抛 `ITEM_NOT_FOUND`；若 `status !== "owned"` 抛 `ITEM_PLEDGED`。
     - 取 `slot = getCatalogItem(target.itemId)?.slot`（若无抛 `INVALID_ITEM`）。
     - 若 `equipped === true`：查出该用户所有 `equipped: true` 的物品，将其中同 `slot` 且 `id !== instanceId` 的记录更新为 `equipped: false`，再将 `instanceId` 更新为 `equipped: true`。
     - 若 `equipped === false`：将 `instanceId` 更新为 `equipped: false`。
   - 事务后刷新 `refreshUserEconomyCache(userId, tableChips)`，返回 `{ inventory, summary }`。
7. `sellItem(userId: string, instanceId: string, tableChips: number)`：
   - 在 `prisma.$transaction` 内：
     - 查询 `tx.userItem.findUnique({ where: { id: instanceId } })`；不存在或 `ownerId !== userId` 抛 `ITEM_NOT_FOUND`；若 `status !== "owned"` 抛 `ITEM_PLEDGED`。
     - 条件删除 `tx.userItem.deleteMany({ where: { id: instanceId, ownerId: userId, status: "owned" } })`，若 `count !== 1` 抛 `ITEM_PLEDGED`。
     - 返还 100% 原价：`tx.user.update({ where: { id: userId }, data: { points: { increment: target.purchasePrice } }, select: { points: true } })`。
     - 写 `PointsTransaction`（`delta: target.purchasePrice, balanceAfter: updated.points, type: "item_sell"`）。
   - 事务后刷新 `refreshUserEconomyCache(userId, tableChips)`，返回 `{ refunded: target.purchasePrice, summary, inventory }`。
8. `claimDailyBailout(userId: string, tableChips: number, now?: Date)`：
   - 在 `prisma.$transaction` 内：
     - 查 `tx.user.findUnique({ where: { id: userId }, select: { id: true, points: true, isAi: true } })`，不存在抛 `USER_NOT_FOUND`。
     - 查 `tx.userItem.count({ where: { ownerId: userId, status: { in: ["owned", "pledged"] } } })`。
     - 若 `user.isAi || user.points + tableChips >= BAILOUT_THRESHOLD || itemCount > 0`，抛 `BAILOUT_NOT_ELIGIBLE`。
     - 查 `const today = beijingDateKey(now)` 下 `tx.dailyBailout.count({ where: { userId, beijingDate: today } })`；若 `>= BAILOUT_DAILY_LIMIT`，抛 `BAILOUT_LIMIT_REACHED`。
     - 创建 `tx.dailyBailout.create({ data: { userId, beijingDate: today, amount: BAILOUT_AMOUNT } })`。
     - `tx.user.update({ where: { id: userId }, data: { points: { increment: BAILOUT_AMOUNT } }, select: { points: true } })`。
     - 写 `PointsTransaction`（`delta: BAILOUT_AMOUNT, balanceAfter: updated.points, type: "bailout"`）。
   - 事务后刷新 `refreshUserEconomyCache(userId, tableChips)`，返回 `{ amount: BAILOUT_AMOUNT, summary, inventory }`。

### 2.5 新建 `server/src/economy/economy.router.ts` 并挂载至 `server/src/index.ts`

- 导出 `createEconomyRouter(gateway: WebSocketGateway): Router`
- 挂载到 `server/src/index.ts`：`app.use("/api/economy", createEconomyRouter(gateway));`
- 所有路由均使用 `authMiddleware`：
  - `GET /catalog` → `200 { items: listCatalog() }`
  - `GET /me` → `200 { summary, inventory }`
  - `POST /buy`（校验 `{ itemId: string }`）→ 成功后调用 `gateway.notifyUserEconomyUpdated(userId)` + `gateway.requestLeaderboardRefresh()` → `200 { item, summary, inventory }`
  - `POST /equip`（校验 `{ instanceId: string, equipped: boolean }`）→ 成功后调用 `gateway.notifyUserEconomyUpdated(userId)` → `200 { summary, inventory }`
  - `POST /sell`（校验 `{ instanceId: string }`）→ 成功后调用 `gateway.notifyUserEconomyUpdated(userId)` + `gateway.requestLeaderboardRefresh()` → `200 { refunded, summary, inventory }`
  - `POST /bailout` → 成功后调用 `gateway.notifyUserEconomyUpdated(userId)` + `gateway.requestLeaderboardRefresh()` → `200 { amount, summary, inventory }`
- 统一错误映射：
  - `INSUFFICIENT_POINTS` → `409`
  - `ITEM_NOT_FOUND` → `404`
  - `INVALID_ITEM` / `ITEM_PLEDGED` / `BAILOUT_NOT_ELIGIBLE` / `BAILOUT_LIMIT_REACHED` → `400`
  - 其他 → `500`

### 2.6 更新 `server/src/leaderboard/leaderboard.service.ts`

1. `LeaderboardEntry` 增加：
   ```ts
   itemsValue: number;
   isBroke: boolean;
   ```
2. `getLeaderboard` 改动：
   - `pointsTransaction.groupBy` 增加 `where: { createdAt: { gte: beijingDayStart() }, type: { in: ["buy_in", "refund", "settle"] } }`（排除 `item_buy`、`item_sell`、`bailout`，保持无损消费不污染今日盈亏！）。
   - 并行查询物品汇总（兼容旧测试 mock 缺失 `prisma.userItem`）：
     ```ts
     const itemGroups =
       typeof prisma.userItem?.groupBy === "function"
         ? await prisma.userItem.groupBy({
             by: ["ownerId"],
             where: { status: { in: ["owned", "pledged"] } },
             _sum: { purchasePrice: true },
             _count: { _all: true },
           })
         : [];
     ```
   - 计算每个用户：
     - `itemsValue = itemSumByUser.get(u.id) ?? 0`
     - `itemCount = itemCountByUser.get(u.id) ?? 0`
     - `total = u.points + tableChips + itemsValue`
     - `isBroke = !u.isAi && u.points + tableChips < BAILOUT_THRESHOLD && itemCount === 0`

### 2.7 更新 `server/src/lobby/room.manager.ts`

将 `DEFAULT_SETTINGS` 改为：
```ts
const DEFAULT_SETTINGS: RoomSettings = {
  maxPlayers: 9,
  smallBlind: DEFAULT_SMALL_BLIND, // 500
  bigBlind: DEFAULT_BIG_BLIND,     // 1000
  minBuyIn: DEFAULT_MIN_BUY_IN,    // 50000
  maxBuyIn: DEFAULT_MAX_BUY_IN,    // 300000
};
```

### 2.8 更新 `server/src/ai/accounts.ts`

1. `ensureAiAccounts()` 创建新 AI 账号时明确写入 `points: INITIAL_AI_POINTS`（`5_000_000`）。
2. `AiAccountOption` 新增：
   ```ts
   export interface AiAccountOption {
     username: string;
     displayName: string;
     styleLabel: string;
     available: boolean;
     minTotalAssets: number;
     unlocked: boolean;
   }
   ```
3. `listAiAccountOptions(room, hostTotalAssets?: number)`：
   - 对每个 AI 计算 `minTotalAssets = getAiMinTotalAssets(account.username)`；
   - `unlocked = hostTotalAssets === undefined ? true : hostTotalAssets >= minTotalAssets`；
   - 按 `minTotalAssets` 升序排列返回（`AI_XiaoMei` → `AI_LaoWang` → `AI_XiaoZhi` → `AI_AQiang`）。

### 2.9 更新 `server/src/lobby/lobby.handler.ts` 与 `server/src/ws/gateway.ts`

1. **`gateway.ts`**：新增公开方法 `notifyUserEconomyUpdated(userId: string)` 转发至 `this.lobbyHandler.notifyUserEconomyUpdated(userId)`。
2. **`lobby.handler.ts`**：
   - 在 `roomStatePayload(room)` 中（保持同步！）：
     - 给 `room.toDetail().seats` 每个已占座位合并缓存信息：`equippedItems: cached?.equippedItems ?? []`、`isBroke: cached?.isBroke ?? false`；
     - 读取 `hostCached = room.hostId ? getSeatEconomy(room.hostId) : undefined`，调用 `listAiAccountOptions(room, hostCached?.totalAssets)`。
   - 在玩家入座（`handleJoinRoom`）、确认带入（`handleConfirmBuyIn`）、预约激活（`activatePendingReservations`）、手末结算（`handleHandEndUnsafe`）、重连（`handleReconnect`）时，异步调用 `refreshUserEconomyCache(uid, tableChips)`（注意不要阻塞关键路径或让测试 mock 失败影响主流程，出错打 log 即可；`handleJoinRoom` / `handleConfirmBuyIn` / `handleHandEndUnsafe` 在调用 `sendRoomState` 前可 `await` 安全容错的刷新）。
   - **`handleAddAi` 增加房主总资产校验**：
     - 在 `pickFreeAi` 之后、扣 AI 积分之前，校验 `minAssets = getAiMinTotalAssets(configuredAccount.username)`；
     - 当 `minAssets > 0` 时，查询房主实时总资产：优先调用 `getUserAssetSummary(userId, this.getTableChipsByUserId().get(userId) ?? 0)`（注意：若旧测试 mock 未 mock `prisma.user.findUnique` 返回用户导致抛 `USER_NOT_FOUND`，兼容回退到 `getPoints(userId) + tableChips`！这样既有测试不会因缺少 `prisma.user.findUnique` mock 崩掉，而真实线上环境永远走准确的总资产计算）。
     - 若 `hostTotalAssets < minAssets`，发送 `room:error`：
       ```ts
       {
         code: "AI_LOCKED",
         message: `总资产需达到 ${minAssets.toLocaleString("en-US")} 才可添加 ${configuredAccount.username}`,
       }
       ```
       并直接 `return`。
   - **`notifyUserEconomyUpdated(userId: string)`**：找到用户所在房间（在座或观战），若在座则 `sendRoomState(room)` 刷新该桌所有人的装备/落魄态与 AI 解锁列表。

---

## 3. 前端精确实现清单

### 3.1 新建 `web/src/utils/format.ts`

```ts
export function formatChips(value: number): string {
  return Math.trunc(value).toLocaleString("en-US");
}

export function formatCompactChips(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  if (abs >= 10_000) {
    return `${(value / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1)}K`;
  }
  return formatChips(value);
}
```

### 3.2 新建 `web/src/stores/economy.ts`

Pinia store `useEconomyStore`：
- 状态：`catalog`、`inventory`、`summary`、`loading`、`busy`、`error`
- 方法：
  - `fetchCatalog()` → `GET /api/economy/catalog`
  - `fetchMe()` → `GET /api/economy/me`（同步 `authStore.user.points = summary.points`）
  - `buyItem(itemId: string)` → `POST /api/economy/buy`（同步 `summary`、`inventory`、`authStore.user.points`）
  - `equipItem(instanceId: string, equipped: boolean)` → `POST /api/economy/equip`
  - `sellItem(instanceId: string)` → `POST /api/economy/sell`（同步 `authStore.user.points`）
  - `claimBailout()` → `POST /api/economy/bailout`（同步 `authStore.user.points`）

### 3.3 新建 `web/src/components/economy/ShopInventoryModal.vue`

- 复用现有弹窗遮罩/样式风格（使用 `tokens.css` CSS 变量，支持浅/深色主题）。
- 顶部资产总览条：
  - 总资产（千分位高亮）= 流动筹码 + 桌上筹码 + 物品原价
  - 副文案：`无损消费：购买装饰品不减少总资产与排行榜名次`
  - 若 `summary?.bailout.eligible` 为真，显示醒目的「领取今日低保 (+50,000)」按钮（同时标注今日剩余次数 `remainingToday/dailyLimit`）。
- 两个 Tab：
  1. **「商店」**：按 5 槽位（压牌器 / 帽子 / 墨镜 / 外套 / 手表）展示全部 14 件物品（图标、名称、描述、¥原价千分位、当前已持有件数角标如 `已持有 ×2`、购买按钮；流动筹码不足时禁用并提示“流动筹码不足”）。
  2. **「我的物品」**：展示背包内所有物品实例（支持同款多件）；明确区分「穿戴中」和「背包中」，提供：
     - 「穿戴」/「卸下」按钮（同槽位切换穿戴时自动替换）
     - 「原价回收 (+¥原价)」按钮（仅 `status === "owned"` 可点）

### 3.4 更新现有前端页面与组件

1. **`web/src/stores/game.ts` & `web/src/composables/useTablePresentation.ts`**：
   - `SeatInfo` 新增可选字段：`equippedItems?: EquippedItemView[]`、`isBroke?: boolean`。
   - `AiAccountOption` 新增可选字段：`minTotalAssets?: number`、`unlocked?: boolean`。
   - `useTablePresentation.ts` 保留 `equippedItems: seat.equippedItems ?? []`、`isBroke: !!seat.isBroke`。
2. **`web/src/views/LobbyView.vue`**：
   - 进入大厅时调用 `economy.fetchMe()` 与 `economy.fetchCatalog()`；
   - 顶栏增加「商店 / 衣橱」按钮打开 `ShopInventoryModal`；积分展示改为千分位（`formatChips`），并在旁边或浮层显示总资产；
   - 当 `economy.summary?.bailout.eligible` 为真时，大厅顶部展示一条轻量破产提示横幅（“当前处于吃土状态，可领取今日低保 +50,000 翻身” + 一键领取按钮）。
3. **`web/src/views/TableView.vue`**：
   - 顶栏增加「商店」按钮，支持**局内随时打开** `ShopInventoryModal`（打开/关闭不影响牌局状态与 WS 订阅）；
   - 向 `ConfirmBuyIn` 透传 `bailoutEligible` 与 `@claim-bailout` 事件。
4. **`web/src/components/table/PlayerSeat.vue`**：
   - 筹码与下注金额用 `formatChips` 千分位格式化；
   - 若 `seat.equippedItems?.length`，在座位信息框下方/旁渲染紧凑图标标签条（每项显示 `item.icon`，`title` 含 `${item.name} (¥${formatChips(item.price)})`）；
   - 若 `seat.isBroke`，给 `.player-seat` 添加 `.broke` 样式类（灰暗虚线边框），并展示「吃土中」徽章（`.broke-badge`）。
5. **`web/src/components/table/AiPickerModal.vue`**：
   - 按钮禁用条件改为 `:disabled="!option.available || option.unlocked === false"`；
   - 在 AI 风格副标题中显示门槛（`option.minTotalAssets ? \`门槛 ${formatChips(option.minTotalAssets)}\` : "无门槛"`）；
   - 右侧状态文案区分 3 种态：
     - `option.unlocked === false` → `需总资产 ${formatChips(option.minTotalAssets ?? 0)}`
     - `!option.available` → `已在本桌`
     - 其余 → `可添加`
6. **`web/src/components/table/ConfirmBuyIn.vue`**：
   - 金额千分位展示；滑块步长 `step` 对齐大额桌（当 `maxBuyIn - minBuyIn >= 10000` 时用 `500`，否则保持原逻辑）；
   - 新增可选 props `bailoutEligible?: boolean`、`bailoutAmount?: number`、`bailoutRemaining?: number` 和 emit `claim-bailout`，满足条件时在底部展示「领取今日低保」按钮。
7. **`web/src/components/table/ActionBar.vue`**：
   - 滑块 `:step="sliderStep"`，计算为 `bigBlind.value >= 100 ? Math.max(1, Math.floor(bigBlind.value / 2)) : 1`（保证旧测试 `bigBlind=2` 时 `step=1` 完全兼容，`bigBlind=1000` 时步进 `500`）。
8. **`web/src/components/lobby/LeaderboardModal.vue`**：
   - 标题改为「总资产排行榜」；
   - 副标题改为：`总资产 = 流动筹码 + 桌上筹码 + 物品原价 · 今日变化仅统计牌局盈亏（北京时间 0 点起算）`；
   - 金额用 `formatChips` 格式化；`entry.isBroke` 时在用户名旁展示「吃土中」标签。

---

## 4. 测试更新与新增要求

### 4.1 需同步检查并适配的既有测试
- `server/src/__tests__/room.test.ts`：第 226~229 行断言 `roomManager.getSystemRoom()` 默认设置，更新为 `smallBlind: 500, bigBlind: 1000, minBuyIn: 50000, maxBuyIn: 300000`。
- `server/src/__tests__/lobby.ai.test.ts`、`ai.crossmatch.lobby.test.ts`、`ai.reflection.trigger.test.ts`、`ai.advice.test.ts`：
  - 将 mock 的默认 `getPoints` 提高至 `2_000_000`（或为专门测试 `AI_LOCKED` 的用例单独设置低积分），避免既有 AI 行为测试被总资产门槛拦截。
- `server/src/__tests__/leaderboard.test.ts`：检查 `pointsTransaction.groupBy` 的 `where` 断言兼容新增的 `type: { in: ["buy_in", "refund", "settle"] }`。
- `web/src/__tests__/ai.picker.modal.test.ts`：兼容新增的可选字段并补充门槛测试。

### 4.2 必须新增的测试文件与核心用例
1. `server/src/__tests__/economy.service.test.ts`：
   - 购买物品扣流动积分、写 `item_buy` 流水、总资产不变；
   - 购买同款第 1 件自动 `equipped = true`，购买同款第 2 件 `equipped = false`（允许同款多件持有）；
   - 同 `slot` 穿戴互斥自动卸下旧件；
   - 原价回收删除实例、退还 100% 购买原价并写 `item_sell` 流水；
   - 破产判定：筹码归零但身上还有物品时 `isBroke === false` 且不能领低保；无物品且资金 `< 50000` 时 `isBroke === true`；
   - 每日低保领取成功加 `50,000`、写 `bailout` 流水；领满 2 次后第 3 次抛 `BAILOUT_LIMIT_REACHED`。
2. `server/src/__tests__/leaderboard.test.ts` 新增用例：
   - 物品原价计入 `total` 并返回 `itemsValue`；
   - `dailyDelta` 查询条件排除 `item_buy` / `item_sell` / `bailout`；
   - `isBroke` 对破产真人置 `true`、对有物品真人或 AI 置 `false`。
3. `server/src/__tests__/lobby.ai.test.ts` 新增用例：
   - 房主总资产为 `500,000` 时：可添加 `AI_XiaoMei`（0 门槛），尝试添加 `AI_LaoWang`（600,000 门槛）被拒并返回 `code: "AI_LOCKED"`；
   - 房主总资产达到 `2,000,000` 时：4 位 AI 全部解锁可添加；
   - `aiOptions` 返回按门槛升序排列并带 `minTotalAssets` 与 `unlocked`。
4. `web/src/__tests__/economy.ui.test.ts`：
   - `ShopInventoryModal` 渲染商店商品、显示同款持有数 `×2`、穿戴/回收触发对应操作、符合条件时展示并触发低保按钮；
   - `PlayerSeat` 渲染已穿戴物品图标以及 `isBroke: true` 时的「吃土中」徽章；
   - `AiPickerModal` 对 `unlocked: false` 的 AI 禁用按钮并显示门槛文案。

---

## 5. 完成前必跑验证命令

在向 `t13r` 汇报完成前，必须亲自执行并确认以下全部命令退出码为 `0`：

```bash
cd /Users/colinhe/Projects/personal/deskonline/server
npx prisma generate
npm test -- --run
npm run build
npm run lint

cd /Users/colinhe/Projects/personal/deskonline/web
npm test -- --run
npm run build
```

全部通过后，请用 `hc send t13r` 汇报：
1. 新增/修改文件清单；
2. 上述 6 条验证命令的实际结果摘要（通过的测试数、有无警告）；
3. 若有任何阻塞或规格疑问，立即停止并汇报 `t13r`。
