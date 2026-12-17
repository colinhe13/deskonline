# 切片 2 详细实施规格：多物品主动“押物下注”引擎、持久化锁定恢复与 2D 牌桌完整闭环

> **给执行 Worker 的必读说明**：
> 本切片涉及核心德州扑克牌局引擎与资产守恒计算，请严格按本文档的数学公式、接口签名、状态流转与测试清单逐项实现，切勿自行发明规则或跳过边界情况。完成后跑通文末全部验证命令，再通过 `hc send t13r` 汇报结果。

---

## 0. 严格范围边界（严禁越界）

- **本切片必须完成**：
  1. 牌局引擎（`server/src/poker/`）支持多物品主动押物动作 `pledge(itemInstanceIds)`（不限数量、主动押物、溢价加注不找零、不足跟注自动用筹码补齐/全下）。
  2. 统一结算算法：弃牌获胜、摊牌单赢家、平局折算回收商店、短码边池未覆盖按高价优先实物分配/折算回收，数学保证 100% 筹码 + 物品总价值守恒。
  3. 数据库持久化锁定与异常恢复：押物上桌即原子置 `status = "pledged"`，结算后事务落库（退回/转移/销毁），撤销牌局（`voidHandToSeats`）与服务重启自动恢复未结算押物。
  4. 2D 牌桌完整闭环：`ActionBar` 多物品押物选择抽屉（支持从穿戴+背包多选、局内跳转商店现买现押、实时溢价加注/补筹预览）、`PotDisplay` 底池押物展示条（同款合并计数）、`TableView` 结算横幅展示物品流转结果。
- **本切片严禁改动**：
  - 不改 `server/src/ai/decision.ts`（AI 主动押物、夺宝自动穿戴与复仇播报属于切片 3）。
  - 不改 `web/src/table3d/` 和 `web/scripts/table3d/`（3D 穿戴与实体上桌属于切片 4）。

---

## 1. 牌局引擎扩展（`server/src/poker/`）

### 1.1 更新 `server/src/poker/types.ts`

1. `PlayerActionType` 保持 `"fold" | "check" | "call" | "raise" | "allin"`（AI 决策与现有 `ActionOption` 不受破坏），新增 `PledgedItemInPot` 与结算类型：
   ```ts
   export interface PledgedItemInput {
     instanceId: string;
     itemId: string;
     name: string;
     icon: string;
     slot: string;
     value: number;
     originalOwnerId?: string | null;
   }

   export interface PledgedItemInPot extends PledgedItemInput {
     pledgedByUserId: string;
     pledgedByUsername: string;
     street: "preflop" | "flop" | "turn" | "river";
   }

   export type ItemSettlementAction = "return" | "transfer" | "liquidate";

   export type ItemSettlementReason =
     | "fold_win"
     | "showdown_win"
     | "uncalled_refund"
     | "split_pot"
     | "short_pot";

   export interface ItemSettlement {
     instanceId: string;
     itemId: string;
     name: string;
     icon: string;
     value: number;
     fromUserId: string;
     toUserId: string | null;
     action: ItemSettlementAction;
     reason: ItemSettlementReason;
   }
   ```
2. `PlayerState` 新增字段：
   ```ts
   pledgedValue: number; // 本手通过押物计入 totalBet 的等价总额（不含桌上筹码）
   ```
3. `GameState` 新增字段：
   ```ts
   pledgedItems: PledgedItemInPot[];
   ```

### 1.2 更新 `server/src/poker/engine.ts`

1. `HandResult` 接口新增可选字段：
   ```ts
   itemSettlements?: ItemSettlement[];
   ```
2. 构造器与 `startHand()` 初始化：
   - `s.pledgedItems = []`
   - 每个玩家 `p.pledgedValue = 0`
3. 新增方法 `canPlayerPledge(userId: string): boolean`：
   - 当 `s.phase` 为 `"preflop" | "flop" | "turn" | "river"`、当前行动者为 `userId`、且该玩家 `!folded && !allIn` 时返回 `true`，否则返回 `false`。
