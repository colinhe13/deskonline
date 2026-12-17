export type TableTalkEvent =
  | "bluff_revealed"
  | "monster_win"
  | "hero_call_win"
  | "bad_beat_loss"
  | "big_fold_win";

export interface TableTalkInput {
  roomId: string;
  userId: string;
  personaSlug: string | null;
  event: TableTalkEvent;
  rivalName?: string;
  handNo: number;
  nowMs?: number;
}

interface RoomTalkState {
  lastHandNo: number;
  lastSentAt: number;
  lastLine: string | null;
}

export const MIN_HAND_GAP = 3;
export const MIN_TIME_GAP_MS = 25_000;

const BASE_RATE_BY_PERSONA: Record<string, number> = {
  maniac: 0.32,
  "loose-aggressive": 0.25,
  balanced: 0.18,
  "tight-aggressive": 0.14,
  "calling-station": 0.2,
  "nit-rock": 0.1,
};
const DEFAULT_BASE_RATE = 0.18;

type TalkLinesByEvent = Record<TableTalkEvent, string[]>;

const LINES: Record<string, TalkLinesByEvent> = {
  "tight-aggressive": {
    bluff_revealed: [
      "偶尔偷一把，别太意外",
      "{rival}，这枪算我演得像",
      "摊牌看看，别急着下结论",
    ],
    monster_win: [
      "稳稳拿下，谢谢老板",
      "这手牌力到位，自然要收满",
      "{rival}，这池我就不客气了",
    ],
    hero_call_win: [
      "赔率算好了，这手必须跟",
      "抓得不算深，刚好够用",
      "{rival}，你这线我读到了",
    ],
    bad_beat_loss: [
      "行，这把算你河牌运气好",
      "赔率没问题，输了就认",
      "这手打得没毛病，继续",
    ],
    big_fold_win: [
      "不跟就对了，省点筹码",
      "池子够大，收下就好",
      "你们这枪太贵，我就不接了",
    ],
  },
  "loose-aggressive": {
    bluff_revealed: [
      "哈哈，{rival}这枪听着就不太像",
      "不跟就对了，帮你们省点筹码",
      "偶尔也得平衡一下范围",
    ],
    monster_win: [
      "手风来了挡不住",
      "这池我收得挺顺",
      "{rival}，多谢送筹码",
    ],
    hero_call_win: [
      "我就觉得你在偷，果不其然",
      "这手抓得还挺准",
      "早就看穿你了，{rival}",
    ],
    bad_beat_loss: [
      "哎哟，这都能被反超",
      "没事，下一把继续压",
      "运气先记你账上",
    ],
    big_fold_win: [
      "牌面太湿，先收池为敬",
      "你们都这么紧，那我就收了",
      "这个池我先揣兜里了",
    ],
  },
  maniac: {
    bluff_revealed: [
      "怎么都跑了？我还没推完呢",
      "哈哈空气牌，惊不惊喜？",
      "{rival}，下次敢不敢接一手",
    ],
    monster_win: [
      "就爱打这种刺激的大池！",
      "手风顺的时候挡都挡不住",
      "谢谢老板的大礼包",
    ],
    hero_call_win: [
      "当我没牌？这点就能吓跑我？",
      "赌你是在偷，还真赌对了",
      "{rival}，你这演技还得练",
    ],
    bad_beat_loss: [
      "这把算我交学费，下把连本带利拿回来！",
      "河牌坏我事，下把加倍奉还",
      "别以为这样就能吓住我",
    ],
    big_fold_win: [
      "都没人跟？那我可全收了",
      "这点压力都扛不住啊",
      "小场面，继续来",
    ],
  },
  balanced: {
    bluff_revealed: [
      "偶尔也得平衡一下范围",
      "亮出来给你们个参考",
      "这手偷得还算成功",
    ],
    monster_win: [
      "稳稳拿下，谢谢老板",
      "牌力够用，收下底池",
      "这手价值拿得挺舒服",
    ],
    hero_call_win: [
      "这手抓得还挺准",
      "感觉你线偏弱，就跟了",
      "{rival}，这枪有点重啊",
    ],
    bad_beat_loss: [
      "好牌，服气",
      "这手没毛病，继续打",
      "河牌有点可惜，翻篇",
    ],
    big_fold_win: [
      "牌面太湿，先收池为敬",
      "池子不小，收下再说",
      "这波不亏，继续",
    ],
  },
  "calling-station": {
    bluff_revealed: [
      "我就想看看牌，结果偷成了",
      "亮出来吧，反正也没啥秘密",
      "偶尔也要诈一下嘛",
    ],
    monster_win: [
      "好牌，收下底池",
      "等到了，这池归我",
      "这把牌看着还行",
    ],
    hero_call_win: [
      "我就觉得你有牌，还真抓到了",
      "跟一把看看，结果中了",
      "{rival}，这枪我刚好跟上",
    ],
    bad_beat_loss: [
      "哎，又差一点，下把再来",
      "好牌，服气",
      "跟到底了，不亏心态",
    ],
    big_fold_win: [
      "难得偷到一池",
      "这次你们都跑了",
      "收下收下，挺好",
    ],
  },
  "nit-rock": {
    bluff_revealed: [
      "偶尔偷一把，别太意外",
      "这手其实没货，抱歉了",
      "难得诈一下，被你们撞见",
    ],
    monster_win: [
      "好牌，收下底池",
      "这手牌力够硬，收满",
      "稳一点总没错",
    ],
    hero_call_win: [
      "等了很久，终于等到这手",
      "赔率算好了，这手必须跟",
      "稳稳拿下，谢谢老板",
    ],
    bad_beat_loss: [
      "行，这把算你河牌运气好",
      "好牌，服气",
      "都被反超了，继续等牌",
    ],
    big_fold_win: [
      "不跟就对了，省点筹码",
      "小池也是池，收下",
      "我就等着这手呢",
    ],
  },
};

