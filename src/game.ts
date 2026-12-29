import { setProduction, tickProduction } from "./city.ts";
import { generateMap, inBounds, isCoast } from "./map.ts";
import { cityAt, findPath, unitAt, type PathWorld } from "./path.ts";
import { Rng } from "./rng.ts";
import type {
  City,
  GameConfig,
  Player,
  Terrain,
  TileMemory,
  Unit,
  UnitType,
  Visibility,
} from "./types.ts";
import {
  MAP_SIZES,
  NEUTRAL,
  PLAYER_COLORS,
  PLAYER_NAMES,
} from "./types.ts";
import {
  cargoCapacity,
  createUnit,
  defOf,
  effectiveStrength,
  isShip,
  shotDamage,
} from "./units.ts";

export interface CombatResult {
  attackerDied: boolean;
  defenderDied: boolean;
  log: string;
}

export interface MoveResult {
  ok: boolean;
  message: string;
  combat?: CombatResult;
  captured?: boolean;
  captureFailed?: boolean;
}

export class Game {
  readonly cols: number;
  readonly rows: number;
  readonly terrain: Terrain[][];
  readonly landmass: number[][];
  readonly cities: City[];
  readonly players: Player[];
  readonly seed: number;
  units: Unit[] = [];
  currentPlayer = 0;
  round = 1;
  winner: number | null = null;
  selectedUnitId: number | null = null;
  selectedCityId: number | null = null;
  pendingCaptureCityId: number | null = null;
  gotoMode = false;
  log: string[] = [];
  explored: Uint8Array[];
  visible: Uint8Array[];
  memory: TileMemory[][];
  private nextUnitId = 1;
  private rng: Rng;

  constructor(config: GameConfig) {
    const size = MAP_SIZES[config.mapSize];
    const playerCount = 1 + config.aiCount;
    const generated = generateMap(size.cols, size.rows, playerCount, config.seed);
    this.cols = generated.cols;
    this.rows = generated.rows;
    this.terrain = generated.terrain;
    this.landmass = generated.landmass;
    this.cities = generated.cities;
    this.seed = generated.seed;
    this.rng = new Rng(config.seed ^ 0x9e3779b9);
    this.players = [];
    for (let i = 0; i < playerCount; i++) {
      const startId = generated.startCityIds[i] ?? generated.startCityIds[0]!;
      const start = this.cities[startId]!;
      start.owner = i;
      start.producing = "A";
      start.remaining = defOf("A").buildTime;
      this.players.push({
        id: i,
        name: PLAYER_NAMES[i]!,
        color: PLAYER_COLORS[i]!,
        isHuman: i === 0,
        alive: true,
        startCityId: start.id,
        startLandmass: start.landmass,
      });
    }
    this.explored = this.players.map(() => new Uint8Array(this.cols * this.rows));
    this.visible = this.players.map(() => new Uint8Array(this.cols * this.rows));
    this.memory = Array.from({ length: this.rows }, (_, y) =>
      Array.from({ length: this.cols }, (_, x) => ({
        terrain: this.terrain[y]![x]!,
        cityOwner: null,
        cityId: cityAt(this.cities, x, y)?.id ?? null,
      })),
    );

    for (const player of this.players) {
      const city = this.cities[player.startCityId]!;
      this.spawnUnit("A", player.id, city.x, city.y);
    }

    this.refreshVision(0);
    this.pushLog("Neues Spiel. Erobere Städte und vernichte die Gegner.");
    this.selectNextUnit();
  }

  world(): PathWorld {
    return {
      cols: this.cols,
      rows: this.rows,
      terrain: this.terrain,
      cities: this.cities,
      units: this.units,
    };
  }

  idx(x: number, y: number): number {
    return y * this.cols + x;
  }

  getUnit(id: number | null): Unit | undefined {
    if (id === null) return undefined;
    return this.units.find((u) => u.id === id);
  }

  selectedUnit(): Unit | undefined {
    return this.getUnit(this.selectedUnitId);
  }

  selectedCity(): City | undefined {
    if (this.selectedCityId === null) return undefined;
    return this.cities.find((c) => c.id === this.selectedCityId);
  }

  livingUnits(owner: number): Unit[] {
    return this.units.filter((u) => u.owner === owner && u.carriedBy === null);
  }