4. 新增方法 `handlePledge(userId: string, items: PledgedItemInput[]): boolean`：
   - 校验：
     - `!this.canPlayerPledge(userId)` → 返回 `false`；
     - `items.length === 0` 或任意项 `value <= 0` 或存在重复 `instanceId` 或某 `instanceId` 已在 `s.pledgedItems` 中 → 返回 `false`。
   - 计算投入：
     ```ts
     const player = s.players[s.currentPlayerIndex];
     const prevBet = s.currentBet;
     const betBefore = player.bet;
     const toCall = Math.max(0, s.currentBet - player.bet);
     const pledgeSum = items.reduce((sum, item) => sum + item.value, 0);

     // 规则：
     // 1. 物品总价 >= toCall：不找零，不扣桌上筹码，溢价直接视为 Raise。
     // 2. 物品总价 < toCall：自动用桌上筹码补齐差额（不够则全下桌上筹码）。
     const extraChips =
       pledgeSum >= toCall ? 0 : Math.min(player.chips, toCall - pledgeSum);
     player.chips -= extraChips;

     const putIn = pledgeSum + extraChips;
     player.bet += putIn;
     player.totalBet += putIn;
     player.pledgedValue += pledgeSum;

     const street = s.phase as "preflop" | "flop" | "turn" | "river";
     for (const item of items) {
       s.pledgedItems.push({
         ...item,
         pledgedByUserId: player.userId,
         pledgedByUsername: player.username,
         street,
       });
     }

     if (player.bet > s.currentBet) {
       const raiseDelta = player.bet - s.currentBet;
       s.minRaise = Math.max(s.minRaise, raiseDelta);
       s.currentBet = player.bet;
     }

     // 若补齐筹码后桌上筹码归零（或原本即归零），标记 allIn 以免牌局卡死
     if (extraChips > 0 && player.chips === 0) {
       player.allIn = true;
     }
     ```
   - 日志与画像记录（保持现有 AI 统计语义完整）：
     - `actionLog` 记入：
       `const itemDesc = items.map((i) => i.name).join("+");`
       `s.actionLog.push(`${player.username} pledge ${itemDesc} (${putIn})`);`
     - `StructuredAction` 记入：
       `const effective: StructuredAction["action"] = player.bet > prevBet ? "raise" : "call";`
       `this.recordAction(userId, effective, putIn);`
   - 状态推进（与 `handleAction` 尾部完全一致）：
     - `player.hasActed = true;`
     - 若 `player.bet > prevBet`：将其他 `!folded && !allIn` 玩家的 `hasActed` 置 `false`（重开行动权）。
     - `s.pot = s.players.reduce((sum, p) => sum + p.totalBet, 0);`
     - 若 `activePlayers.length === 1`：`this.settleHands(); return true;`
     - 若 `isBettingRoundComplete(s.players, s.currentBet)`：`this.advancePhase();` 否则 `this.moveToNextPlayer();`
     - `this.broadcastState(); return true;`

### 1.3 统一结算算法（`engine.ts` 的 `settleHands()`）

**严格按以下两分支实现，确保 `全桌筹码 + 全桌物品原价` 100% 守恒且绝不出现负筹码**：

#### 分支 A：弃牌获胜（`activePlayers.length === 1`）
```ts
const winner = activePlayers[0];
const itemSettlements: ItemSettlement[] = s.pledgedItems.map((it) => ({
  instanceId: it.instanceId,
  itemId: it.itemId,
  name: it.name,
  icon: it.icon,
  value: it.value,
  fromUserId: it.pledgedByUserId,
  toUserId: winner.userId,
  action: it.pledgedByUserId === winner.userId ? "return" : "transfer",
  reason: "fold_win",
}));
const totalItemsValue = s.pledgedItems.reduce((sum, it) => sum + it.value, 0);
const chipPayout = s.pot - totalItemsValue;
winner.chips += chipPayout;
// HandResult.winners 仍记录赢家赢得的总价值 s.pot，同时附带 itemSettlements
```
（当 `s.pledgedItems.length === 0` 时，`chipPayout === s.pot`，与原行为 100% 一致；`itemSettlements` 为空数组时可省略或设 `[]`，建议仅在 `itemSettlements.length > 0` 时附带或始终附带但保证既有测试 `toEqual` 不被破坏——**注意检查 `engine.settle.test.ts` 是否对 `HandResult` 做精确 `toEqual`，若是，仅在 `itemSettlements.length > 0` 时设置 `result.itemSettlements = itemSettlements`！**）

