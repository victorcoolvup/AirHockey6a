import {
  CORNER_R,
  EMOTE_LIST,
  FRAME_PAD,
  GOAL_DEPTH,
  GOAL_LEFT,
  GOAL_RIGHT,
  GOAL_W,
  MALLET_R,
  PALETTE,
  POST_R,
  POWER_SHOT_SPEED,
  PUCK_R,
  TABLE_H,
  TABLE_W,
  speedToKmh,
} from "./constants";
import { canonicalToView, canonicalVecToView, clamp } from "./physics";
import type {
  FxEvent,
  Locale,
  MalletState,
  PuckState,
  Seat,
  Vec2,
  ViewOrientation,
} from "./types";

const SHADOW_PAD = 48;
const MAX_PARTICLES = 460;
const MAX_RINGS = 28;
const MAX_FLASHES = 20;
const MAX_POPUPS = 16;
const TRAIL_LEN = 18;

type ParticleKind = "spark" | "shard" | "confetti";

interface Particle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  rot: number;
  vrot: number;
  drag: number;
}

interface Ring {
  active: boolean;
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
}

interface RailFlash {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
}

interface Popup {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  bg: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface TrailPoint {
  x: number;
  y: number;
  speed: number;
  seat: Seat | null;
}

export interface TableLayout {
  cssW: number;
  cssH: number;
  dpr: number;
  orientation: ViewOrientation;
  viewW: number;
  viewH: number;
  scale: number;
  originX: number; // CSS px of view (0, 0)
  originY: number;
}

export interface RenderFrameInput {
  puck: PuckState;
  p1: MalletState;
  p2: MalletState;
  viewerSeat: Seat;
  orientation: ViewOrientation;
  showHomeHint: boolean;
  showPuck: boolean;
  isAttract: boolean;
  locale: Locale;
  dt: number;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

export class ArenaRenderer {
  private staticCanvas: HTMLCanvasElement | null = null;
  private staticKey = "";
  private layout: TableLayout = {
    cssW: 1,
    cssH: 1,
    dpr: 1,
    orientation: "landscape",
    viewW: TABLE_H,
    viewH: TABLE_W,
    scale: 1,
    originX: 0,
    originY: 0,
  };

  private particles: Particle[] = [];
  private particleCursor = 0;
  private rings: Ring[] = [];
  private ringCursor = 0;
  private flashes: RailFlash[] = [];
  private flashCursor = 0;
  private popups: Popup[] = [];
  private popupCursor = 0;
  private trail: TrailPoint[] = [];

  private shakeTrauma = 0;
  private shakeDirX = 0;
  private shakeDirY = 0;
  private shakeTime = 0;
  private goalFlashLife = 0;
  private goalFlashHome = true; // true if home scored (flash away goal)
  private puckDropAnim = 0;
  private clock = 0;