  ownedCities(owner: number): City[] {
    return this.cities.filter((c) => c.owner === owner);
  }

  visibilityFor(player: number, x: number, y: number): Visibility {
    const i = this.idx(x, y);
    if (this.visible[player]![i]) return 2;
    if (this.explored[player]![i]) return 1;
    return 0;
  }

  pushLog(text: string): void {
    this.log.unshift(text);
    if (this.log.length > 40) this.log.pop();
  }

  spawnUnit(type: UnitType, owner: number, x: number, y: number): Unit {
    const unit = createUnit(this.nextUnitId++, type, owner, x, y);
    this.units.push(unit);
    return unit;
  }

  refreshVision(player: number): void {
    this.visible[player]!.fill(0);
    const reveal = (cx: number, cy: number, range: number) => {
      for (let y = cy - range; y <= cy + range; y++) {
        for (let x = cx - range; x <= cx + range; x++) {
          if (!inBounds(this.cols, this.rows, x, y)) continue;
          const i = this.idx(x, y);
          this.visible[player]![i] = 1;
          this.explored[player]![i] = 1;
          const city = cityAt(this.cities, x, y);
          if (city) {
            this.memory[y]![x] = {
              terrain: this.terrain[y]![x]!,
              cityOwner: city.owner,
              cityId: city.id,
            };
          } else {
            this.memory[y]![x] = {
              terrain: this.terrain[y]![x]!,
              cityOwner: null,
              cityId: null,
            };
          }
        }
      }
    };
    for (const city of this.cities) {
      if (city.owner === player) reveal(city.x, city.y, 2);
    }
    for (const unit of this.units) {
      if (unit.owner !== player || unit.carriedBy !== null) continue;
      reveal(unit.x, unit.y, defOf(unit.type).vision);
    }
  }

  canMoveTo(unit: Unit, x: number, y: number): boolean {
    if (!inBounds(this.cols, this.rows, x, y)) return false;
    if (Math.max(Math.abs(unit.x - x), Math.abs(unit.y - y)) !== 1) return false;
    if (unit.movesLeft <= 0) return false;
    const def = defOf(unit.type);
    const terrain = this.terrain[y]![x]!;
    const city = cityAt(this.cities, x, y);
    if (def.domain === "land" && terrain !== "land") return false;
    if (def.domain === "sea") {
      const dock = Boolean(city && city.owner === unit.owner);
      if (terrain !== "water" && !dock) return false;
    }
    if (unit.type === "F" && unit.fuel <= 0) return false;
    const occupant = unitAt(this.units, x, y);
    if (occupant && occupant.owner === unit.owner) {
      if (unit.type === "A" && occupant.type === "T" && cargoCapacity(occupant) > occupant.cargo.length) {
        return true;
      }
      if (unit.type === "F" && occupant.type === "V" && cargoCapacity(occupant) > occupant.cargo.length) {
        return true;
      }
      return false;
    }
    return true;
  }

  tryMove(unitId: number, x: number, y: number): MoveResult {
    const unit = this.getUnit(unitId);
    if (!unit || unit.owner !== this.currentPlayer || unit.carriedBy !== null) {
      return { ok: false, message: "Keine gültige Einheit." };
    }
    if (this.pendingCaptureCityId !== null) {
      return { ok: false, message: "Wähle zuerst die Produktion der eroberten Stadt." };
    }
    if (unit.movesLeft <= 0) {
      return { ok: false, message: "Keine Bewegungspunkte mehr." };
    }
    if (!this.canMoveTo(unit, x, y)) {
      return { ok: false, message: "Bewegung nicht möglich." };
    }

    const occupant = unitAt(this.units, x, y);
    if (occupant && occupant.owner === unit.owner) {
      return this.board(unit, occupant);
    }
    if (occupant && occupant.owner !== unit.owner) {
      const combat = this.resolveCombat(unit, occupant);
      if (combat.attackerDied) {
        this.afterAction();
        return { ok: true, message: combat.log, combat };
      }
      if (!combat.defenderDied) {
        unit.movesLeft = 0;
        this.afterAction();
        return { ok: true, message: combat.log, combat };
      }
    }

    const city = cityAt(this.cities, x, y);
    if (city && city.owner !== unit.owner) {
      if (unit.type !== "A") {
        if (unit.type === "F" && city.owner !== NEUTRAL) {
          this.destroyUnit(unit);
          this.pushLog("Jäger über feindlicher Stadt abgeschossen.");
          this.afterAction();
          return { ok: true, message: "Jäger abgeschossen." };
        }
        return { ok: false, message: "Nur Armeen können Städte einnehmen." };
      }
      return this.captureCity(unit, city);
    }

    this.placeUnit(unit, x, y);
    unit.movesLeft -= 1;
    this.consumeFuel(unit);
    this.afterAction();
    return { ok: true, message: "Bewegt." };
  }

