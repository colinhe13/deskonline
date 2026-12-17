# 切片 3 详细实施规格：AI 夺宝与自动穿戴、AI 决策后置押物转化、系统播报与 2D 复仇夺回闭环

> **给执行 Worker 的必读说明**：
> 请严格按本规格逐项实现。核心原则：**绝对不修改 `decideAiAction` 的 LLM 决策逻辑或 Prompt，也绝对不污染 AI 对手画像/自我复盘/全局反思数据**；AI 押物通过独立的后置转化层（`server/src/ai/pledge.ts`）完成。完成后跑通文末全部验证命令，通过 `hc send t13r` 汇报结果。

---

## 0. 严格范围边界（严禁越界）

- **本切片必须完成**：
  1. 输给 AI 的押物归属流转：记录 `originalOwnerId`（指向原真人）、AI 自动按槽位装备最高价值战利品；真人赢回物品时清除 `originalOwnerId` 并标记 `reclaimed: true`。
  2. 新建纯函数模块 `server/src/ai/pledge.ts`（AI 决策后置押物转化层），根据同桌真人战利品、短码形势与 AI 人格概率，将 AI 的加注/全下/跟注转化为押出战利品。
  3. 房间联动（`lobby.handler.ts`）：AI 入座及手末同步刷新 AI 的 `economyCache`（使 AI 穿戴战利品出场）；AI 押出战利品、AI 夺宝、玩家复仇夺回时通过现有 `room:chat:message` 通道发送系统播报（`userId: "system"`, `username: "牌桌播报"`）。
  4. 2D 前端展示：`PlayerSeat.vue` 展示 AI 战利品与「夺自 XXX」归属提示；`PotDisplay.vue` 对可夺回战利品高亮「可夺回」标签；`TableView.vue` 结算横幅突出展示「复仇原物夺回」与「被 AI 夺走并装备」。
- **本切片严禁改动**：
  - 不改 `server/src/ai/decision.ts`、`server/src/ai/prompt.ts`、`server/src/ai/profiling/`、`server/src/ai/reflection/`、`server/src/ai/selfreview/`。
  - 不改 `web/src/table3d/` 和 `web/scripts/table3d/`（留给切片 4）。

---

## 1. 引擎与物品类型补充（`server/src/poker/`）

### 1.1 更新 `server/src/poker/types.ts`

1. `PledgedItemInput` 新增可选字段：
   ```ts
   originalOwnerName?: string;
   ```
2. `ItemSettlement` 新增可选字段：
   ```ts
   originalOwnerId?: string | null;
   originalOwnerName?: string;
   reclaimed?: boolean;
   ```

### 1.2 更新 `server/src/poker/engine.ts`

在 `settleHands()` 构造 `ItemSettlement` 的所有分支（弃牌获胜 `fold_win` 与摊牌 `showdown_win` / `uncalled_refund` / `split_pot` / `short_pot`）中，透传溯源字段并标记复仇夺回：
- 若 `it.originalOwnerId` 存在：附带 `originalOwnerId: it.originalOwnerId`；
- 若 `it.originalOwnerName` 存在：附带 `originalOwnerName: it.originalOwnerName`；
- 当 `action === "transfer"` 且 `toUserId !== null && it.originalOwnerId === toUserId` 时，附带 `reclaimed: true`！
  - 说明：当 AI 押出从玩家 A 夺来的物品、玩家 A 赢下该底池时，`fromUserId === aiId`, `toUserId === A`, `it.originalOwnerId === A` → `reclaimed: true`。

---

## 2. 经济服务扩展：AI 夺宝、自动穿戴与战利品查询（`server/src/economy/economy.service.ts`）

### 2.1 `pledgeItemsForHand` 附带 `originalOwnerName`

在 `pledgeItemsForHand` 事务中，若查出的 `rows` 里有非空 `originalOwnerId`，批量查一次 `tx.user.findMany`（容错：若测试 mock 未提供 `tx.user?.findMany` 则跳过），将对应 `username` 填入每项 `PledgedItemInput` 的 `originalOwnerName`。

### 2.2 新增 `listAiOwnedItemsForPledge(aiUserId: string): Promise<AiOwnedItem[]>`

