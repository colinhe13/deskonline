export const SUIT_SYMBOLS: Record<string, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠",
};

// 花色颜色由主题 token 提供（tokens.css）：浅色为沉静经典调，深色下提亮保证对比。
export const SUIT_COLORS: Record<string, string> = {
  hearts: "var(--card-red)",
  diamonds: "var(--card-red-alt)",
  clubs: "var(--card-black)",
  spades: "var(--card-black)",
};