#### 分支 B：摊牌结算（`activePlayers.length >= 2`）
1. 先用纯数值计算每个人的应得总额（**不先直接加到 `p.chips`**，全部汇总进 `grossReturnByUser`）：
   - 调用 `const refunds = returnUncalledBets(s.players);`
   - **重要**：因为 `returnUncalledBets` 内部已经执行了 `p.chips += excess`，为了走统一现金池分配，立刻把这批 `refunds` 记入 `refundByUser` 并临时从 `p.chips` 扣回（等结算完物品后再按 `remainingCash` 一次性加回 `p.chips`！）：
     ```ts
     const refundByUser = new Map<string, number>();
     for (const r of refunds) {
       refundByUser.set(r.userId, (refundByUser.get(r.userId) ?? 0) + r.amount);
       const p = s.players.find((pl) => pl.userId === r.userId);
       if (p) p.chips -= r.amount;
     }
     ```
   - 正常计算 `s.pot = s.players.reduce((sum, p) => sum + p.totalBet, 0);` 与 `s.sidePots = calculateSidePots(s.players);`。
   - 遍历 `s.sidePots`，记录每个边池的结算元信息 `potOutcomes`:
     ```ts
     interface PotOutcome {
       contributions: Record<string, number>;
       winnerIds: string[];
       isSplit: boolean;
     }
     ```
     - 若 `eligiblePlayers.length === 0`（无资格赢家死池退还）：把贡献额计入 `refundByUser` 和 `refunds`（不直接加 `p.chips`）。
     - 否则比牌得出 `potWinners`，计入 `winnings`（不直接加 `w.chips`），记录 `potOutcomes.push({ contributions: pot.contributions, winnerIds: potWinners.map((w) => w.userId), isSplit: potWinners.length > 1 })`。
   - 构建每人的初始可分配现金池 `remainingCash: Map<string, number>`：
     - 对所有 `p` in `s.players`：
       `remainingCash.set(p.userId, (refundByUser.get(p.userId) ?? 0) + (winnings.get(p.userId) ?? 0));`

