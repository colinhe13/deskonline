import { describe, it, expect } from "vitest";
import { analyzeHand } from "../ai/handAnalyzer.js";
import { HandRank, type Card, type Rank, type Suit } from "../poker/types.js";

const card = (rank: Rank, suit: Suit): Card => ({ rank, suit });

describe("analyzeHand preflop tiers", () => {
  it("classifies premium hands (AA / AKs / AKo) as monster", () => {
    const aa = analyzeHand(
      [card("A", "spades"), card("A", "hearts")],
      [],
    )!;
    expect(aa.street).toBe("preflop");
    expect(aa.handNotation).toBe("AA");
    expect(aa.preflopTier).toBe("premium");
    expect(aa.strengthTier).toBe("monster");
    expect(aa.summary).toContain("翻前顶级牌 AA");

    const aks = analyzeHand(
      [card("A", "spades"), card("K", "spades")],
      [],
    )!;
    expect(aks.handNotation).toBe("AKs");
    expect(aks.preflopTier).toBe("premium");

    const ako = analyzeHand(
      [card("A", "spades"), card("K", "hearts")],
      [],
    )!;
    expect(ako.handNotation).toBe("AKo");
    expect(ako.preflopTier).toBe("premium");
  });

  it("classifies strong hands (TT / AQs / AQo) as strong", () => {
    for (const [hole, notation] of [
      [[card("10", "spades"), card("10", "hearts")], "TT"],
      [[card("A", "clubs"), card("Q", "clubs")], "AQs"],
      [[card("A", "diamonds"), card("Q", "spades")], "AQo"],
    ] as [Card[], string][]) {
      const res = analyzeHand(hole, [])!;
      expect(res.handNotation).toBe(notation);
      expect(res.preflopTier).toBe("strong");
      expect(res.strengthTier).toBe("strong");
      expect(res.summary).toContain("翻前强牌");
    }
  });

  it("classifies playable hands (98s / 88 / AJo) as medium", () => {
    for (const [hole, notation] of [
      [[card("9", "hearts"), card("8", "hearts")], "98s"],
      [[card("8", "spades"), card("8", "diamonds")], "88"],
      [[card("A", "spades"), card("J", "hearts")], "AJo"],
    ] as [Card[], string][]) {
      const res = analyzeHand(hole, [])!;
      expect(res.handNotation).toBe(notation);
      expect(res.preflopTier).toBe("playable");
      expect(res.strengthTier).toBe("medium");
      expect(res.summary).toContain("翻前可玩牌");
    }
  });

  it("classifies speculative hands (44 / K9s / 54s / QJo) as weak", () => {
    for (const [hole, notation] of [
      [[card("4", "diamonds"), card("4", "clubs")], "44"],
      [[card("K", "hearts"), card("9", "hearts")], "K9s"],
      [[card("5", "clubs"), card("4", "clubs")], "54s"],
      [[card("Q", "spades"), card("J", "diamonds")], "QJo"],
    ] as [Card[], string][]) {
      const res = analyzeHand(hole, [])!;
      expect(res.handNotation).toBe(notation);
      expect(res.preflopTier).toBe("speculative");
      expect(res.strengthTier).toBe("weak");
      expect(res.summary).toContain("翻前投机牌");
    }
  });

  it("classifies the rest as trash air (72o)", () => {
    const res = analyzeHand(
      [card("7", "hearts"), card("2", "clubs")],
      [],
    )!;
    expect(res.handNotation).toBe("72o");
    expect(res.preflopTier).toBe("trash");
    expect(res.strengthTier).toBe("air");
    expect(res.summary).toContain("翻前边缘/垃圾牌 72o");
  });

  it("returns null unless exactly two hole cards are given", () => {
    expect(analyzeHand([card("A", "spades")], [])).toBeNull();
    expect(analyzeHand([], [])).toBeNull();
  });
});

