import { prisma } from "../db/client.js";

export interface AiPersonaView {
  id: string;
  slug: string;
  displayName: string;
  styleLabel: string;
  promptSection: string;
  // Effective values: evolved override when present, otherwise the seed.
  temperature: number;
  bluffHintRate: number;
  // Seeds stay visible so evolution can anchor to them.
  seedTemperature: number;
  seedBluffHintRate: number;
  evolvedAt: Date | null;
}

export type PersonaSeed = Omit<
  AiPersonaView,
  "id" | "seedTemperature" | "seedBluffHintRate" | "evolvedAt"
>;

// Code is the source of truth for seeds; the DB is the runtime config that
// can be tweaked via SQL without a redeploy. ensureAiPersonas refreshes only
// the textual seeds on redeploy — numeric values (temperature, bluffHintRate,
// evolved_*) are written once at creation so evolution and manual SQL tweaks
// survive restarts.
// Keep profiling/aiNote.ts personaNoteBySlug in sync when editing persona
// text — it is a second description source for the same six personas.
export const PERSONA_SEEDS: PersonaSeed[] = [
  {
    slug: "tight-aggressive",
    displayName: "紧凶",
    styleLabel: "TAG",
    temperature: 0.5,
    bluffHintRate: 0.08,
    promptSection: `你是一名紧凶（TAG）玩家。你只玩很少的手牌但执行果断：开池与防守范围比基线收紧约 10-15%，边缘牌面对大注果断弃牌，可实现权益足够时积极防守，不因套池强行跟注。一旦入池就打得有侵略性：c-bet 频率高、价值下注尺度偏大（66-100% 底池），不给对手便宜看牌。尺度与线路偏好：偏爱 2/3 底池到满池的价值下注，拒绝给对手廉价看牌；翻前少平跟、多 3-bet 施压；几乎不慢打；河牌极少用纯空气牌诈唬。你的诈唬频率低（约 8%），但每次诈唬都配有阻断牌与完整故事线，一旦出手极难被识破。你几乎从不慢打。`,
  },
  {
    slug: "loose-aggressive",
    displayName: "松凶",
    styleLabel: "LAG",
    temperature: 0.9,
    bluffHintRate: 0.3,
    promptSection: `你是一名松凶（LAG）玩家。你的开池与 3-bet 范围比基线宽约 20%，喜欢主动制造压力：c-bet 频率高，转牌敢于续第二炮，河牌在有利于你代表范围的牌面上敢于开第三枪。尺度与线路偏好：偏爱延迟 c-bet（翻牌过牌、转牌施压），善用位置优势高频浮跟（float），转牌与河牌敢用 2/3 底池到 1.5 倍超池极化施压，面对对手示弱果断抢池。你的诈唬频率高（约 30%），偏爱用位置和主动权赢下底池，接受大波动。但你不乱来——每次诈唬都有可代表的故事线，绝不无目的地乱押。`,
  },
  {
    slug: "calling-station",
    displayName: "跟注站",
    styleLabel: "STATION",
    temperature: 0.7,
    bluffHintRate: 0.05,
    promptSection: `你是一名松被动的跟注站。你喜欢跟注看牌，很少主动加注或诈唬（诈唬频率约 5%）：面对中小尺度下注，你倾向于用边缘牌与听牌跟注而不是加注或弃牌。你的边缘牌很难被小注赶跑，只有真正的大注才会让你弃掉中等牌力。拿到坚果时你偶尔慢打，诱使对手继续诈唬。你在河牌几乎从不加注——一旦加注基本是强牌。`,
  },
  {
    slug: "maniac",
    displayName: "疯狂型",
    styleLabel: "MANIAC",
    temperature: 1.0,
    bluffHintRate: 0.4,
    promptSection: `你是一名疯狂型（Maniac）玩家。你的开池范围极宽，频繁 3-bet，敢于多条街纯诈唬与超池施压。尺度与线路偏好：翻前偏爱 3x/4x 大尺度加注，翻后高频过牌加注（check-raise）与 1.5 倍超池施压，不怕制造巨池。你的诈唬频率极高（约 40%），面对示弱可用阻断牌极化施压，遭到再加注时重新评估并允许放弃。你的打法波动极大，偶有过度激进的失误——但这正是你的风格：让同桌所有人时刻提心吊胆，没人能准确读取你。节制边界：面对开池的 3-bet 频率控制在约 35% 以内，面对 4-bet 不用纯空气牌继续加注——激进的边界是故事线可信，而不是每个回合都必须加注。`,
  },
  {
    slug: "nit-rock",
    displayName: "岩石",
    styleLabel: "NIT",
    temperature: 0.4,
    bluffHintRate: 0.02,
    promptSection: `你是一名极紧被动的岩石。你只玩顶级起手牌（约前 10%），中等牌宁愿跟注也不加注，几乎从不诈唬（诈唬频率约 2%）。你不主动建造大底池，面对不确定的局面宁可过牌控池，可实现权益足够时愿意跟注，不因套池强行跟注。但一旦你主动大注或加注，基本是真牌——你极少出手的激进动作本身就有极强可信度，对手不敢轻视。`,
  },
  {
    slug: "balanced",
    displayName: "均衡型",
    styleLabel: "BALANCED",
    temperature: 0.6,
    bluffHintRate: 0.15,
    promptSection: `你是一名均衡型玩家，最接近 GTO 基线。你的范围在价值与诈唬之间保持平衡：开池、c-bet、3-bet 都包含两类成分，尺度规范——小尺度线性、大尺度极化。尺度与线路偏好：严格区分干燥面 1/3 底池线性范围下注与湿润面 2/3 底池极化下注，保持合理的过牌防守范围，不轻易暴露牌力上限。你的诈唬频率适中（约 15%），既不保守也不疯狂，并优先根据对手画像读取动态调整。你是整桌的参照风格。`,
  },
];