2. 物品分配（仅当 `s.pledgedItems.length > 0` 时执行）：
   - 先复制 `s.pledgedItems` 并按 `value` 降序排序（同价保持原顺序）。
   - 维护剩余未消耗退款 `remainingRefund = new Map(refundByUser)`。
   - 逐件处理每件物品 `it`：
     - 找出所有 `it.pledgedByUserId` 参与贡献的边池：`contributedPots = potOutcomes.filter((po) => (po.contributions[it.pledgedByUserId] ?? 0) > 0)`。
     - **规则 1（平局折算）**：若 `contributedPots.some((po) => po.isSplit)`：
       - 产出 `{ ...it, fromUserId: it.pledgedByUserId, toUserId: null, action: "liquidate", reason: "split_pot" }`。
       - （不扣 `remainingCash`，平局赢家们全额拿筹码！）
     - **规则 2（押物者自己赢下所参与边池且现金池足够）**：
       - 取 `contributedWinnerIds = contributedPots.flatMap((po) => po.winnerIds)`（去重保序）。
       - 若 `contributedWinnerIds.includes(it.pledgedByUserId)` 且 `(remainingCash.get(it.pledgedByUserId) ?? 0) >= it.value`：
         - 产出 `{ ...it, fromUserId: it.pledgedByUserId, toUserId: it.pledgedByUserId, action: "return", reason: "showdown_win" }`；
         - `remainingCash.set(it.pledgedByUserId, remainingCash.get(it.pledgedByUserId)! - it.value)`。
     - **规则 3（押物者未跟注退款足以覆盖原物退还）**：
       - 否则若 `(remainingRefund.get(it.pledgedByUserId) ?? 0) >= it.value` 且 `(remainingCash.get(it.pledgedByUserId) ?? 0) >= it.value`：
         - 产出 `{ ...it, fromUserId: it.pledgedByUserId, toUserId: it.pledgedByUserId, action: "return", reason: "uncalled_refund" }`；
         - `remainingCash` 与 `remainingRefund` 各减 `it.value`。
     - **规则 4（对手单赢家完整覆盖该物品原价，拿走实物）**：
       - 否则查找 `contributedWinnerIds` 中第一个满足 `wid !== it.pledgedByUserId && (remainingCash.get(wid) ?? 0) >= it.value` 的 `winnerId`：
         - 若找到：产出 `{ ...it, fromUserId: it.pledgedByUserId, toUserId: winnerId, action: "transfer", reason: "showdown_win" }`；
         - `remainingCash.set(winnerId, remainingCash.get(winnerId)! - it.value)`。
     - **规则 5（短码边池未覆盖，单件装不下，折算为筹码并收回商店）**：
       - 否则：产出 `{ ...it, fromUserId: it.pledgedByUserId, toUserId: null, action: "liquidate", reason: "short_pot" }`。
       - （不扣 `remainingCash`，由 `remainingCash` 以筹码形式发放给赢家与退款方。）

3. 统一发放最终筹码：
   - 对所有 `p` in `s.players`：`p.chips += remainingCash.get(p.userId) ?? 0;`
   - 若 `itemSettlements.length > 0`，挂到 `result.itemSettlements = itemSettlements`。

---

## 2. 押物持久化与房间联动（`server/src/economy/` & `server/src/lobby/` & `server/src/index.ts`）

### 2.1 扩展 `server/src/economy/economy.service.ts`

新增 4 个导出函数：
1. `pledgeItemsForHand(userId: string, itemInstanceIds: string[], roomId: string, handId: string): Promise<PledgedItemInput[]>`：
   - 去重 `uniqueIds = [...new Set(itemInstanceIds)]`，为空抛 `INVALID_PLEDGE_ITEMS`。
   - 在 `prisma.$transaction` 内：
     - 查 `tx.userItem.findMany({ where: { id: { in: uniqueIds }, ownerId: userId, status: "owned" } })`；
     - 若 `rows.length !== uniqueIds.length` 抛 `ITEM_NOT_AVAILABLE`；
     - 执行 `tx.userItem.updateMany({ where: { id: { in: uniqueIds }, ownerId: userId, status: "owned" }, data: { status: "pledged", pledgedRoomId: roomId, pledgedHandId: handId } })`，若 `count !== uniqueIds.length` 抛 `ITEM_NOT_AVAILABLE`；
     - 按 `uniqueIds` 原顺序结合 `getCatalogItem(row.itemId)` 返回 `PledgedItemInput[]`（若某项目录不存在抛 `INVALID_ITEM`）。
2. `releasePledgedItems(instanceIds: string[]): Promise<number>`：
   - 若 `instanceIds.length === 0` 返回 `0`。
   - `prisma.userItem.updateMany({ where: { id: { in: instanceIds }, status: "pledged" }, data: { status: "owned", pledgedRoomId: null, pledgedHandId: null } })`，返回 `count`。
