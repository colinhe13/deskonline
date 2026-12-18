// 角色预设表与座号映射（纯数据，不依赖 three）。
// 与 web/public/table3d/avatars/manifest.json 保持一致（测试校验）。
// 座号固定分配：0 小夏 / 1 阿哲 / 2 Leon / 3+ 通用；无服务端、无持久化。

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
  seatIndexes: number[];
  palette: AvatarPalette;
}

export const AVATAR_PRESETS: readonly AvatarPresetDef[] = [
  {
    id: "xiaoxia",
    name: "小夏",
    file: "xiaoxia.glb",
    seatIndexes: [0],
    palette: {
      skin: "#f4cba4",
      top: "#1c9480",
      cuff: "#167565",
      hair: "#5a2334",
      inner: "#f2ede3",
      accent: "#e2b646",
    },
  },
  {
    id: "azhe",
    name: "阿哲",
    file: "azhe.glb",
    seatIndexes: [1],
    palette: {
      skin: "#7d4a2e",
      top: "#e2762b",
      cuff: "#c45f1c",
      hair: "#1c1719",
      inner: "#efe7da",
      accent: "#c9ced6",
    },
  },
  {
    id: "leon",
    name: "Leon",
    file: "leon.glb",
    seatIndexes: [2],
    palette: {
      skin: "#f2c8a2",
      top: "#6a49b8",
      cuff: "#54379e",
      hair: "#cfd3db",
      inner: "#efe7da",
      accent: "#d8b964",
    },
  },
  {
    id: "generic",
    name: "通用角色",
    file: "generic.glb",
    seatIndexes: [],
    palette: {
      skin: "#e3b78d",
      top: "#6c7a8e",
      cuff: "#58657a",
      hair: "#3a2f2a",
      inner: "#e9e2d7",
      accent: "#b9bfc9",
    },
  },
];

export const AVATAR_SEAT_MAPPING: Readonly<Record<string, AvatarPresetId>> = {
  "0": "xiaoxia",
  "1": "azhe",
  "2": "leon",
  default: "generic",
};

export const AVATAR_ASSET_DIR = "table3d/avatars/";

const PRESET_BY_ID = new Map<string, AvatarPresetDef>(
  AVATAR_PRESETS.map((preset) => [preset.id, preset]),
);

export function avatarPresetById(id: string): AvatarPresetDef {
  return PRESET_BY_ID.get(id) ?? PRESET_BY_ID.get("generic")!;
}

/** 座号 → 预设：0/1/2 固定，3+ 与非法座号回退通用角色。 */
export function avatarPresetForSeat(
  seatIndex: number | null | undefined,
): AvatarPresetDef {
  if (
    typeof seatIndex !== "number" ||
    !Number.isInteger(seatIndex) ||
    seatIndex < 0
  ) {
    return avatarPresetById("generic");
  }
  const mapped = AVATAR_SEAT_MAPPING[String(seatIndex)];
  return avatarPresetById(mapped ?? AVATAR_SEAT_MAPPING.default);
}

function assetBase(): string {
  const base =
    (typeof import.meta !== "undefined" && import.meta.env?.BASE_URL) || "/";
  return base.endsWith("/") ? base : `${base}/`;
}

export function avatarAssetUrl(preset: AvatarPresetDef): string {
  return `${assetBase()}${AVATAR_ASSET_DIR}${preset.file}?v=1.1.0`;
}
