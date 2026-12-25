export type GameMode = "ai" | "local2p" | "online";
export type Difficulty = "easy" | "normal" | "hard";
export type Seat = 1 | 2;
export type Locale = "zh" | "en";
export type OrientationPref = "auto" | "landscape" | "portrait";
export type ViewOrientation = "landscape" | "portrait";

export type GamePhase =
  | "start"
  | "waiting"
  | "countdown"
  | "playing"
  | "goal"
  | "paused"
  | "gameover";

export type EmoteId = "nice" | "fire" | "whoa" | "gg";

export interface Vec2 {
  x: number;
  y: number;
}

export interface MalletState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirY: number;
  hitPulse: number;
}

export interface PuckState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  angle: number;
  lastHitSeat: Seat | null;
  lastHitTime: number;
  lastWallTime: number;
  wallBouncesSinceHit: number;
  stuckTimer: number;
  squash: number;
  squashAngle: number;
}

export interface MatchStats {
  p1Goals: number;
  p2Goals: number;
  p1Points: number;
  p2Points: number;
  p1Streak: number;
  p2Streak: number;
  p1Saves: number;
  p2Saves: number;
  p1PowerShots: number;
  p2PowerShots: number;
  p1BankGoals: number;
  p2BankGoals: number;
  rally: number;
  bestRally: number;
  maxSpeedKmh: number;
  elapsedSec: number;
}

export interface PhysicsWorld {
  puck: PuckState;
  p1: MalletState;
  p2: MalletState;
  stats: MatchStats;
  simTime: number;
  lastHitFxTime: [number, number];
  lastWallFxTime: number;
  lastPostFxTime: number;
  serveSeat: Seat | null;
}

export type RailSide = "left" | "right" | "top" | "bottom" | "corner";

export type FxEvent =
  | {
      type: "hit";
      x: number;
      y: number;
      nx: number;
      ny: number;
      seat: Seat;
      speed: number;
      intensity: number;
      power: boolean;
      save: boolean;
      rally: number;
    }
  | {
      type: "wall";
      x: number;
      y: number;
      nx: number;
      ny: number;
      side: RailSide;
      intensity: number;
      seat: Seat | null;
    }
  | {
      type: "post";
      x: number;
      y: number;
      nx: number;
      ny: number;
      intensity: number;
    }
  | {
      type: "dash";
      x: number;
      y: number;
      seat: Seat;
      dx: number;
      dy: number;
    }
  | {
      type: "drop";
      x: number;
      y: number;
    }
  | {
      type: "goal";
      scorer: Seat;
      x: number;
      y: number;
      speedKmh: number;
      isPower: boolean;
      isBank: boolean;
      isOwnGoal: boolean;
      rally: number;
      pointsAwarded: number;
      p1Goals: number;
      p2Goals: number;
    }
  | {
      type: "countdown";
      step: 3 | 2 | 1 | 0;
    }
  | {
      type: "emote";
      seat: Seat;
      emote: EmoteId;
    };

export interface ScoreBreakdown {
  playPoints: number;
  victoryBonus: number;
  marginBonus: number;
  speedBonus: number;
  shutoutBonus: number;
  multiplier: number;
  total: number;
}

export interface ScoreEntry {
  id: string;
  matchKey: string;
  playerName: string;
  mode: GameMode;
  difficulty: Difficulty | null;
  score: number;
  goalsFor: number;
  goalsAgainst: number;
  won: boolean;
  maxSpeedKmh: number;
  bestRally: number;
  durationSec: number;
  createdAt: string;
}

export interface GameOverSummary {
  matchKey: string;
  mode: GameMode;
  difficulty: Difficulty | null;
  targetScore: number;
  mySeat: Seat;
  winnerSeat: Seat;
  won: boolean;
  p1Name: string;
  p2Name: string;
  p1Goals: number;
  p2Goals: number;
  myGoals: number;
  oppGoals: number;
  breakdown: ScoreBreakdown;
  maxSpeedKmh: number;
  bestRally: number;
  saves: number;
  bankGoals: number;
  durationSec: number;
  isNewLocalBest: boolean;
  localRank: number | null;
  savedToGlobal: boolean;
  reason?: "score" | "forfeit" | "disconnect";
}

export type RoomStatus =
  | "waiting"
  | "countdown"
  | "playing"
  | "goal"
  | "finished"
  | "abandoned";

export interface PublicRoomSummary {
  code: string;
  status: RoomStatus;
  isPublic: boolean;
  targetScore: number;
  hostName: string;
  guestName: string | null;
  hostScore: number;
  guestScore: number;
  createdAt: string;
}

export interface RoomMeta {
  code: string;
  status: RoomStatus;
  isPublic: boolean;
  targetScore: number;
  hostName: string;
  guestName: string | null;
  hostConnected: boolean;
  guestConnected: boolean;
  winnerSeat: Seat | null;
  finishReason: "score" | "forfeit" | "disconnect" | null;
  rematchVotes: { p1: boolean; p2: boolean };
  roundId: number;
  matchKeyBase: string;
  countdownValue: number;
  p1Breakdown: ScoreBreakdown | null;
  p2Breakdown: ScoreBreakdown | null;
}

export interface RoomStatePacket {
  t: number;
  seq: number;
  ack1: number;
  ack2: number;
  ackT1: number;
  ackT2: number;
  status: RoomStatus;
  cd: number;
  px: number;
  py: number;
  pvx: number;
  pvy: number;
  pa: number;
  plh: Seat | null;
  m1x: number;
  m1y: number;
  m1vx: number;
  m1vy: number;
  m2x: number;
  m2y: number;
  m2vx: number;
  m2vy: number;
  g1: number;
  g2: number;
  pts1: number;
  pts2: number;
  rally: number;
  bestRally: number;
  maxKmh: number;
  elapsed: number;
  s1: number;
  s2: number;
  b1: number;
  b2: number;
}

export interface AiMemory {
  targetX: number;
  targetY: number;
  rethinkTimer: number;
  aimOffset: number;
  retreatTimer: number;
  jitterSeed: number;
}

export interface ActiveGoalBanner {
  scorer: Seat;
  isMine: boolean;
  speedKmh: number;
  isPower: boolean;
  isBank: boolean;
  isOwnGoal: boolean;
  pointsAwarded: number;
  startedAt: number;
}