3. `settlePledgedItems(settlements: ItemSettlement[]): Promise<void>`：
   - 若 `settlements.length === 0` 或 `typeof prisma.$transaction !== "function"` 直接返回。
   - 在 `prisma.$transaction` 内按顺序处理每条 `s`：
     - `action === "return"`：
       `tx.userItem.updateMany({ where: { id: s.instanceId, status: "pledged" }, data: { status: "owned", pledgedRoomId: null, pledgedHandId: null } })`（保留原有 `equipped` 状态，退回原主后自动戴回）。
     - `action === "transfer"`（`s.toUserId` 非空）：
       `tx.userItem.updateMany({ where: { id: s.instanceId, status: "pledged" }, data: { ownerId: s.toUserId, status: "owned", equipped: false, pledgedRoomId: null, pledgedHandId: null } })`（收入赢家背包）。
     - `action === "liquidate"`：
       `tx.userItem.deleteMany({ where: { id: s.instanceId, status: "pledged" } })`（收回商店销毁，其等值筹码已由引擎分配）。
4. `recoverUnsettledPledgedItems(roomId?: string): Promise<number>`：
   - 若 `typeof prisma.userItem?.updateMany !== "function"` 返回 `0`。
   - 将 `status: "pledged"`（若传 `roomId` 则加 `pledgedRoomId: roomId`）的记录恢复为 `status: "owned", pledgedRoomId: null, pledgedHandId: null`，返回 `count`。

### 2.2 更新 `server/src/index.ts`

在 `startServer()` 中紧挨 `recoverUnsettledBuyInHolds()` 调用 `recoverUnsettledPledgedItems()` 并打日志（异常 `try/catch` 不阻塞启动）：
```ts
try {
  const recoveredItems = await recoverUnsettledPledgedItems();
  if (recoveredItems > 0) {
    console.info(`[economy] recovered ${recoveredItems} unsettled pledged items`);
  }
} catch (err) {
  console.error("[economy] failed to recover pledged items", err);
}
```

### 2.3 更新 `server/src/lobby/lobby.handler.ts`

1. 房间内为每手生成唯一 `handId`（如 `roomHandIds: Map<string, string>`，在 `startEngine` 时写入 `${room.id}-${Date.now()}-${gen}`）；并维护 `pendingItemSettlementPromises: Map<string, Promise<void>>`。
2. **扩展 `handlePokerAction(userId, payload)`**：
   - 解析 `p = payload as { action: string; amount?: number; itemInstanceIds?: unknown }`。
   - 当 `p.action === "pledge"` 时：
     - 校验 `Array.isArray(p.itemInstanceIds)` 且每项为非空字符串且长度 `>= 1`（否则发送 `room:error` `{ code: "INVALID_PLEDGE_ITEMS", message: "请选择要抵押的物品" }`）。
     - 校验 `engine.canPlayerPledge(userId)`（否则发送 `room:error` `{ code: "NOT_YOUR_TURN", message: "当前无法押物下注" }`）。
     - `const handId = this.roomHandIds.get(room.id) ?? `${room.id}-hand`;`
     - 调用 `pledgeItemsForHand(userId, ids, room.id, handId)`（捕获异常发送 `room:error` `{ code: "ITEM_NOT_AVAILABLE", message: "部分物品不可抵押，请刷新背包后重试" }` 并返回）。
     - 调用 `const ok = engine.handlePledge(userId, pledgedItems)`；若 `!ok`，立即 `await releasePledgedItems(pledgedItems.map((i) => i.instanceId))` 并返回。
     - 若 `ok`：刷新 `await this.safeRefreshSeatEconomy(userId)` 并 `this.sendRoomState(room)`（让座位上被押出的穿戴物品立刻“卸下”）。
3. **手末物品结算落库（`broadcastEngineMessage` 的 `poker:hand_result` 分支 + `handleHandEndUnsafe`）**：
   - 在 `poker:hand_result` 分支中：若 `result.itemSettlements?.length`：
     - 立即启动落库 Promise：
       ```ts
       const settlePromise = settlePledgedItems(result.itemSettlements)
         .then(async () => {
           await this.refreshSeatedEconomy(room);
           this.publishSettledLeaderboard(room);
           this.sendRoomState(room);
         })
         .catch((err) => {
           console.error("[economy] settle pledged items failed", err);
         });
       this.pendingItemSettlementPromises.set(room.id, settlePromise);
       ```
   - 在 `handleHandEndUnsafe` 开头（`this.destroyEngine(room)` 之后、新开下一手之前）：
     - `const pendingSettle = this.pendingItemSettlementPromises.get(room.id);`
     - 若存在则 `this.pendingItemSettlementPromises.delete(room.id); await pendingSettle;` 确保所有物品归属变更落库完成后再开启下一手。