定义并导出接口 `AiOwnedItem`：
```ts
export interface AiOwnedItem {
  instanceId: string;
  itemId: string;
  name: string;
  icon: string;
  slot: ItemSlot;
  purchasePrice: number;
  originalOwnerId: string | null;
  originalOwnerName?: string;
}
```
实现 `listAiOwnedItemsForPledge(aiUserId: string)`：
- 容错：若 `typeof prisma.userItem?.findMany !== "function"` 直接返回 `[]`。
- 查询 `prisma.userItem.findMany({ where: { ownerId: aiUserId, status: "owned" }, orderBy: [{ purchasePrice: "desc" }, { createdAt: "desc" }] })`。
- 若存在非空 `originalOwnerId` 且 `typeof prisma.user?.findMany === "function"`，解析 `ownerNames`（`id -> username`）。
- 结合 `getCatalogItem(row.itemId)` 映射返回 `AiOwnedItem[]`（忽略未知 `itemId`）。

### 2.3 升级 `settlePledgedItems(settlements: ItemSettlement[])`

在事务内升级 `s.action === "transfer"` 分支，支持 AI 夺宝保留溯源 + 自动穿戴最高价件：
1. 判断目标赢家是否 AI（`toIsAi`）以及原持有者是否 AI（`fromIsAi`）：
   - 先收集涉及的 `toUserId` / `fromUserId`，若 `typeof tx.user?.findMany === "function"` 查出 `{ id, isAi }` 映射；并结合 `isAiUserId(id)`（来自 `../ai/accounts.js`），任一为 `true` 即视为 AI。
2. `action === "transfer"` 更新规则：
   - 先查当前物品行（可选，若 `typeof tx.userItem?.findUnique === "function"` 查 `existing = await tx.userItem.findUnique({ where: { id: s.instanceId } })`）以保留已有的 `existing?.originalOwnerId`：
   - **当 `toIsAi === true`（AI 赢走物品）**：
     - `nextOriginalOwnerId = !fromIsAi ? s.fromUserId : (existing?.originalOwnerId ?? s.originalOwnerId ?? null)`（如果原押出者是真人，记录该真人 ID；如果 AI 赢了另一个 AI 的战利品，保留最初那位真人的 ID）。
     - 执行 `tx.userItem.updateMany({ where: { id: s.instanceId, status: "pledged" }, data: { ownerId: s.toUserId, status: "owned", equipped: false, pledgedRoomId: null, pledgedHandId: null, originalOwnerId: nextOriginalOwnerId } })`。
     - 将 `s.toUserId` 加入 `aiWinnerIds: Set<string>`。
   - **当 `toIsAi === false`（真人赢走/夺回物品）**：
     - 执行 `tx.userItem.updateMany({ where: { id: s.instanceId, status: "pledged" }, data: { ownerId: s.toUserId, status: "owned", equipped: false, pledgedRoomId: null, pledgedHandId: null, originalOwnerId: null } })`（清除 `originalOwnerId`，完成复仇闭环）。
3. **AI 自动按槽位装备最高价值战利品**（在循环结束后，对 `aiWinnerIds` 中每个 `aiId` 执行）：
   - 容错：若 `typeof tx.userItem?.findMany === "function" && typeof tx.userItem?.update === "function"`：
   - 查出 `aiId` 名下所有 `status: "owned"` 的物品；
   - 按 `getCatalogItem(row.itemId)?.slot` 分组；
   - 每组选出 `purchasePrice` 最高的一件（同价时优先 `updatedAt` / `createdAt` 较新的）；
   - 将该件置 `equipped: true`，同槽位其余件置 `equipped: false`（仅对值有变化的记录调用 `update`）。

---

## 3. 新建 AI 决策后置押物转化层（`server/src/ai/pledge.ts`）

纯函数模块，不依赖 DB、不依赖 LLM：

```ts
import type { AiOwnedItem } from "../economy/economy.service.js";
import type { PlayerActionType } from "../poker/types.js";

export interface AiPledgeInput {
  aiUserId: string;
  personaSlug: string | null;
  action: PlayerActionType;
  amount?: number;
  toCall: number;
  aiChips: number;
  pot: number;
  seatedHumanIds: ReadonlySet<string>;
  ownedItems: AiOwnedItem[];
  rng?: () => number;
}

export interface AiPledgeSelection {
  instanceIds: string[];
  items: AiOwnedItem[];
  reason: "revenge_taunt" | "short_stack";
}

export const AI_PLEDGE_PROB_BY_PERSONA: Readonly<Record<string, number>> = {
  maniac: 0.65,
  "loose-aggressive": 0.45,
  "tight-aggressive": 0.3,
  balanced: 0.25,
  "calling-station": 0.2,
  "nit-rock": 0.15,
};
```

