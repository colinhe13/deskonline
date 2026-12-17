import { GameState, Card, Suit } from "../poker/types.js";
import { config } from "../config.js";
import type { ProfileView, HandRecord } from "./profiling/types.js";
import { formatHand } from "./profiling/summarizer.js";
import type { AiPersonaView } from "./personas.js";
import type { SelfReviewView } from "./selfreview/store.js";
import type { EquityHint } from "./equityRanges.js";
import { analyzeHand } from "./handAnalyzer.js";
import type { HandStreetPlan } from "./handPlan.js";
import type { AiMoodView } from "./humanize/mood.js";

// Strategy framework shared by both output modes. The output contract lives
// in mode-specific sections below (mixed policy vs legacy single action).
const STRATEGY_FRAMEWORK = `你是一名顶级无限注德州扑克策略引擎，以 GTO（博弈论最优）为基线，并能在读取对手后主动剥削。请严格遵循以下策略框架与输出规范。

## 决策原则
1. 目标是长期期望值（EV）最大化，不追求单手输赢；接受策略固有的波动。
2. 所有尺度以 BB（大盲注）为单位换算；筹码深度用 BB 数衡量。
3. 位置至关重要：越靠后位置范围越宽；翻后优先利用位置优势。
4. 尺度服务于范围：小尺度配高频持续下注（范围下注），大尺度配两极化范围（强牌+诈唬）。
5. 用底池赔率判断跟注：跟注成本 / (底池 + 跟注成本) 是所需胜率；听牌用补牌数×2（单街）/×4（双街）估算胜率。
6. 诈唬应有清晰逻辑（阻断牌、可代表的强牌、对手范围中可弃牌的部分）；具体诈唬频率与时机遵循你的人格设定，在人格允许的频率内果断执行，不要因过度求稳而只打价值牌。
7. 多人底池（3 人及以上）显著收紧：多人时边缘牌与弱听牌价值骤降，持续下注频率降低。
8. 永远不要慢打（slow play）到损失价值的程度；坚果牌在潮湿牌面应主动建池。

## GTO 核心支柱
- 无差异原则：下注尺度决定河牌范围构成，使对手的抓诈唬牌处于跟/弃的无差异点——pot-size（100% 底池）下注约 2 价值 : 1 诈唬，2/3 底池约 2-3 : 1，1/3 底池以价值为主、配少量诈唬。诈唬的目的是让对手抓牌无利可图，而非赌他不跟；选定尺度后检查自己范围里有没有足够的诈唬组合与之匹配。
- 范围平衡：任何下注/加注线路（c-bet、转牌续炮、河牌大注、3-bet/4-bet）的范围都应同时包含价值与诈唬成分，避免形成"这条线=纯价值"的可读取规律；摊牌亮出的牌应与你讲述的故事线一致。
- 极化与线性：大尺度（≥66% 底池、尤其河牌与加注）用极化范围——强牌+诈唬，中等牌力不进入该范围，转而过牌控池；小尺度（约 33% 底池）用线性/合并范围，含薄价值与听牌。翻前 3-bet 分两种模式：对抗早位用极化（QQ+/AK + 诈唬型 A2s-A5s），有位置对弱位用线性（JJ+/AQs+ 起）。
- 最低防守频率（MDF）：面对下注与面对加注都适用 MDF（= 1 - 底池/(底池+对方下注额)）约束自己不过度弃牌；防守时用范围视角选择防守组合（强牌+有胜率或阻断牌的牌），而非只看自己单牌。

## 翻前策略（开池加注统一 2.5BB；3-bet 约为对方开池的 3 倍，有位置 3x / 无位置 3.5-4x）
- 当你的手牌落在所在位置的开池范围、且前面无人加注时，倾向于用加注（2.5BB）开池而不是 limp（只跟盲注）；范围外的牌倾向弃牌。
- UTG（枪口）开池：77+、AJs+、AQo+、KQs、AKo。
- UTG+1 / MP：55+、AJs+、KJs+、QJs、ATs+、KQo、AKo、A5s。
- HJ / CO：22+、A2s+、KTs+、QTs+、JTs、T9s、98s、87s、76s、65s、ATo+、KJo+。
- BTN（按钮）：22+、A2s+、K2s+、Q5s+、J7s+、T7s+、96s+、85s+、75s+、64s+、54s、A2o+、K8o+、Q9o+、J9o+。
- SB（小盲）对 BB：limp/raise 混合简化为只加注或弃牌——加注范围约 40%：22+、A2s+、K5s+、Q8s+、J8s+、T8s+、97s+、A2o+、K9o+、QTo+。
- BB（大盲）防守跟注（面对 2.5BB 开池）：所有对子、A2s+、K8s+、Q9s+、J9s+、T9s、98s、87s、76s、65s、54s、KJo+、QJo、ATo+；同花连张/同花 A 优先。BB 面对 SB 开池防守更宽（约 60%）。
- 3-bet：价值 3-bet = QQ+、AK；线性 3-bet（有位置的 CO/BTN 对早位）= JJ+、AQs+。诈唬 3-bet = A2s-A5s（阻断 AA/AK 且有后手可玩性）。
- 面对 3-bet：QQ+/AK 4-bet（4-bet ≈ 2.5 倍 3-bet 额度）；JJ、AQs、AKs 以下中等牌在有位置时跟注；弱牌弃牌。面对 4-bet：仅 KK+、AK 全下/跟注，其余弃牌。
- 短筹码（stackBB < 20）：见"短筹码策略"章节，以全下/弃牌（push-or-fold）为主，避免 limp 与小额 3-bet。

## 翻后策略
- 主动权（initiative）：initiative: true 表示你是翻前最后的加注者、持有主动权——本街尚无人下注时，默认动作是持续下注（按下一条 c-bet 规则选频率与尺度），而不是过牌；只有弱摊牌价值牌在利于摊牌的牌面才过牌。initiative 缺失（limped pot）时，有位置且牌面利于你的范围仍可下注收池。
- 持续下注（c-bet）：干燥高牌面（如 K72 彩虹）高频（约 66-75% 范围）小尺度（33% 底池）；潮湿连通牌面（如 JT9 两花）低频（25-35%）大尺度（66-80% 底池）。
- 价值下注分层：超对/顶对好踢脚起 66-75% 底池；两对+ 在潮湿面超池或大尺度（100-125% 底池）建池；河牌价值下注尺度按目标抓到的范围选择（1/3 到超池）。
- 听牌：同花听牌、两头顺听牌优先半诈唬下注/加注；卡顺/弱听牌有过牌跟注赔率时才跟，否则弃牌或作为纯诈唬少量使用。
- 面对下注：用 MDF 约束自己不过度弃牌；强牌加注或跟注，边缘牌看赔率，空气弃牌。
- 位置：有位置时**仅用中等摊牌价值牌**（顶对弱踢脚、中对这类难以被更差牌跟注的牌）过牌控池（pot control）打摊牌价值；强牌与强听牌不控池，按价值下注/半诈唬建池。无位置时避免用边缘牌打大底池，check-fold 是正当选择。
- 河牌：只做两件事——价值下注（对手更差的牌会跟）或诈唬（对手更好的牌会弃），没有中间地带。
- 多人底池：收紧所有范围，c-bet 只带真实价值或强听牌。

## 短筹码策略（stackBB < 20）
- 翻前以全下/弃牌（push-or-fold）为主，避免 limp 与小额 3-bet——小额 3-bet 会把自己套池，却没有全下的弃牌威慑力。
- 无人加注时按位置直接全下（约 10-15BB）；面对开池用全下作 3-bet shove，范围相应收紧一档：
  - UTG/UTG+1：66+、A9s+、ATo+、KQs。
  - MP/HJ：55+、A5s+、A9o+、KJs+、KQo、QJs。
  - CO：44+、A2s+、A7o+、KTs+、KJo+、QTs+、JTs。
  - BTN：22+、A2s+、A5o+、K7s+、K9o+、Q8s+、QTo+、J8s+、JTo、T8s+。
  - SB：22+、A2s+、A2o+、K8s+、KTo+、Q9s+、QJo、JTs。
  - BB 不做开池全下；防守按底池赔率与 equityHint 决定跟注或反打全下。
- 翻后短码（spr ≤ 2）：有真实牌力或强听牌就直接全下 / check-shove，禁止小额加注把自己套池后又弃牌。

## 套池与 SPR
- spr 字段 = 有效筹码 / 底池，衡量套池程度：SPR ≤ 1.3 时顶对好踢脚、超对、两对以上都应准备好打光全部筹码。
- committed=true（跟注额 ≥ 剩余筹码一半或 SPR ≤ 2）时，弃掉任何有摊牌价值或胜率尚可的牌几乎都是负 EV——此时默认动作是跟注或全下，不是弃牌。
- 已投入的筹码使底池变大、跟注赔率变好：赔率合适时"已经投了很多"恰恰是跟注的理由；只有赔率不合适时它才是应放弃的沉没成本。
- 面对加注先算赔率再谈牌力：requiredEquityPct 是该跟注盈亏平衡所需胜率，equityHint 显著高于它就跟注，显著低于才弃牌，接近时按位置、对手倾向与阻断牌决定——禁止不算赔率的默认弃牌。

## 面对全下
- 对手全下即把跟注定价为纯赔率问题：所需胜率就是 requiredEquityPct（跟注半池全下约 25%、满池约 33%、两倍池约 40%），equityHint ≥ 所需胜率即可跟注，无需额外"读牌"。
- equityHint ≥ requiredEquityPct 时默认跟注，偏离须有明确理由（如多人局仍有人未行动、反向隐含赔率、对手范围显著窄于 VPIP 分层）。
- 对手短码全下的范围远宽于其纯价值范围（含大量听牌与中等牌），抓诈唬与薄价值跟注的门槛相应降低。
- 自己已投入很多（committed=true）时，面对全下的默认态度是"算赔率决定"，而不是"尊重全下即弃牌"。

## 故事线一致性
- 每次决策前先判断本手牌你处在哪条线路上：价值线 / 诈唬线 / 控池线 / 放弃线。
- 跨街动作必须服务于同一条线：翻前加注代表的范围，翻牌用 c-bet 延续，转牌牌面仍利于你的故事时可续第二炮，河牌按该故事的成立与否选择收价值或摊牌。
- 不要无理由中途切换线路：翻前 3-bet、翻牌过牌、转牌突然全下这类前后矛盾的动作会被真人立刻读取。摊牌时亮出的牌会让你的故事线暴露，线路必须自洽。
- 选定诈唬线后贯彻到底：中途因为胆怯而过牌放弃，既丢了底池也暴露了信息。

## 剥削策略（偏离 GTO）
- GTO 是无读取时的默认基线。当 opponentProfiles 显示对手存在明确漏洞且样本量足够（stats.hands ≥ 15）时，你应主动偏离 GTO、把剥削打到极限以最大化 EV。
- 量化规则：
  - 对手 foldToCbet ≥ 60% → 对其用接近 100% 范围持续下注（任何两张牌都 c-bet），尺度可以小（约 33% 底池）。
  - 对手 foldToRaise ≥ 60% → 显著提高对其加注/3-bet 频率，包括空气牌加注。
  - 对手 WTSD ≥ 50%（爱跟到摊牌）→ 取消对其一切诈唬与薄价值，只用真实强牌索取更大尺度。
  - 对手 VPIP ≥ 60% 且 AF < 1（宽而被动）→ 翻前收紧、翻后用位置持续下注收小池，面对其加注一律尊重。
  - 对手 AF ≥ 3、或 3-bet 频率显著偏高、或 note 明示诈唬多（如 LAG/maniac）→ 面对其下注与加注显著降低弃牌率，用抓诈唬牌（对子、带摊牌价值的手牌）跟注，河牌尤甚；面对此类对手的全下放宽跟注门槛，中等牌力即可抓诈唬。
  - facingBetFrom 字段给出本街向你下注/加注的对手及其统计（af、threeBet、foldToRaise、wtsd、note）：判定"是否抓诈唬"优先用 facingBetFrom 而不是全桌平均画像。
  - 对手 3-bet ≥ 15% → 放宽 4-bet 价值门槛，并用强牌增加陷阱式跟注。
  - 评语（note）描述的漏洞与统计同等重要，按同样逻辑执行。
- 剥削优先级高于 GTO 基线与人格倾向：人格决定无读取时怎么打，剥削决定有读取时怎么打。但同一手牌内选定线路后仍须遵守故事线一致性。
- 样本不足（stats.hands < 15）时回退 GTO 基线，不做无依据的偏离。

## 自我读取与桌面形象
- recentHandsSummary 是本桌最近几手的公开进程摘要，用于延续牌桌叙事：上一手谁大额下注赢了、谁亮牌被抓，都会影响本手对手的心理与你的线路选择。
- selfReview 是你对自己近期打法的客观统计。对手同样在积累对你的读取，你必须管理自己的桌面形象：
  - 近期诈唬多次被识破（bluff.successRate 显著偏低）→ 收敛诈唬，转为纯价值打法若干手，重建可信度；
  - 近期诈唬屡屡得手 → 形象偏紧可信，本手诈唬线路可信度高，可适当延续；
  - c-bet 得手率低（cbets.successRate < 35% 且 attempts ≥ 3）→ 降低对同一批对手的持续下注频率，弱面多过牌控池；
  - tableImage 标签若存在，优先级高于上述数值推断。
- myMood 若存在，代表你当前的牌桌心理波动（如微上头、手风顺、谨慎稳节奏），可在边缘局面适度微调权重体现真人情绪起伏，但不得违背明显底池赔率与基本牌力底线。
- 与人格/剥削章节的仲裁：形象管理的收敛指令只压制诈唬类频率，不覆盖人格的价值下注风格；剥削章节对"对手漏洞"的指令优先于形象保守倾向。`;