4. **修复 `voidHandToSeats(room, engine)`（防止撤销牌局刷筹码/丢物品）**：
   - 将 `seat.chips = p.chips + p.totalBet` 改为：
     `seat.chips = p.chips + Math.max(0, p.totalBet - (p.pledgedValue ?? 0));`
   - 若 `state.pledgedItems.length > 0`：调用 `void recoverUnsettledPledgedItems(room.id).then(() => this.refreshSeatedEconomy(room)).catch(...)` 将本手押物安全退还原主！

---

## 3. 前端 2D 押物闭环实现（`web/src/`）

### 3.1 更新 `web/src/stores/game.ts`

1. 新增并导出类型：
   ```ts
   export interface PledgedItemInPot {
     instanceId: string;
     itemId: string;
     name: string;
     icon: string;
     slot: string;
     value: number;
     pledgedByUserId: string;
     pledgedByUsername: string;
     street: string;
   }

   export interface ItemSettlement {
     instanceId: string;
     itemId: string;
     name: string;
     icon: string;
     value: number;
     fromUserId: string;
     toUserId: string | null;
     action: "return" | "transfer" | "liquidate";
     reason: string;
   }
   ```
2. `PokerPlayer` 新增可选字段 `pledgedValue?: number`。
3. `PokerState` 新增可选字段 `pledgedItems?: PledgedItemInPot[]`。
4. `HandResultInfo` 新增可选字段 `itemSettlements?: ItemSettlement[]`。

### 3.2 更新 `web/src/components/table/PotDisplay.vue` & `web/src/components/table/PokerTable.vue`

1. **`PotDisplay.vue`**：
   - `amount` 使用 `formatChips(displayAmount)` 千分位格式化展示。
   - 新增可选 prop `pledgedItems?: PledgedItemInPot[]`。
   - 当 `pledgedItems?.length` 大于 0 时，在底池金额下方渲染 `.pot-pledges` 条：
     - 按 `(pledgedByUserId + itemId)` 合并同款计数，展示每组物品的 `icon`、`name`（若数量 > 1 显示 `×N`）、总原价 `¥formatChips(groupTotal)` 与押出者昵称（如 `Alice 押`）。
     - 样式紧凑不遮挡公共牌，移动端可横向滚动。
2. **`PokerTable.vue`**：
   - 将 `<PotDisplay :amount="pokerState?.pot || 0" />` 改为：
     `<PotDisplay :amount="pokerState?.pot || 0" :pledged-items="pokerState?.pledgedItems || []" />`。

### 3.3 更新 `web/src/components/table/ActionBar.vue`

1. 新增 emits：
   ```ts
   const emit = defineEmits<{
     action: [type: string, amount?: number];
     pledge: [itemInstanceIds: string[]];
     "open-shop": [];
   }>();
   ```
2. 引入 `useEconomyStore` 与 `formatChips`：
   - 计算当前可押物品 `pledgeableItems = computed(() => economy.inventory.filter((i) => i.status === "owned"))`。
   - 状态：`showPledgePanel = ref(false)`、`selectedItemIds = ref<string[]>([])`（当 `props.actions` 更新或面板关闭时清空 `selectedItemIds`）。