`selectAiPledgeItems(input: AiPledgeInput): AiPledgeSelection | null` 精确规则：
1. 若 `input.action === "fold" || input.action === "check"` → 返回 `null`。
2. 若 `input.action === "call" && input.toCall <= 0` → 返回 `null`。
3. 若 `input.ownedItems.length === 0` → 返回 `null`。
4. 按 `purchasePrice` 降序排列候选物品，划分为：
   - `tableTrophies`: `item.originalOwnerId !== null && input.seatedHumanIds.has(item.originalOwnerId)`（本桌在座真人被夺走的战利品，优先级最高！）
   - `allItems`: `input.ownedItems`
5. `const roll = (input.rng ?? Math.random)();`
6. **分支 A — 短码救场（`short_stack`）**：
   - 条件：`input.action === "allin" || (input.toCall > 0 && input.aiChips <= input.toCall)`。
   - 优先从 `tableTrophies` 选（若为空则从 `allItems` 选）；触发概率：有 `tableTrophies` 时 `0.75`，否则 `0.4`。
   - 若 `roll < prob`：
     - 目标金额 `target = Math.max(input.toCall, input.amount ?? input.aiChips, 1)`；
     - 贪心挑选：先挑 1 件（最接近 `target` 或最高价），若总价 `< target` 且还有剩余候选则继续累加直到 `>= target` 或选完。
     - 返回 `{ instanceIds, items, reason: "short_stack" }`。
7. **分支 B — 战利品炫耀/挑衅加注（`revenge_taunt`）**：
   - 仅当 `tableTrophies.length > 0` 且 `input.action` 为 `"raise" | "call" | "allin"` 时触发。
   - `targetAmount = input.action === "raise" ? (input.amount ?? input.toCall) : input.toCall`（若 `<= 0` 则取 `Math.max(input.pot, 1)`）。
   - 查找匹配组合（优先匹配能与 `targetAmount` 尺度接近的 `tableTrophies`）：
     - 先找单件满足 `0.5 * targetAmount <= item.purchasePrice <= Math.max(2 * targetAmount, input.pot)` 的最接近 `targetAmount` 的 1 件；
     - 若单件都小于 `0.5 * targetAmount`，则按价降序累加多件 `tableTrophies`，只要累加总价落入 `[0.5 * targetAmount, Math.max(2 * targetAmount, input.pot)]` 即采用该多件组合；
     - 若仍无匹配（例如仅有一件超贵手表且当前只是极小翻前注），返回 `null`（避免 AI 在 1,000 小池里乱拍 250,000 陀飞轮）。
   - 按 `prob = AI_PLEDGE_PROB_BY_PERSONA[input.personaSlug ?? ""] ?? 0.3` 掷骰：若 `roll < prob`，返回 `{ instanceIds, items, reason: "revenge_taunt" }`，否则返回 `null`。

---

## 4. 房间联动与系统播报（`server/src/lobby/lobby.handler.ts`）

### 4.1 刷新 AI 座位装扮缓存
1. `refreshSeatedEconomy(room: Room)`：去掉 `&& !seat.isAi` 限制，改为刷新所有 `seat.userId` 非空的座位（真人 + AI），这样 AI 赢走或押出物品后，`room:state` 里的 `seat.equippedItems` 会实时同步！
2. `handleAddAi`：在 `room.confirmBuyIn(account.id, room.settings.minBuyIn)` 之后、`this.sendRoomState(room)` 之前，调用 `await this.safeRefreshSeatEconomy(account.id)`，让 AI 一入座就戴上之前赢过的战利品出场！

### 4.2 新增房间系统播报辅助方法 `broadcastSystemChat(room: Room, text: string)`
复用现有 `room:chat:message` 协议（前端 `ChatPanel` 无需新增消息类型即可直接显示！）：
```ts
private broadcastSystemChat(room: Room, text: string) {
  const message: ChatMessage = {
    id: randomUUID(),
    userId: "system",
    username: "牌桌播报",
    text,
    sentAt: Date.now(),
  };
  room.broadcast(this.gateway, "room:chat:message", { message });
}
```

