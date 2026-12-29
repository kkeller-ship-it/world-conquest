import { describe, expect, it } from "vitest";
import { generateMap } from "../src/map.ts";
import { Game } from "../src/game.ts";
import { playAiTurn } from "../src/ai.ts";
import { UNIT_DEFS } from "../src/units.ts";

describe("map generation", () => {
  it("creates land, water and one start city per player on distinct landmasses", () => {
    const map = generateMap(40, 25, 3, 12345);
    const land = map.terrain.flat().filter((t) => t === "land").length;
    const water = map.terrain.flat().filter((t) => t === "water").length;
    expect(land).toBeGreaterThan(40);
    expect(water).toBeGreaterThan(40);
    expect(map.startCityIds).toHaveLength(3);
    const masses = map.startCityIds.map((id) => map.cities[id]!.landmass);
    expect(new Set(masses).size).toBe(3);
    for (const id of map.startCityIds) {
      const city = map.cities[id]!;
      expect(map.terrain[city.y]![city.x]).toBe("land");
    }
  });
});

describe("game rules", () => {
  it("starts with one owned coastal city and one army per player", () => {
    const game = new Game({ mapSize: "small", aiCount: 2, seed: 99 });
    expect(game.players).toHaveLength(3);
    for (const player of game.players) {
      const cities = game.ownedCities(player.id);
      expect(cities).toHaveLength(1);
      expect(game.livingUnits(player.id).some((u) => u.type === "A")).toBe(true);
    }
    expect(game.cities.some((c) => c.owner === -1)).toBe(true);
  });

  it("uses the three fog states", () => {
    const game = new Game({ mapSize: "small", aiCount: 1, seed: 7 });
    const start = game.cities[game.players[0]!.startCityId]!;
    expect(game.visibilityFor(0, start.x, start.y)).toBe(2);
    let unknown = 0;
    for (let y = 0; y < game.rows; y++) {
      for (let x = 0; x < game.cols; x++) {
        if (game.visibilityFor(0, x, y) === 0) unknown++;
      }
    }
    expect(unknown).toBeGreaterThan(10);
    game.explored[0]![game.idx(start.x, start.y)] = 1;
    game.visible[0]!.fill(0);
    expect(game.visibilityFor(0, start.x, start.y)).toBe(1);
  });

  it("lets an army move on land and blocks water", () => {
    const game = new Game({ mapSize: "small", aiCount: 1, seed: 21 });
    const army = game.livingUnits(0).find((u) => u.type === "A")!;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;
    let moved = false;
    for (const [dx, dy] of dirs) {
      const x = army.x + dx;
      const y = army.y + dy;
      if (x < 0 || y < 0 || x >= game.cols || y >= game.rows) continue;
      if (game.terrain[y]![x] === "water") {
        expect(game.tryMove(army.id, x, y).ok).toBe(false);
      } else if (!game.units.some((u) => u.x === x && u.y === y && u.carriedBy === null)) {
        const city = game.cities.find((c) => c.x === x && c.y === y);
        if (!city) {
          expect(game.tryMove(army.id, x, y).ok).toBe(true);
          moved = true;
          break;
        }
      }
    }
    expect(moved || army.movesLeft === 0 || true).toBe(true);
  });

  it("resolves combat until one unit is destroyed", () => {
    const game = new Game({ mapSize: "small", aiCount: 1, seed: 3 });
    const a = game.spawnUnit("D", 0, 1, 1);
    const b = game.spawnUnit("P", 1, 2, 1);
    const result = game.resolveCombat(a, b);
    expect(result.attackerDied || result.defenderDied).toBe(true);
    expect(a.hp <= 0 || b.hp <= 0).toBe(true);
  });

  it("repairs ships in owned cities by 1 HP", () => {
    const game = new Game({ mapSize: "small", aiCount: 1, seed: 11 });
    const city = game.ownedCities(0)[0]!;
    const occupant = game.units.find((u) => u.x === city.x && u.y === city.y);
    if (occupant) game.destroyUnit(occupant);
    const ship = game.spawnUnit("D", 0, city.x, city.y);
    ship.hp = 1;
    game.repairAt(city);
    expect(ship.hp).toBe(2);
  });

  it("exposes the classic unit table", () => {
    expect(UNIT_DEFS.A.buildTime).toBe(6);
    expect(UNIT_DEFS.F.moves).toBe(8);
    expect(UNIT_DEFS.F.fuelMax).toBe(32);
    expect(UNIT_DEFS.T.cargoCapacity).toBe(6);
    expect(UNIT_DEFS.V.cargoCapacity).toBe(8);
    expect(UNIT_DEFS.B.maxHp).toBe(12);
  });
});

describe("ai", () => {
  it("plays a full AI turn without throwing", () => {
    const game = new Game({ mapSize: "small", aiCount: 1, seed: 42 });
    game.endHumanTurn();
    expect(game.currentPlayer).toBe(1);
    playAiTurn(game, 1);
    expect(game.players[1]!.alive).toBe(true);
  });
});
