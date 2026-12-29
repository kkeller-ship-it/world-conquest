import type { Domain, Unit, UnitDef, UnitType } from "./types.ts";

export const UNIT_ORDER: UnitType[] = ["A", "F", "P", "D", "T", "S", "C", "V", "B"];

export const UNIT_DEFS: Record<UnitType, UnitDef> = {
  A: {
    type: "A",
    name: "Armee",
    letter: "A",
    buildTime: 6,
    moves: 1,
    maxHp: 1,
    strength: 1,
    damage: 1,
    domain: "land",
    cargoCapacity: 0,
    cargoKind: null,
    fuelMax: 0,
    vision: 1,
  },
  F: {
    type: "F",
    name: "Jäger",
    letter: "F",
    buildTime: 12,
    moves: 8,
    maxHp: 1,
    strength: 1,
    damage: 1,
    domain: "air",
    cargoCapacity: 0,
    cargoKind: null,
    fuelMax: 32,
    vision: 2,
  },
  P: {
    type: "P",
    name: "Patrouillenboot",
    letter: "P",
    buildTime: 15,
    moves: 4,
    maxHp: 1,
    strength: 1,
    damage: 1,
    domain: "sea",
    cargoCapacity: 0,
    cargoKind: null,
    fuelMax: 0,
    vision: 1,
  },
  D: {
    type: "D",
    name: "Zerstörer",
    letter: "D",
    buildTime: 24,
    moves: 2,
    maxHp: 3,
    strength: 1,
    damage: 1,
    domain: "sea",
    cargoCapacity: 0,
    cargoKind: null,
    fuelMax: 0,
    vision: 1,
  },
  T: {
    type: "T",
    name: "Transporter",
    letter: "T",
    buildTime: 30,
    moves: 2,
    maxHp: 1,
    strength: 1,
    damage: 1,
    domain: "sea",
    cargoCapacity: 6,
    cargoKind: "army",
    fuelMax: 0,
    vision: 1,
  },
  S: {
    type: "S",
    name: "U-Boot",
    letter: "S",
    buildTime: 30,
    moves: 2,
    maxHp: 2,
    strength: 2,
    damage: 1,
    domain: "sea",
    cargoCapacity: 0,
    cargoKind: null,
    fuelMax: 0,
    vision: 1,
  },
  C: {
    type: "C",
    name: "Kreuzer",
    letter: "C",
    buildTime: 40,
    moves: 2,
    maxHp: 8,
    strength: 2,
    damage: 2,
    domain: "sea",
    cargoCapacity: 0,
    cargoKind: null,
    fuelMax: 0,
    vision: 1,
  },
  V: {
    type: "V",
    name: "Flugzeugträger",
    letter: "V",
    buildTime: 50,
    moves: 2,
    maxHp: 8,
    strength: 1,
    damage: 1,
    domain: "sea",
    cargoCapacity: 8,
    cargoKind: "fighter",
    fuelMax: 0,
    vision: 1,
  },
  B: {
    type: "B",
    name: "Schlachtschiff",
    letter: "B",
    buildTime: 60,
    moves: 2,
    maxHp: 12,
    strength: 3,
    damage: 3,
    domain: "sea",
    cargoCapacity: 0,
    cargoKind: null,
    fuelMax: 0,
    vision: 1,
  },
};

export function defOf(type: UnitType): UnitDef {
  return UNIT_DEFS[type];
}

export function isShip(type: UnitType): boolean {
  return UNIT_DEFS[type].domain === "sea";
}

export function isLandUnit(type: UnitType): boolean {
  return UNIT_DEFS[type].domain === "land";
}

export function domainOf(type: UnitType): Domain {
  return UNIT_DEFS[type].domain;
}

export function createUnit(
  id: number,
  type: UnitType,
  owner: number,
  x: number,
  y: number,
): Unit {
  const def = UNIT_DEFS[type];
  return {
    id,
    type,
    owner,
    x,
    y,
    hp: def.maxHp,
    movesLeft: def.moves,
    fuel: def.fuelMax,
    sentry: false,
    cargo: [],
    carriedBy: null,
    goto: null,
  };
}

export function effectiveStrength(unit: Unit, foe: Unit): number {
  const def = UNIT_DEFS[unit.type];
  const health = Math.max(0.25, unit.hp / def.maxHp);
  let strength = def.strength * health;
  if (unit.type === "S" && (foe.type === "C" || foe.type === "V" || foe.type === "B")) {
    strength *= 2.5;
  }
  if (unit.type === "F" && foe.type === "S") {
    strength *= 0.6;
  }
  return Math.max(0.2, strength);
}

export function shotDamage(unit: Unit, foe: Unit): number {
  if (unit.type === "S" && (foe.type === "C" || foe.type === "V" || foe.type === "B")) {
    return 3;
  }
  return UNIT_DEFS[unit.type].damage;
}

export function cargoCapacity(unit: Unit): number {
  const def = UNIT_DEFS[unit.type];
  if (!def.cargoCapacity) return 0;
  return Math.max(0, def.cargoCapacity - (def.maxHp - unit.hp));
}

