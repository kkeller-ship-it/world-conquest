import { isCoast } from "./map.ts";
import { cityAt, findPath, unitAt } from "./path.ts";
import type { City, Unit } from "./types.ts";
import { NEUTRAL } from "./types.ts";
import type { Game } from "./game.ts";
import { defOf, UNIT_DEFS } from "./units.ts";

const UNIT_BUILD = Object.fromEntries(
  Object.values(UNIT_DEFS).map((d) => [d.type, d.buildTime]),
) as Record<string, number>;

function chebyshev(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function nearest<T extends { x: number; y: number }>(from: { x: number; y: number }, items: T[]): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const item of items) {
    const d = chebyshev(from, item);
    if (d < bestD) {
      best = item;
      bestD = d;
    }
  }
  return best;
}

function ownLandmasses(game: Game, owner: number): Set<number> {
  return new Set(game.ownedCities(owner).map((c) => c.landmass));
}

function landSecure(game: Game, owner: number): boolean {
  const masses = ownLandmasses(game, owner);
  return game.cities
    .filter((c) => masses.has(c.landmass))
    .every((c) => c.owner === owner);
}

function visibleEnemies(game: Game, owner: number): Unit[] {
  return game.units.filter(
    (u) =>
      u.owner !== owner &&
      u.carriedBy === null &&
      game.visibilityFor(owner, u.x, u.y) === 2,
  );
}

function tryStep(game: Game, unit: Unit, tx: number, ty: number): boolean {
  if (unit.movesLeft <= 0 || unit.hp <= 0) return false;
  const path = findPath(game.world(), unit, tx, ty);
  if (!path || path.length === 0) return false;
  const [nx, ny] = path[0]!;
  const beforeX = unit.x;
  const beforeY = unit.y;
  const beforeMoves = unit.movesLeft;
  const result = game.tryMove(unit.id, nx, ny);
  const still = game.getUnit(unit.id);
  if (!result.ok || !still) return false;
  return still.x !== beforeX || still.y !== beforeY || still.movesLeft < beforeMoves;
}

function moveAlong(game: Game, unit: Unit, tx: number, ty: number): void {
  let guard = 12;
  while (guard-- > 0) {
    const live = game.getUnit(unit.id);
    if (!live || live.movesLeft <= 0) break;
    if (live.x === tx && live.y === ty) break;
    if (!tryStep(game, live, tx, ty)) break;
  }
}

function adjacentLand(game: Game, unit: Unit): Array<[number, number]> {
  const tiles: Array<[number, number]> = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const x = unit.x + dx;
      const y = unit.y + dy;
      if (x < 0 || y < 0 || x >= game.cols || y >= game.rows) continue;
      if (game.terrain[y]![x] === "land") tiles.push([x, y]);
    }
  }
  return tiles;
}

function coastalWaterNear(game: Game, city: City): Array<[number, number]> {
  const tiles: Array<[number, number]> = [];
  for (let y = city.y - 2; y <= city.y + 2; y++) {
    for (let x = city.x - 2; x <= city.x + 2; x++) {
      if (x < 0 || y < 0 || x >= game.cols || y >= game.rows) continue;
      if (game.terrain[y]![x] !== "water") continue;
      if (unitAt(game.units, x, y)) continue;
      tiles.push([x, y]);
    }
  }
  return tiles;
}

function exploreTarget(game: Game, unit: Unit, owner: number): [number, number] | null {
  let best: [number, number] | null = null;
  let bestScore = -Infinity;
  for (let y = 0; y < game.rows; y += 2) {
    for (let x = 0; x < game.cols; x += 2) {
      const vis = game.visibilityFor(owner, x, y);
      if (vis === 2) continue;
      const dist = Math.max(Math.abs(unit.x - x), Math.abs(unit.y - y));
      const score = (vis === 0 ? 30 : 8) - dist;
      if (score > bestScore) {
        bestScore = score;
        best = [x, y];
      }
    }
  }
  return best;
}

function invasionTarget(game: Game, owner: number): City | null {
  const known = game.cities.filter((c) => {
    if (c.owner === owner) return false;
    return game.explored[owner]![game.idx(c.x, c.y)] === 1;
  });
  const enemy = known.filter((c) => c.owner !== NEUTRAL);
  if (enemy.length) return nearest(game.ownedCities(owner)[0] ?? enemy[0]!, enemy);
  if (known.length) return nearest(game.ownedCities(owner)[0] ?? known[0]!, known);
  return null;
}

function handleArmy(game: Game, army: Unit, owner: number): void {
  const enemies = visibleEnemies(game, owner).filter((e) => game.terrain[e.y]![e.x] === "land" || e.type === "A");
  const closeEnemy = nearest(army, enemies);
  if (closeEnemy && chebyshev(army, closeEnemy) <= 4) {
    moveAlong(game, army, closeEnemy.x, closeEnemy.y);
    return;
  }

  const masses = ownLandmasses(game, owner);
  const localTargets = game.cities.filter(
    (c) => c.owner !== owner && (masses.has(c.landmass) || game.visibilityFor(owner, c.x, c.y) > 0),
  );
  const sameLand = localTargets.filter((c) => game.landmass[army.y]![army.x] === c.landmass);
  const target = nearest(army, sameLand.length ? sameLand : localTargets);
  if (target) {
    moveAlong(game, army, target.x, target.y);
    return;
  }

  if (landSecure(game, owner)) {
    const transports = game.units.filter(
      (u) => u.owner === owner && u.type === "T" && u.carriedBy === null && u.cargo.length < 6,
    );
    const ride = nearest(army, transports);
    if (ride) {
      moveAlong(game, army, ride.x, ride.y);
      return;
    }
  }

  const wander = exploreTarget(game, army, owner);
  if (wander) moveAlong(game, army, wander[0], wander[1]);
}