  board(armyOrFighter: Unit, carrier: Unit): MoveResult {
    carrier.cargo.push(armyOrFighter.id);
    armyOrFighter.carriedBy = carrier.id;
    armyOrFighter.x = carrier.x;
    armyOrFighter.y = carrier.y;
    armyOrFighter.movesLeft = 0;
    armyOrFighter.sentry = false;
    if (armyOrFighter.type === "F") armyOrFighter.fuel = defOf("F").fuelMax;
    this.pushLog(
      armyOrFighter.type === "A"
        ? "Armee an Bord gegangen."
        : "Jäger auf dem Träger gelandet.",
    );
    this.afterAction();
    return { ok: true, message: "Geladen." };
  }

  unload(transportId: number, x: number, y: number): MoveResult {
    const transport = this.getUnit(transportId);
    if (!transport || transport.owner !== this.currentPlayer) {
      return { ok: false, message: "Kein Transporter gewählt." };
    }
    if (transport.cargo.length === 0) return { ok: false, message: "Keine Ladung." };
    if (Math.max(Math.abs(transport.x - x), Math.abs(transport.y - y)) !== 1) {
      return { ok: false, message: "Nur auf Nachbarfelder entladen." };
    }
    const cargoId = transport.cargo[transport.cargo.length - 1]!;
    const cargo = this.getUnit(cargoId);
    if (!cargo) return { ok: false, message: "Ladung fehlt." };
    if (cargo.type === "A" && this.terrain[y]![x] !== "land") {
      return { ok: false, message: "Armeen nur an Land entladen." };
    }
    const occupant = unitAt(this.units, x, y);
    if (occupant && occupant.owner === cargo.owner) {
      return { ok: false, message: "Feld besetzt." };
    }
    transport.cargo.pop();
    cargo.carriedBy = null;
    cargo.x = transport.x;
    cargo.y = transport.y;
    cargo.movesLeft = Math.max(1, cargo.movesLeft);
    const result = this.tryMove(cargo.id, x, y);
    if (!result.ok) {
      cargo.carriedBy = transport.id;
      cargo.x = transport.x;
      cargo.y = transport.y;
      transport.cargo.push(cargo.id);
    }
    return result;
  }

  captureCity(army: Unit, city: City): MoveResult {
    if (city.owner === NEUTRAL && !this.rng.chance(0.5)) {
      this.destroyUnit(army);
      this.pushLog("Angriff auf neutrale Stadt gescheitert.");
      this.afterAction();
      return { ok: true, message: "Eroberung gescheitert.", captureFailed: true };
    }
    city.owner = army.owner;
    city.producing = "A";
    city.remaining = defOf("A").buildTime;
    this.destroyUnit(army, false);
    this.memory[city.y]![city.x] = {
      terrain: "land",
      cityOwner: city.owner,
      cityId: city.id,
    };
    this.pushLog(`${this.players[city.owner]!.name} erobert eine Stadt.`);
    if (this.players[city.owner]!.isHuman) {
      this.pendingCaptureCityId = city.id;
      this.selectedCityId = city.id;
    } else {
      this.chooseAiProduction(city);
    }
    this.refreshVision(this.currentPlayer);
    this.checkElimination();
    this.afterAction();
    return { ok: true, message: "Stadt erobert.", captured: true };
  }

  setCityProduction(cityId: number, type: UnitType): boolean {
    const city = this.cities.find((c) => c.id === cityId);
    if (!city || city.owner !== this.currentPlayer) return false;
    setProduction(city, type);
    if (this.pendingCaptureCityId === cityId) this.pendingCaptureCityId = null;
    this.pushLog(`${city.producing}-Produktion in Stadt ${city.id} gewählt.`);
    return true;
  }