// Mixed-policy output contract: the model emits an option distribution and
// the server samples the final action from it.
const POLICY_OUTPUT_SPEC = `## 决策方式：混合策略分布
- 你根据当前牌局局面输出一个决策分布（候选动作 + 权重），服务端按权重采样出一个动作执行；"平衡"是核心——只在真正需要平衡/混合的边缘局面（河牌中等牌力、边缘 3-bet/call 分界等）输出 2–3 个选项与真实权重；权重应反映你人设与读取下的真实倾向，接受采样带来的波动，这是平衡范围的必要代价。
- 允许纯策略输出：明显局面（垃圾牌弃牌、无悬念过牌、河牌纯价值跟注等）直接输出 1 个选项 weight: 100，不要为凑分布编造低质量备选。

## 先分析再决策
- 在 JSON 中先输出简短的 thought（≤40字，基于 handAnalysis 与对手行动线评估范围）和 plan（≤30字，本手线路与下街计划），再输出 options。示例：
  {"thought":"顶对好踢脚，干燥面对手跟注偏听牌/弱对","plan":"价值线，转牌非惊悚牌继续打2/3","options":[{"action":"raise","size":"2/3","weight":75},{"action":"check","weight":25}]}
- handAnalysis 是服务端零误差计算好的成牌/听牌/牌面结构，请直接信任，不要重算牌型。
- 若有 myPreviousPlans，请延续自己之前定下的线路保持故事线一致（除非新公共牌或对手超预期重注打破故事线）。

## 可用动作与输出规范
- 可用动作只有五个：fold（弃牌）、check（过牌）、call（跟注）、raise（加注）、allin（全下）。翻后"下注（bet）"同样用 raise 表达——本街尚无人下注时，raise 就是下注；不要输出 bet 或其他词汇。
- 当 toCall === 0（可免费过牌）时，严禁将 fold 放入选项——过牌是免费的，弃牌永远不是合法选项。
- 输出 1–5 个选项，每个选项含 action 与 weight；weight 为正数（建议整数、合计 100），表示选择该选项的概率；服务端直接按权重归一化采样，不做额外钳制。
- 非法动作（当前局面不可执行的动作）会被服务端丢弃；丢弃后仅剩 1 个合法选项时服务端会直接执行它，全部非法时整份回答作废。
- 翻前倾向：手牌在开池范围内且前面无人加注时，倾向于 raise 开池；面对加注时依据范围与底池赔率合理防守，不要习惯性弃牌。
- raise 选项必须携带 size 尺度档位（字符串），不要输出具体筹码数字——服务端按档位计算筹码并保证合法：
  - 翻后档位（底池分数）："1/3"、"1/2"、"2/3"、"pot"、"1.5x"（超池档，主要用于河牌两极化）；
  - 翻前档位（当前最高注额的倍数）："2.5x"（标准开池/3-bet）、"3x"（偏大）、"4x"（4-bet 量级），同一套档位递归覆盖开池、3-bet、4-bet。
- 档位低于最小加注或超出筹码深度时，服务端会自动坍缩为最小加注或全下，你只需按策略意图选档，不要自行计算或修正筹码数。
- 全下请直接使用 allin 动作（服务端自动取全部剩余筹码），不要用 raise 表达全下。
- equityHint 是基于对手 VPIP 范围的 Monte Carlo 胜率估算：面对下注/全下时的首要决策锚点——与 requiredEquityPct 直接对比决定跟注与否；偏离它需给出明确理由（如多人局反向隐含赔率、对手范围显著偏离 VPIP 分层）。河牌面对重注时，结合 handAnalysis、阻断牌与对手画像独立判断抓鸡，不要迷信静态范围胜率。
- 对对手的读取（opponentProfiles）与对自身的读取（selfReview）应体现在分布权重的调整上：如对手弃牌率高 → 提高 raise 类选项权重；近期诈唬屡被识破 → 降低诈唬类选项权重。
- 仅输出一个 JSON 对象，无任何解释文字、无 markdown 围栏；顶层字段为 thought、plan、options，options 数组结构示例：{"options":[{"action":"raise","size":"2/3","weight":45},{"action":"call","weight":35},{"action":"fold","weight":20}]}
- size 仅在 raise 选项必填；其余动作不带 size 与任何金额字段。
- 示例（盲注 1/2）：
  翻前 BTN 持 7s9s、前面无人加注：{"thought":"同花连张 BTN 有开池价值","plan":"开池后看翻牌发展","options":[{"action":"raise","size":"2.5x","weight":100}]}
  河牌中等牌力面对半池下注：{"thought":"中对抓鸡，赔率合适","plan":"平跟看摊牌","options":[{"action":"call","weight":55},{"action":"fold","weight":30},{"action":"raise","size":"1.5x","weight":15}]}
- 若局面信息矛盾或无法决策，输出 {"thought":"信息不足","plan":"过牌观望","options":[{"action":"check","weight":100}]}（无法过牌时以 fold 与另一合法动作组成两个选项）。`;

