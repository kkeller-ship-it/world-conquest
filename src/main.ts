import "./style.css";
import { playAllAiTurns } from "./ai.ts";
import { SoundBoard } from "./audio.ts";
import { Game, keyToDir } from "./game.ts";
import { Renderer, unitSummary } from "./renderer.ts";
import type { MapSizeKey, UnitType } from "./types.ts";
import { MAP_SIZES } from "./types.ts";
import { UNIT_DEFS, UNIT_ORDER } from "./units.ts";

const app = document.querySelector<HTMLDivElement>("#app")!;
const sound = new SoundBoard();

let mapSize: MapSizeKey = "medium";
let aiCount = 2;
let game: Game | null = null;
let renderer: Renderer | null = null;
let dragging = false;
let lastPan = { x: 0, y: 0 };

app.innerHTML = `
  <section id="start-screen">
    <div class="start-card">
      <h1>WORLD-CONQUEST</h1>
      <p>Rundenstrategie im Stil von Empire. Ein Spieler gegen bis zu fünf Computergegner. Erobere Küstenstädte, baue Armeen, Jäger und Flotten, und lüfte den Kriegsnebel.</p>
      <div class="field">
        <label>Kartengröße</label>
        <div class="choices" id="size-choices">
          <button data-size="small">Klein 40×25</button>
          <button data-size="medium" class="active">Mittel 60×40</button>
          <button data-size="large">Groß 100×60</button>
        </div>
      </div>
      <div class="field">
        <label>Computergegner</label>
        <div class="choices" id="ai-choices">
          <button data-ai="1">1</button>
          <button data-ai="2" class="active">2</button>
          <button data-ai="3">3</button>
          <button data-ai="4">4</button>
          <button data-ai="5">5</button>
        </div>
      </div>
      <button class="primary" id="start-btn">SPIEL STARTEN</button>
    </div>
  </section>
  <section id="game-screen">
    <div id="map-wrap">
      <canvas id="map"></canvas>
      <div id="overlay">
        <div class="start-card">
          <h1 id="overlay-title">SIEG</h1>
          <p id="overlay-text"></p>
          <button class="primary" id="again-btn">NEUES SPIEL</button>
        </div>
      </div>
    </div>
    <aside id="sidebar">
      <h2>WORLD-CONQUEST</h2>
      <canvas id="minimap" width="276" height="120"></canvas>
      <div class="panel" id="round-panel"></div>
      <div class="panel" id="unit-panel"></div>
      <div class="panel">
        <strong>Stadtproduktion</strong>
        <div id="city-panel">Keine Stadt gewählt</div>
        <div id="prod-grid"></div>
      </div>
      <div class="row">
        <button class="ghost" id="wait-btn">Warten</button>
        <button class="ghost" id="sentry-btn">Wache</button>
        <button class="ghost" id="goto-btn">Go-To</button>
      </div>
      <button class="primary" id="end-btn">RUNDE BEENDEN</button>
      <div class="row">
        <button class="ghost" id="mute-btn">Ton an</button>
        <button class="ghost" id="menu-btn">Menü</button>
      </div>
      <div class="panel" id="help-panel">Pfeile/Numpad · Space warten · S Wache · G Go-To · Rechtsziehen: Karte</div>
      <div class="panel" id="log"></div>
    </aside>
  </section>
`;

const startScreen = document.querySelector<HTMLElement>("#start-screen")!;
const gameScreen = document.querySelector<HTMLElement>("#game-screen")!;
const mapCanvas = document.querySelector<HTMLCanvasElement>("#map")!;
const miniCanvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
const overlay = document.querySelector<HTMLElement>("#overlay")!;

document.querySelector("#size-choices")!.addEventListener("click", (ev) => {
  const btn = (ev.target as HTMLElement).closest("button");
  if (!btn) return;
  mapSize = btn.dataset.size as MapSizeKey;
  for (const el of document.querySelectorAll("#size-choices button")) el.classList.remove("active");
  btn.classList.add("active");
});

document.querySelector("#ai-choices")!.addEventListener("click", (ev) => {
  const btn = (ev.target as HTMLElement).closest("button");
  if (!btn) return;
  aiCount = Number(btn.dataset.ai);
  for (const el of document.querySelectorAll("#ai-choices button")) el.classList.remove("active");
  btn.classList.add("active");
});

