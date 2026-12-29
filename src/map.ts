import { createCity } from "./city.ts";
import { fbm, Rng } from "./rng.ts";
import type { City, Terrain } from "./types.ts";
import { DIRS, NEUTRAL } from "./types.ts";

export interface GeneratedMap {
  cols: number;
  rows: number;
  terrain: Terrain[][];
  landmass: number[][];
  cities: City[];
  startCityIds: number[];
  seed: number;
}

export function inBounds(cols: number, rows: number, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < cols && y < rows;
}

export function isCoast(
  terrain: Terrain[][],
  cols: number,
  rows: number,
  x: number,
  y: number,
): boolean {
  if (terrain[y]![x] !== "land") return false;
  for (const [dx, dy] of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(cols, rows, nx, ny) || terrain[ny]![nx] === "water") return true;
  }
  return false;
}

export function chebyshev(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

function countLandNeighbors(
  land: boolean[][],
  cols: number,
  rows: number,
  x: number,
  y: number,
): number {
  let n = 0;
  for (const [dx, dy] of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (inBounds(cols, rows, nx, ny) && land[ny]![nx]) n++;
  }
  return n;
}

function smoothLand(land: boolean[][], cols: number, rows: number, rounds: number): void {
  for (let r = 0; r < rounds; r++) {
    const next = land.map((row) => row.slice());
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const n = countLandNeighbors(land, cols, rows, x, y);
        if (land[y]![x]) next[y]![x] = n >= 3;
        else next[y]![x] = n >= 6;
      }
    }
    for (let y = 0; y < rows; y++) land[y] = next[y]!;
  }
}

function floodLandmasses(
  land: boolean[][],
  cols: number,
  rows: number,
): { ids: number[][]; sizes: number[] } {
  const ids = Array.from({ length: rows }, () => Array<number>(cols).fill(-1));
  const sizes: number[] = [];
  let current = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!land[y]![x] || ids[y]![x] !== -1) continue;
      const stack: Array<[number, number]> = [[x, y]];
      ids[y]![x] = current;
      let size = 0;
      while (stack.length) {
        const [cx, cy] = stack.pop()!;
        size++;
        for (const [dx, dy] of DIRS) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (!inBounds(cols, rows, nx, ny)) continue;
          if (!land[ny]![nx] || ids[ny]![nx] !== -1) continue;
          ids[ny]![nx] = current;
          stack.push([nx, ny]);
        }
      }
      sizes.push(size);
      current++;
    }
  }
  return { ids, sizes };
}

function coastalTiles(
  land: boolean[][],
  ids: number[][],
  cols: number,
  rows: number,
  landmass: number,
): Array<[number, number]> {
  const tiles: Array<[number, number]> = [];
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (!land[y]![x] || ids[y]![x] !== landmass) continue;
      let coast = false;
      for (const [dx, dy] of DIRS) {
        if (!land[y + dy]![x + dx]) {
          coast = true;
          break;
        }
      }
      if (coast) tiles.push([x, y]);
    }
  }
  return tiles;
}

function tooClose(
  cities: Array<{ x: number; y: number }>,
  x: number,
  y: number,
  minDist: number,
): boolean {
  return cities.some((c) => chebyshev(c.x, c.y, x, y) < minDist);
}

function paintIsland(
  land: boolean[][],
  cols: number,
  rows: number,
  cx: number,
  cy: number,
  radius: number,
  rng: Rng,
): void {
  for (let y = cy - radius - 1; y <= cy + radius + 1; y++) {
    for (let x = cx - radius - 1; x <= cx + radius + 1; x++) {
      if (!inBounds(cols, rows, x, y)) continue;
      const d = Math.hypot(x - cx, y - cy) + rng.next() * 0.8;
      if (d <= radius) land[y]![x] = true;
    }
  }
}

function generateLand(
  cols: number,
  rows: number,
  rng: Rng,
  seed: number,
  playerCount: number,
): boolean[][] {
  const land = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const scale = cols >= 90 ? 0.055 : cols >= 55 ? 0.07 : 0.09;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const nx = x * scale;
      const ny = y * scale;
      const continent = fbm(nx, ny, seed, 5);
      const detail = fbm(nx * 2.4, ny * 2.4, seed + 77, 3);
      const edge =
        Math.min(x, y, cols - 1 - x, rows - 1 - y) / Math.min(cols, rows);
      const height = continent * 0.72 + detail * 0.28 + Math.min(edge, 0.18) * 0.35;
      land[y]![x] = height > 0.52;
    }
  }
  smoothLand(land, cols, rows, 3);

  const { sizes } = floodLandmasses(land, cols, rows);
  const large = sizes.filter((s) => s >= 18).length;
  if (large < playerCount) {
    const slots = playerCount + 2;
    for (let i = 0; i < slots; i++) {
      const cx = rng.range(4, cols - 5);
      const cy = rng.range(4, rows - 5);
      paintIsland(land, cols, rows, cx, cy, rng.range(3, 5), rng);
    }
    smoothLand(land, cols, rows, 2);
  }
  return land;
}

function pickStartLandmasses(
  sizes: number[],
  playerCount: number,
): number[] {
  const ranked = sizes
    .map((size, id) => ({ id, size }))
    .filter((m) => m.size >= 12)
    .sort((a, b) => b.size - a.size);
  if (ranked.length >= playerCount) {
    const chosen = ranked.slice(0, Math.max(playerCount, Math.min(ranked.length, playerCount + 2)));
    return chosen.slice(0, playerCount).map((m) => m.id);
  }
  return ranked.map((m) => m.id);
}