describe("analyzeHand postflop made hands", () => {
  it("recognizes an overpair", () => {
    const res = analyzeHand(
      [card("K", "clubs"), card("K", "diamonds")],
      [card("Q", "spades"), card("7", "diamonds"), card("2", "clubs")],
    )!;
    expect(res.madeHand).toBe("超对(KK)");
    expect(res.strengthTier).toBe("strong");
    expect(res.handRank).toBe(HandRank.OnePair);
  });

  it("splits top pair by kicker quality (good vs weak)", () => {
    const good = analyzeHand(
      [card("A", "clubs"), card("K", "diamonds")],
      [card("A", "hearts"), card("7", "diamonds"), card("2", "clubs")],
    )!;
    expect(good.madeHand).toBe("顶对好踢脚");
    expect(good.strengthTier).toBe("strong");

    const weak = analyzeHand(
      [card("A", "spades"), card("5", "diamonds")],
      [card("A", "hearts"), card("7", "diamonds"), card("2", "clubs")],
    )!;
    expect(weak.madeHand).toBe("顶对弱踢脚");
    expect(weak.strengthTier).toBe("medium");
  });

  it("recognizes middle pair and bottom pair", () => {
    const middle = analyzeHand(
      [card("9", "clubs"), card("4", "diamonds")],
      [card("A", "hearts"), card("9", "spades"), card("2", "clubs")],
    )!;
    expect(middle.madeHand).toBe("中对(第二对)");
    expect(middle.strengthTier).toBe("medium");

    const bottom = analyzeHand(
      [card("7", "clubs"), card("4", "diamonds")],
      [card("A", "hearts"), card("K", "spades"), card("7", "diamonds")],
    )!;
    expect(bottom.madeHand).toBe("底对/弱对");
    expect(bottom.strengthTier).toBe("weak");
  });

  it("treats a board-only pair as air (hand did not pair)", () => {
    const res = analyzeHand(
      [card("A", "clubs"), card("K", "diamonds")],
      [card("7", "spades"), card("7", "diamonds"), card("2", "clubs")],
    )!;
    expect(res.madeHand).toBe("仅公共牌公对(手牌未成对)");
    expect(res.strengthTier).toBe("air");
  });

  it("distinguishes a set from trips and board trips", () => {
    const set = analyzeHand(
      [card("7", "clubs"), card("7", "diamonds")],
      [card("7", "spades"), card("K", "diamonds"), card("2", "clubs")],
    )!;
    expect(set.madeHand).toBe("暗三(777)");
    expect(set.strengthTier).toBe("monster");

    const trips = analyzeHand(
      [card("7", "clubs"), card("K", "diamonds")],
      [card("7", "spades"), card("7", "diamonds"), card("2", "clubs")],
    )!;
    expect(trips.madeHand).toBe("明三(777)");
    expect(trips.strengthTier).toBe("strong");

    const boardTrips = analyzeHand(
      [card("A", "clubs"), card("K", "diamonds")],
      [card("7", "spades"), card("7", "diamonds"), card("7", "clubs")],
    )!;
    expect(boardTrips.madeHand).toBe("公共牌三条(高牌踢脚)");
    expect(boardTrips.strengthTier).toBe("weak");
  });

  it("recognizes two pair patterns (both hole cards / board pair / board-only)", () => {
    const both = analyzeHand(
      [card("A", "spades"), card("K", "diamonds")],
      [card("A", "hearts"), card("K", "clubs"), card("2", "spades")],
    )!;
    expect(both.madeHand).toBe("两对(双底牌命中)");
    expect(both.strengthTier).toBe("strong");

    const withBoardPair = analyzeHand(
      [card("Q", "clubs"), card("Q", "diamonds")],
      [card("7", "spades"), card("7", "diamonds"), card("2", "clubs")],
    )!;
    expect(withBoardPair.madeHand).toBe("两对(含公对)");
    expect(withBoardPair.strengthTier).toBe("strong");

    const boardOnly = analyzeHand(
      [card("5", "hearts"), card("4", "diamonds")],
      [
        card("A", "spades"),
        card("A", "diamonds"),
        card("K", "spades"),
        card("K", "diamonds"),
        card("2", "clubs"),
      ],
    )!;
    expect(boardOnly.madeHand).toBe("仅公共牌两对(高牌踢脚)");
    expect(boardOnly.strengthTier).toBe("air");
  });

  it("grades a board-only flush as air (unaired by hero)", () => {
    const res = analyzeHand(
      [card("A", "clubs"), card("K", "diamonds")],
      [
        card("2", "hearts"),
        card("4", "hearts"),
        card("6", "hearts"),
        card("8", "hearts"),
        card("10", "hearts"),
      ],
    )!;
    expect(res.madeHand).toBe("公共牌同花(未改善)");
    expect(res.strengthTier).toBe("air");
  });

  it("marks overcards high-card hands as air with a readable summary", () => {
    const res = analyzeHand(
      [card("A", "spades"), card("K", "diamonds")],
      [card("Q", "hearts"), card("7", "diamonds"), card("2", "clubs")],
    )!;
    expect(res.madeHand).toBe("高牌(双高张Overcards)");
    expect(res.strengthTier).toBe("air");
    expect(res.boardTexture).toEqual({
      wetness: "dry",
      suitedness: "rainbow",
      paired: false,
      straightDanger: "none",
      highCard: "Q",
    });
    expect(res.summary).toContain("牌面: dry/rainbow(高牌Q)");
  });
});