const DEFAULT_LINES: TalkLinesByEvent = LINES.balanced;

export function tableTalkProbability(
  personaSlug: string | null,
  event: TableTalkEvent,
): number {
  const base =
    (personaSlug && BASE_RATE_BY_PERSONA[personaSlug]) || DEFAULT_BASE_RATE;
  if (event === "bluff_revealed") {
    return Math.min(0.65, base * 1.5);
  }
  return base;
}

export class TableTalkManager {
  private rooms: Map<string, RoomTalkState> = new Map();

  maybeSpeak(
    input: TableTalkInput,
    rng: () => number = Math.random,
  ): string | null {
    const nowMs = input.nowMs ?? Date.now();
    const state = this.rooms.get(input.roomId);
    if (state) {
      if (input.handNo - state.lastHandNo < MIN_HAND_GAP) return null;
      if (nowMs - state.lastSentAt < MIN_TIME_GAP_MS) return null;
    }

    const probability = tableTalkProbability(input.personaSlug, input.event);
    if (rng() >= probability) return null;

    const eventLines = (
      input.personaSlug ? LINES[input.personaSlug] : undefined
    )?.[input.event] ?? DEFAULT_LINES[input.event];
    const lastLine = state?.lastLine ?? null;
    const pool = eventLines.filter((line) => line !== lastLine);
    const candidates = pool.length > 0 ? pool : eventLines;
    const idx = Math.min(
      candidates.length - 1,
      Math.max(0, Math.floor(rng() * candidates.length)),
    );
    const template = candidates[idx];
    const rival = input.rivalName?.trim() || "你";
    const text = template.replace(/\{rival\}/g, rival);

    this.rooms.set(input.roomId, {
      lastHandNo: input.handNo,
      lastSentAt: nowMs,
      lastLine: template,
    });
    return text;
  }

  clearRoom(roomId: string): void {
    this.rooms.delete(roomId);
  }

  resetForTests(): void {
    this.rooms.clear();
  }
}

export const tableTalkManager = new TableTalkManager();
