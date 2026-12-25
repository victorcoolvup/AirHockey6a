import type { Difficulty, EmoteId, GameMode } from "./types";

// Canonical physics world (portrait: P1 bottom, P2 top)
export const TABLE_W = 600;
export const TABLE_H = 1000;
export const HALF_W = TABLE_W / 2;
export const HALF_H = TABLE_H / 2;

export const CORNER_R = 78;
export const GOAL_W = 248;
export const GOAL_LEFT = (TABLE_W - GOAL_W) / 2; // 176
export const GOAL_RIGHT = (TABLE_W + GOAL_W) / 2; // 424
export const GOAL_DEPTH = 34;
export const POST_R = 7;

export const PUCK_R = 24;
export const MALLET_R = 42;
export const MALLET_MARGIN = 4;

// Outer visual frame padding in canonical units
export const FRAME_PAD = 36;

// Physics tuning
export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;
export const MAX_PUCK_SPEED = 1660;
export const MIN_PUCK_SPEED = 6;
export const MAX_MALLET_SPEED = 6000;
export const MAX_MALLET_STRIKE_SPEED = 2050;
export const PUCK_DAMPING_PER_SEC = 0.82; // crisp low-friction air cushion
export const WALL_RESTITUTION = 0.9;
export const POST_RESTITUTION = 0.86;
export const MALLET_RESTITUTION = 0.92;
export const POWER_SHOT_SPEED = 1040;
export const SPEED_TO_KMH = 0.104;

// Keyboard control tuning
export const KEY_MAX_SPEED = 1380;
export const KEY_ACCEL = 18000;
export const KEY_DECEL = 16000;
export const DASH_SPEED = 2250;
export const DASH_DURATION = 0.11;
export const DASH_COOLDOWN = 0.78;

// Match pacing
export const TARGET_SCORE_OPTIONS = [3, 5, 7] as const;
export const DEFAULT_TARGET_SCORE = 7;
export const COUNTDOWN_STEP_SEC = 0.42; // snappy 1.26s total 3-2-1-GO
export const GOAL_CELEBRATION_SEC = 1.25;

// Default spawn coordinates
export const P1_SPAWN = { x: HALF_W, y: TABLE_H - 155 };
export const P2_SPAWN = { x: HALF_W, y: 155 };
export const SERVE_OFFSET_Y = 175;

// Scoring multipliers
export const DIFFICULTY_MULTIPLIER: Record<Difficulty, number> = {
  easy: 0.85,
  normal: 1.25,
  hard: 1.8,
};

export const MODE_MULTIPLIER: Record<GameMode, number> = {
  ai: 1.0,
  local2p: 1.0,
  online: 1.6,
};

export const AI_CONFIG: Record<
  Difficulty,
  {
    maxSpeed: number;
    attackSpeed: number;
    reactionSec: number;
    aimJitter: number;
    predictBounces: boolean;
    aggressionY: number;
    defenseY: number;
    errorChance: number;
    trackBlend: number;
  }
> = {
  easy: {
    maxSpeed: 380,
    attackSpeed: 580,
    reactionSec: 0.24,
    aimJitter: 96,
    predictBounces: false,
    aggressionY: 350,
    defenseY: 142,
    errorChance: 0.3,
    trackBlend: 6.5,
  },
  normal: {
    maxSpeed: 560,
    attackSpeed: 880,
    reactionSec: 0.15,
    aimJitter: 58,
    predictBounces: false,
    aggressionY: 420,
    defenseY: 128,
    errorChance: 0.16,
    trackBlend: 10,
  },
  hard: {
    maxSpeed: 820,
    attackSpeed: 1260,
    reactionSec: 0.075,
    aimJitter: 24,
    predictBounces: true,
    aggressionY: 450,
    defenseY: 112,
    errorChance: 0.06,
    trackBlend: 15,
  },
};

// Cohesive "Glacier Rink" palette
export const PALETTE = {
  // Surround & frame
  bgDeep: "#090F1C",
  frameOuter: "#0F172A",
  frameMid: "#1E293B",
  frameHighlight: "#475569",
  frameInner: "#0B1120",
  bolt: "#64748B",

  // Frosted glacier ice surface
  iceCenter: "#F7FBFF",
  iceMid: "#ECF3FA",
  iceEdge: "#DCE8F3",
  iceHole: "rgba(100, 128, 160, 0.19)",
  iceLineSubtle: "rgba(148, 163, 184, 0.45)",

  // Seat 1 (Home / Cobalt-Cyan)
  p1Primary: "#006EFF",
  p1Bright: "#00B8FF",
  p1Dark: "#003C99",
  p1Soft: "rgba(0, 110, 255, 0.22)",
  p1Line: "rgba(0, 110, 255, 0.34)",

  // Seat 2 (Opponent / Vermilion-Coral)
  p2Primary: "#FF3B30",
  p2Bright: "#FF7A45",
  p2Dark: "#9E1610",
  p2Soft: "rgba(255, 59, 48, 0.22)",
  p2Line: "rgba(255, 59, 48, 0.34)",

  // Puck (Obsidian + Amber-Gold)
  puckCore: "#0F172A",
  puckMid: "#1E293B",
  puckRim: "#F59E0B",
  puckRimHot: "#FDE047",
  puckHotGlow: "#FF6B00",

  // Accents
  gold: "#F59E0B",
  emerald: "#10B981",
  white: "#FFFFFF",
} as const;

export const EMOTE_LIST: { id: EmoteId; label: string; glyph: string }[] = [
  { id: "nice", label: "NICE!", glyph: "👍" },
  { id: "fire", label: "FIRE!", glyph: "🔥" },
  { id: "whoa", label: "WHOA!", glyph: "⚡" },
  { id: "gg", label: "GG!", glyph: "🤝" },
];

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function speedToKmh(speed: number): number {
  return Math.round(speed * SPEED_TO_KMH);
}