  waitUnit(unitId: number): void {
    const unit = this.getUnit(unitId);
    if (!unit || unit.owner !== this.currentPlayer) return;
    unit.movesLeft = 0;
    unit.goto = null;
    this.selectNextUnit();
  }

  toggleSentry(unitId: number): void {
    const unit = this.getUnit(unitId);
    if (!unit || unit.owner !== this.currentPlayer) return;
    unit.sentry = !unit.sentry;
    unit.movesLeft = 0;
    unit.goto = null;
    this.pushLog(unit.sentry ? "Einheit hält Wache." : "Wache beendet.");
    this.selectNextUnit();
  }

  setGoto(unitId: number, x: number, y: number): boolean {
    const unit = this.getUnit(unitId);
    if (!unit || unit.owner !== this.currentPlayer) return false;
    const path = findPath(this.world(), unit, x, y);
    if (!path) return false;
    unit.goto = { x, y };
    unit.sentry = false;
    this.gotoMode = false;
    this.followGoto(unit);
    return true;
  }

  followGoto(unit: Unit): void {
    while (unit.goto && unit.movesLeft > 0 && unit.carriedBy === null && unit.hp > 0) {
      if (unit.x === unit.goto.x && unit.y === unit.goto.y) {
        unit.goto = null;
        break;
      }
      const path = findPath(this.world(), unit, unit.goto.x, unit.goto.y);
      if (!path || path.length === 0) {
        unit.goto = null;
        break;
      }
      const [nx, ny] = path[0]!;
      const result = this.tryMove(unit.id, nx, ny);
      if (!result.ok) {
        unit.goto = null;
        break;
      }
      if (!this.getUnit(unit.id)) break;
    }
  }

  resolveCombat(attacker: Unit, defender: Unit): CombatResult {
    const aName = defOf(attacker.type).name;
    const dName = defOf(defender.type).name;
    while (attacker.hp > 0 && defender.hp > 0) {
      const aStr = effectiveStrength(attacker, defender);
      const dStr = effectiveStrength(defender, attacker);
      if (this.rng.next() < aStr / (aStr + dStr)) {
        defender.hp -= shotDamage(attacker, defender);
      } else {
        attacker.hp -= shotDamage(defender, attacker);
      }
    }
    const attackerDied = attacker.hp <= 0;
    const defenderDied = defender.hp <= 0;
    if (defenderDied) this.destroyUnit(defender);
    if (attackerDied) this.destroyUnit(attacker);
    const log = attackerDied
      ? `${aName} greift ${dName} an und wird zerstört.`
      : `${aName} zerstört ${dName}.`;
    this.pushLog(log);
    return { attackerDied, defenderDied, log };
  }

  destroyUnit(unit: Unit, dropCargo = true): void {
    if (dropCargo) {
      for (const id of unit.cargo) {
        const cargo = this.getUnit(id);
        if (cargo) this.destroyUnit(cargo);
      }
    }
    unit.cargo = [];
    if (unit.carriedBy !== null) {
      const carrier = this.getUnit(unit.carriedBy);
      if (carrier) carrier.cargo = carrier.cargo.filter((id) => id !== unit.id);
    }
    this.units = this.units.filter((u) => u.id !== unit.id);
    if (this.selectedUnitId === unit.id) this.selectedUnitId = null;
  }

  placeUnit(unit: Unit, x: number, y: number): void {
    unit.x = x;
    unit.y = y;
    for (const id of unit.cargo) {
      const cargo = this.getUnit(id);
      if (cargo) {
        cargo.x = x;
        cargo.y = y;
      }
    }
  }

  consumeFuel(unit: Unit): void {
    if (unit.type !== "F") return;
    unit.fuel -= 1;
    const city = cityAt(this.cities, unit.x, unit.y);
    if (city && city.owner === unit.owner) {
      unit.fuel = defOf("F").fuelMax;
      return;
    }
    if (unit.fuel <= 0) {
      this.destroyUnit(unit);
      this.pushLog("Jäger ohne Treibstoff abgestürzt.");
    }
  }

