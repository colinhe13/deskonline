import type { Avatar } from "../../stores/economy";

// 烘焙脚本和经典桌共用排列，2D 客户端不引入 Three.js 或发起 GLB 请求。
export const portraits = {
  hair: ["short", "curls", "buns"],
  gender: ["male", "female"],
  face: ["round", "oval", "square"],
} as const;

export function portraitPosition(avatar?: Avatar) {
  const { gender, hair, face } = portraits;
  const col =
    Math.max(0, gender.indexOf(avatar?.gender ?? "male")) * hair.length +
    Math.max(0, hair.indexOf(avatar?.hair ?? "short"));
  const row = Math.max(0, face.indexOf(avatar?.face ?? "round"));
  return {
    backgroundPosition: `${(100 * col) / (hair.length * gender.length - 1)}% ${(100 * row) / (face.length - 1)}%`,
    backgroundSize: `${100 * hair.length * gender.length}% ${100 * face.length}%`,
  };
}
