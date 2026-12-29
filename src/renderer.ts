import type { Game } from "./game.ts";
import { cityAt, unitAt } from "./path.ts";
import { PLAYER_COLORS } from "./types.ts";
import { defOf } from "./units.ts";

export interface Camera {
  x: number;
  y: number;
  tile: number;
}

const LAND = "#3f8f3a";
const LAND_DARK = "#2c6829";
const WATER = "#1d4f91";
const WATER_DARK = "#163a6b";
const FOG = "#05070c";
const GRID = "rgba(0,0,0,0.18)";

export class Renderer {
  readonly mapCanvas: HTMLCanvasElement;
  readonly miniCanvas: HTMLCanvasElement;
  private mapCtx: CanvasRenderingContext2D;
  private miniCtx: CanvasRenderingContext2D;
  camera: Camera = { x: 0, y: 0, tile: 22 };

  constructor(mapCanvas: HTMLCanvasElement, miniCanvas: HTMLCanvasElement) {
    this.mapCanvas = mapCanvas;
    this.miniCanvas = miniCanvas;
    const mapCtx = mapCanvas.getContext("2d");
    const miniCtx = miniCanvas.getContext("2d");
    if (!mapCtx || !miniCtx) throw new Error("Canvas nicht verfügbar");
    this.mapCtx = mapCtx;
    this.miniCtx = miniCtx;
  }