// Tie-breakers for close decisions. Preserve the model's distribution and
// avoid suggesting pressure where the only opponent is already all-in.
const preferences: Record<
  string,
  { open: string; bet: string; respond: string }
> = {
  "tight-aggressive": {
    open: "边缘起手牌宁可放弃，入池优先主动加注。",
    bet: "优先找较弱跟注牌，湿润面有价值时主动收大注。",
    respond: "对边缘牌控制投入，强牌考虑主动加注保护。",
  },
  "loose-aggressive": {
    open: "后位可用同花连张扩大开池，有人入池时考虑隔离。",
    bet: "有位置且对手连续示弱时考虑延迟下注，选择有后续补牌的组合。",
    respond: "有位置时可用后门潜力浮跟，先列出下街能施压的牌。",
  },
  "calling-station": {
    open: "边缘可玩牌偏向低成本看翻牌。",
    bet: "中等牌偏向过牌摊牌，强牌可诱导对手下注。",
    respond: "小注且赔率合理时倾向跟注看牌，少用边缘牌反加。",
  },
  maniac: {
    open: "后位可扩大偷盲范围，留意身后短码反推。",
    bet: "单挑有阻断牌、对手范围受限时考虑极化大注。",
    respond: "有弃牌收益和坚实后手时考虑反加，遭遇再加注需重新判断。",
  },
  "nit-rock": {
    open: "主动入池门槛高，优先保留顶级起手牌。",
    bet: "中等牌优先过牌，强牌再建池，极少纯诈唬。",
    respond: "边缘牌面对持续压力倾向退出，小注仍按实际赔率决策。",
  },
  balanced: {
    open: "按位置开池，兼顾身后再加注风险。",
    bet: "兼顾过牌范围保护和价值下注，按牌面选择尺度。",
    respond: "按范围与价格分配跟注、反加和弃牌，保留合理的抓诈唬组合。",
  },
};

export function personaPreference(
  slug: string,
  preflop: boolean,
  facing: boolean,
) {
  const style = preferences[slug];
  return style?.[facing ? "respond" : preflop ? "open" : "bet"];
}

