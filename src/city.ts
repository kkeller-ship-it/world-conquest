import { UNIT_DEFS } from "./units.ts";
import type { City, UnitType } from "./types.ts";
import { NEUTRAL } from "./types.ts";

export function createCity(
  id: number,
  x: number,
  y: number,
  landmass: number,
  owner = NEUTRAL,
  producing: UnitType = "A",
): City {
  return {
    id,
    x,
    y,
    owner,
    producing,
    remaining: owner === NEUTRAL ? 0 : UNIT_DEFS[producing].buildTime,
    landmass,
  };
}

export function setProduction(city: City, type: UnitType): void {
  city.producing = type;
  city.remaining = UNIT_DEFS[type].buildTime;
}

export function tickProduction(city: City): boolean {
  if (city.owner === NEUTRAL) return false;
  if (city.remaining > 0) city.remaining -= 1;
  return city.remaining <= 0;
}

export function cityLabel(city: City): string {
  if (city.owner === NEUTRAL) return "Neutral";
  return `Stadt #${city.id}`;
}