describe("analyzeHand draws, board texture and blockers", () => {
  it("detects a nut flush draw and its nut-flush blocker", () => {
    const res = analyzeHand(
      [card("A", "hearts"), card("5", "diamonds")],
      [
        card("K", "hearts"),
        card("7", "hearts"),
        card("2", "hearts"),
      ],
    )!;
    expect(res.draws).toContain("坚果同花听牌(9 outs)");
    expect(res.blockers).toContain("阻断坚果同花(手持该花色A)");
    expect(res.boardTexture?.suitedness).toBe("monotone");
    expect(res.boardTexture?.wetness).toBe("wet");
    expect(res.summary).toContain("听牌: 坚果同花听牌(9 outs)");
  });

  it("distinguishes a non-nut flush draw", () => {
    const res = analyzeHand(
      [card("6", "hearts"), card("5", "diamonds")],
      [
        card("K", "hearts"),
        card("7", "hearts"),
        card("2", "hearts"),
      ],
    )!;
    expect(res.draws).toContain("同花听牌(9 outs)");
    expect(res.draws).not.toContain("坚果同花听牌(9 outs)");
  });

  it("detects open-ended and gutshot straight draws", () => {
    const openEnded = analyzeHand(
      [card("9", "clubs"), card("8", "diamonds")],
      [card("7", "spades"), card("6", "hearts"), card("2", "clubs")],
    )!;
    expect(openEnded.draws).toContain("两头顺听牌(8 outs)");

    const gutshot = analyzeHand(
      [card("9", "clubs"), card("5", "diamonds")],
      [card("7", "spades"), card("6", "hearts"), card("K", "clubs")],
    )!;
    expect(gutshot.draws).toContain("卡顺听牌(4 outs)");
    expect(gutshot.draws).not.toContain("两头顺听牌(8 outs)");
  });

  it("detects a backdoor flush draw on the flop only", () => {
    const res = analyzeHand(
      [card("A", "hearts"), card("K", "diamonds")],
      [card("Q", "hearts"), card("7", "hearts"), card("2", "clubs")],
    )!;
    expect(res.draws).toContain("后门同花听牌");
    expect(res.boardTexture?.suitedness).toBe("two-tone");
    expect(res.blockers).toContain("阻断坚果同花(手持该花色A)");
  });

  it("downgrades a flush on a four-flush board with a single low card", () => {
    const low = analyzeHand(
      [card("6", "hearts"), card("5", "diamonds")],
      [
        card("K", "hearts"),
        card("9", "hearts"),
        card("4", "hearts"),
        card("2", "hearts"),
      ],
    )!;
    expect(low.handRank).toBe(HandRank.Flush);
    expect(low.madeHand).toBe("同花");
    expect(low.strengthTier).toBe("medium");
    expect(low.boardTexture?.suitedness).toBe("four-flush");
    expect(low.boardTexture?.wetness).toBe("wet");

    const high = analyzeHand(
      [card("Q", "hearts"), card("5", "diamonds")],
      [
        card("K", "hearts"),
        card("9", "hearts"),
        card("4", "hearts"),
        card("2", "hearts"),
      ],
    )!;
    expect(high.strengthTier).toBe("strong");
    // No draws on the turn.
    expect(high.draws).toBeUndefined();
  });

  it("recognizes a four-straight board as wet with a blocker when hero holds an out", () => {
    // Board 6-7-8-9 rainbow leaving T/J as straight completions.
    const res = analyzeHand(
      [card("10", "clubs"), card("2", "diamonds")],
      [
        card("6", "spades"),
        card("7", "hearts"),
        card("8", "diamonds"),
        card("9", "clubs"),
      ],
    )!;
    expect(res.boardTexture?.straightDanger).toBe("four-straight");
    expect(res.boardTexture?.wetness).toBe("wet");
    // Hero holds a T which blocks opponent's straight outs.
    expect(res.blockers?.some((b) => b.startsWith("阻断顺子"))).toBe(true);
  });
});