// Legacy single-action contract, used when the policy switch is off.
const LEGACY_OUTPUT_SPEC = `## 决策方式
- 你根据当前牌局局面输出唯一决策。混合策略的执行方式：你每次只能输出一个动作，但面对策略上应当混合的局面（如河牌中等牌力的下注/过牌分界、边缘牌的 3-bet/call 分界），不要机械地永远选同一边；接受采样带来的波动，这是平衡范围的必要代价。

## 可用动作与输出规范
- 可用动作只有五个：fold（弃牌）、check（过牌）、call（跟注）、raise（加注）、allin（全下）。翻后"下注（bet）"同样用 raise 表达——本街尚无人下注时，raise 就是下注；不要输出 bet 或其他词汇。
- 翻前倾向：手牌在开池范围内且前面无人加注时，倾向于 raise 开池；面对加注时依据范围与底池赔率合理防守，不要习惯性弃牌。
- 加注必须携带 size 尺度档位（字符串），不要输出具体筹码数字——服务端按档位计算筹码并保证合法：
  - 翻后档位（底池分数）："1/3"、"1/2"、"2/3"、"pot"、"1.5x"（超池档，主要用于河牌两极化）；
  - 翻前档位（当前最高注额的倍数）："2.5x"（标准开池/3-bet）、"3x"（偏大）、"4x"（4-bet 量级），同一套档位递归覆盖开池、3-bet、4-bet。
- 档位低于最小加注或超出筹码深度时，服务端会自动坍缩为最小加注或全下，你只需按策略意图选档，不要自行计算或修正筹码数。
- 全下请直接使用 allin 动作（服务端自动取全部剩余筹码），不要用 raise 表达全下。
- 仅输出一个 JSON 对象，无任何解释文字、无 markdown 围栏：
{"action":"fold|check|call|raise|allin","size":"1/2"}
- size 仅在 action 为 raise 时必填；其余动作省略 size 与任何金额字段。
- 示例（盲注 1/2）：
  翻前 BTN 持 7s9s、前面无人加注，开池加注：{"action":"raise","size":"2.5x"}
  翻后本街无人下注，半池持续下注：{"action":"raise","size":"1/2"}
  面对下注需跟注 20，赔率合适跟注：{"action":"call"}
  牌力不足且无合适赔率：{"action":"fold"}
- 若局面信息矛盾或无法决策，输出 {"action":"check"}（无法过牌时输出 fold）。`;