document.querySelector("#start-btn")!.addEventListener("click", () => startGame());
document.querySelector("#again-btn")!.addEventListener("click", () => {
  overlay.classList.remove("visible");
  gameScreen.classList.remove("visible");
  startScreen.style.display = "grid";
});
document.querySelector("#menu-btn")!.addEventListener("click", () => {
  gameScreen.classList.remove("visible");
  startScreen.style.display = "grid";
});
document.querySelector("#mute-btn")!.addEventListener("click", () => {
  const muted = sound.toggleMute();
  document.querySelector("#mute-btn")!.textContent = muted ? "Ton aus" : "Ton an";
});
document.querySelector("#end-btn")!.addEventListener("click", () => endTurn());
document.querySelector("#wait-btn")!.addEventListener("click", () => {
  if (!game?.selectedUnitId) return;
  game.waitUnit(game.selectedUnitId);
  sound.move();
  redraw();
});
document.querySelector("#sentry-btn")!.addEventListener("click", () => {
  if (!game?.selectedUnitId) return;
  game.toggleSentry(game.selectedUnitId);
  redraw();
});
document.querySelector("#goto-btn")!.addEventListener("click", () => {
  if (!game) return;
  game.gotoMode = true;
  redraw();
});

function startGame(): void {
  const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  game = new Game({ mapSize, aiCount, seed });
  renderer = new Renderer(mapCanvas, miniCanvas);
  startScreen.style.display = "none";
  gameScreen.classList.add("visible");
  overlay.classList.remove("visible");
  layout();
  renderer.fitMap(game);
  const start = game.cities[game.players[0]!.startCityId]!;
  renderer.centerOn(game, start.x, start.y);
  sound.turn();
  redraw();
}

function layout(): void {
  if (!renderer) return;
  const wrap = document.querySelector<HTMLElement>("#map-wrap")!;
  renderer.resize(wrap.clientWidth, wrap.clientHeight);
  if (game) renderer.fitMap(game);
}

function redraw(): void {
  if (!game || !renderer) return;
  renderer.draw(game);
  updateSidebar();
  if (game.winner !== null) showEnd();
}

function updateSidebar(): void {
  if (!game) return;
  const player = game.players[game.currentPlayer]!;
  document.querySelector("#round-panel")!.innerHTML =
    `<strong>Runde ${game.round}</strong><br>Am Zug: ${player.name}<br>Städte: ${game.ownedCities(0).length} · Einheiten: ${game.livingUnits(0).length}<br>Karte: ${MAP_SIZES[mapSize].label}`;
  document.querySelector("#unit-panel")!.textContent = unitSummary(game);
  const city = game.selectedCity() ?? (game.pendingCaptureCityId !== null ? game.cities[game.pendingCaptureCityId] : undefined);
  const cityPanel = document.querySelector("#city-panel")!;
  const grid = document.querySelector("#prod-grid")!;
  grid.innerHTML = "";
  if (!city) {
    cityPanel.textContent = "Keine Stadt gewählt";
  } else if (city.owner !== 0) {
    cityPanel.textContent = city.owner < 0 ? "Neutrale Stadt" : `Feindliche Stadt (${game.players[city.owner]?.name ?? "?"})`;
  } else {
    cityPanel.innerHTML = `Eigene Stadt · baut ${UNIT_DEFS[city.producing].name}<br>noch ${city.remaining} Runden`;
    for (const type of UNIT_ORDER) {
      const btn = document.createElement("button");
      btn.className = "ghost";
      btn.textContent = `${type} ${UNIT_DEFS[type].name}`;
      btn.addEventListener("click", () => {
        if (!game) return;
        game.setCityProduction(city.id, type as UnitType);
        redraw();
      });
      grid.appendChild(btn);
    }
  }
  document.querySelector("#log")!.innerHTML = game.log.map((line) => `<div>${line}</div>`).join("");
}