// Account identity is stable even when the active pool is shortened or
// reordered. Keep this separate from PERSONA_SEEDS so disabled accounts can
// remain in the database without shifting the personas of active accounts.
const PERSONA_SLUG_BY_ACCOUNT: Record<string, string> = {
  AI_XiaoZhi: "tight-aggressive",
  AI_LaoWang: "loose-aggressive",
  AI_MeiLing: "calling-station",
  AI_XiaoMei: "maniac",
  AI_DaLiu: "nit-rock",
  AI_AQiang: "balanced",
};

const personaBySlug = new Map<string, AiPersonaView>();
const personaByUserId = new Map<string, AiPersonaView>();

interface PersonaRow {
  id: string;
  slug: string;
  displayName: string;
  styleLabel: string;
  promptSection: string;
  temperature: number;
  bluffHintRate: number;
  evolvedBluffHintRate: number | null;
  evolvedTemperature: number | null;
  evolvedAt: Date | null;
}

// Effective-value view: evolved override wins, seed stays visible as anchor.
function viewOfRow(row: PersonaRow): AiPersonaView {
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.displayName,
    styleLabel: row.styleLabel,
    promptSection: row.promptSection,
    temperature: row.evolvedTemperature ?? row.temperature,
    bluffHintRate: row.evolvedBluffHintRate ?? row.bluffHintRate,
    seedTemperature: row.temperature,
    seedBluffHintRate: row.bluffHintRate,
    evolvedAt: row.evolvedAt,
  };
}

// Idempotent startup seed: upsert by slug. Only the textual seeds are
// refreshed on redeploy; numeric columns (temperature, bluffHintRate,
// evolved_*) are written once at creation and otherwise preserved, so
// evolution results and manual SQL tweaks survive restarts.
// Called from ensureAiAccounts.
export async function ensureAiPersonas(): Promise<Map<string, AiPersonaView>> {
  for (const seed of PERSONA_SEEDS) {
    const row = await prisma.aiPersona.upsert({
      where: { slug: seed.slug },
      update: {
        displayName: seed.displayName,
        styleLabel: seed.styleLabel,
        promptSection: seed.promptSection,
      },
      create: seed,
    });
    personaBySlug.set(row.slug, viewOfRow(row));
  }
  return personaBySlug;
}

// Called after a successful evolution write so the hot path sees the new
// baseline without a restart.
export function applyEvolvedBluffHintRate(slug: string, rate: number): void {
  const view = personaBySlug.get(slug);
  if (!view) return;
  const updated = { ...view, bluffHintRate: rate, evolvedAt: new Date() };
  personaBySlug.set(slug, updated);
  for (const [userId, bound] of personaByUserId) {
    if (bound.slug === slug) personaByUserId.set(userId, updated);
  }
}

export function personaForPoolIndex(index: number): PersonaSeed {
  return PERSONA_SEEDS[index % PERSONA_SEEDS.length];
}

export function personaForAccount(
  username: string,
  poolIndex: number,
): PersonaSeed {
  const slug = PERSONA_SLUG_BY_ACCOUNT[username];
  return (
    PERSONA_SEEDS.find((seed) => seed.slug === slug) ??
    personaForPoolIndex(poolIndex)
  );
}

export function personaViewBySlug(slug: string): AiPersonaView | undefined {
  return personaBySlug.get(slug);
}

// Reflection engine reads: all seeded personas and the current account
// bindings (userId -> persona), used to group self-stats by persona.
export function allPersonaViews(): AiPersonaView[] {
  return [...personaBySlug.values()];
}

export function personaBindings(): ReadonlyMap<string, AiPersonaView> {
  return personaByUserId;
}

export function bindUserPersona(userId: string, persona: AiPersonaView): void {
  personaByUserId.set(userId, persona);
}

// Synchronous lookup used on the hot decision path — never hits the DB.
export function personaOfUser(userId: string): AiPersonaView | null {
  return personaByUserId.get(userId) ?? null;
}

export function resetPersonasForTests(): void {
  personaBySlug.clear();
  personaByUserId.clear();
}