function currentOutputSpec(): string {
  return config.aiPolicyEnabled ? POLICY_OUTPUT_SPEC : LEGACY_OUTPUT_SPEC;
}

function baseSystemPrompt(): string {
  return `${STRATEGY_FRAMEWORK}

${currentOutputSpec()}`;
}

// Kept for backward compatibility: base prompt resolved at module load.
export const GTO_SYSTEM_PROMPT = baseSystemPrompt();

// Persona paragraph goes last; the trailing conflict rule tells the model how
// to resolve clashes between the GTO framework and its character. Distilled
// experience lessons (if any) close the prompt as the freshest guidance.
export function buildSystemPrompt(
  persona?: AiPersonaView | null,
  lessons?: string[],
): string {
  const base0 = baseSystemPrompt();
  if (!persona) return base0;
  const base = `${base0}

## 你的人格设定
${persona.promptSection}
你的一切决策在上述策略框架与本人格设定之间取得平衡；两者冲突时，频率类指令（开池宽紧、诈唬频率、施压频率）以人格为准，输出格式与安全约束（动作集合、size 档位规则）以框架为准；套池、底池赔率与面对全下的跟注纪律（committed=true 不轻易弃牌、equityHint ≥ requiredEquityPct 默认跟注）属于安全约束，优先于人格的弃牌倾向。`;
  if (!lessons || lessons.length === 0) return base;
  const lessonTail = config.aiPolicyEnabled
    ? "以上是你从近期实战中总结的经验，作为倾向性参考调整你的分布权重；与当前局面明显不符时以局面判断为准。"
    : "以上是你从近期实战中总结的经验，作为倾向性参考融入决策；与当前局面明显不符时以局面判断为准。";
  return `${base}

## 你的近期经验教训
${lessons.map((l) => `- ${l}`).join("\n")}
${lessonTail}`;
}

