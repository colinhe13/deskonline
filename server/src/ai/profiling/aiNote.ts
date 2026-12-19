// Deterministic style notes for AI opponents, generated from persona style
// rather than an LLM summary: zero cost, zero latency, and the content is
// controllable. Notes describe observable style only — no internal parameter
// values (bluffHintRate, temperature) are exposed.
//
// Maintenance contract: personaNoteBySlug and PERSONA_SEEDS (personas.ts) are
// two description sources for the same six personas; when persona text
// changes, keep both in sync.

export const personaNoteBySlug: Record<string, string> = {
  "tight-aggressive":
    "紧凶风格：入池手牌少但执行果断，开池与防守范围紧，边缘牌面对大注果断弃牌，赔率合适且有足够胜算时积极防守；入池后攻击性强，尺度偏爱 2/3 底池至满池拒绝廉价看牌，翻前少平跟多 3-bet，河牌极少纯空气诈唬；几乎从不慢打，其主动大注与加注应优先按真牌对待。",
  "loose-aggressive":
    "松凶风格：开池与 3-bet 范围宽，偏爱延迟 c-bet（翻牌过牌转牌施压），善用位置优势高频浮跟（float），转河牌敢用 2/3 至 1.5 倍超池极化施压，面对示弱果断抢池；约三成激进动作属于诈唬，接受大波动。面对其大额河牌下注需重估牌力，但诈唬占比足以避免用边缘牌轻易弃牌。",
  "calling-station":
    "松被动跟注站：喜欢跟注看牌，很少主动加注或诈唬；面对中小尺度下注倾向用边缘牌与听牌跟注，只有真正的大注才能赶跑其中等牌力；偶尔慢打坚果。价值下注可以偏大，但其在河牌的加注几乎等同强牌信号。",
  maniac:
    "疯狂型：开池范围极宽，翻前偏爱 3x/4x 大尺度，频繁 3-bet（频率有节制但仍显著高于常人）；翻后高频过牌加注（check-raise）与 1.5 倍超池施压，不怕制造巨池，诈唬占比极高，面对示弱时极化施压，遭到再加注时可能收手；行为波动极大、难以读取。",
  "nit-rock":
    "极紧被动岩石：只玩顶级起手牌，中等牌宁愿跟注也不加注，几乎从不诈唬；不主动建造大底池，偏好过牌控池，有足够胜算且赔率合适时会跟注。其罕见的大注与加注基本是真牌，可信度极高，次等牌力不宜支付。",
  balanced:
    "均衡型：范围在价值与诈唬间保持平衡，严格区分干燥面 1/3 底池线性下注与湿润面 2/3 底池极化下注，保持合理过牌防守范围，不轻易暴露牌力上限；诈唬频率适中，打法稳健无明显漏洞。对其读取应以实际行为统计为主，风格先验参考价值有限。",
};