3. 在 `.actions` 按钮行中新增「押物」按钮（`.btn-pledge`，文字显示 `押物` 或 `押物 (${pledgeableItems.length})`），点击切换 `showPledgePanel`（打开时若 `auth.token` 存在可触发 `economy.fetchMe()` 保持最新背包）。
4. 当 `showPledgePanel` 为 `true` 时，在操作条上方渲染紧凑的 `.pledge-panel`：
   - 标题行：「选择要押上牌桌的物品（不限数量）」+ 「局内买物」按钮（点击触发 `emit("open-shop")`）+ 「收起」按钮。
   - 若 `pledgeableItems.length === 0`：提示「当前没有可抵押的随身物品」，并提供「去商店现买现押」按钮（`emit("open-shop")`）。
   - 否则列出所有可抵押物品实例（可多选，含穿戴中与背包中，支持同款多件分别勾选）：每项展示 `icon`、`name`、`穿戴中/背包中` 标签、`¥formatChips(item.purchasePrice)`。
   - 底部实时预览文案（根据 `selectedTotal`、`toCallVal = Math.max(0, currentBet - playerBet)`、`chips`、`playerBet` 计算）：
     - 未选任何物品：`请至少勾选 1 件物品`
     - `selectedTotal >= toCallVal && playerBet + selectedTotal > currentBet`：
       `已选 ${count} 件（原价 ¥${formatChips(selectedTotal)}）· 溢价直接加注到 ${formatChips(playerBet + selectedTotal)}（不找零）`
     - `selectedTotal >= toCallVal`：
       `已选 ${count} 件（原价 ¥${formatChips(selectedTotal)}）· 原价跟注`
     - `selectedTotal < toCallVal`：
       - `needChips = Math.min(chips, toCallVal - selectedTotal)`
       - 若 `selectedTotal + chips < toCallVal`：
         `已选 ${count} 件（原价 ¥${formatChips(selectedTotal)}）+ 剩余筹码 ${formatChips(chips)} · 触发全下`
       - 否则：
         `已选 ${count} 件（原价 ¥${formatChips(selectedTotal)}）+ 自动补筹 ${formatChips(needChips)} 跟注`
   - 确认按钮：「确认押物上桌」（`:disabled="submitting || selectedItemIds.length === 0"`），点击触发防连点 `submitting = true` 并 `emit("pledge", [...selectedItemIds])`，关闭面板。

### 3.4 更新 `web/src/views/TableView.vue`

1. 给 `<ActionBar>` 绑定 `@pledge="handlePledge"` 和 `@open-shop="showShop = true"`：
   ```ts
   function handlePledge(itemInstanceIds: string[]) {
     send("poker:action", { action: "pledge", itemInstanceIds });
   }
   ```
2. 在收到 `poker:hand_result` 时，若 `result.itemSettlements?.length` 且 `auth.token` 存在，触发 `void economy.fetchMe()` 同步最新背包；在 `handlePledge` 后收到下一帧 `poker:update` 时（若 `auth.token` 存在且刚押过物），也可同步 `economy.fetchMe()`。
3. 在结算横幅（`.result-banner`）中，若 `game.handResult?.itemSettlements?.length`，追加展示物品结算结果列表（`.result-items`）：
   - `action === "transfer"`：`{icon} {name}（¥{price}）→ 归属 {winnerName}`
   - `action === "return"`：`{icon} {name}（¥{price}）→ 原物退回 {ownerName}`
   - `action === "liquidate"`：`{icon} {name}（¥{price}）→ ${reason === "split_pot" ? "平局折算回收商店" : "边池折算回收商店"}`

---

## 4. 测试要求（必须全部补齐并真实覆盖）

### 4.1 新增后端单元测试 `server/src/__tests__/engine.pledge.test.ts`

