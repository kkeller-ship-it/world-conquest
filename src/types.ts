export type Terrain = "water" | "land";

export type UnitType = "A" | "F" | "P" | "D" | "T" | "S" | "C" | "V" | "B";

export type Domain = "land" | "sea" | "air";

export type Visibility = 0 | 1 | 2;

export const NEUTRAL = -1;

export const PLAYER_COLORS = [
  "#3b82f6",
  "#ef4444",
  "#22c55e",
  "#eab308",
  "#a855f7",
  "#14b8a6",
] as const;

export const PLAYER_NAMES = [
  "Blau",
  "Rot",
  "Grün",
  "Gelb",
  "Lila",
  "Türkis",
] as const;

export const MAP_SIZES = {
  small: { cols: 40, rows: 25, label: "Klein 40×25" },
  medium: { cols: 60, rows: 40, label: "Mittel 60×40" },
  large: { cols: 100, rows: 60, label: "Groß 100×60" },
} as const;

export type MapSizeKey = keyof typeof MAP_SIZES;

export interface UnitDef {
  type: UnitType;
  name: string;
  letter: UnitType;
  buildTime: number;
  moves: number;
  maxHp: number;
  strength: number;
  damage: number;
  domain: Domain;
  cargoCapacity: number;
  cargoKind: "army" | "fighter" | null;
  fuelMax: number;
  vision: number;
}

export interface Unit {
  id: number;
  type: UnitType;
  owner: number;
  x: number;
  y: number;
  hp: number;
  movesLeft: number;
  fuel: number;
  sentry: boolean;
  cargo: number[];
  carriedBy: number | null;
  goto: { x: number; y: number } | null;
}

export interface City {
  id: number;
  x: number;
  y: number;
  owner: number;
  producing: UnitType;
  remaining: number;
  landmass: number;
}

export interface Player {
  id: number;
  name: string;
  color: string;
  isHuman: boolean;
  alive: boolean;
  startCityId: number;
  startLandmass: number;
}

export interface TileMemory {
  terrain: Terrain;
  cityOwner: number | null;
  cityId: number | null;
}

export interface GameConfig {
  mapSize: MapSizeKey;
  aiCount: number;
  seed: number;
}

export const DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];
