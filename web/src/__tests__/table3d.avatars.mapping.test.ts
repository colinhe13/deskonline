// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  AVATAR_PRESETS,
  avatarAssetUrl,
  avatarPresetById,
  avatarPresetForHair,
} from "../table3d/avatars";
describe("基础角色只按发型选模型", () => {
  it("无存档使用短发，各模型使用同一套基础材质", () => {
    expect(avatarPresetForHair().id).toBe("generic");
    expect(avatarPresetForHair("buns").id).toBe("xiaoxia");
    expect(avatarPresetForHair("short", "female").id).toBe("leon");
    expect(avatarPresetForHair("curls").id).toBe("azhe");
    for (const preset of AVATAR_PRESETS)
      expect(preset.palette).toEqual(avatarPresetForHair().palette);
  });
  it("未知预设 id 回退通用；资产 URL 指向 public/table3d/avatars/<file>", () => {
    expect(avatarPresetById("nope").id).toBe("generic");
    for (const preset of AVATAR_PRESETS) {
      const url = avatarAssetUrl(preset);
      expect(url.endsWith(`/table3d/avatars/${preset.file}?v=1.4.0`)).toBe(
        true,
      );
    }
  });
});