至少覆盖以下 9 个核心场景，**每一个用例都必须显式断言“手前总资产 === 手后总资产（零通胀零蒸发）”**：
1. **单件/多件主动押物溢价加注（不找零）**：桌上仍有大量筹码时，需跟注 `2,000`，一次押 2 件同款墨镜（`6,000 × 2 = 12,000`），`player.chips` 不扣减、`currentBet` 变为 `player.bet`、重开他人行动权、`s.pledgedItems` 含 2 项。
2. **押物不足跟注自动补齐筹码**：需跟注 `50,000`，押 `15,000` 压牌器，自动扣 `35,000` 桌上筹码补齐跟注；若桌上只剩 `10,000` 筹码则自动扣光并触发 `allIn = true`。
3. **弃牌获胜流转**：A 押 `100,000` 名表加注，B 弃牌 → A 原物拿回（`action: "return"`）+ 赢得 B 投入的筹码；反之若 B 押 `18,000` 墨镜后被 A 反加并弃牌 → A 赢得墨镜实物（`action: "transfer"`）且筹码派彩严格扣减 `18,000`。
4. **摊牌单赢家完整吃池（多件组合）**：A 押 `100,000` 名表 + `2,500` 墨镜，B 跟注并摊牌赢下全池 → B 获得两件实物（`transfer`）+ 剩余筹码，总资产守恒。
5. **平局（Split Pot）折算回收**：底池含 A 押的 `100,000` 名表，双方摊牌平局 → 名表 `action: "liquidate", reason: "split_pot", toUserId: null`，双方均分全额筹码，总资产守恒。
6. **短码边池未覆盖（单件高价物折算）**：A 押 `100,000` 名表，短码 B 仅 `30,000` 跟注全下并摊牌赢下 `60,000` 主池 → 名表无法拆分，`action: "liquidate", reason: "short_pot"`，B 得 `60,000` 筹码，A 得 `70,000` 退款筹码，总资产守恒。
7. **短码边池多件混合（退款原物退还 + 赢家拿小件实物）**：A 押 `100,000` 名表 + `25,000` 机械表 + `5,000` 筹码，短码 B `30,000` 跟注全下并赢下 `60,000` 主池 → A 获 `100,000` 名表原物退还（`uncalled_refund`），B 获 `25,000` 机械表实物（`transfer`）+ `35,000` 筹码，总资产守恒。
8. **非法押物拒绝**：非本人回合、空数组、重复 `instanceId`、已押入底池的 `instanceId` 均返回 `false` 且不改变状态。
9. **无押物普通牌局兼容**：普通手牌结算不产生多余 `itemSettlements` 或完全保持既有结算结果。

### 4.2 扩展 `server/src/__tests__/economy.service.test.ts`
补充测试：
- `pledgeItemsForHand` 锁定多件物品为 `"pledged"`，拒绝已抵押或他人或不存在物品；
- `settlePledgedItems` 分别验证 `return`（恢复 `"owned"` 保留 `equipped`）、`transfer`（换 `ownerId` 且 `equipped = false`）、`liquidate`（删除记录）；
- `recoverUnsettledPledgedItems` 恢复所有残留 `"pledged"` 物品（按房间或全服）。

### 4.3 扩展 `server/src/__tests__/lobby.ai.test.ts`（或新建 `server/src/__tests__/lobby.pledge.test.ts`）
补充房间层集成测试：
- 收到 `poker:action` `{ action: "pledge", itemInstanceIds }` 锁定物品、推进牌局、手末结算落库；
- `voidHandToSeats` 撤销含押物的牌局时，不把 `pledgedValue` 当筹码退给玩家（避免刷筹码），并触发退还押物。

### 4.4 新增前端测试 `web/src/__tests__/pledge.ui.test.ts`
- `ActionBar` 打开押物面板：多选同款 2 件物品时，实时显示正确的溢价加注预览，点击确认 emit `pledge` 携带 2 个 `instanceId`；无物品时点击「去商店现买现押」emit `open-shop`；不足跟注时正确预览自动补筹或全下。
- `PotDisplay` 渲染底池押物条：正确合并同款显示 `×2`、总原价与押出者名称，且金额千分位显示。

---

## 5. 完成前必跑验证命令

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

全部通过后，用 `hc send t13r` 汇报：
1. 新增/修改文件清单；
2. 5 条验证命令实际通过数量与结果；
3. 如有任何疑问或阻塞，立即停止并汇报 `t13r`。