  constructor() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        kind: "spark",
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 3,
        life: 0,
        maxLife: 0.4,
        color: "#fff",
        rot: 0,
        vrot: 0,
        drag: 0.92,
      });
    }
    for (let i = 0; i < MAX_RINGS; i++) {
      this.rings.push({
        active: false,
        x: 0,
        y: 0,
        r: 10,
        maxR: 60,
        life: 0,
        maxLife: 0.3,
        color: "#fff",
        width: 3,
      });
    }
    for (let i = 0; i < MAX_FLASHES; i++) {
      this.flashes.push({
        active: false,
        x: 0,
        y: 0,
        radius: 80,
        life: 0,
        maxLife: 0.35,
        color: "#00B8FF",
      });
    }
    for (let i = 0; i < MAX_POPUPS; i++) {
      this.popups.push({
        active: false,
        x: 0,
        y: 0,
        vy: -40,
        text: "",
        color: "#fff",
        bg: "rgba(15,23,42,0.85)",
        life: 0,
        maxLife: 0.9,
        scale: 1,
      });
    }
  }

  public getLayout(): TableLayout {
    return this.layout;
  }

  public clearTrail(): void {
    this.trail.length = 0;
  }

  public resetFx(): void {
    this.trail.length = 0;
    this.shakeTrauma = 0;
    this.goalFlashLife = 0;
    for (const p of this.particles) p.active = false;
    for (const r of this.rings) r.active = false;
    for (const f of this.flashes) f.active = false;
    for (const pop of this.popups) pop.active = false;
  }

  public triggerPuckDrop(cx: number, cy: number): void {
    this.puckDropAnim = 1;
    this.clearTrail();
    this.spawnRing(cx, cy, PUCK_R * 0.8, PUCK_R * 3.1, 0.42, PALETTE.puckRim, 3.5);
  }

  public resize(
    canvas: HTMLCanvasElement,
    cssW: number,
    cssH: number,
    orientation: ViewOrientation
  ): TableLayout {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const viewW = orientation === "portrait" ? TABLE_W : TABLE_H;
    const viewH = orientation === "portrait" ? TABLE_H : TABLE_W;
    const totalW = viewW + FRAME_PAD * 2;
    const totalH = viewH + FRAME_PAD * 2;

    const padX = cssW < 520 ? 10 : 28;
    const padY = cssH < 640 ? 10 : 18;
    const availW = Math.max(120, cssW - padX * 2);
    const availH = Math.max(120, cssH - padY * 2);
    const scale = Math.min(availW / totalW, availH / totalH);

    const originX = (cssW - viewW * scale) / 2;
    const originY = (cssH - viewH * scale) / 2;

    this.layout = {
      cssW,
      cssH,
      dpr,
      orientation,
      viewW,
      viewH,
      scale,
      originX,
      originY,
    };

    const key = `${orientation}:${Math.round(scale * dpr * 1000)}`;
    if (key !== this.staticKey) {
      this.staticKey = key;
      this.buildStaticTable(orientation, viewW, viewH, scale * dpr);
    }

    return this.layout;
  }

  public screenToView(clientX: number, clientY: number, rect: DOMRect): Vec2 {
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    return {
      x: (lx - this.layout.originX) / this.layout.scale,
      y: (ly - this.layout.originY) / this.layout.scale,
    };
  }

  public getPanForCanonical(x: number, y: number, viewerSeat: Seat): number {
    const v = canonicalToView(x, y, viewerSeat, this.layout.orientation);
    return clamp((v.x / this.layout.viewW) * 2 - 1, -0.85, 0.85);
  }

  private seatColor(seat: Seat | null, viewerSeat: Seat): {
    primary: string;
    bright: string;
    dark: string;
  } {
    if (seat === null) {
      return {
        primary: PALETTE.puckRim,
        bright: PALETTE.puckRimHot,
        dark: "#92400E",
      };
    }
    const isHome = seat === viewerSeat;
    return isHome
      ? { primary: PALETTE.p1Primary, bright: PALETTE.p1Bright, dark: PALETTE.p1Dark }
      : { primary: PALETTE.p2Primary, bright: PALETTE.p2Bright, dark: PALETTE.p2Dark };
  }

  private spawnParticle(
    kind: ParticleKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    maxLife: number,
    color: string,
    drag = 0.94
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.color = color;
    p.rot = Math.random() * Math.PI * 2;
    p.vrot = (Math.random() - 0.5) * 14;
    p.drag = drag;
  }

  private spawnRing(
    x: number,
    y: number,
    r: number,
    maxR: number,
    maxLife: number,
    color: string,
    width: number
  ): void {
    const ring = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;
    ring.active = true;
    ring.x = x;
    ring.y = y;
    ring.r = r;
    ring.maxR = maxR;
    ring.life = maxLife;
    ring.maxLife = maxLife;
    ring.color = color;
    ring.width = width;
  }

  private spawnFlash(
    x: number,
    y: number,
    radius: number,
    maxLife: number,
    color: string
  ): void {
    const f = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % MAX_FLASHES;
    f.active = true;
    f.x = x;
    f.y = y;
    f.radius = radius;
    f.life = maxLife;
    f.maxLife = maxLife;
    f.color = color;
  }

  private spawnPopup(
    x: number,
    y: number,
    text: string,
    color: string,
    bg = "rgba(15, 23, 42, 0.88)",
    maxLife = 0.95,
    scale = 1
  ): void {
    const pop = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % MAX_POPUPS;
    pop.active = true;
    pop.x = clamp(x, 78, TABLE_W - 78);
    pop.y = clamp(y, 85, TABLE_H - 85);
    pop.vy = -44;
    pop.text = text;
    pop.color = color;
    pop.bg = bg;
    pop.life = maxLife;
    pop.maxLife = maxLife;
    pop.scale = scale;
  }

  public addShake(amount: number, dirX = 0, dirY = 0): void {
    this.shakeTrauma = clamp(this.shakeTrauma + amount, 0, 1.15);
    this.shakeDirX = this.shakeDirX * 0.4 + dirX * amount * 0.9;
    this.shakeDirY = this.shakeDirY * 0.4 + dirY * amount * 0.9;
  }

  public emitFx(
    event: FxEvent,
    viewerSeat: Seat,
    locale: Locale,
    isAttract = false
  ): void {
    const shakeScale = isAttract ? 0.2 : 1;

    if (event.type === "hit") {
      const col = this.seatColor(event.seat, viewerSeat);
      const count = Math.round(7 + event.intensity * (event.power ? 22 : 13));
      const baseAngle = Math.atan2(event.ny, event.nx);
      for (let i = 0; i < count; i++) {
        const spread = (Math.random() - 0.5) * 2.15;
        const ang = baseAngle + spread;
        const spd = (110 + Math.random() * 420) * (0.45 + event.intensity * 0.85);
        const color =
          i % 3 === 0
            ? event.power
              ? PALETTE.puckRimHot
              : PALETTE.puckRim
            : i % 2 === 0
              ? col.bright
              : col.primary;
        this.spawnParticle(
          i % 4 === 0 ? "shard" : "spark",
          event.x,
          event.y,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          2.2 + Math.random() * (event.power ? 4.2 : 2.8),
          0.22 + Math.random() * 0.24,
          color,
          0.91
        );
      }

      this.spawnRing(
        event.x,
        event.y,
        10,
        event.power ? 98 : 34 + event.intensity * 36,
        event.power ? 0.34 : 0.24,
        event.power ? PALETTE.puckRim : col.bright,
        event.power ? 4.5 : 2.8
      );

      if (event.power) {
        this.spawnRing(event.x, event.y, 14, 62, 0.24, col.primary, 3);
      }

      const vDir = canonicalVecToView(
        event.nx,
        event.ny,
        viewerSeat,
        this.layout.orientation
      );
      this.addShake(
        (event.power ? 0.58 : event.intensity * 0.3) * shakeScale,
        vDir.x,
        vDir.y
      );

      if (!isAttract) {
        if (event.save) {
          this.spawnPopup(
            event.x,
            event.y,
            locale === "zh" ? "神撲救! +100" : "SAVE! +100",
            "#38BDF8",
            "rgba(15, 23, 42, 0.9)",
            0.95,
            1.05
          );
        } else if (event.power) {
          const kmh = speedToKmh(event.speed);
          this.spawnPopup(
            event.x,
            event.y,
            `${kmh} KM/H`,
            "#FDE047",
            "rgba(15, 23, 42, 0.88)",
            0.78,
            0.96
          );
        } else if (event.rally >= 6 && event.rally % 4 === 2) {
          this.spawnPopup(
            event.x,
            event.y,
            `RALLY ×${event.rally}`,
            "#FFFFFF",
            "rgba(15, 23, 42, 0.84)",
            0.72,
            0.9
          );
        }
      }
    } else if (event.type === "wall") {
      const col = this.seatColor(event.seat, viewerSeat);
      const count = Math.round(4 + event.intensity * 10);
      const baseAngle = Math.atan2(event.ny, event.nx);
      for (let i = 0; i < count; i++) {
        const ang = baseAngle + (Math.random() - 0.5) * 1.9;
        const spd = (80 + Math.random() * 260) * (0.4 + event.intensity * 0.7);
        this.spawnParticle(
          i % 2 === 0 ? "spark" : "shard",
          event.x + event.nx * 3,
          event.y + event.ny * 3,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          2 + Math.random() * 2.5,
          0.18 + Math.random() * 0.2,
          i % 3 === 0 ? "#FFFFFF" : col.bright,
          0.9
        );
      }
      this.spawnFlash(
        event.x,
        event.y,
        75 + event.intensity * 110,
        0.28 + event.intensity * 0.14,
        col.bright
      );
      if (event.intensity > 0.32) {
        const vDir = canonicalVecToView(
          event.nx,
          event.ny,
          viewerSeat,
          this.layout.orientation
        );
        this.addShake(event.intensity * 0.22 * shakeScale, vDir.x, vDir.y);
      }
    } else if (event.type === "post") {
      const count = Math.round(12 + event.intensity * 16);
      const baseAngle = Math.atan2(event.ny, event.nx);
      for (let i = 0; i < count; i++) {
        const ang = baseAngle + (Math.random() - 0.5) * 2.5;
        const spd = 140 + Math.random() * 440;
        this.spawnParticle(
          "spark",
          event.x,
          event.y,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          2.6 + Math.random() * 3.4,
          0.25 + Math.random() * 0.25,
          i % 2 === 0 ? "#FDE047" : "#FFFFFF",
          0.92
        );
      }
      this.spawnRing(event.x, event.y, 6, 72, 0.3, "#FDE047", 3.5);
      this.spawnFlash(event.x, event.y, 130, 0.38, "#FBBF24");
      this.addShake(0.42 * event.intensity * shakeScale, 0, 0);
      if (!isAttract && event.intensity > 0.45) {
        this.spawnPopup(event.x, event.y, "PING!", "#FDE047", "rgba(15,23,42,0.88)", 0.65, 0.92);
      }
    } else if (event.type === "dash") {
      const col = this.seatColor(event.seat, viewerSeat);
      this.spawnRing(event.x, event.y, MALLET_R * 0.85, MALLET_R * 1.9, 0.26, col.bright, 3);
      for (let i = 0; i < 10; i++) {
        const ang = Math.atan2(-event.dy, -event.dx) + (Math.random() - 0.5) * 1.1;
        const spd = 120 + Math.random() * 240;
        this.spawnParticle(
          "shard",
          event.x,
          event.y,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          2.5 + Math.random() * 2.5,
          0.22 + Math.random() * 0.14,
          i % 2 === 0 ? col.bright : "#FFFFFF",
          0.9
        );
      }
    } else if (event.type === "drop") {
      this.triggerPuckDrop(event.x, event.y);
    } else if (event.type === "goal") {
      const isHome = event.scorer === viewerSeat;
      const col = this.seatColor(event.scorer, viewerSeat);
      this.goalFlashLife = 1;
      this.goalFlashHome = isHome;
      this.clearTrail();

      const inwardY = event.scorer === 1 ? 1 : -1;
      const confettiColors = [col.primary, col.bright, "#F59E0B", "#FDE047", "#FFFFFF", "#0F172A"];
      const count = isAttract ? 36 : 78;
      for (let i = 0; i < count; i++) {
        const ang =
          Math.atan2(inwardY, 0) + (Math.random() - 0.5) * 1.95;
        const spd = 180 + Math.random() * 680;
        const kind: ParticleKind = i % 3 === 0 ? "spark" : "confetti";
        this.spawnParticle(
          kind,
          event.x + (Math.random() - 0.5) * 90,
          event.y + inwardY * 6,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd,
          kind === "confetti" ? 5 + Math.random() * 5.5 : 3 + Math.random() * 3.5,
          0.65 + Math.random() * 0.65,
          confettiColors[i % confettiColors.length],
          kind === "confetti" ? 0.96 : 0.93
        );
      }

      this.spawnRing(event.x, event.y, 18, 280, 0.58, col.bright, 7);
      this.spawnRing(event.x, event.y, 10, 190, 0.42, "#FDE047", 4);
      this.spawnFlash(event.x, event.y, 290, 0.72, col.bright);
      this.addShake(0.95 * shakeScale, 0, inwardY * 0.6);
    } else if (event.type === "emote") {
      const item = EMOTE_LIST.find((e) => e.id === event.emote);
      if (!item) return;
      const col = this.seatColor(event.seat, viewerSeat);
      const y = event.seat === 1 ? TABLE_H - 135 : 135;
      const x = event.seat === 1 ? TABLE_W * 0.24 : TABLE_W * 0.76;
      this.spawnPopup(
        x,
        y,
        `${item.glyph} ${item.label}`,
        "#FFFFFF",
        col.primary,
        1.45,
        1.18
      );
    }
  }

  private buildStaticTable(
    orientation: ViewOrientation,
    viewW: number,
    viewH: number,
    pxScale: number
  ): void {
    if (typeof document === "undefined") return;
    const margin = FRAME_PAD + SHADOW_PAD;
    const cw = Math.ceil((viewW + margin * 2) * pxScale);
    const ch = Math.ceil((viewH + margin * 2) * pxScale);
    const off = this.staticCanvas ?? document.createElement("canvas");
    off.width = Math.max(1, cw);
    off.height = Math.max(1, ch);
    this.staticCanvas = off;

    const ctx = off.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(pxScale, 0, 0, pxScale, margin * pxScale, margin * pxScale);

    // 1. Deep layered ambient cabinet shadow
    ctx.save();
    ctx.shadowColor = "rgba(2, 6, 16, 0.78)";
    ctx.shadowBlur = 42;
    ctx.shadowOffsetY = 18;
    roundRectPath(
      ctx,
      -FRAME_PAD,
      -FRAME_PAD,
      viewW + FRAME_PAD * 2,
      viewH + FRAME_PAD * 2,
      CORNER_R + FRAME_PAD * 0.86
    );
    ctx.fillStyle = PALETTE.frameOuter;
    ctx.fill();
    ctx.restore();

    // 2. Outer machined anodized aluminum bezel
    const bezelGrad = ctx.createLinearGradient(
      -FRAME_PAD,
      -FRAME_PAD,
      viewW + FRAME_PAD,
      viewH + FRAME_PAD
    );
    bezelGrad.addColorStop(0, "#334155");
    bezelGrad.addColorStop(0.22, "#1E293B");
    bezelGrad.addColorStop(0.55, "#141D2E");
    bezelGrad.addColorStop(0.85, "#1E293B");
    bezelGrad.addColorStop(1, "#0F172A");

    roundRectPath(
      ctx,
      -FRAME_PAD,
      -FRAME_PAD,
      viewW + FRAME_PAD * 2,
      viewH + FRAME_PAD * 2,
      CORNER_R + FRAME_PAD * 0.86
    );
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    // Outer chamfer highlight
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(226, 232, 240, 0.22)";
    ctx.stroke();

    // Subtle secondary recessed bezel groove
    roundRectPath(
      ctx,
      -FRAME_PAD + 9,
      -FRAME_PAD + 9,
      viewW + (FRAME_PAD - 9) * 2,
      viewH + (FRAME_PAD - 9) * 2,
      CORNER_R + (FRAME_PAD - 9) * 0.84
    );
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = "rgba(2, 6, 23, 0.65)";
    ctx.stroke();

    // Inner dark bumper rail lip
    roundRectPath(ctx, -7, -7, viewW + 14, viewH + 14, CORNER_R + 7);
    ctx.fillStyle = "#090E1A";
    ctx.fill();

    // 3. Machined hex-socket corner & rail bolts
    const boltOffset = FRAME_PAD * 0.56;
    const bolts: Vec2[] = [
      { x: CORNER_R + 14, y: -boltOffset },
      { x: viewW - CORNER_R - 14, y: -boltOffset },
      { x: CORNER_R + 14, y: viewH + boltOffset },
      { x: viewW - CORNER_R - 14, y: viewH + boltOffset },
      { x: -boltOffset, y: CORNER_R + 14 },
      { x: -boltOffset, y: viewH - CORNER_R - 14 },
      { x: viewW + boltOffset, y: CORNER_R + 14 },
      { x: viewW + boltOffset, y: viewH - CORNER_R - 14 },
    ];
    if (orientation === "landscape") {
      bolts.push({ x: viewW / 2, y: -boltOffset }, { x: viewW / 2, y: viewH + boltOffset });
    } else {
      bolts.push({ x: -boltOffset, y: viewH / 2 }, { x: viewW + boltOffset, y: viewH / 2 });
    }
    for (const b of bolts) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = "#0B1120";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = "#475569";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(b.x - 0.7, b.y - 0.7, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = "#94A3B8";
      ctx.fill();
    }

    // 4. Frosted Glacier-Ice playing surface (clipped)
    ctx.save();
    roundRectPath(ctx, 0, 0, viewW, viewH, CORNER_R);
    ctx.clip();

    const iceGrad = ctx.createRadialGradient(
      viewW * 0.5,
      viewH * 0.46,
      40,
      viewW * 0.5,
      viewH * 0.5,
      Math.max(viewW, viewH) * 0.68
    );
    iceGrad.addColorStop(0, PALETTE.iceCenter);
    iceGrad.addColorStop(0.62, PALETTE.iceMid);
    iceGrad.addColorStop(1, PALETTE.iceEdge);
    ctx.fillStyle = iceGrad;
    ctx.fillRect(0, 0, viewW, viewH);

    // Subtle team-tinted ice warmth at each end (Home = Cobalt, Away = Coral)
    if (orientation === "landscape") {
      const homeTint = ctx.createLinearGradient(0, 0, 260, 0);
      homeTint.addColorStop(0, "rgba(0, 110, 255, 0.065)");
      homeTint.addColorStop(1, "rgba(0, 110, 255, 0)");
      ctx.fillStyle = homeTint;
      ctx.fillRect(0, 0, 260, viewH);

      const awayTint = ctx.createLinearGradient(viewW, 0, viewW - 260, 0);
      awayTint.addColorStop(0, "rgba(255, 59, 48, 0.065)");
      awayTint.addColorStop(1, "rgba(255, 59, 48, 0)");
      ctx.fillStyle = awayTint;
      ctx.fillRect(viewW - 260, 0, 260, viewH);
    } else {
      const homeTint = ctx.createLinearGradient(0, viewH, 0, viewH - 260);
      homeTint.addColorStop(0, "rgba(0, 110, 255, 0.065)");
      homeTint.addColorStop(1, "rgba(0, 110, 255, 0)");
      ctx.fillStyle = homeTint;
      ctx.fillRect(0, viewH - 260, viewW, 260);

      const awayTint = ctx.createLinearGradient(0, 0, 0, 260);
      awayTint.addColorStop(0, "rgba(255, 59, 48, 0.065)");
      awayTint.addColorStop(1, "rgba(255, 59, 48, 0)");
      ctx.fillStyle = awayTint;
      ctx.fillRect(0, 0, viewW, 260);
    }

    // Micro-perforated air-jet dot grid
    ctx.fillStyle = PALETTE.iceHole;
    const step = 28;
    for (let x = 22; x < viewW - 14; x += step) {
      for (let y = 22; y < viewH - 14; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Rink markings
    this.drawRinkMarkings(ctx, orientation, viewW, viewH);

    // Subtle diagonal overhead specular sheen
    const sheen = ctx.createLinearGradient(0, 0, viewW * 0.85, viewH);
    sheen.addColorStop(0, "rgba(255,255,255,0.22)");
    sheen.addColorStop(0.32, "rgba(255,255,255,0.02)");
    sheen.addColorStop(0.5, "rgba(255,255,255,0.14)");
    sheen.addColorStop(0.68, "rgba(255,255,255,0)");
    sheen.addColorStop(1, "rgba(15,23,42,0.03)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, viewW, viewH);

    // Recessed inner-rail ambient occlusion shadow
    ctx.save();
    roundRectPath(ctx, -6, -6, viewW + 12, viewH + 12, CORNER_R + 6);
    ctx.lineWidth = 18;
    ctx.strokeStyle = "rgba(15, 23, 42, 0.22)";
    ctx.shadowColor = "rgba(15, 23, 42, 0.42)";
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.restore();

    ctx.restore(); // end ice clip

    // 5. Subtle dual-tone embedded LED accent strip along the inner rail
    ctx.save();
    roundRectPath(ctx, -2.5, -2.5, viewW + 5, viewH + 5, CORNER_R + 2.5);
    const ledGrad =
      orientation === "landscape"
        ? ctx.createLinearGradient(0, 0, viewW, 0)
        : ctx.createLinearGradient(0, viewH, 0, 0);
    ledGrad.addColorStop(0, "rgba(0, 184, 255, 0.85)");
    ledGrad.addColorStop(0.46, "rgba(0, 110, 255, 0.45)");
    ledGrad.addColorStop(0.5, "rgba(148, 163, 184, 0.35)");
    ledGrad.addColorStop(0.54, "rgba(255, 59, 48, 0.45)");
    ledGrad.addColorStop(1, "rgba(255, 122, 69, 0.85)");
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = ledGrad;
    ctx.stroke();
    ctx.restore();

    // 6. Recessed goal pockets & brushed-chrome goalposts
    this.drawGoalPockets(ctx, orientation, viewW, viewH);
  }

  private drawRinkMarkings(
    ctx: CanvasRenderingContext2D,
    orientation: ViewOrientation,
    viewW: number,
    viewH: number
  ): void {
    const cx = viewW / 2;
    const cy = viewH / 2;

    // Zone lines & center line
    ctx.save();
    if (orientation === "landscape") {
      // Home zone (left) & Away zone (right)
      ctx.strokeStyle = "rgba(0, 110, 255, 0.16)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 210, 0);
      ctx.lineTo(cx - 210, viewH);
      ctx.stroke();

      ctx.strokeStyle = "rgba(255, 59, 48, 0.16)";
      ctx.beginPath();
      ctx.moveTo(cx + 210, 0);
      ctx.lineTo(cx + 210, viewH);
      ctx.stroke();

      // Centerline (dashed crisp slate)
      ctx.strokeStyle = "rgba(71, 85, 105, 0.34)";
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 12]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, cy - 84);
      ctx.moveTo(cx, cy + 84);
      ctx.lineTo(cx, viewH);
      ctx.stroke();
      ctx.setLineDash([]);

      // Goalie creases
      this.drawCrease(ctx, 0, cy, -Math.PI / 2, Math.PI / 2, PALETTE.p1Line, "rgba(0,110,255,0.06)");
      this.drawCrease(ctx, viewW, cy, Math.PI / 2, Math.PI * 1.5, PALETTE.p2Line, "rgba(255,59,48,0.06)");

      // Subtle face-off spots
      const dots: Array<[number, number, string]> = [
        [200, 145, "rgba(0,110,255,0.28)"],
        [200, viewH - 145, "rgba(0,110,255,0.28)"],
        [viewW - 200, 145, "rgba(255,59,48,0.28)"],
        [viewW - 200, viewH - 145, "rgba(255,59,48,0.28)"],
      ];
      for (const [dx, dy, col] of dots) {
        this.drawFaceoffDot(ctx, dx, dy, col);
      }
    } else {
      ctx.strokeStyle = "rgba(255, 59, 48, 0.16)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, cy - 210);
      ctx.lineTo(viewW, cy - 210);
      ctx.stroke();

      ctx.strokeStyle = "rgba(0, 110, 255, 0.16)";
      ctx.beginPath();
      ctx.moveTo(0, cy + 210);
      ctx.lineTo(viewW, cy + 210);
      ctx.stroke();

      ctx.strokeStyle = "rgba(71, 85, 105, 0.34)";
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 12]);
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(cx - 84, cy);
      ctx.moveTo(cx + 84, cy);
      ctx.lineTo(viewW, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      this.drawCrease(ctx, cx, 0, 0, Math.PI, PALETTE.p2Line, "rgba(255,59,48,0.06)");
      this.drawCrease(ctx, cx, viewH, Math.PI, Math.PI * 2, PALETTE.p1Line, "rgba(0,110,255,0.06)");

      const dots: Array<[number, number, string]> = [
        [145, 200, "rgba(255,59,48,0.28)"],
        [viewW - 145, 200, "rgba(255,59,48,0.28)"],
        [145, viewH - 200, "rgba(0,110,255,0.28)"],
        [viewW - 145, viewH - 200, "rgba(0,110,255,0.28)"],
      ];
      for (const [dx, dy, col] of dots) {
        this.drawFaceoffDot(ctx, dx, dy, col);
      }
    }

    // Center face-off circle + subtle geometric emblem
    ctx.beginPath();
    ctx.arc(cx, cy, 84, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(71, 85, 105, 0.28)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 74, 0, Math.PI * 2);
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = "rgba(100, 116, 139, 0.2)";
    ctx.stroke();

    // Subtle diamond watermark inside center circle
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = "rgba(100, 116, 139, 0.16)";
    ctx.lineWidth = 2;
    ctx.strokeRect(-30, -30, 60, 60);
    ctx.restore();

    // Center wordmark
    ctx.fillStyle = "rgba(71, 85, 105, 0.2)";
    ctx.font = "700 13px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("GLACIER", cx, cy + 52);

    // Center dot
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(71, 85, 105, 0.12)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(71, 85, 105, 0.35)";
    ctx.fill();

    ctx.restore();
  }

  private drawCrease(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    start: number,
    end: number,
    stroke: string,
    fill: string
  ): void {
    const r = GOAL_W * 0.56;
    ctx.beginPath();
    ctx.arc(x, y, r, start, end);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r, start, end);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = stroke;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, r - 12, start, end);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = stroke;
    ctx.globalAlpha = 0.45;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawFaceoffDot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string
  ): void {
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.45;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  private drawGoalPockets(
    ctx: CanvasRenderingContext2D,
    orientation: ViewOrientation,
    viewW: number,
    viewH: number
  ): void {
    const drawPost = (x: number, y: number, glow: string) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, POST_R + 2.5, 0, Math.PI * 2);
      ctx.fillStyle = "#090E1A";
      ctx.fill();

      const g = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, POST_R);
      g.addColorStop(0, "#FFFFFF");
      g.addColorStop(0.55, "#CBD5E1");
      g.addColorStop(1, "#475569");
      ctx.beginPath();
      ctx.arc(x, y, POST_R, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = glow;
      ctx.stroke();
      ctx.restore();
    };

    if (orientation === "landscape") {
      // Home goal (left, x=0)
      roundRectPath(ctx, -GOAL_DEPTH + 4, GOAL_LEFT, GOAL_DEPTH - 2, GOAL_W, 10);
      ctx.fillStyle = "#04070F";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.p1Bright;
      ctx.stroke();

      // Goal line accent
      ctx.fillStyle = PALETTE.p1Primary;
      ctx.fillRect(-2, GOAL_LEFT + 2, 5, GOAL_W - 4);

      // Away goal (right, x=viewW)
      roundRectPath(ctx, viewW - 2, GOAL_LEFT, GOAL_DEPTH - 2, GOAL_W, 10);
      ctx.fillStyle = "#04070F";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.p2Bright;
      ctx.stroke();

      ctx.fillStyle = PALETTE.p2Primary;
      ctx.fillRect(viewW - 3, GOAL_LEFT + 2, 5, GOAL_W - 4);

      drawPost(0, GOAL_LEFT, PALETTE.p1Bright);
      drawPost(0, GOAL_RIGHT, PALETTE.p1Bright);
      drawPost(viewW, GOAL_LEFT, PALETTE.p2Bright);
      drawPost(viewW, GOAL_RIGHT, PALETTE.p2Bright);
    } else {
      // Away goal (top, y=0)
      roundRectPath(ctx, GOAL_LEFT, -GOAL_DEPTH + 4, GOAL_W, GOAL_DEPTH - 2, 10);
      ctx.fillStyle = "#04070F";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.p2Bright;
      ctx.stroke();

      ctx.fillStyle = PALETTE.p2Primary;
      ctx.fillRect(GOAL_LEFT + 2, -2, GOAL_W - 4, 5);

      // Home goal (bottom, y=viewH)
      roundRectPath(ctx, GOAL_LEFT, viewH - 2, GOAL_W, GOAL_DEPTH - 2, 10);
      ctx.fillStyle = "#04070F";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.p1Bright;
      ctx.stroke();

      ctx.fillStyle = PALETTE.p1Primary;
      ctx.fillRect(GOAL_LEFT + 2, viewH - 3, GOAL_W - 4, 5);

      drawPost(GOAL_LEFT, 0, PALETTE.p2Bright);
      drawPost(GOAL_RIGHT, 0, PALETTE.p2Bright);
      drawPost(GOAL_LEFT, viewH, PALETTE.p1Bright);
      drawPost(GOAL_RIGHT, viewH, PALETTE.p1Bright);
    }
  }

  public render(ctx: CanvasRenderingContext2D, input: RenderFrameInput): void {
    const { puck, p1, p2, viewerSeat, orientation, showHomeHint, showPuck, dt } =
      input;
    const safeDt = clamp(dt, 0, 0.05);
    this.clock += safeDt;
    this.puckDropAnim = Math.max(0, this.puckDropAnim - safeDt * 3.8);
    this.goalFlashLife = Math.max(0, this.goalFlashLife - safeDt * 1.15);

    // Update trail
    if (showPuck) {
      const sp = Math.hypot(puck.vx, puck.vy);
      if (sp > 140) {
        this.trail.push({
          x: puck.x,
          y: puck.y,
          speed: sp,
          seat: puck.lastHitSeat,
        });
        if (this.trail.length > TRAIL_LEN) {
          this.trail.shift();
        }
      } else if (this.trail.length > 0) {
        this.trail.shift();
      }
    }

    // Update FX pools
    this.updateFx(safeDt);

    // Screen shake offset
    let sx = 0;
    let sy = 0;
    if (this.shakeTrauma > 0.001) {
      this.shakeTime += safeDt * 52;
      const mag = this.shakeTrauma * this.shakeTrauma * 15;
      sx =
        (Math.sin(this.shakeTime * 1.3) * 0.65 + this.shakeDirX * 0.55) * mag;
      sy =
        (Math.cos(this.shakeTime * 1.7) * 0.65 + this.shakeDirY * 0.55) * mag;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - safeDt * 2.8);
      this.shakeDirX *= Math.pow(0.04, safeDt);
      this.shakeDirY *= Math.pow(0.04, safeDt);
    }

    const { cssW, cssH, dpr, viewW, viewH, scale, originX, originY } = this.layout;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Blit cached static table
    if (this.staticCanvas) {
      const margin = FRAME_PAD + SHADOW_PAD;
      const drawX = originX - margin * scale + sx;
      const drawY = originY - margin * scale + sy;
      const drawW = (viewW + margin * 2) * scale;
      const drawH = (viewH + margin * 2) * scale;
      ctx.drawImage(this.staticCanvas, drawX, drawY, drawW, drawH);
    }

    // Enter view-space transform
    ctx.save();
    ctx.translate(originX + sx, originY + sy);
    ctx.scale(scale, scale);

    // Goal floodlight wash & pulsing frame LED chase
    if (this.goalFlashLife > 0.01) {
      this.drawGoalFlash(ctx, orientation, viewW, viewH);
    }

    // Localized rail LED flashes
    this.drawRailFlashes(ctx, viewerSeat, orientation);

    // Clip dynamic rink elements (trail, rings, puck, mallets shadows) slightly generously so goals & particles shine
    ctx.save();
    roundRectPath(ctx, -GOAL_DEPTH + 4, -GOAL_DEPTH + 4, viewW + (GOAL_DEPTH - 4) * 2, viewH + (GOAL_DEPTH - 4) * 2, CORNER_R + 20);
    ctx.clip();

    // Shockwave rings
    this.drawRings(ctx, viewerSeat, orientation);

    // Puck ribbon trail
    if (showPuck && this.trail.length > 1) {
      this.drawPuckTrail(ctx, viewerSeat, orientation);
    }

    // Puck
    if (showPuck) {
      this.drawPuck(ctx, puck, viewerSeat, orientation);
    }

    // Mallets (draw home hint pulse on viewer's mallet during countdown)
    const homeMallet = viewerSeat === 1 ? p1 : p2;
    const awayMallet = viewerSeat === 1 ? p2 : p1;
    this.drawMallet(ctx, awayMallet, viewerSeat === 1 ? 2 : 1, viewerSeat, orientation, false);
    this.drawMallet(ctx, homeMallet, viewerSeat, viewerSeat, orientation, showHomeHint);

    ctx.restore();

    // Particles on top of rails for crisp arcade pop
    this.drawParticles(ctx, viewerSeat, orientation);

    // Floating kinetic popups (always upright in view space)
    this.drawPopups(ctx, viewerSeat, orientation);

    ctx.restore();
  }

  private updateFx(dt: number): void {
    const dt60 = dt * 60;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      const d = Math.pow(p.drag, dt60);
      p.vx *= d;
      p.vy *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }

    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) r.active = false;
    }

    for (let i = 0; i < MAX_FLASHES; i++) {
      const f = this.flashes[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) f.active = false;
    }

    for (let i = 0; i < MAX_POPUPS; i++) {
      const pop = this.popups[i];
      if (!pop.active) continue;
      pop.life -= dt;
      if (pop.life <= 0) pop.active = false;
    }
  }

  private drawGoalFlash(
    ctx: CanvasRenderingContext2D,
    orientation: ViewOrientation,
    viewW: number,
    viewH: number
  ): void {
    const a = this.goalFlashLife;
    const pulse = 0.65 + 0.35 * Math.sin(this.clock * 28);
    const color = this.goalFlashHome ? PALETTE.p1Bright : PALETTE.p2Bright;
    const rgba = this.goalFlashHome
      ? `rgba(0, 160, 255, ${(a * 0.32 * pulse).toFixed(3)})`
      : `rgba(255, 70, 52, ${(a * 0.32 * pulse).toFixed(3)})`;

    ctx.save();
    roundRectPath(ctx, 0, 0, viewW, viewH, CORNER_R);
    ctx.clip();

    // Floodlight pours out of the goal that was scored into
    let gx = viewW / 2;
    let gy = 0;
    if (orientation === "landscape") {
      gx = this.goalFlashHome ? viewW : 0;
      gy = viewH / 2;
    } else {
      gx = viewW / 2;
      gy = this.goalFlashHome ? 0 : viewH;
    }
    const g = ctx.createRadialGradient(gx, gy, 10, gx, gy, 440);
    g.addColorStop(0, rgba);
    g.addColorStop(
      1,
      this.goalFlashHome ? "rgba(0, 160, 255, 0)" : "rgba(255, 70, 52, 0)"
    );
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.restore();

    // Sweeping LED border chase
    ctx.save();
    roundRectPath(ctx, -3, -3, viewW + 6, viewH + 6, CORNER_R + 3);
    ctx.strokeStyle = color;
    ctx.globalAlpha = clamp(a * 0.95, 0, 1);
    ctx.lineWidth = 5.5;
    ctx.setLineDash([42, 26]);
    ctx.lineDashOffset = -this.clock * 460;
    ctx.stroke();
    ctx.restore();
  }

  private drawRailFlashes(
    ctx: CanvasRenderingContext2D,
    viewerSeat: Seat,
    orientation: ViewOrientation
  ): void {
    for (let i = 0; i < MAX_FLASHES; i++) {
      const f = this.flashes[i];
      if (!f.active) continue;
      const t = f.life / f.maxLife;
      const v = canonicalToView(f.x, f.y, viewerSeat, orientation);
      const r = f.radius * (0.7 + (1 - t) * 0.35);
      const g = ctx.createRadialGradient(v.x, v.y, 2, v.x, v.y, r);
      g.addColorStop(0, "rgba(255,255,255,0.92)");
      g.addColorStop(0.28, hexToRgba(f.color, 0.85));
      g.addColorStop(1, hexToRgba(f.color, 0));
      ctx.save();
      ctx.globalAlpha = t * t * 0.72;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(v.x, v.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawRings(
    ctx: CanvasRenderingContext2D,
    viewerSeat: Seat,
    orientation: ViewOrientation
  ): void {
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      const prog = 1 - r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - prog, 3);
      const rad = r.r + (r.maxR - r.r) * eased;
      const v = canonicalToView(r.x, r.y, viewerSeat, orientation);
      ctx.save();
      ctx.globalAlpha = (1 - prog) * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, r.width * (1 - prog * 0.65));
      ctx.beginPath();
      ctx.arc(v.x, v.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawPuckTrail(
    ctx: CanvasRenderingContext2D,
    viewerSeat: Seat,
    orientation: ViewOrientation
  ): void {
    const n = this.trail.length;
    if (n < 2) return;
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 0; i < n - 1; i++) {
      const a = this.trail[i];
      const b = this.trail[i + 1];
      if (Math.hypot(b.x - a.x, b.y - a.y) > 180) continue;
      const frac = (i + 1) / (n - 1);
      const hot = b.speed >= POWER_SHOT_SPEED;
      const speedAlpha = clamp((b.speed - 140) / 1100, 0.05, 0.55);
      const va = canonicalToView(a.x, a.y, viewerSeat, orientation);
      const vb = canonicalToView(b.x, b.y, viewerSeat, orientation);
      const width = PUCK_R * 2 * (0.2 + frac * 0.66);
      const col = hot
        ? PALETTE.puckHotGlow
        : b.seat
          ? this.seatColor(b.seat, viewerSeat).bright
          : PALETTE.puckRim;

      ctx.globalAlpha = frac * frac * speedAlpha * (hot ? 0.85 : 0.42);
      ctx.strokeStyle = col;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(va.x, va.y);
      ctx.lineTo(vb.x, vb.y);
      ctx.stroke();

      if (hot && frac > 0.35) {
        ctx.globalAlpha = frac * frac * 0.38;
        ctx.strokeStyle = PALETTE.puckRimHot;
        ctx.lineWidth = width * 0.48;
        ctx.beginPath();
        ctx.moveTo(va.x, va.y);
        ctx.lineTo(vb.x, vb.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawPuck(
    ctx: CanvasRenderingContext2D,
    puck: PuckState,
    viewerSeat: Seat,
    orientation: ViewOrientation
  ): void {
    const v = canonicalToView(puck.x, puck.y, viewerSeat, orientation);
    const speed = Math.hypot(puck.vx, puck.vy);
    const hot = clamp((speed - 820) / 620, 0, 1);
    const dropScale = 1 + this.puckDropAnim * this.puckDropAnim * 0.52;
    const dropLift = this.puckDropAnim * 18;

    ctx.save();
    ctx.translate(v.x, v.y);

    // Grounded shadow (floats slightly on air cushion)
    ctx.beginPath();
    ctx.arc(2.5 + dropLift * 0.35, 5.5 + dropLift * 0.7, PUCK_R * (1.02 + this.puckDropAnim * 0.15), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(15, 23, 42, ${(0.28 - this.puckDropAnim * 0.12).toFixed(3)})`;
    ctx.fill();

    // Hot velocity halo
    if (hot > 0.05) {
      const hg = ctx.createRadialGradient(0, 0, PUCK_R * 0.6, 0, 0, PUCK_R * (1.5 + hot * 0.45));
      hg.addColorStop(0, `rgba(255, 130, 0, ${(hot * 0.55).toFixed(3)})`);
      hg.addColorStop(1, "rgba(255, 130, 0, 0)");
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(0, 0, PUCK_R * (1.5 + hot * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }

    // Apply drop scale + impact squash-and-stretch
    ctx.scale(dropScale, dropScale);
    if (puck.squash > 0.005) {
      const sqVec = canonicalVecToView(
        Math.cos(puck.squashAngle),
        Math.sin(puck.squashAngle),
        viewerSeat,
        orientation
      );
      const ang = Math.atan2(sqVec.y, sqVec.x);
      ctx.rotate(ang);
      ctx.scale(1 - puck.squash * 0.55, 1 + puck.squash * 0.45);
      ctx.rotate(-ang);
    }

    // Outer energized amber-gold bevel rim
    ctx.beginPath();
    ctx.arc(0, 0, PUCK_R, 0, Math.PI * 2);
    ctx.fillStyle = hot > 0.45 ? PALETTE.puckRimHot : PALETTE.puckRim;
    ctx.fill();

    // Crisp dark edge outline for max readability on white ice
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#0F172A";
    ctx.stroke();

    // Obsidian-graphite body
    const bodyGrad = ctx.createRadialGradient(-6, -6, 2, 0, 0, PUCK_R - 3.5);
    bodyGrad.addColorStop(0, "#334155");
    bodyGrad.addColorStop(0.55, "#111827");
    bodyGrad.addColorStop(1, "#090D16");
    ctx.beginPath();
    ctx.arc(0, 0, PUCK_R - 4.2, 0, Math.PI * 2);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Rotating inner precision ring + 3 tick marks to convey spin
    ctx.save();
    ctx.rotate(puck.angle);
    ctx.strokeStyle = hot > 0.45 ? "rgba(253, 224, 71, 0.78)" : "rgba(245, 158, 11, 0.55)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, PUCK_R * 0.48, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (PUCK_R * 0.48), Math.sin(a) * (PUCK_R * 0.48));
      ctx.lineTo(Math.cos(a) * (PUCK_R * 0.72), Math.sin(a) * (PUCK_R * 0.72));
      ctx.stroke();
    }
    ctx.restore();

    // Center glossy specular pip
    ctx.beginPath();
    ctx.arc(-5, -6, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
    ctx.fill();

    ctx.restore();
  }

  private drawMallet(
    ctx: CanvasRenderingContext2D,
    mallet: MalletState,
    seat: Seat,
    viewerSeat: Seat,
    orientation: ViewOrientation,
    showHomeHint: boolean
  ): void {
    const v = canonicalToView(mallet.x, mallet.y, viewerSeat, orientation);
    const col = this.seatColor(seat, viewerSeat);
    const pulseScale = 1 + mallet.hitPulse * 0.095 + (mallet.dashTimer > 0 ? 0.06 : 0);

    ctx.save();
    ctx.translate(v.x, v.y);

    // Friendly pulsing ring around your own mallet during countdown
    if (showHomeHint) {
      const p = (this.clock * 1.9) % 1;
      ctx.beginPath();
      ctx.arc(0, 0, MALLET_R + 8 + p * 26, 0, Math.PI * 2);
      ctx.strokeStyle = col.bright;
      ctx.globalAlpha = (1 - p) * 0.85;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Subtle dash cooldown arc (only when recharging on home mallet)
    if (seat === viewerSeat && mallet.dashCooldown > 0.01) {
      const ready = clamp(1 - mallet.dashCooldown / 0.85, 0, 1);
      ctx.beginPath();
      ctx.arc(0, 0, MALLET_R + 6, -Math.PI / 2, -Math.PI / 2 + ready * Math.PI * 2);
      ctx.strokeStyle = col.bright;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.scale(pulseScale, pulseScale);

    // Soft grounded shadow
    ctx.beginPath();
    ctx.arc(3, 8, MALLET_R * 1.03, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
    ctx.fill();

    // Subtle colored under-glow (flares on strike / dash)
    const glowAlpha = 0.16 + mallet.hitPulse * 0.42 + (mallet.dashTimer > 0 ? 0.35 : 0);
    const ug = ctx.createRadialGradient(0, 0, MALLET_R * 0.6, 0, 0, MALLET_R * 1.38);
    ug.addColorStop(0, hexToRgba(col.bright, 0.9));
    ug.addColorStop(1, hexToRgba(col.bright, 0));
    ctx.save();
    ctx.globalAlpha = glowAlpha;
    ctx.fillStyle = ug;
    ctx.beginPath();
    ctx.arc(0, 0, MALLET_R * 1.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Outer crisp dark-rimmed bumper skirt
    ctx.beginPath();
    ctx.arc(0, 0, MALLET_R, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = col.dark;
    ctx.stroke();

    // Main anodized acrylic striker disc
    const discGrad = ctx.createRadialGradient(-12, -14, 4, 0, 0, MALLET_R - 3);
    discGrad.addColorStop(0, col.bright);
    discGrad.addColorStop(0.55, col.primary);
    discGrad.addColorStop(1, col.dark);
    ctx.beginPath();
    ctx.arc(0, 0, MALLET_R - 3.6, 0, Math.PI * 2);
    ctx.fillStyle = discGrad;
    ctx.fill();

    // Recessed finger-well groove
    ctx.beginPath();
    ctx.arc(0, 0, MALLET_R * 0.68, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(9, 14, 26, 0.28)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
    ctx.stroke();

    // Subtle parallax offset on elevated dome knob
    const kx = clamp((v.x - this.layout.viewW / 2) * 0.004, -2.2, 2.2);
    const ky = clamp((v.y - this.layout.viewH / 2) * 0.004, -2.2, 2.2) - 1.5;

    // Knob shadow
    ctx.beginPath();
    ctx.arc(kx + 2, ky + 4.5, MALLET_R * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(9, 14, 26, 0.36)";
    ctx.fill();

    // Knob dome
    const knobGrad = ctx.createRadialGradient(
      kx - 6,
      ky - 7,
      2,
      kx,
      ky,
      MALLET_R * 0.46
    );
    knobGrad.addColorStop(0, "#FFFFFF");
    knobGrad.addColorStop(0.28, col.bright);
    knobGrad.addColorStop(0.75, col.primary);
    knobGrad.addColorStop(1, col.dark);
    ctx.beginPath();
    ctx.arc(kx, ky, MALLET_R * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = knobGrad;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
    ctx.stroke();

    // Crisp glossy arc highlight on knob
    ctx.beginPath();
    ctx.arc(kx, ky, MALLET_R * 0.3, Math.PI * 1.1, Math.PI * 1.68);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.stroke();

    // Hit-flash white rim overlay
    if (mallet.hitPulse > 0.05) {
      ctx.beginPath();
      ctx.arc(0, 0, MALLET_R - 1, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${(mallet.hitPulse * 0.9).toFixed(3)})`;
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    viewerSeat: Seat,
    orientation: ViewOrientation
  ): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const t = clamp(p.life / p.maxLife, 0, 1);
      const v = canonicalToView(p.x, p.y, viewerSeat, orientation);
      ctx.save();
      ctx.globalAlpha = t < 0.35 ? t / 0.35 : 1;
      ctx.fillStyle = p.color;

      if (p.kind === "spark") {
        const vv = canonicalVecToView(p.vx, p.vy, viewerSeat, orientation);
        const ang = Math.atan2(vv.y, vv.x);
        const len = Math.max(p.size * 1.6, Math.hypot(vv.x, vv.y) * 0.036);
        ctx.translate(v.x, v.y);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.roundRect(-len * 0.5, -p.size * 0.45, len, p.size * 0.9, p.size * 0.45);
        ctx.fill();
      } else if (p.kind === "shard") {
        ctx.translate(v.x, v.y);
        ctx.rotate(p.rot);
        const s = p.size * (0.5 + t * 0.6);
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.65, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.65, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        // Tumbling confetti
        ctx.translate(v.x, v.y);
        ctx.rotate(p.rot);
        const flip = Math.cos(p.rot * 1.8);
        ctx.fillRect(-p.size * 0.65, -p.size * 0.38 * flip, p.size * 1.3, Math.max(2, Math.abs(p.size * 0.76 * flip)));
      }
      ctx.restore();
    }
  }

  private drawPopups(
    ctx: CanvasRenderingContext2D,
    viewerSeat: Seat,
    orientation: ViewOrientation
  ): void {
    for (let i = 0; i < MAX_POPUPS; i++) {
      const pop = this.popups[i];
      if (!pop.active) continue;
      const prog = 1 - pop.life / pop.maxLife;
      const v = canonicalToView(pop.x, pop.y, viewerSeat, orientation);
      const lift = prog * 36;
      const alpha = prog < 0.14 ? prog / 0.14 : prog > 0.7 ? (1 - prog) / 0.3 : 1;
      const bounce = prog < 0.16 ? 0.7 + (prog / 0.16) * 0.42 : 1.0;

      ctx.save();
      ctx.translate(v.x, v.y - lift);
      ctx.scale(pop.scale * bounce, pop.scale * bounce);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.font = "800 17px 'Space Grotesk', 'Noto Sans TC', system-ui, -apple-system, sans-serif";
      const metrics = ctx.measureText(pop.text);
      const pw = metrics.width + 22;
      const ph = 30;
      roundRectPath(ctx, -pw / 2, -ph / 2, pw, ph, 15);
      ctx.fillStyle = pop.bg;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.stroke();

      ctx.fillStyle = pop.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pop.text, 0, 1);
      ctx.restore();
    }
  }
}