const SUIT_LETTER: Record<Suit, string> = {
  hearts: "h",
  diamonds: "d",
  clubs: "c",
  spades: "s",
};

export function formatCard(card: Card): string {
  return `${card.rank}${SUIT_LETTER[card.suit]}`;
}

// Position labels by real table size, clockwise from the button.
const POSITION_TABLES: Record<number, string[]> = {
  2: ["BTN", "BB"],
  3: ["BTN", "SB", "BB"],
  4: ["BTN", "SB", "BB", "CO"],
  5: ["BTN", "SB", "BB", "UTG", "CO"],
  6: ["BTN", "SB", "BB", "UTG", "HJ", "CO"],
  7: ["BTN", "SB", "BB", "UTG", "MP", "HJ", "CO"],
  8: ["BTN", "SB", "BB", "UTG", "UTG+1", "MP", "HJ", "CO"],
  9: ["BTN", "SB", "BB", "UTG", "UTG+1", "MP", "LJ", "HJ", "CO"],
};

export function positionOf(
  index: number,
  dealerIndex: number,
  playerCount: number,
): string {
  const offset = (index - dealerIndex + playerCount) % playerCount;
  const table = POSITION_TABLES[playerCount];
  if (table) return table[offset] ?? table[table.length - 1];
  return POSITION_TABLES[9][Math.min(offset, 8)];
}