  resize(width: number, height: number): void {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    this.mapCanvas.width = Math.floor(width * dpr);
    this.mapCanvas.height = Math.floor(height * dpr);
    this.mapCanvas.style.width = `${width}px`;
    this.mapCanvas.style.height = `${height}px`;
    this.mapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  fitMap(game: Game): void {
    const viewW = this.mapCanvas.clientWidth;
    const viewH = this.mapCanvas.clientHeight;
    if (viewW < 8 || viewH < 8) return;
    const fitted = Math.min(viewW / game.cols, viewH / game.rows);
    this.camera.tile = Math.max(14, fitted);
    this.clamp(game);
  }

  screenToTile(game: Game, sx: number, sy: number): { x: number; y: number } | null {
    const x = Math.floor((sx + this.camera.x) / this.camera.tile);
    const y = Math.floor((sy + this.camera.y) / this.camera.tile);
    if (x < 0 || y < 0 || x >= game.cols || y >= game.rows) return null;
    return { x, y };
  }

  centerOn(game: Game, x: number, y: number): void {
    const viewW = this.mapCanvas.clientWidth;
    const viewH = this.mapCanvas.clientHeight;
    this.camera.x = x * this.camera.tile - viewW / 2 + this.camera.tile / 2;
    this.camera.y = y * this.camera.tile - viewH / 2 + this.camera.tile / 2;
    this.clamp(game);
  }

  pan(game: Game, dx: number, dy: number): void {
    this.camera.x += dx;
    this.camera.y += dy;
    this.clamp(game);
  }

  clamp(game: Game): void {
    const viewW = this.mapCanvas.clientWidth;
    const viewH = this.mapCanvas.clientHeight;
    const mapW = game.cols * this.camera.tile;
    const mapH = game.rows * this.camera.tile;
    if (mapW <= viewW) this.camera.x = (mapW - viewW) / 2;
    else this.camera.x = Math.min(mapW - viewW, Math.max(0, this.camera.x));
    if (mapH <= viewH) this.camera.y = (mapH - viewH) / 2;
    else this.camera.y = Math.min(mapH - viewH, Math.max(0, this.camera.y));
  }

  draw(game: Game): void {
    const ctx = this.mapCtx;
    const w = this.mapCanvas.clientWidth;
    const h = this.mapCanvas.clientHeight;
    ctx.fillStyle = FOG;
    ctx.fillRect(0, 0, w, h);
    const tile = this.camera.tile;
    const x0 = Math.max(0, Math.floor(this.camera.x / tile));
    const y0 = Math.max(0, Math.floor(this.camera.y / tile));
    const x1 = Math.min(game.cols - 1, Math.ceil((this.camera.x + w) / tile));
    const y1 = Math.min(game.rows - 1, Math.ceil((this.camera.y + h) / tile));
    const human = 0;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const vis = game.visibilityFor(human, x, y);
        const px = x * tile - this.camera.x;
        const py = y * tile - this.camera.y;
        if (vis === 0) {
          ctx.fillStyle = FOG;
          ctx.fillRect(px, py, tile, tile);
          continue;
        }
        const mem = game.memory[y]![x]!;
        const water = mem.terrain === "water";
        ctx.fillStyle = water ? (vis === 2 ? WATER : WATER_DARK) : vis === 2 ? LAND : LAND_DARK;
        ctx.fillRect(px, py, tile, tile);
        if (!water) {
          ctx.fillStyle = vis === 2 ? "#4ea34a" : "#356e33";
          ctx.fillRect(px + 2, py + 2, tile - 4, 2);
        }
        ctx.strokeStyle = GRID;
        ctx.strokeRect(px + 0.5, py + 0.5, tile - 1, tile - 1);

        const city = cityAt(game.cities, x, y);
        const owner = vis === 2 ? (city ? city.owner : null) : mem.cityOwner;
        const unit = vis === 2 ? unitAt(game.units, x, y) : undefined;
        if (city || mem.cityId !== null) {
          this.drawCity(ctx, px, py, tile, owner, vis === 1, Boolean(unit));
        }
        if (unit) {
          this.drawUnit(ctx, px, py, tile, unit.type, unit.owner, unit.hp, unit.id === game.selectedUnitId);
        } else if (vis === 1) {
          ctx.fillStyle = "rgba(0,0,0,0.28)";
          ctx.fillRect(px, py, tile, tile);
        }
      }
    }
    this.drawMinimap(game);
  }

  private drawCity(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    tile: number,
    owner: number | null,
    dim: boolean,
    occupied: boolean,
  ): void {
    const color = owner === null || owner < 0 ? "#c5c9d1" : PLAYER_COLORS[owner] ?? "#c5c9d1";
    ctx.fillStyle = dim ? shade(color, 0.55) : color;
    if (occupied) {
      const s = Math.max(6, tile * 0.28);
      ctx.fillRect(px + 2, py + 2, s, s);
      ctx.strokeStyle = "#0b1220";
      ctx.strokeRect(px + 2.5, py + 2.5, s - 1, s - 1);
      return;
    }
    const s = Math.max(8, tile * 0.5);
    const ox = px + (tile - s) / 2;
    const oy = py + (tile - s) / 2;
    ctx.fillRect(ox, oy, s, s);
    ctx.strokeStyle = "#0b1220";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + 0.5, oy + 0.5, s - 1, s - 1);
    ctx.fillStyle = "#0b1220";
    ctx.fillRect(ox + s * 0.35, oy - 2, s * 0.3, 3);
  }

  private drawUnit(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    tile: number,
    type: string,
    owner: number,
    hp: number,
    selected: boolean,
  ): void {
    const color = PLAYER_COLORS[owner] ?? "#fff";
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px + tile / 2, py + tile / 2, tile * 0.36, 0, Math.PI * 2);
    ctx.fill();
    if (selected) {
      ctx.strokeStyle = "#fff7c2";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = "#081018";
    ctx.font = `bold ${Math.max(10, Math.floor(tile * 0.48))}px "Courier New", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(type, px + tile / 2, py + tile / 2 + 0.5);
    if (hp > 1) {
      ctx.fillStyle = "#f8fafc";
      ctx.font = `${Math.max(8, Math.floor(tile * 0.28))}px monospace`;
      ctx.fillText(String(hp), px + tile - 5, py + 6);
    }
  }

  private drawMinimap(game: Game): void {
    const ctx = this.miniCtx;
    const w = this.miniCanvas.width;
    const h = this.miniCanvas.height;
    ctx.fillStyle = "#05070c";
    ctx.fillRect(0, 0, w, h);
    const sx = w / game.cols;
    const sy = h / game.rows;
    for (let y = 0; y < game.rows; y++) {
      for (let x = 0; x < game.cols; x++) {
        const vis = game.visibilityFor(0, x, y);
        if (vis === 0) continue;
        const mem = game.memory[y]![x]!;
        ctx.fillStyle = mem.terrain === "water" ? (vis === 2 ? "#2b6cb0" : "#1a365d") : vis === 2 ? "#48a044" : "#2f6b32";
        ctx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy));
        if (mem.cityId !== null && mem.cityOwner !== null) {
          ctx.fillStyle = mem.cityOwner < 0 ? "#e5e7eb" : PLAYER_COLORS[mem.cityOwner] ?? "#fff";
          ctx.fillRect(x * sx, y * sy, Math.max(2, sx), Math.max(2, sy));
        }
      }
    }
    for (const unit of game.unitsOnBoard()) {
      if (unit.owner !== 0 && game.visibilityFor(0, unit.x, unit.y) < 2) continue;
      ctx.fillStyle = PLAYER_COLORS[unit.owner] ?? "#fff";
      ctx.fillRect(unit.x * sx, unit.y * sy, Math.max(2, sx), Math.max(2, sy));
    }
    ctx.strokeStyle = "#f8e7a0";
    ctx.strokeRect(
      (this.camera.x / this.camera.tile) * sx,
      (this.camera.y / this.camera.tile) * sy,
      (this.mapCanvas.clientWidth / this.camera.tile) * sx,
      (this.mapCanvas.clientHeight / this.camera.tile) * sy,
    );
  }
}

function shade(hex: string, factor: number): string {
  const n = hex.replace("#", "");
  const r = Math.round(parseInt(n.slice(0, 2), 16) * factor);
  const g = Math.round(parseInt(n.slice(2, 4), 16) * factor);
  const b = Math.round(parseInt(n.slice(4, 6), 16) * factor);
  return `rgb(${r},${g},${b})`;
}

export function unitSummary(game: Game): string {
  const unit = game.selectedUnit();
  if (!unit) return "Keine Einheit gewählt";
  const def = defOf(unit.type);
  const fuel = unit.type === "F" ? ` · Treibstoff ${unit.fuel}/${def.fuelMax}` : "";
  const cargo = def.cargoCapacity ? ` · Ladung ${unit.cargo.length}/${def.cargoCapacity}` : "";
  return `${def.name} (${unit.type})  HP ${unit.hp}/${def.maxHp}  Bew ${unit.movesLeft}/${def.moves}${fuel}${cargo}`;
}