### 4.3 接入 AI 后置押物转化（`scheduleAiTurn` 回调内）
在 `scheduleAiTurn` 中 `decideAiAction(...).then(({ action, amount }) => ...)` 锁内，位于 `if (!cur || cur.userId !== userId) return;` 之后、`eng.handleAction(userId, action, amount)` 之前：
1. 安全检查 `eng.canPlayerPledge(userId)` 并尝试 `const ownedItems = await listAiOwnedItemsForPledge(userId)`（`try/catch` 降级 `[]`）。
2. 若 `ownedItems.length > 0`：
   - 组装 `seatedHumanIds = new Set(st.players.filter((p) => !p.isAi).map((p) => p.userId))`；
   - `const toCall = Math.max(0, st.currentBet - cur.bet)`；
   - 调用 `selectAiPledgeItems({ aiUserId: userId, personaSlug: personaOfUser(userId)?.slug ?? null, action, amount, toCall, aiChips: cur.chips, pot: st.pot, seatedHumanIds, ownedItems })`。
   - 若返回非空 `selection`：
     - `try` 调 `pledgeItemsForHand(userId, selection.instanceIds, roomId, handId)` 锁库；
     - 调 `const pledgedOk = eng.handlePledge(userId, pledgedItems)`；
     - 若 `pledgedOk`：
       - `await this.safeRefreshSeatEconomy(userId)` + `this.sendRoomState(room)`；
       - 发送系统播报：
         - 物品列表文案 `names = pledgedItems.map((i) => `${i.icon}${i.name}`).join("、")`；总价 `totalStr = pledgedItems.reduce((s, i) => s + i.value, 0).toLocaleString("en-US")`；
         - 若存在 `originalOwnerName`：`🔥 ${cur.username} 得意地将夺自 ${owners} 的 ${names}（¥${totalStr}）拍上了牌桌，赢下底池即可原物夺回！`；
         - 否则：`🔥 ${cur.username} 将 ${names}（¥${totalStr}）押上了牌桌！`；
       - 直接 `return`（不重复执行 `eng.handleAction`）！
     - 若 `!pledgedOk`：调 `await releasePledgedItems(pledgedItems.map((i) => i.instanceId))`，继续走下方 `eng.handleAction` 兜底！
     - 若锁库异常：打 warn 日志，继续走下方 `eng.handleAction` 兜底，确保 AI 永不卡死！

### 4.4 手末 AI 夺宝 / 真人复仇播报（`poker:hand_result` 分支）
在 `settlePledgedItems(handResult.itemSettlements).then(...)` 中，对 `handResult.itemSettlements` 里每条 `action === "transfer"` 的记录：
- 取 `fromName`、`toName`（从 `room.seats` 或 `state.players` 查找）；
- 若 `s.reclaimed === true`：
  `this.broadcastSystemChat(room, `🏆 ${toName} 复仇成功！从 ${fromName} 手中原物夺回了 ${s.icon}${s.name}！`);`
- 否则若 `s.toUserId && isAiUserId(s.toUserId)`：
  `this.broadcastSystemChat(room, `😈 ${toName} 收下并装备了 ${fromName} 的 ${s.icon}${s.name}，等它下次押上桌再夺回来！`);`

---

## 5. 前端 2D 战利品与复仇提示（`web/src/`）

### 5.1 更新 `web/src/stores/game.ts`
- `PledgedItemInPot` 新增可选：`originalOwnerId?: string | null;`、`originalOwnerName?: string;`
- `ItemSettlement` 新增可选：`originalOwnerId?: string | null;`、`originalOwnerName?: string;`、`reclaimed?: boolean;`

### 5.2 更新 `web/src/components/table/PlayerSeat.vue`
- 在 `.equipped-strip` 渲染每件 `item` 时：
  - 若 `item.originalOwnerName` 存在：
    - 给 `.equipped-item` 添加 `.stolen` 样式类（醒目高亮边框，如 `var(--warn)` / `var(--accent)`）；
    - `title` 显示 `${item.name}（夺自 ${item.originalOwnerName} · ¥${formatChips(item.price)}）`；
    - 图标旁显示紧凑文字标签 `<span class="stolen-from">夺自 {{ item.originalOwnerName }}</span>`。

