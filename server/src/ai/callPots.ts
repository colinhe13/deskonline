import { calculateSidePots, returnUncalledBets } from "../poker/betting.js";
import type { GameState, PlayerState, SidePot } from "../poker/types.js";

interface CallProjection {
  toCallRaw: number;
  toCall: number;
  // Already in the middle, before adding hero's call.
  effectivePot: number;
  // Only project payouts when no opponent still owes a response.
  showdown?: {
    pots: SidePot[];
    refund: number;
    closesBetting: boolean;
  };
}

// Snapshot the ledger, never mutate the game or assume a future caller.
// A player's cap applies to EACH contribution, including folded dead money.
export function projectCall(state: GameState, me: PlayerState): CallProjection {
  const toCallRaw = Math.max(0, state.currentBet - me.bet);
  const toCall = Math.min(toCallRaw, me.chips);
  if (!toCall) return { toCallRaw, toCall, effectivePot: state.pot };

  // Some historical fixtures lack cumulative contributions. In that case
  // only current-street excess can be identified reliably.
  const complete =
    state.players.every((p) => p.totalBet >= p.bet) &&
    state.players.reduce((sum, p) => sum + p.totalBet, 0) === state.pot;
  if (!complete) {
    const excess = state.players.reduce(
      (sum, p) => sum + Math.max(0, p.bet - (me.bet + toCall)),
      0,
    );
    return {
      toCallRaw,
      toCall,
      effectivePot: Math.max(
        0,
        state.pot - Math.max(excess, toCallRaw - toCall),
      ),
    };
  }

  const players = state.players.map((p) => ({
    ...p,
    cards: [],
    ...(p.userId === me.userId
      ? {
          chips: p.chips - toCall,
          bet: p.bet + toCall,
          totalBet: p.totalBet + toCall,
          allIn: p.chips === toCall,
        }
      : {}),
  }));
  const pending = players.some(
    (p) =>
      p.userId !== me.userId &&
      !p.folded &&
      !p.allIn &&
      (!p.hasActed || p.bet < state.currentBet),
  );
  const refunds = returnUncalledBets(players);
  const refund = refunds.find((r) => r.userId === me.userId)?.amount ?? 0;
  const pots = calculateSidePots(players).filter((pot) =>
    pot.eligible.includes(me.userId),
  );
  const effectivePot = pots.reduce((sum, p) => sum + p.amount, refund) - toCall;
  const closesBetting =
    state.phase === "river" ||
    players.filter((p) => !p.folded && !p.allIn).length <= 1;
  return {
    toCallRaw,
    toCall,
    effectivePot,
    ...(!pending ? { showdown: { pots, refund, closesBetting } } : {}),
  };
}