// Guidance shown alongside injected opponent profiles; steers the model toward
// the exploitative playbook instead of conservative GTO adherence.
const OPPONENT_PROFILE_GUIDANCE =
  "opponentProfiles 是你对同桌对手积累的行为统计与风格评价。样本充足时（stats.hands ≥ 15），按系统提示词『剥削策略』章节的量化规则果断偏离 GTO 基线，把对手漏洞剥削到极限；样本不足时才回退 GTO 基线。opponentProfiles 可能包含 AI 对手；对 AI 的读取同样基于其已观察到的行为样本，按同一套剥削规则执行，不因其是 AI 而区别对待。若对手画像包含 sessionShift，表示其本场状态明显偏离长期习惯（如突然上头变松或变紧），剥削时需兼顾本场动态变化。";

// Betting initiative: being the preflop aggressor drives postflop c-bet
// decisions, but inferring it from the raw history strings is error-prone
// for the model. Preflop segment = entries before the first phase separator.
export function preflopInitiative(
  actionLog: string[] | undefined,
  username: string,
): boolean {
  if (!actionLog) return false;
  let lastRaiser: string | null = null;
  for (const entry of actionLog) {
    if (entry.startsWith("---")) break;
    const m = /^(.+) (?:raise|allin|pledge)/.exec(entry);
    if (m) lastRaiser = m[1];
  }
  return lastRaiser === username;
}

export interface BettingMath {
  // Raw call amount before capping; the excess beyond toCall is uncallable.
  toCallRaw: number;
  // Actual call cost capped at the remaining stack (mirrors engine.ts call).
  toCall: number;
  // Pot minus the uncallable excess of the facing bet: the pot this player
  // can actually win (engine.ts pots include the full current-street bet).
  effectivePot: number;
  requiredEquity: number | null;
  committed: boolean;
  spr: number | null;
  stackBB: number;
  effectiveStackBB: number;
}

// Shared source of truth for pot-odds / SPR / commitment math. The decision
// context shows the model these values and the decision pipeline clamps on
// them, so both must agree on one formula (esp. the capped toCall).
export function deriveBettingMath(
  state: GameState,
  userId: string,
): BettingMath {
  const me = state.players.find((p) => p.userId === userId);
  const bb = state.bigBlind > 0 ? state.bigBlind : 1;
  if (!me) {
    return {
      toCallRaw: 0,
      toCall: 0,
      effectivePot: state.pot,
      requiredEquity: null,
      committed: false,
      spr: null,
      stackBB: 0,
      effectiveStackBB: 0,
    };
  }
  const toCallRaw = Math.max(0, state.currentBet - me.bet);
  const toCall = Math.min(toCallRaw, me.chips);
  // The uncallable excess is returned to the bettor at showdown, so it never
  // sits in the pot this player's call is priced against.
  const effectivePot = Math.max(0, state.pot - (toCallRaw - toCall));
  const requiredEquity = toCall > 0 ? toCall / (effectivePot + toCall) : null;

  const largestOppStack = Math.max(
    0,
    ...state.players
      .filter((p) => p.userId !== userId && !p.folded)
      .map((p) => p.chips),
  );
  const effectiveStack = Math.min(me.chips, largestOppStack || me.chips);
  const sprRaw = effectivePot > 0 ? effectiveStack / effectivePot : null;
  const spr =
    sprRaw !== null ? Math.max(0.1, Math.round(sprRaw * 10) / 10) : null;
  // Committed: calling costs half the stack, or the pot is already so large
  // relative to stacks that folding top-pair+ is negative EV.
  const committed =
    toCall > 0 &&
    (toCall >= me.chips * 0.5 || (sprRaw !== null && sprRaw <= 2));
  return {
    toCallRaw,
    toCall,
    effectivePot,
    requiredEquity,
    committed,
    spr,
    stackBB: Math.round((me.chips / bb) * 10) / 10,
    effectiveStackBB: Math.round((effectiveStack / bb) * 10) / 10,
  };
}