export function generateMap(
  cols: number,
  rows: number,
  playerCount: number,
  seed: number,
): GeneratedMap {
  const rng = new Rng(seed);
  let land = generateLand(cols, rows, rng, seed, playerCount);
  let flooded = floodLandmasses(land, cols, rows);

  let attempts = 0;
  while (pickStartLandmasses(flooded.sizes, playerCount).length < playerCount && attempts < 8) {
    attempts++;
    const extraSeed = seed + attempts * 997;
    land = generateLand(cols, rows, new Rng(extraSeed), extraSeed, playerCount + 2);
    flooded = floodLandmasses(land, cols, rows);
  }

  if (pickStartLandmasses(flooded.sizes, playerCount).length < playerCount) {
    land = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
    const gapX = Math.floor(cols / (playerCount + 1));
    for (let i = 0; i < playerCount; i++) {
      const cx = Math.min(cols - 5, Math.max(4, gapX * (i + 1)));
      const cy = Math.floor(rows / 2) + ((i % 2) * 4 - 2);
      paintIsland(land, cols, rows, cx, cy, Math.max(4, Math.floor(Math.min(cols, rows) / 10)), rng);
    }
    const extraIslands = Math.max(3, Math.floor((cols * rows) / 400));
    for (let i = 0; i < extraIslands; i++) {
      paintIsland(
        land,
        cols,
        rows,
        rng.range(3, cols - 4),
        rng.range(3, rows - 4),
        rng.range(2, 4),
        rng,
      );
    }
    smoothLand(land, cols, rows, 2);
    flooded = floodLandmasses(land, cols, rows);
  }

  let startMasses = pickStartLandmasses(flooded.sizes, playerCount);
  let guard = 0;
  while (startMasses.length < playerCount && guard < 40) {
    guard++;
    const cx = rng.range(4, cols - 5);
    const cy = rng.range(4, rows - 5);
    paintIsland(land, cols, rows, cx, cy, 4, rng);
    flooded = floodLandmasses(land, cols, rows);
    startMasses = pickStartLandmasses(flooded.sizes, playerCount);
  }
  if (startMasses.length < playerCount) {
    land = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
    const colsSlots = Math.ceil(Math.sqrt(playerCount));
    const rowsSlots = Math.ceil(playerCount / colsSlots);
    for (let i = 0; i < playerCount; i++) {
      const gx = i % colsSlots;
      const gy = Math.floor(i / colsSlots);
      const cx = Math.floor(((gx + 0.5) * cols) / colsSlots);
      const cy = Math.floor(((gy + 0.5) * rows) / rowsSlots);
      paintIsland(land, cols, rows, cx, cy, Math.max(3, Math.floor(Math.min(cols, rows) / (colsSlots * 4))), rng);
    }
    flooded = floodLandmasses(land, cols, rows);
    startMasses = pickStartLandmasses(flooded.sizes, playerCount);
  }
  if (startMasses.length < playerCount) {
    startMasses = flooded.sizes
      .map((size, id) => ({ id, size }))
      .sort((a, b) => b.size - a.size)
      .slice(0, playerCount)
      .map((m) => m.id);
  }

  const terrain: Terrain[][] = land.map((row) =>
    row.map((cell) => (cell ? "land" : "water")),
  );

  const cities: City[] = [];
  const startCityIds: number[] = [];
  const minStartDist = Math.max(8, Math.floor(Math.min(cols, rows) / 4));
  const startPositions: Array<{ x: number; y: number }> = [];

  for (let p = 0; p < playerCount; p++) {
    const mass = startMasses[p]!;
    const coast = coastalTiles(land, flooded.ids, cols, rows, mass);
    rng.shuffle(coast);
    let placed = false;
    for (const [x, y] of coast) {
      if (tooClose(startPositions, x, y, minStartDist) && startPositions.length) continue;
      const city = createCity(cities.length, x, y, mass, NEUTRAL, "A");
      cities.push(city);
      startCityIds.push(city.id);
      startPositions.push({ x, y });
      placed = true;
      break;
    }
    if (!placed && coast.length) {
      const [x, y] = coast[0]!;
      const city = createCity(cities.length, x, y, mass, NEUTRAL, "A");
      cities.push(city);
      startCityIds.push(city.id);
      startPositions.push({ x, y });
    }
  }

  const cityTarget = Math.max(
    playerCount + 10,
    Math.floor((cols * rows) / 38),
  );
  const minCityDist = cols >= 90 ? 4 : 3;
  const landTiles: Array<[number, number, number]> = [];
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (land[y]![x]) landTiles.push([x, y, flooded.ids[y]![x]!]);
    }
  }
  rng.shuffle(landTiles);

  for (const [x, y, mass] of landTiles) {
    if (cities.length >= cityTarget) break;
    if (tooClose(cities, x, y, minCityDist)) continue;
    const coastal = isCoast(terrain, cols, rows, x, y);
    if (!coastal && rng.next() < 0.45) continue;
    cities.push(createCity(cities.length, x, y, mass, NEUTRAL, "A"));
  }

  return {
    cols,
    rows,
    terrain,
    landmass: flooded.ids,
    cities,
    startCityIds,
    seed,
  };
}

export function landmassSize(landmass: number[][], id: number): number {
  let n = 0;
  for (const row of landmass) {
    for (const cell of row) if (cell === id) n++;
  }
  return n;
}