function showEnd(): void {
  if (!game) return;
  overlay.classList.add("visible");
  const win = game.winner === 0;
  document.querySelector("#overlay-title")!.textContent = win ? "SIEG" : "NIEDERLAGE";
  document.querySelector("#overlay-text")!.textContent = win
    ? "Alle Computergegner sind ausgeschaltet."
    : "Deine Städte und Einheiten sind verloren.";
}

function endTurn(): void {
  if (!game || game.winner !== null) return;
  if (game.pendingCaptureCityId !== null) {
    sound.deny();
    return;
  }
  game.endHumanTurn();
  sound.turn();
  playAllAiTurns(game);
  const start = game.selectedUnit() ?? game.cities.find((c) => c.owner === 0);
  if (start && renderer) renderer.centerOn(game, start.x, start.y);
  redraw();
}

function handleResult(ok: boolean, combat: boolean, captured: boolean, exploded: boolean): void {
  if (!ok) sound.deny();
  else if (captured) sound.capture();
  else if (exploded) sound.explosion();
  else if (combat) sound.combat();
  else sound.move();
}

mapCanvas.addEventListener("mousedown", (ev) => {
  if (ev.button === 1 || ev.button === 2 || ev.shiftKey) {
    dragging = true;
    lastPan = { x: ev.clientX, y: ev.clientY };
  }
});
window.addEventListener("mouseup", () => {
  dragging = false;
});
window.addEventListener("mousemove", (ev) => {
  if (!dragging || !game || !renderer) return;
  renderer.pan(game, lastPan.x - ev.clientX, lastPan.y - ev.clientY);
  lastPan = { x: ev.clientX, y: ev.clientY };
  renderer.draw(game);
});
mapCanvas.addEventListener("contextmenu", (ev) => ev.preventDefault());
mapCanvas.addEventListener("click", (ev) => {
  if (!game || !renderer || dragging) return;
  const rect = mapCanvas.getBoundingClientRect();
  const tile = renderer.screenToTile(game, ev.clientX - rect.left, ev.clientY - rect.top);
  if (!tile) return;
  const beforeUnits = game.units.length;
  const result = game.clickTile(tile.x, tile.y);
  if (result) {
    if (!result.ok) game.pushLog(result.message);
    handleResult(result.ok, Boolean(result.combat), Boolean(result.captured), game.units.length < beforeUnits);
  }
  redraw();
});
miniCanvas.addEventListener("click", (ev) => {
  if (!game || !renderer) return;
  const rect = miniCanvas.getBoundingClientRect();
  const x = Math.floor(((ev.clientX - rect.left) / rect.width) * game.cols);
  const y = Math.floor(((ev.clientY - rect.top) / rect.height) * game.rows);
  renderer.centerOn(game, x, y);
  renderer.draw(game);
});

window.addEventListener("keydown", (ev) => {
  if (!game || game.winner !== null) return;
  if (ev.key === " " || ev.code === "Space") {
    ev.preventDefault();
    if (game.selectedUnitId) game.waitUnit(game.selectedUnitId);
    redraw();
    return;
  }
  if (ev.key === "s" || ev.key === "S") {
    if (game.selectedUnitId) game.toggleSentry(game.selectedUnitId);
    redraw();
    return;
  }
  if (ev.key === "g" || ev.key === "G") {
    game.gotoMode = true;
    redraw();
    return;
  }
  if (ev.key === "Enter") {
    endTurn();
    return;
  }
  const dir = keyToDir(ev.code) ?? keyToDir(ev.key);
  if (!dir || !game.selectedUnitId) return;
  ev.preventDefault();
  const unit = game.selectedUnit();
  if (!unit) return;
  if (dir[0] === 0 && dir[1] === 0) {
    game.waitUnit(unit.id);
    redraw();
    return;
  }
  const before = game.units.length;
  const result = game.tryMove(unit.id, unit.x + dir[0], unit.y + dir[1]);
  if (!result.ok) game.pushLog(result.message);
  handleResult(result.ok, Boolean(result.combat), Boolean(result.captured), game.units.length < before);
  if (renderer && game.selectedUnit()) renderer.centerOn(game, game.selectedUnit()!.x, game.selectedUnit()!.y);
  redraw();
});

window.addEventListener("resize", () => {
  layout();
  redraw();
});
