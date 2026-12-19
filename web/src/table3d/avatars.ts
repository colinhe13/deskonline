import type { Avatar } from "../stores/economy";
export type AvatarPresetId = "xiaoxia" | "azhe" | "leon" | "generic";

export interface AvatarPalette {
  skin: string;
  top: string;
  cuff: string;
  hair: string;
  inner: string;
  accent: string;
}

export interface AvatarPresetDef {
  id: AvatarPresetId;
  name: string;
  file: string;
  palette: AvatarPalette;
}

const basePalette: AvatarPalette = {
  skin: "#f1bd94",
  top: "#92918d",
  cuff: "#777975",
  hair: "#4a2c2b",
  inner: "#fff1d8",
  accent: "#e6b569",
};
export const HAIR_PRESETS: Record<Avatar["hair"] | "parted", AvatarPresetId> = {
  buns: "xiaoxia",
  curls: "azhe",
  parted: "leon",
  short: "generic",
};
export const AVATAR_PRESETS: readonly AvatarPresetDef[] = Object.values(
  HAIR_PRESETS,
).map((id) => ({
  id,
  name: { xiaoxia: "双丸子", azhe: "卷发", leon: "侧分", generic: "短发" }[id],
  file: id + ".glb",
  palette: basePalette,
}));

export const AVATAR_ASSET_DIR = "table3d/avatars/";

const PRESET_BY_ID = new Map<string, AvatarPresetDef>(
  AVATAR_PRESETS.map((preset) => [preset.id, preset]),
);

export function avatarPresetById(id: string): AvatarPresetDef {
  return PRESET_BY_ID.get(id) ?? PRESET_BY_ID.get("generic")!;
}

export function avatarPresetForHair(
  hair?: Avatar["hair"],
  gender?: Avatar["gender"],
): AvatarPresetDef {
  // 第一款短发沿用两种刘海，二、三款共用卷发和丸子发型。
  return avatarPresetById(
    HAIR_PRESETS[
      hair === "short" && gender === "female" ? "parted" : (hair ?? "short")
    ],
  );
}

function assetBase(): string {
  const base =
    (typeof import.meta !== "undefined" && import.meta.env?.BASE_URL) || "/";
  return base.endsWith("/") ? base : `${base}/`;
}

export function avatarAssetUrl(preset: AvatarPresetDef): string {
  return `${assetBase()}${AVATAR_ASSET_DIR}${preset.file}?v=1.3.0`;
}
