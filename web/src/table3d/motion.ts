import type { Table3DModel, Table3DSeat } from "./types";

export function smooth(x: number) {
  const t = Math.max(0, Math.min(x, 1));
  return t * t * (3 - 2 * t);
}

// 首包、换手、切身份、名单变化都直接落位，避免给无关玩家重播上一手。
export function continuous(a: Table3DModel, b: Table3DModel) {
  return (
    a.handNumber === b.handNumber &&
    a.mySeatIndex === b.mySeatIndex &&
    a.maxPlayers === b.maxPlayers &&
    (a.phase !== "settled" ||
      (!a.settlement && b.phase === "settled" && !!b.settlement)) &&
    a.phase !== "waiting" &&
    b.phase !== "waiting" &&
    a.communityCards.every(
      (c, i) =>
        c.rank === b.communityCards[i]?.rank &&
        c.suit === b.communityCards[i]?.suit,
    ) &&
    a.seats.every((seat, i) => b.seats[i]?.userId === seat.userId)
  );
}

export function cashLayout(model: Table3DModel) {
  const items = model.pledgedItems ?? [];
  const streetCash = new Map<number, number>();
  // 兼容旧快照：押物面额高于整池时无法可靠拆分，按服务端底池总额展示。
  const itemValue = items.reduce((sum, item) => sum + item.value, 0);
  let potCash = itemValue > model.pot ? model.pot : model.pot - itemValue;
  for (const seat of model.seats) {
    const pledged = items.reduce(
      (sum, item) =>
        item.street === model.phase && item.pledgedByUserId === seat.userId
          ? sum + item.value
          : sum,
      0,
    );
    const amount =
      model.phase === "settled" ? 0 : Math.max(0, seat.bet - pledged);
    streetCash.set(seat.seatIndex, amount);
    potCash -= amount;
  }
  return { streetCash, potCash: Math.max(0, potCash) };
}

// 换街后 bet 已清零，最后一笔跟注只能由本手累计投入与筹码余额交叉确认。
export function cashPushed(before: Table3DSeat, after: Table3DSeat) {
  const spent = before.chips - after.chips;
  if (spent <= 0 || !before.isCurrent || before.userId !== after.userId)
    return 0;
  const committed =
    (after.totalBet ?? after.bet) - (before.totalBet ?? before.bet);
  return committed -
    ((after.pledgedValue ?? 0) - (before.pledgedValue ?? 0)) ===
    spent
    ? spent
    : 0;
}

export function checked(before: Table3DSeat, after: Table3DSeat) {
  return (
    before.isCurrent &&
    !after.isCurrent &&
    before.hasActed === false &&
    after.hasActed === true &&
    !after.folded &&
    !after.allIn &&
    before.chips === after.chips &&
    before.bet === after.bet
  );
}

// 分奖只读服务端结果。实物退还或转移时扣掉同额的筹码动画，折现则保留。
export function payoutRoutes(model: Table3DModel) {
  const result = model.settlement;
  if (!result || model.phase !== "settled" || !result.winners.length)
    return null;
  const cash = new Map<string, number>();
  const items = new Map<string, string>();
  for (const award of [...result.winners, ...(result.refunds ?? [])]) {
    if (
      !model.seats.some((s) => s.userId === award.userId) ||
      !Number.isFinite(award.amount) ||
      award.amount < 0
    )
      return null;
    cash.set(award.userId, (cash.get(award.userId) ?? 0) + award.amount);
  }
  const total = result.winners.reduce((n, w) => n + w.amount, 0);
  if (total !== model.pot) return null;
  for (const item of result.itemSettlements ?? []) {
    if (item.action === "liquidate") continue;
    const id = item.toUserId;
    if (!id || (cash.get(id) ?? 0) < item.value || items.has(item.instanceId))
      return null;
    items.set(item.instanceId, id);
    cash.set(id, cash.get(id)! - item.value);
  }
  if (
    model.pledgedItems?.some(
      (i) =>
        !result.itemSettlements?.some(
          (it) => it.instanceId === i.instanceId && it.value === i.value,
        ),
    )
  )
    return null;
  return { cash, items };
}