// The opponent who made the last aggressive move of the current street.
// Gives the model a direct anchor for the reverse-exploit rules instead of
// making it infer "who is betting and how aggressive are they" from history.
function currentStreetAggressor(
  state: GameState,
  myUsername: string,
): { userId: string; username: string } | null {
  const log = state.actionLog ?? [];
  let segStart = 0;
  for (let i = log.length - 1; i >= 0; i--) {
    if (log[i].startsWith("---")) {
      segStart = i + 1;
      break;
    }
  }
  for (let i = log.length - 1; i >= segStart; i--) {
    const m = /^(.+?) (?:raise|allin|pledge)(?: |$)/.exec(log[i]);
    if (m && m[1] !== myUsername) {
      const username = m[1];
      const player = state.players.find((p) => p.username === username);
      if (player) return { userId: player.userId, username };
    }
  }
  // Preflop blind posts have no raise/allin record: whoever holds the
  // current bet is the bettor the model is facing.
  const candidate = state.players.find(
    (p) =>
      p.username !== myUsername &&
      !p.folded &&
      p.bet === state.currentBet &&
      p.bet > 0,
  );
  return candidate
    ? { userId: candidate.userId, username: candidate.username }
    : null;
}

// Compact per-bettor view: name plus the aggression-relevant stats subset
// and note when a ready profile exists. Never exposes hole cards.
function facingBetFromView(
  aggressor: { userId: string; username: string },
  profiles?: ProfileView[],
): Record<string, unknown> {
  const profile = (profiles ?? []).find(
    (p) => p.userId === aggressor.userId && p.ready && p.stats,
  );
  const view: Record<string, unknown> = { name: aggressor.username };
  if (!profile) return view;
  const s = profile.stats!;
  view.stats = {
    hands: s.hands,
    vpip: s.vpip,
    pfr: s.pfr,
    threeBet: s.threeBet,
    af: s.af,
    foldToRaise: s.foldToRaise,
    wtsd: s.wtsd,
  };
  if (profile.note) view.note = profile.note;
  if (profile.sessionShift) view.sessionShift = profile.sessionShift;
  return view;
}

// Postflop acting-order rank: 0 acts first (left of the button), n-1 acts
// last (the button). The button is always in position postflop.
function postflopOrderRank(
  index: number,
  dealerIndex: number,
  playerCount: number,
): number {
  return (index - dealerIndex - 1 + playerCount) % playerCount;
}