  afterAction(): void {
    this.refreshVision(this.currentPlayer);
    this.wakeSentries(this.currentPlayer);
    this.checkElimination();
    if (this.players[this.currentPlayer]?.isHuman) this.selectNextUnit();
  }

  wakeSentries(player: number): void {
    for (const unit of this.units) {
      if (unit.owner !== player || !unit.sentry || unit.carriedBy !== null) continue;
      const seesEnemy = this.units.some(
        (other) =>
          other.owner !== player &&
          other.carriedBy === null &&
          this.visibilityFor(player, other.x, other.y) === 2 &&
          Math.max(Math.abs(other.x - unit.x), Math.abs(other.y - unit.y)) <= 2,
      );
      if (seesEnemy) unit.sentry = false;
    }
  }

  selectNextUnit(): void {
    if (!this.players[this.currentPlayer]?.isHuman) return;
    const ready = this.units.filter(
      (u) =>
        u.owner === this.currentPlayer &&
        u.carriedBy === null &&
        u.movesLeft > 0 &&
        !u.sentry,
    );
    if (ready.length === 0) {
      this.selectedUnitId = null;
      return;
    }
    const current = this.selectedUnit();
    if (current && ready.some((u) => u.id === current.id)) return;
    this.selectedUnitId = ready[0]!.id;
    this.selectedCityId = cityAt(this.cities, ready[0]!.x, ready[0]!.y)?.id ?? this.selectedCityId;
  }

  selectAt(x: number, y: number): void {
    const unit = unitAt(this.units, x, y);
    const city = cityAt(this.cities, x, y);
    if (unit && unit.owner === this.currentPlayer) {
      this.selectedUnitId = unit.id;
      unit.sentry = false;
    }
    if (city && (city.owner === this.currentPlayer || this.visibilityFor(0, x, y) > 0)) {
      this.selectedCityId = city.id;
    }
  }

  beginTurn(player: number): void {
    this.currentPlayer = player;
    this.pendingCaptureCityId = null;
    this.gotoMode = false;
    for (const city of this.ownedCities(player)) {
      this.repairAt(city);
      if (tickProduction(city)) this.trySpawnFromCity(city);
    }
    for (const unit of this.units) {
      if (unit.owner !== player || unit.carriedBy !== null) continue;
      unit.movesLeft = defOf(unit.type).moves;
      if (unit.type === "F") {
        const city = cityAt(this.cities, unit.x, unit.y);
        if (city && city.owner === player) unit.fuel = defOf("F").fuelMax;
      }
    }
    this.refreshVision(player);
    if (this.players[player]?.isHuman) {
      this.pushLog(`Runde ${this.round}: Dein Zug.`);
      this.selectNextUnit();
    }
  }

  repairAt(city: City): void {
    const unit = unitAt(this.units, city.x, city.y);
    if (!unit || unit.owner !== city.owner) return;
    if (!isShip(unit.type) && unit.type !== "F") return;
    if (unit.hp < defOf(unit.type).maxHp) unit.hp += 1;
    if (unit.type === "F") unit.fuel = defOf("F").fuelMax;
  }

  trySpawnFromCity(city: City): void {
    if (unitAt(this.units, city.x, city.y)) return;
    const produced = city.producing;
    if (produced !== "A" && produced !== "F") {
      if (!isCoast(this.terrain, this.cols, this.rows, city.x, city.y)) {
        city.producing = "A";
      }
    }
    this.spawnUnit(city.producing, city.owner, city.x, city.y);
    city.remaining = defOf(city.producing).buildTime;
    this.pushLog(`${defOf(city.producing).name} in Stadt ${city.id} fertig.`);
  }

  endHumanTurn(): void {
    if (!this.players[this.currentPlayer]?.isHuman) return;
    if (this.pendingCaptureCityId !== null) return;
    this.selectedUnitId = null;
    this.advanceTurn();
  }

  advanceTurn(): void {
    const n = this.players.length;
    for (let step = 1; step <= n; step++) {
      const next = (this.currentPlayer + step) % n;
      if (next === 0) this.round += 1;
      if (!this.players[next]!.alive) continue;
      this.beginTurn(next);
      return;
    }
  }

