import { z } from "zod";

// 只接受基础造型。衣服、饰品及未来付费部件必须走库存穿戴接口。
export const avatarSchema = z
  .object({
    gender: z.enum(["female", "male"]),
    hair: z.enum(["short", "curls", "buns"]),
    shirt: z
      .enum(["stone", "oat", "moss", "sky", "rose", "lilac"])
      .default("stone"),
    face: z.enum(["round", "oval", "square"]),
  })
  .strict();

export type Avatar = z.infer<typeof avatarSchema>;

export function readAvatar(value: unknown): Avatar {
  // 只在读取旧存档时兼容旧选项，不允许新请求写入已下架的值。
  const legacy =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const parsed = avatarSchema.safeParse({
    ...legacy,
    gender: legacy.gender === "neutral" ? "male" : legacy.gender,
    hair: legacy.hair === "parted" ? "short" : legacy.hair,
  });
  return parsed.success
    ? parsed.data
    : { gender: "male", hair: "short", face: "round", shirt: "stone" };
}