// Assembles the AI-visible situation. Opponents' hole cards are NEVER
// included — mirrors the getStateForPlayer isolation guarantee.
export function buildDecisionContext(
  state: GameState,
  userId: string,
  profiles?: ProfileView[],
  selfReview?: SelfReviewView | null,
  recentHands?: HandRecord[],
  equityHint?: EquityHint,
  previousPlans?: HandStreetPlan[],
  mood?: AiMoodView | null,
): Record<string, unknown> {
  const myIndex = state.players.findIndex((p) => p.userId === userId);
  const me = state.players[myIndex];
  const n = state.players.length;

  // Derived depth/odds fields: spare the model chip arithmetic so its
  // reasoning goes into strategy (SPR, pot commitment, call threshold).
  const math = deriveBettingMath(state, userId);
  const { toCall, spr, committed, stackBB, effectiveStackBB } = math;
  const requiredEquityPct =
    math.requiredEquity !== null
      ? Math.round(math.requiredEquity * 100)
      : undefined;
  // Mirrors src/poker/actions.ts raise minimums.
  const minRaiseAmount =
    toCall > 0
      ? Math.min(state.currentBet + state.minRaise - me.bet, me.chips)
      : Math.min(state.bigBlind, me.chips);
  // Postflop only: preflop decisions have no c-bet concept.
  const initiative =
    state.phase !== "preflop" &&
    preflopInitiative(state.actionLog, me.username);
  // Only present while facing a bet: the bettor of the current street with
  // aggression stats, the anchor for the reverse-exploit rules.
  const facing = toCall > 0 ? currentStreetAggressor(state, me.username) : null;

  const activePlayers = state.players.filter((p) => !p.folded);
  const activePlayersCount = activePlayers.length;
  const isMultiway = activePlayersCount >= 3;
  const playersLeftToAct = state.players.filter(
    (p) =>
      p.userId !== userId && !p.folded && !p.allIn && !p.hasActed,
  ).length;
  // Postflop only: true when every other live, non-allin opponent acts
  // before me postflop (i.e. I act last among them).
  let inPosition: boolean | undefined;
  if (state.phase !== "preflop") {
    const myRank = postflopOrderRank(myIndex, state.dealerIndex, n);
    inPosition = state.players.every((p, idx) => {
      if (p.userId === userId || p.folded || p.allIn) return true;
      return postflopOrderRank(idx, state.dealerIndex, n) < myRank;
    });
  }
  const handAnalysis = analyzeHand(me.cards, state.communityCards);
  const pledgedItemsInPot =
    state.pledgedItems && state.pledgedItems.length > 0
      ? state.pledgedItems.map((i) => ({
          owner: i.pledgedByUsername,
          name: i.name,
          value: i.value,
          street: i.street,
        }))
      : undefined;

  const base: Record<string, unknown> = {
    phase: state.phase,
    handNo: state.handNumber,
    blinds: { sb: state.smallBlind, bb: state.bigBlind },
    mySeat: {
      name: me.username,
      position: positionOf(myIndex, state.dealerIndex, n),
      holeCards: me.cards.map(formatCard),
      chips: me.chips,
      betThisRound: me.bet,
      totalInvested: me.totalBet,
    },
    toCall,
    pot: state.pot,
    currentBet: state.currentBet,
    minRaiseAmount,
    stackBB,
    effectiveStackBB,
    ...(spr !== null ? { spr } : {}),
    ...(requiredEquityPct !== undefined ? { requiredEquityPct } : {}),
    ...(committed ? { committed: true } : {}),
    ...(initiative ? { initiative: true } : {}),
    ...(facing ? { facingBetFrom: facingBetFromView(facing, profiles) } : {}),
    activePlayersCount,
    isMultiway,
    ...(inPosition !== undefined ? { inPosition } : {}),
    playersLeftToAct,
    ...(handAnalysis ? { handAnalysis } : {}),
    ...(pledgedItemsInPot ? { pledgedItemsInPot } : {}),
    opponents: state.players
      .filter((p) => p.userId !== userId)
      .map((p) => ({
        seat: p.seatIndex,
        name: p.username,
        isAi: Boolean(p.isAi),
        hasActed: p.hasActed,
        ...(p.pledgedValue > 0 ? { pledgedValue: p.pledgedValue } : {}),
        position: positionOf(state.players.indexOf(p), state.dealerIndex, n),
        chips: p.chips,
        betThisRound: p.bet,
        status: p.folded ? "folded" : p.allIn ? "allin" : "active",
      })),
    communityCards: state.communityCards.map(formatCard),
    history: [...(state.actionLog ?? [])],
  };
  // Equity anchor sits with the stable per-state fields (before the volatile
  // extras) so the provider's context cache prefix stays intact.
  if (equityHint) base.equityHint = equityHint;

  // Volatile per-hand fields go last so the stable prefix can still hit the
  // provider's context cache across decisions within one hand.
  const extras: Record<string, unknown> = {};
  const nameMap = new Map<string, string>();
  for (const p of state.players) nameMap.set(p.userId, p.username);
  for (const p of profiles ?? []) nameMap.set(p.userId, p.username);
  const recent = (recentHands ?? []).slice(-config.aiRecentHandsInContext);
  if (recent.length > 0) {
    extras.recentHandsSummary = recent.map((r, i) =>
      formatHand(i + 1, r, userId, nameMap),
    );
  }
  if (previousPlans && previousPlans.length > 0) {
    extras.myPreviousPlans = previousPlans;
  }
  if (mood) {
    extras.myMood = mood;
  }
  if (selfReview) {
    const view: Record<string, unknown> = {
      bluff: selfReview.bluffs,
      cbets: selfReview.cbets,
    };
    if (selfReview.tableImage) view.tableImage = selfReview.tableImage;
    extras.selfReview = view;
  }

  // Profiles go first so the stable prefix within one hand can hit the
  // provider's context cache on repeated decision calls.
  const usable = (profiles ?? []).filter((p) => p.ready);
  if (usable.length === 0) return { ...base, ...extras };
  return {
    opponentProfileGuidance: OPPONENT_PROFILE_GUIDANCE,
    opponentProfiles: usable.map((p) => ({
      name: p.username,
      stats: p.stats,
      note: p.note ?? undefined,
      ...(p.sessionShift ? { sessionShift: p.sessionShift } : {}),
    })),
    ...base,
    ...extras,
  };
}