### 5.3 更新 `web/src/components/table/PotDisplay.vue` & `web/src/components/table/PokerTable.vue`
- `PokerTable.vue` 向 `<PotDisplay>` 透传 `:my-user-id="myUserId"`。
- `PotDisplay.vue` 新增可选 prop `myUserId?: string | null`：
  - 在 `pledgeGroups` 中按 `(pledgedByUserId + itemId + (originalOwnerId ?? ""))` 分组，记录 `originalOwnerId`、`originalOwnerName`、`isMineToReclaim = !!item.originalOwnerId && item.originalOwnerId === props.myUserId && item.pledgedByUserId !== props.myUserId`、`isTrophy = !!item.originalOwnerId && item.pledgedByUserId !== item.originalOwnerId`。
  - 当 `group.isMineToReclaim` 时，给 `.pot-pledge` 加 `.reclaimable` 高亮样式，并渲染 `<span class="reclaim-tag">可夺回</span>`；
  - 当 `!group.isMineToReclaim && group.isTrophy && group.originalOwnerName` 时，渲染 `<span class="trophy-tag">原主 {{ group.originalOwnerName }}</span>`。

### 5.4 更新 `web/src/views/TableView.vue`
升级 `itemSettlementLine(s: ItemSettlement)`：
- 若 `s.action === "transfer" && s.reclaimed`：
  `🏆 ${s.icon} ${s.name}（¥${price}）→ ${winnerName(s.toUserId ?? "")} 复仇原物夺回！`
- 若 `s.action === "transfer"` 且赢家是 AI（从 `game.room?.seats` 或 `game.pokerState?.players` 查 `isAi`）：
  `😈 ${s.icon} ${s.name}（¥${price}）→ 被 ${winnerName(s.toUserId ?? "")} 夺走并装备`
- 其余沿用切片 2 文案。

---

## 6. 测试要求（必须全部补齐并真实覆盖）

1. **新增 `server/src/__tests__/ai.pledge.test.ts`**：
   - `fold` / `check` 永不触发押物；
   - 有同桌真人战利品时，`AI_XiaoMei`（`maniac`）在 `raise` 金额接近战利品价格且 `rng` 命中概率时触发 `revenge_taunt`；`rng` 未命中时返回 `null`；
   - 仅持有超高价手表而在极小池子下注时返回 `null`（不乱拍）；
   - 多件小额战利品能自动组合匹配目标加注额；
   - 短码全下（`short_stack`）优先押出同桌真人战利品；
   - 不在同桌的真人战利品不触发 `revenge_taunt`。
2. **扩展 `server/src/__tests__/economy.service.test.ts`**：
   - 输给 AI 的 `transfer`：记录 `originalOwnerId` 为原真人，且 AI 同槽位自动装备最高价值件（新赢来的 ¥18,000 墨镜自动替换 AI 原本戴的 ¥2,500 墨镜）；
   - 真人从 AI 赢回（`transfer` 给真人）：清除 `originalOwnerId` 且 `equipped = false`；
   - `pledgeItemsForHand` 正确填充 `originalOwnerName`。
3. **扩展 `server/src/__tests__/engine.pledge.test.ts`**：
   - 新增复仇夺回用例：AI 押出 `originalOwnerId: "h1"` 的物品，玩家 `h1` 赢下底池，断言 `itemSettlements[0]` 的 `action === "transfer"`, `toUserId === "h1"`, `reclaimed === true`, `originalOwnerId === "h1"`，且总资产守恒。
4. **扩展 `server/src/__tests__/lobby.pledge.test.ts`**：
   - 新增端到端 AI 夺宝 → AI 带战利品出战 → AI 主动押出战利品（验证系统聊天播报 `room:chat:message`）→ 玩家赢下底池原物夺回（验证复仇播报 + 背包恢复 + AI 装备卸下 + AI 画像统计不受污染）。
5. **扩展 `web/src/__tests__/pledge.ui.test.ts`**：
   - `PlayerSeat` 在 AI 座位有 `originalOwnerName` 时渲染 `.stolen` 与「夺自 XXX」；
   - `PotDisplay` 在对手押出 `originalOwnerId === myUserId` 的物品时高亮 `.reclaimable` 并显示「可夺回」，其他玩家视角显示「原主 XXX」。

---

## 7. 完成前必跑验证命令

在向 `t13r` 汇报前，必须亲自执行并确认全部退出码为 `0`：

```bash
cd /Users/colinhe/Projects/personal/deskonline/server
npm test -- --run
npm run build
npm run lint

cd /Users/colinhe/Projects/personal/deskonline/web
npm test -- --run
npm run build
```

全部通过后，用 `hc send t13r` 汇报新增/修改文件清单与 5 条命令结果。
