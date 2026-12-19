import { z } from "zod";

// 只接受基础造型。衣服、饰品及未来付费部件必须走库存穿戴接口。
export const avatarSchema = z
  .object({
    gender: z.enum(["neutral", "female", "male"]),
    hair: z.enum(["short", "parted", "curls", "buns"]),
    face: z.enum(["round", "oval", "square"]),
  })
  .strict();

export type Avatar = z.infer<typeof avatarSchema>;

export function readAvatar(value: unknown): Avatar {
  const parsed = avatarSchema.safeParse(value);
  return parsed.success
    ? parsed.data
    : { gender: "neutral", hair: "short", face: "round" };
}