  checkElimination(): void {
    for (const player of this.players) {
      const hasCity = this.cities.some((c) => c.owner === player.id);
      const hasUnit = this.units.some((u) => u.owner === player.id);
      player.alive = hasCity || hasUnit;
    }
    const humansAlive = this.players[0]!.alive;
    const aiAlive = this.players.filter((p) => !p.isHuman && p.alive);
    if (!humansAlive) {
      this.winner = aiAlive[0]?.id ?? 1;
      this.pushLog("Niederlage. Deine Streitkräfte sind vernichtet.");
    } else if (aiAlive.length === 0) {
      this.winner = 0;
      this.pushLog("Sieg! Die Welt ist erobert.");
    }
  }

  chooseAiProduction(city: City): void {
    const owned = this.ownedCities(city.owner);
    const transports = this.units.filter((u) => u.owner === city.owner && u.type === "T").length;
    const fighters = this.units.filter((u) => u.owner === city.owner && u.type === "F").length;
    const armies = this.units.filter((u) => u.owner === city.owner && u.type === "A").length;
    const coastal = isCoast(this.terrain, this.cols, this.rows, city.x, city.y);
    const landSecure = this.cities
      .filter((c) => c.landmass === city.landmass)
      .every((c) => c.owner === city.owner);
    let choice: UnitType = "A";
    if (coastal && landSecure && transports < Math.max(1, Math.ceil(owned.length / 2))) choice = "T";
    else if (fighters < owned.length) choice = "F";
    else if (coastal && armies > 4 && this.rng.chance(0.35)) {
      choice = this.rng.pick(["P", "D", "S", "C"] as UnitType[]);
    } else if (coastal && owned.length >= 4 && this.rng.chance(0.12)) {
      choice = this.rng.pick(["V", "B"] as UnitType[]);
    }
    setProduction(city, choice);
  }

  clickTile(x: number, y: number): MoveResult | null {
    if (this.winner !== null || !this.players[this.currentPlayer]?.isHuman) return null;
    if (this.pendingCaptureCityId !== null) {
      this.selectedCityId = this.pendingCaptureCityId;
      return { ok: false, message: "Produktion wählen." };
    }
    const unit = this.selectedUnit();
    if (this.gotoMode && unit) {
      const ok = this.setGoto(unit.id, x, y);
      return { ok, message: ok ? "Go-To gesetzt." : "Kein Weg gefunden." };
    }
    if (unit && unit.movesLeft > 0) {
      const dist = Math.max(Math.abs(unit.x - x), Math.abs(unit.y - y));
      if (dist === 1) {
        if (unit.type === "T" || unit.type === "V") {
          const cargo = unit.cargo.length > 0;
          const destUnit = unitAt(this.units, x, y);
          if (cargo && !destUnit && (this.terrain[y]![x] === "land" || unit.type === "V")) {
            if (unit.type === "T" && this.terrain[y]![x] === "land") return this.unload(unit.id, x, y);
          }
        }
        return this.tryMove(unit.id, x, y);
      }
      if (dist > 1) {
        const ok = this.setGoto(unit.id, x, y);
        if (ok) return { ok: true, message: "Marschbefehl." };
      }
    }
    this.selectAt(x, y);
    return null;
  }

  unitsOnBoard(): Unit[] {
    return this.units.filter((u) => u.carriedBy === null);
  }

  neighborCities(city: City): City[] {
    return this.cities.filter(
      (c) => c.id !== city.id && Math.max(Math.abs(c.x - city.x), Math.abs(c.y - city.y)) <= 8,
    );
  }
}

export function keyToDir(key: string): [number, number] | null {
  const map: Record<string, [number, number]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    Numpad8: [0, -1],
    Numpad2: [0, 1],
    Numpad4: [-1, 0],
    Numpad6: [1, 0],
    Numpad7: [-1, -1],
    Numpad9: [1, -1],
    Numpad1: [-1, 1],
    Numpad3: [1, 1],
    Numpad5: [0, 0],
    8: [0, -1],
    2: [0, 1],
    4: [-1, 0],
    6: [1, 0],
    7: [-1, -1],
    9: [1, -1],
    1: [-1, 1],
    3: [1, 1],
    5: [0, 0],
  };
  return map[key] ?? null;
}

