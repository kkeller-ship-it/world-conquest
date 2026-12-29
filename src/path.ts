import { defOf } from "./units.ts";
import type { City, Terrain, Unit } from "./types.ts";
import { DIRS } from "./types.ts";
import { inBounds } from "./map.ts";

export interface PathWorld {
  cols: number;
  rows: number;
  terrain: Terrain[][];
  cities: City[];
  units: Unit[];
}

export function unitAt(units: Unit[], x: number, y: number): Unit | undefined {
  return units.find((u) => u.carriedBy === null && u.x === x && u.y === y);
}

export function cityAt(cities: City[], x: number, y: number): City | undefined {
  return cities.find((c) => c.x === x && c.y === y);
}

export function canTraverse(
  world: PathWorld,
  unit: Unit,
  x: number,
  y: number,
  allowOccupiedFriendly = false,
): boolean {
  if (!inBounds(world.cols, world.rows, x, y)) return false;
  const def = defOf(unit.type);
  const terrain = world.terrain[y]![x]!;
  const city = cityAt(world.cities, x, y);
  if (def.domain === "land" && terrain !== "land") return false;
  if (def.domain === "sea") {
    const dock = city && city.owner === unit.owner;
    if (terrain !== "water" && !dock) return false;
  }
  if (def.domain === "air" && city && city.owner !== unit.owner && city.owner !== -1) {
    return false;
  }
  const occupant = unitAt(world.units, x, y);
  if (!occupant || occupant.id === unit.id) return true;
  if (occupant.owner !== unit.owner) return true;
  if (allowOccupiedFriendly) return true;
  if (unit.type === "A" && occupant.type === "T") return true;
  if (unit.type === "F" && occupant.type === "V") return true;
  return false;
}

export function findPath(
  world: PathWorld,
  unit: Unit,
  tx: number,
  ty: number,
): Array<[number, number]> | null {
  if (unit.x === tx && unit.y === ty) return [];
  const key = (x: number, y: number) => y * world.cols + x;
  const prev = new Map<number, number>();
  const queue: Array<[number, number]> = [[unit.x, unit.y]];
  const seen = new Set<number>([key(unit.x, unit.y)]);

  while (queue.length) {
    const [x, y] = queue.shift()!;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(world.cols, world.rows, nx, ny)) continue;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      const goal = nx === tx && ny === ty;
      if (!canTraverse(world, unit, nx, ny, false) && !goal) continue;
      if (goal && !canTraverse(world, unit, nx, ny, false)) {
        const occupant = unitAt(world.units, nx, ny);
        const city = cityAt(world.cities, nx, ny);
        const attack = occupant && occupant.owner !== unit.owner;
        const capture = city && city.owner !== unit.owner && unit.type === "A";
        if (!attack && !capture) continue;
      }
      seen.add(k);
      prev.set(k, key(x, y));
      if (goal) {
        const path: Array<[number, number]> = [];
        let cur = k;
        let hops = 0;
        while (cur !== key(unit.x, unit.y) && hops++ < world.cols * world.rows) {
          path.push([cur % world.cols, Math.floor(cur / world.cols)]);
          const parent = prev.get(cur);
          if (parent === undefined) return null;
          cur = parent;
        }
        path.reverse();
        return path;
      }
      queue.push([nx, ny]);
    }
  }
  return null;
}

export function stepToward(
  world: PathWorld,
  unit: Unit,
  tx: number,
  ty: number,
): [number, number] | null {
  const path = findPath(world, unit, tx, ty);
  if (!path || path.length === 0) return null;
  return path[0]!;
}
