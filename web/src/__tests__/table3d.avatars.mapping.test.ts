// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  AVATAR_PRESETS,
  avatarAssetUrl,
  avatarPresetById,
  avatarPresetForSeat,
} from "../table3d/avatars";

describe("B2 座号 → 预设固定映射：0 小夏 / 1 阿哲 / 2 Leon / 3+ 通用", () => {
  it("0/1/2 固定分配，3 与 8 均为通用角色", () => {
    expect(avatarPresetForSeat(0).id).toBe("xiaoxia");
    expect(avatarPresetForSeat(1).id).toBe("azhe");
    expect(avatarPresetForSeat(2).id).toBe("leon");
    expect(avatarPresetForSeat(3).id).toBe("generic");
    expect(avatarPresetForSeat(4).id).toBe("generic");
    expect(avatarPresetForSeat(8).id).toBe("generic");
  });

  it("越界 / 空位 / 非法座号回退通用角色，不抛错", () => {
    expect(avatarPresetForSeat(-1).id).toBe("generic");
    expect(avatarPresetForSeat(99).id).toBe("generic");
    expect(avatarPresetForSeat(1.5).id).toBe("generic");
    expect(avatarPresetForSeat(Number.NaN).id).toBe("generic");
    expect(avatarPresetForSeat(null).id).toBe("generic");
    expect(avatarPresetForSeat(undefined).id).toBe("generic");
  });

  it("未知预设 id 回退通用；资产 URL 指向 public/table3d/avatars/<file>", () => {
    expect(avatarPresetById("nope").id).toBe("generic");
    for (const preset of AVATAR_PRESETS) {
      const url = avatarAssetUrl(preset);
      expect(url.endsWith(`/table3d/avatars/${preset.file}?v=1.1.0`)).toBe(
        true,
      );
    }
    expect(avatarAssetUrl(avatarPresetForSeat(0))).toBe(
      avatarAssetUrl(avatarPresetById("xiaoxia")),
    );
    expect(avatarPresetForSeat(0).file).toBe("xiaoxia.glb");
    expect(avatarPresetForSeat(1).file).toBe("azhe.glb");
    expect(avatarPresetForSeat(2).file).toBe("leon.glb");
    expect(avatarPresetForSeat(3).file).toBe("generic.glb");
  });
});