function handleFighter(game: Game, fighter: Unit, owner: number): void {
  if (fighter.fuel <= 10) {
    const havens = [
      ...game.ownedCities(owner),
      ...game.units.filter((u) => u.owner === owner && u.type === "V" && u.carriedBy === null),
    ];
    const home = nearest(fighter, havens);
    if (home) {
      moveAlong(game, fighter, home.x, home.y);
      return;
    }
  }
  const enemies = visibleEnemies(game, owner);
  const prey = nearest(fighter, enemies);
  if (prey && chebyshev(fighter, prey) <= 8) {
    moveAlong(game, fighter, prey.x, prey.y);
    return;
  }
  const unknown = exploreTarget(game, fighter, owner);
  if (unknown) moveAlong(game, fighter, unknown[0], unknown[1]);
}

function handleTransport(game: Game, transport: Unit, owner: number): void {
  if (transport.cargo.length > 0) {
    const target = invasionTarget(game, owner);
    if (target) {
      const shores = adjacentLand(game, transport).filter(([x, y]) => {
        const city = cityAt(game.cities, x, y);
        return !unitAt(game.units, x, y) || (city && city.owner !== owner);
      });
      if (shores.length && chebyshev(transport, target) <= 3) {
        const [x, y] = shores[0]!;
        game.unload(transport.id, x, y);
        return;
      }
      const waterGoal = coastalWaterNear(game, target)[0];
      if (waterGoal) {
        moveAlong(game, transport, waterGoal[0], waterGoal[1]);
        const live = game.getUnit(transport.id);
        if (live && live.cargo.length) {
          const land = adjacentLand(game, live);
          if (land.length) game.unload(live.id, land[0]![0], land[0]![1]);
        }
        return;
      }
    }
  }

  const armies = game.units.filter(
    (u) => u.owner === owner && u.type === "A" && u.carriedBy === null,
  );
  const pickup = nearest(transport, armies);
  if (pickup && transport.cargo.length < 6) {
    const water = coastalWaterNear(game, {
      id: -1,
      x: pickup.x,
      y: pickup.y,
      owner,
      producing: "A",
      remaining: 0,
      landmass: 0,
    })[0];
    if (water) moveAlong(game, transport, water[0], water[1]);
  }
}

function handleWarship(game: Game, ship: Unit, owner: number): void {
  if (ship.hp < defOf(ship.type).maxHp) {
    const port = nearest(ship, game.ownedCities(owner).filter((c) => isCoast(game.terrain, game.cols, game.rows, c.x, c.y)));
    if (port && ship.hp <= Math.ceil(defOf(ship.type).maxHp / 2)) {
      moveAlong(game, ship, port.x, port.y);
      return;
    }
  }
  const enemies = visibleEnemies(game, owner).filter((e) => e.type !== "A" || game.terrain[ship.y]![ship.x] === "water");
  const prey = nearest(ship, enemies.filter((e) => defOf(e.type).domain !== "land" || e.type === "F"));
  if (prey) {
    moveAlong(game, ship, prey.x, prey.y);
    return;
  }
  const unknown = exploreTarget(game, ship, owner);
  if (unknown) moveAlong(game, ship, unknown[0], unknown[1]);
}

function handleCarrier(game: Game, carrier: Unit, owner: number): void {
  const fighters = game.units.filter((u) => u.owner === owner && u.type === "F" && u.carriedBy === null && u.fuel < 16);
  const needy = nearest(carrier, fighters);
  if (needy) {
    moveAlong(game, carrier, needy.x, needy.y);
    return;
  }
  handleWarship(game, carrier, owner);
}

export function playAiTurn(game: Game, owner: number): void {
  if (!game.players[owner]?.alive) return;
  for (const city of game.ownedCities(owner)) {
    if (city.remaining === UNIT_BUILD[city.producing]) {
      game.chooseAiProduction(city);
    }
  }

  const units = game.units.filter((u) => u.owner === owner && u.carriedBy === null);
  const order = ["F", "A", "T", "V", "P", "D", "S", "C", "B"];
  units.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));

  for (const snapshot of units) {
    const unit = game.getUnit(snapshot.id);
    if (!unit || unit.owner !== owner || unit.carriedBy !== null) continue;
    unit.sentry = false;
    if (unit.type === "A") handleArmy(game, unit, owner);
    else if (unit.type === "F") handleFighter(game, unit, owner);
    else if (unit.type === "T") handleTransport(game, unit, owner);
    else if (unit.type === "V") handleCarrier(game, unit, owner);
    else handleWarship(game, unit, owner);
    const live = game.getUnit(snapshot.id);
    if (live) live.movesLeft = 0;
  }
}

export function playAllAiTurns(game: Game): void {
  const start = game.currentPlayer;
  if (game.players[start]?.isHuman) return;
  let guard = 0;
  while (game.winner === null && game.players[game.currentPlayer] && !game.players[game.currentPlayer]!.isHuman && guard++ < 8) {
    playAiTurn(game, game.currentPlayer);
    game.advanceTurn();
  }
}
