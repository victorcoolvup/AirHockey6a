import {
  AI_CONFIG,
  CORNER_R,
  DIFFICULTY_MULTIPLIER,
  GOAL_LEFT,
  GOAL_RIGHT,
  HALF_H,
  HALF_W,
  MALLET_MARGIN,
  MALLET_R,
  MALLET_RESTITUTION,
  MAX_MALLET_SPEED,
  MAX_MALLET_STRIKE_SPEED,
  MAX_PUCK_SPEED,
  MIN_PUCK_SPEED,
  MODE_MULTIPLIER,
  P1_SPAWN,
  P2_SPAWN,
  POST_R,
  POST_RESTITUTION,
  POWER_SHOT_SPEED,
  PUCK_DAMPING_PER_SEC,
  PUCK_R,
  SERVE_OFFSET_Y,
  TABLE_H,
  TABLE_W,
  WALL_RESTITUTION,
  speedToKmh,
} from "./constants";
import type {
  AiMemory,
  Difficulty,
  FxEvent,
  GameMode,
  MalletState,
  MatchStats,
  PhysicsWorld,
  PuckState,
  RailSide,
  ScoreBreakdown,
  Seat,
  Vec2,
  ViewOrientation,
} from "./types";

const CORNERS: ReadonlyArray<{ cx: number; cy: number; sx: number; sy: number }> = [
  { cx: CORNER_R, cy: CORNER_R, sx: -1, sy: -1 },
  { cx: TABLE_W - CORNER_R, cy: CORNER_R, sx: 1, sy: -1 },
  { cx: CORNER_R, cy: TABLE_H - CORNER_R, sx: -1, sy: 1 },
  { cx: TABLE_W - CORNER_R, cy: TABLE_H - CORNER_R, sx: 1, sy: 1 },
];

const GOAL_POSTS: ReadonlyArray<{ x: number; y: number }> = [
  { x: GOAL_LEFT, y: 0 },
  { x: GOAL_RIGHT, y: 0 },
  { x: GOAL_LEFT, y: TABLE_H },
  { x: GOAL_RIGHT, y: TABLE_H },
];

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createMallet(seat: Seat): MalletState {
  const spawn = seat === 1 ? P1_SPAWN : P2_SPAWN;
  return {
    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashDirX: 0,
    dashDirY: 0,
    hitPulse: 0,
  };
}

export function createPuck(serveSeat: Seat | null = null): PuckState {
  const y =
    serveSeat === 1
      ? HALF_H + SERVE_OFFSET_Y
      : serveSeat === 2
        ? HALF_H - SERVE_OFFSET_Y
        : HALF_H;
  return {
    x: HALF_W,
    y,
    vx: 0,
    vy: 0,
    spin: 0,
    angle: 0,
    lastHitSeat: null,
    lastHitTime: -10,
    lastWallTime: -10,
    wallBouncesSinceHit: 0,
    stuckTimer: 0,
    squash: 0,
    squashAngle: 0,
  };
}

export function createStats(): MatchStats {
  return {
    p1Goals: 0,
    p2Goals: 0,
    p1Points: 0,
    p2Points: 0,
    p1Streak: 0,
    p2Streak: 0,
    p1Saves: 0,
    p2Saves: 0,
    p1PowerShots: 0,
    p2PowerShots: 0,
    p1BankGoals: 0,
    p2BankGoals: 0,
    rally: 0,
    bestRally: 0,
    maxSpeedKmh: 0,
    elapsedSec: 0,
  };
}

export function createWorld(serveSeat: Seat | null = null): PhysicsWorld {
  return {
    puck: createPuck(serveSeat),
    p1: createMallet(1),
    p2: createMallet(2),
    stats: createStats(),
    simTime: 0,
    lastHitFxTime: [-10, -10],
    lastWallFxTime: -10,
    lastPostFxTime: -10,
    serveSeat,
  };
}

export function resetForServe(
  world: PhysicsWorld,
  serveSeat: Seat | null,
  resetMallets = false
): void {
  world.puck = createPuck(serveSeat);
  world.serveSeat = serveSeat;
  world.stats.rally = 0;
  if (resetMallets) {
    world.p1 = createMallet(1);
    world.p2 = createMallet(2);
  } else {
    // Gently push mallets clear of the new puck drop spot
    for (const m of [world.p1, world.p2]) {
      const dx = m.x - world.puck.x;
      const dy = m.y - world.puck.y;
      const minD = MALLET_R + PUCK_R + 28;
      const d = Math.hypot(dx, dy);
      if (d < minD) {
        const seat: Seat = m === world.p1 ? 1 : 2;
        const pushY = seat === 1 ? 1 : -1;
        const clamped = clampMalletPos(
          m.x + (d > 1 ? (dx / d) * 20 : 0),
          world.puck.y + pushY * minD,
          seat
        );
        m.x = clamped.x;
        m.y = clamped.y;
        m.vx = 0;
        m.vy = 0;
      }
    }
  }
}

export function clampMalletPos(x: number, y: number, seat: Seat): Vec2 {
  const minX = MALLET_R + MALLET_MARGIN;
  const maxX = TABLE_W - MALLET_R - MALLET_MARGIN;
  const minY =
    seat === 1
      ? HALF_H + MALLET_R + MALLET_MARGIN
      : MALLET_R + MALLET_MARGIN;
  const maxY =
    seat === 1
      ? TABLE_H - MALLET_R - MALLET_MARGIN
      : HALF_H - MALLET_R - MALLET_MARGIN;

  let cx = clamp(x, minX, maxX);
  let cy = clamp(y, minY, maxY);

  // Keep inside rounded table corners
  const maxCornerDist = CORNER_R - MALLET_R - MALLET_MARGIN;
  for (const c of CORNERS) {
    const inCorner =
      (c.sx < 0 ? cx < c.cx : cx > c.cx) &&
      (c.sy < 0 ? cy < c.cy : cy > c.cy);
    if (inCorner) {
      const dx = cx - c.cx;
      const dy = cy - c.cy;
      const d = Math.hypot(dx, dy);
      if (d > maxCornerDist && d > 0.0001) {
        cx = c.cx + (dx / d) * maxCornerDist;
        cy = c.cy + (dy / d) * maxCornerDist;
      }
    }
  }

  return { x: cx, y: cy };
}

/**
 * Coordinate transforms between canonical physics space (600x1000, P1 bottom, P2 top)
 * and view space (portrait 600x1000 with viewer at bottom, or landscape 1000x600 with viewer at left).
 */
export function canonicalToView(
  x: number,
  y: number,
  viewerSeat: Seat,
  orientation: ViewOrientation
): Vec2 {
  const hx = viewerSeat === 1 ? x : TABLE_W - x;
  const hy = viewerSeat === 1 ? y : TABLE_H - y;
  if (orientation === "portrait") {
    return { x: hx, y: hy };
  }
  // Rotate 90deg clockwise: home bottom (hy=1000) -> left (vx=0)
  return { x: TABLE_H - hy, y: hx };
}

export function viewToCanonical(
  vx: number,
  vy: number,
  viewerSeat: Seat,
  orientation: ViewOrientation
): Vec2 {
  const hx = orientation === "portrait" ? vx : vy;
  const hy = orientation === "portrait" ? vy : TABLE_H - vx;
  if (viewerSeat === 1) {
    return { x: hx, y: hy };
  }
  return { x: TABLE_W - hx, y: TABLE_H - hy };
}

export function viewVecToCanonical(
  dvx: number,
  dvy: number,
  viewerSeat: Seat,
  orientation: ViewOrientation
): Vec2 {
  const dhx = orientation === "portrait" ? dvx : dvy;
  const dhy = orientation === "portrait" ? dvy : -dvx;
  return viewerSeat === 1 ? { x: dhx, y: dhy } : { x: -dhx, y: -dhy };
}

export function canonicalVecToView(
  dx: number,
  dy: number,
  viewerSeat: Seat,
  orientation: ViewOrientation
): Vec2 {
  const dhx = viewerSeat === 1 ? dx : -dx;
  const dhy = viewerSeat === 1 ? dy : -dy;
  return orientation === "portrait"
    ? { x: dhx, y: dhy }
    : { x: -dhy, y: dhx };
}

function clampSpeed(vx: number, vy: number, maxSpeed: number): Vec2 {
  const sp = Math.hypot(vx, vy);
  if (sp > maxSpeed && sp > 0.0001) {
    const s = maxSpeed / sp;
    return { x: vx * s, y: vy * s };
  }
  return { x: vx, y: vy };
}

function resolveMalletTarget(
  mallet: MalletState,
  target: Vec2 | null,
  seat: Seat,
  dt: number,
  maxSpeed = MAX_MALLET_SPEED
): { startX: number; startY: number; endX: number; endY: number; vx: number; vy: number } {
  const startX = mallet.x;
  const startY = mallet.y;
  if (!target || dt <= 0) {
    return { startX, startY, endX: startX, endY: startY, vx: 0, vy: 0 };
  }
  const desired = clampMalletPos(target.x, target.y, seat);
  const dx = desired.x - startX;
  const dy = desired.y - startY;
  const dist = Math.hypot(dx, dy);
  const maxStep = maxSpeed * dt;
  let endX = desired.x;
  let endY = desired.y;
  if (Number.isFinite(maxStep) && dist > maxStep && dist > 0.0001) {
    endX = startX + (dx / dist) * maxStep;
    endY = startY + (dy / dist) * maxStep;
  }
  const clampedEnd = clampMalletPos(endX, endY, seat);
  const vx = (clampedEnd.x - startX) / dt;
  const vy = (clampedEnd.y - startY) / dt;
  return { startX, startY, endX: clampedEnd.x, endY: clampedEnd.y, vx, vy };
}

export interface StepResult {
  events: FxEvent[];
  goalScorer: Seat | null;
}

export function stepPhysics(
  world: PhysicsWorld,
  p1Target: Vec2 | null,
  p2Target: Vec2 | null,
  dt: number,
  options?: {
    simulatePuck?: boolean;
    p1MaxSpeed?: number;
    p2MaxSpeed?: number;
    trackElapsed?: boolean;
    antiStuck?: boolean;
  }
): StepResult {
  const events: FxEvent[] = [];
  if (dt <= 0) return { events, goalScorer: null };

  const simulatePuck = options?.simulatePuck ?? true;
  const trackElapsed = options?.trackElapsed ?? true;
  const antiStuck = options?.antiStuck ?? true;

  world.simTime += dt;
  if (simulatePuck && trackElapsed) {
    world.stats.elapsedSec += dt;
  }

  // Decay cosmetic timers
  world.p1.hitPulse = Math.max(0, world.p1.hitPulse - dt * 5.2);
  world.p2.hitPulse = Math.max(0, world.p2.hitPulse - dt * 5.2);
  world.p1.dashCooldown = Math.max(0, world.p1.dashCooldown - dt);
  world.p2.dashCooldown = Math.max(0, world.p2.dashCooldown - dt);
  world.p1.dashTimer = Math.max(0, world.p1.dashTimer - dt);
  world.p2.dashTimer = Math.max(0, world.p2.dashTimer - dt);
  world.puck.squash = Math.max(0, world.puck.squash - dt * 6.5);

  const m1Move = resolveMalletTarget(
    world.p1,
    p1Target,
    1,
    dt,
    options?.p1MaxSpeed ?? MAX_MALLET_SPEED
  );
  const m2Move = resolveMalletTarget(
    world.p2,
    p2Target,
    2,
    dt,
    options?.p2MaxSpeed ?? MAX_MALLET_SPEED
  );

  if (!simulatePuck) {
    world.p1.x = m1Move.endX;
    world.p1.y = m1Move.endY;
    world.p1.vx = m1Move.vx;
    world.p1.vy = m1Move.vy;
    world.p2.x = m2Move.endX;
    world.p2.y = m2Move.endY;
    world.p2.vx = m2Move.vx;
    world.p2.vy = m2Move.vy;
    return { events, goalScorer: null };
  }

  const puck = world.puck;
  const maxEntitySpeed = Math.max(
    Math.hypot(puck.vx, puck.vy),
    Math.hypot(m1Move.vx, m1Move.vy),
    Math.hypot(m2Move.vx, m2Move.vy)
  );
  const subSteps = clamp(Math.ceil((maxEntitySpeed * dt) / (PUCK_R * 0.28)), 2, 32);
  const subDt = dt / subSteps;
  const damping = Math.pow(PUCK_DAMPING_PER_SEC, subDt);

  let goalScorer: Seat | null = null;

  for (let i = 1; i <= subSteps; i++) {
    const alpha = i / subSteps;
    world.p1.x = m1Move.startX + (m1Move.endX - m1Move.startX) * alpha;
    world.p1.y = m1Move.startY + (m1Move.endY - m1Move.startY) * alpha;
    world.p1.vx = m1Move.vx;
    world.p1.vy = m1Move.vy;

    world.p2.x = m2Move.startX + (m2Move.endX - m2Move.startX) * alpha;
    world.p2.y = m2Move.startY + (m2Move.endY - m2Move.startY) * alpha;
    world.p2.vx = m2Move.vx;
    world.p2.vy = m2Move.vy;

    // Integrate puck with subtle air-cushion damping
    puck.vx *= damping;
    puck.vy *= damping;
    puck.x += puck.vx * subDt;
    puck.y += puck.vy * subDt;
    puck.angle += puck.spin * subDt;
    puck.spin *= Math.pow(0.45, subDt);

    // Mallet collisions
    collideMalletPuck(world, world.p1, 1, events);
    collideMalletPuck(world, world.p2, 2, events);

    // Goalpost collisions
    collideGoalPosts(world, events);

    // Wall & rounded-corner collisions
    collideWalls(world, events);

    // Anti-pin pass: if puck was squeezed between mallet and rail, slide it free
    resolvePin(puck, world.p1);
    resolvePin(puck, world.p2);

    // Check goal crossing
    if (puck.y < -PUCK_R * 0.62 && puck.x > GOAL_LEFT && puck.x < GOAL_RIGHT) {
      goalScorer = 1;
      break;
    }
    if (
      puck.y > TABLE_H + PUCK_R * 0.62 &&
      puck.x > GOAL_LEFT &&
      puck.x < GOAL_RIGHT
    ) {
      goalScorer = 2;
      break;
    }
  }

  // Ensure mallets finish at end of step
  world.p1.x = m1Move.endX;
  world.p1.y = m1Move.endY;
  world.p2.x = m2Move.endX;
  world.p2.y = m2Move.endY;

  // Clamp tiny drift and track peak speed
  const speed = Math.hypot(puck.vx, puck.vy);
  if (speed < MIN_PUCK_SPEED) {
    puck.vx = 0;
    puck.vy = 0;
  } else {
    const kmh = speedToKmh(speed);
    if (kmh > world.stats.maxSpeedKmh) {
      world.stats.maxSpeedKmh = kmh;
    }
  }

  // Gentle air-jet nudge if puck gets completely stalled right on the dead centerline or deep corner
  if (antiStuck && !goalScorer) {
    const inCornerZone =
      (puck.x < CORNER_R + 10 || puck.x > TABLE_W - CORNER_R - 10) &&
      (puck.y < CORNER_R + 10 || puck.y > TABLE_H - CORNER_R - 10);
    const onDeadCenter =
      Math.abs(puck.y - HALF_H) < 14 &&
      (puck.x < PUCK_R + 18 || puck.x > TABLE_W - PUCK_R - 18);
    if (speed < 28 && (inCornerZone || onDeadCenter)) {
      puck.stuckTimer += dt;
      if (puck.stuckTimer > 1.35) {
        const toCenterX = HALF_W - puck.x;
        const toCenterY = HALF_H - puck.y;
        const d = Math.hypot(toCenterX, toCenterY) || 1;
        puck.vx += (toCenterX / d) * 190;
        puck.vy += (toCenterY / d) * 140;
        puck.stuckTimer = 0;
      }
    } else {
      puck.stuckTimer = Math.max(0, puck.stuckTimer - dt * 2);
    }
  }

  if (goalScorer) {
    const goalSpeed = Math.hypot(puck.vx, puck.vy);
    const speedKmh = Math.max(speedToKmh(goalSpeed), 42);
    const isOwnGoal = puck.lastHitSeat !== null && puck.lastHitSeat !== goalScorer;
    const isPower = !isOwnGoal && goalSpeed >= POWER_SHOT_SPEED;
    const isBank =
      !isOwnGoal &&
      puck.wallBouncesSinceHit >= 1 &&
      world.simTime - puck.lastWallTime < 2.3;
    const rally = world.stats.rally;

    let streak = 1;
    if (goalScorer === 1) {
      world.stats.p1Goals += 1;
      world.stats.p1Streak += 1;
      world.stats.p2Streak = 0;
      streak = world.stats.p1Streak;
      if (isBank) world.stats.p1BankGoals += 1;
    } else {
      world.stats.p2Goals += 1;
      world.stats.p2Streak += 1;
      world.stats.p1Streak = 0;
      streak = world.stats.p2Streak;
      if (isBank) world.stats.p2BankGoals += 1;
    }

    const pointsAwarded = isOwnGoal
      ? 800
      : 1000 +
        (isPower ? 350 : 0) +
        (isBank ? 400 : 0) +
        Math.min(rally, 30) * 75 +
        Math.max(0, streak - 1) * 250;

    if (goalScorer === 1) {
      world.stats.p1Points += pointsAwarded;
    } else {
      world.stats.p2Points += pointsAwarded;
    }

    events.push({
      type: "goal",
      scorer: goalScorer,
      x: clamp(puck.x, GOAL_LEFT + 18, GOAL_RIGHT - 18),
      y: goalScorer === 1 ? 0 : TABLE_H,
      speedKmh,
      isPower,
      isBank,
      isOwnGoal,
      rally,
      pointsAwarded,
      p1Goals: world.stats.p1Goals,
      p2Goals: world.stats.p2Goals,
    });
  }

  return { events, goalScorer };
}

function collideMalletPuck(
  world: PhysicsWorld,
  mallet: MalletState,
  seat: Seat,
  events: FxEvent[]
): void {
  const puck = world.puck;
  const dx = puck.x - mallet.x;
  const dy = puck.y - mallet.y;
  const minDist = MALLET_R + PUCK_R;
  const distSq = dx * dx + dy * dy;
  if (distSq >= minDist * minDist) return;

  const dist = Math.sqrt(distSq);
  const nx = dist > 0.0001 ? dx / dist : 0;
  const ny = dist > 0.0001 ? dy / dist : seat === 1 ? -1 : 1;

  // Detect save before altering puck velocity
  const wasThreat =
    seat === 1
      ? puck.vy > 440 &&
        puck.y > TABLE_H - 270 &&
        puck.x > GOAL_LEFT - 42 &&
        puck.x < GOAL_RIGHT + 42
      : puck.vy < -440 &&
        puck.y < 270 &&
        puck.x > GOAL_LEFT - 42 &&
        puck.x < GOAL_RIGHT + 42;

  // Push puck out of mallet
  const overlap = minDist - dist;
  puck.x += nx * (overlap + 0.35);
  puck.y += ny * (overlap + 0.35);

  // Cap effective strike velocity so instant 1:1 mouse/touch tracking stays crisp without erratic impulses
  const strikeVel = clampSpeed(mallet.vx, mallet.vy, MAX_MALLET_STRIKE_SPEED);
  const rvx = puck.vx - strikeVel.x;
  const rvy = puck.vy - strikeVel.y;
  const relNormal = rvx * nx + rvy * ny;

  if (relNormal < 0) {
    const malletToward = Math.max(0, strikeVel.x * nx + strikeVel.y * ny);
    const strikeBoost = malletToward > 120 ? 1.12 : 1.0;
    const impulse = -(1 + MALLET_RESTITUTION) * relNormal * strikeBoost;
    puck.vx += nx * impulse;
    puck.vy += ny * impulse;

    // Subtle tangential "english" from sweeping mallet
    const tx = -ny;
    const ty = nx;
    const malletTan = strikeVel.x * tx + strikeVel.y * ty;
    puck.vx += tx * malletTan * 0.08;
    puck.vy += ty * malletTan * 0.08;
    puck.spin = clamp(puck.spin + malletTan * 0.018, -22, 22);

    // Ensure a crisp minimum pop when actively touching a resting puck
    const newSpeed = Math.hypot(puck.vx, puck.vy);
    if (newSpeed < 120 && malletToward > 25) {
      puck.vx += nx * 95;
      puck.vy += ny * 95;
    }

    const clamped = clampSpeed(puck.vx, puck.vy, MAX_PUCK_SPEED);
    puck.vx = clamped.x;
    puck.vy = clamped.y;

    const finalSpeed = Math.hypot(puck.vx, puck.vy);
    const idx = seat - 1;
    if (world.simTime - world.lastHitFxTime[idx] > 0.055) {
      world.lastHitFxTime[idx] = world.simTime;
      const intensity = clamp(Math.max(-relNormal, finalSpeed * 0.65) / 1350, 0.12, 1);
      const power = finalSpeed >= POWER_SHOT_SPEED && malletToward > 220;
      const cleared = seat === 1 ? puck.vy < 80 : puck.vy > -80;
      const save = wasThreat && cleared && puck.lastHitSeat !== seat;

      if (puck.lastHitSeat !== seat || world.simTime - puck.lastHitTime > 0.25) {
        if (puck.lastHitSeat !== seat) {
          world.stats.rally += 1;
          if (world.stats.rally > world.stats.bestRally) {
            world.stats.bestRally = world.stats.rally;
          }
        }
        const hitPts = 25 + (power ? 50 : 0) + (save ? 100 : 0);
        if (seat === 1) {
          world.stats.p1Points += hitPts;
          if (power) world.stats.p1PowerShots += 1;
          if (save) world.stats.p1Saves += 1;
        } else {
          world.stats.p2Points += hitPts;
          if (power) world.stats.p2PowerShots += 1;
          if (save) world.stats.p2Saves += 1;
        }
      }

      puck.lastHitSeat = seat;
      puck.lastHitTime = world.simTime;
      puck.wallBouncesSinceHit = 0;
      mallet.hitPulse = Math.max(mallet.hitPulse, clamp(intensity * 1.15, 0.3, 1));
      puck.squash = Math.max(puck.squash, clamp(intensity * 0.32, 0.06, 0.3));
      puck.squashAngle = Math.atan2(ny, nx);

      events.push({
        type: "hit",
        x: mallet.x + nx * MALLET_R,
        y: mallet.y + ny * MALLET_R,
        nx,
        ny,
        seat,
        speed: finalSpeed,
        intensity,
        power,
        save,
        rally: world.stats.rally,
      });
    }
  }
}

function collideGoalPosts(world: PhysicsWorld, events: FxEvent[]): void {
  const puck = world.puck;
  const minDist = PUCK_R + POST_R;
  for (const post of GOAL_POSTS) {
    const dx = puck.x - post.x;
    const dy = puck.y - post.y;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist) continue;

    const dist = Math.sqrt(distSq) || 0.001;
    const nx = dx / dist;
    const ny = dy / dist;
    puck.x = post.x + nx * (minDist + 0.2);
    puck.y = post.y + ny * (minDist + 0.2);

    const vn = puck.vx * nx + puck.vy * ny;
    if (vn < 0) {
      puck.vx -= (1 + POST_RESTITUTION) * vn * nx;
      puck.vy -= (1 + POST_RESTITUTION) * vn * ny;
      puck.spin = clamp(puck.spin + (puck.vx * -ny + puck.vy * nx) * 0.015, -24, 24);
      const intensity = clamp(-vn / 1200, 0.15, 1);
      puck.squash = Math.max(puck.squash, intensity * 0.24);
      puck.squashAngle = Math.atan2(ny, nx);
      if (world.simTime - world.lastPostFxTime > 0.05) {
        world.lastPostFxTime = world.simTime;
        events.push({
          type: "post",
          x: post.x + nx * POST_R,
          y: post.y + ny * POST_R,
          nx,
          ny,
          intensity,
        });
      }
    }
  }
}

function emitWall(
  world: PhysicsWorld,
  events: FxEvent[],
  x: number,
  y: number,
  nx: number,
  ny: number,
  side: RailSide,
  impactSpeed: number
): void {
  if (impactSpeed < 55) return;
  const puck = world.puck;
  if (side === "left" || side === "right" || side === "corner") {
    puck.wallBouncesSinceHit += 1;
    puck.lastWallTime = world.simTime;
  }
  const intensity = clamp(impactSpeed / 1250, 0.1, 1);
  puck.squash = Math.max(puck.squash, intensity * 0.2);
  puck.squashAngle = Math.atan2(ny, nx);
  if (world.simTime - world.lastWallFxTime > 0.04) {
    world.lastWallFxTime = world.simTime;
    events.push({
      type: "wall",
      x,
      y,
      nx,
      ny,
      side,
      intensity,
      seat: puck.lastHitSeat,
    });
  }
}

function collideWalls(world: PhysicsWorld, events: FxEvent[]): void {
  const puck = world.puck;

  // Rounded corners first
  const maxCornerDist = CORNER_R - PUCK_R;
  for (const c of CORNERS) {
    const inCorner =
      (c.sx < 0 ? puck.x < c.cx : puck.x > c.cx) &&
      (c.sy < 0 ? puck.y < c.cy : puck.y > c.cy);
    if (inCorner) {
      const dx = puck.x - c.cx;
      const dy = puck.y - c.cy;
      const d = Math.hypot(dx, dy);
      if (d > maxCornerDist && d > 0.0001) {
        // Inward normal
        const nx = -dx / d;
        const ny = -dy / d;
        puck.x = c.cx - nx * maxCornerDist;
        puck.y = c.cy - ny * maxCornerDist;
        const vn = puck.vx * nx + puck.vy * ny;
        if (vn < 0) {
          puck.vx -= (1 + WALL_RESTITUTION) * vn * nx;
          puck.vy -= (1 + WALL_RESTITUTION) * vn * ny;
          emitWall(
            world,
            events,
            c.cx - nx * CORNER_R,
            c.cy - ny * CORNER_R,
            nx,
            ny,
            "corner",
            -vn
          );
        }
      }
      return;
    }
  }

  // Left & right rails
  if (puck.x < PUCK_R) {
    puck.x = PUCK_R;
    if (puck.vx < 0) {
      const impact = -puck.vx;
      puck.vx = impact * WALL_RESTITUTION;
      emitWall(world, events, 0, puck.y, 1, 0, "left", impact);
    }
  } else if (puck.x > TABLE_W - PUCK_R) {
    puck.x = TABLE_W - PUCK_R;
    if (puck.vx > 0) {
      const impact = puck.vx;
      puck.vx = -impact * WALL_RESTITUTION;
      emitWall(world, events, TABLE_W, puck.y, -1, 0, "right", impact);
    }
  }

  // Top & bottom rails (open inside goal mouth)
  const inGoalMouth = puck.x > GOAL_LEFT && puck.x < GOAL_RIGHT;
  if (!inGoalMouth) {
    if (puck.y < PUCK_R) {
      puck.y = PUCK_R;
      if (puck.vy < 0) {
        const impact = -puck.vy;
        puck.vy = impact * WALL_RESTITUTION;
        emitWall(world, events, puck.x, 0, 0, 1, "top", impact);
      }
    } else if (puck.y > TABLE_H - PUCK_R) {
      puck.y = TABLE_H - PUCK_R;
      if (puck.vy > 0) {
        const impact = puck.vy;
        puck.vy = -impact * WALL_RESTITUTION;
        emitWall(world, events, puck.x, TABLE_H, 0, -1, "bottom", impact);
      }
    }
  } else if (puck.y < 0 || puck.y > TABLE_H) {
    // Keep inside recessed goal pocket side walls
    const pocketMin = GOAL_LEFT + POST_R + PUCK_R * 0.85;
    const pocketMax = GOAL_RIGHT - POST_R - PUCK_R * 0.85;
    if (puck.x < pocketMin) {
      puck.x = pocketMin;
      puck.vx = Math.abs(puck.vx) * 0.5;
    } else if (puck.x > pocketMax) {
      puck.x = pocketMax;
      puck.vx = -Math.abs(puck.vx) * 0.5;
    }
  }
}

function resolvePin(puck: PuckState, mallet: MalletState): void {
  const dx = puck.x - mallet.x;
  const dy = puck.y - mallet.y;
  const minDist = MALLET_R + PUCK_R;
  const d = Math.hypot(dx, dy);
  if (d >= minDist - 1.5) return;

  // Slide puck along vector perpendicular to mallet->puck that points toward table center
  const nx = d > 0.001 ? dx / d : 0;
  const ny = d > 0.001 ? dy / d : 1;
  let tx = -ny;
  let ty = nx;
  const toCx = HALF_W - puck.x;
  const toCy = HALF_H - puck.y;
  if (tx * toCx + ty * toCy < 0) {
    tx = -tx;
    ty = -ty;
  }
  const push = minDist - d + 2;
  puck.x = clamp(puck.x + tx * push * 0.85, PUCK_R, TABLE_W - PUCK_R);
  const inGoal = puck.x > GOAL_LEFT + 10 && puck.x < GOAL_RIGHT - 10;
  if (!inGoal) {
    puck.y = clamp(puck.y + ty * push * 0.85, PUCK_R, TABLE_H - PUCK_R);
  }
  puck.vx += tx * 160;
  puck.vy += ty * 160;
  const clamped = clampSpeed(puck.vx, puck.vy, MAX_PUCK_SPEED);
  puck.vx = clamped.x;
  puck.vy = clamped.y;
}

export function createAiMemory(_seat: Seat): AiMemory {
  // Stored in mirrored seat-2 local frame (own goal at y = 0)
  return {
    targetX: P2_SPAWN.x,
    targetY: P2_SPAWN.y,
    rethinkTimer: 0,
    aimOffset: 0,
    retreatTimer: 0,
    jitterSeed: Math.random() * 100,
  };
}

function predictPuckX(
  px: number,
  py: number,
  vx: number,
  vy: number,
  targetY: number,
  allowBounce: boolean
): number {
  if (Math.abs(vy) < 20) return px;
  const t = (targetY - py) / vy;
  if (t <= 0 || t > 1.4) return px;
  let x = px + vx * t;
  const minX = PUCK_R;
  const maxX = TABLE_W - PUCK_R;
  const span = maxX - minX;
  if (!allowBounce) {
    return clamp(x, minX, maxX);
  }
  // Fold reflections cleanly
  let rel = x - minX;
  let bounces = 0;
  while ((rel < 0 || rel > span) && bounces < 3) {
    if (rel < 0) rel = -rel;
    if (rel > span) rel = 2 * span - rel;
    bounces++;
  }
  x = minX + clamp(rel, 0, span);
  return x;
}

/**
 * Computes the next AI mallet target and max speed for either seat 2 (top) or seat 1 (bottom, used in attract mode).
 */
export function computeAiStep(
  world: PhysicsWorld,
  seat: Seat,
  difficulty: Difficulty,
  memory: AiMemory,
  dt: number
): { target: Vec2; maxSpeed: number } {
  const cfg = AI_CONFIG[difficulty];
  // Mirror into seat-2 local frame (own goal at y=0, opponent at y=TABLE_H)
  const flip = seat === 1;
  const px = flip ? TABLE_W - world.puck.x : world.puck.x;
  const py = flip ? TABLE_H - world.puck.y : world.puck.y;
  const pvx = flip ? -world.puck.vx : world.puck.vx;
  const pvy = flip ? -world.puck.vy : world.puck.vy;
  const me = seat === 1 ? world.p1 : world.p2;
  const mx = flip ? TABLE_W - me.x : me.x;
  const my = flip ? TABLE_H - me.y : me.y;

  memory.rethinkTimer -= dt;
  memory.retreatTimer = Math.max(0, memory.retreatTimer - dt);

  if (memory.rethinkTimer <= 0) {
    memory.rethinkTimer = cfg.reactionSec * (0.8 + Math.random() * 0.45);
    const wideError = Math.random() < cfg.errorChance ? 2.1 : 1;
    memory.aimOffset = (Math.random() * 2 - 1) * cfg.aimJitter * wideError;
  }

  let tx = HALF_W;
  let ty = cfg.defenseY;
  let speed = cfg.maxSpeed;

  const puckSpeed = Math.hypot(pvx, pvy);
  const puckInMyHalf = py < HALF_H + 14;
  const puckComingFast = pvy < -180;

  if (memory.retreatTimer > 0) {
    tx = clamp(px * 0.55 + HALF_W * 0.45, GOAL_LEFT + 10, GOAL_RIGHT - 10);
    ty = cfg.defenseY;
    speed = cfg.maxSpeed * 0.9;
  } else if (puckInMyHalf && py < my + 6 && Math.abs(px - mx) < MALLET_R + PUCK_R + 40) {
    // Puck is behind or right beside AI — circle safely around the outside to avoid own-goal!
    const goRight = px < HALF_W;
    tx = clamp(px + (goRight ? 92 : -92), MALLET_R + 18, TABLE_W - MALLET_R - 18);
    ty = Math.max(MALLET_R + 8, py - 58);
    if (py < 82) {
      // Puck hugging own back wall: sweep laterally from goal-side outward
      tx = px < HALF_W ? Math.max(px + 20, GOAL_LEFT - 12) : Math.min(px - 20, GOAL_RIGHT + 12);
      ty = Math.max(MALLET_R + 8, py - 10);
    }
    speed = cfg.maxSpeed * 1.02;
  } else if (puckInMyHalf && py <= cfg.aggressionY && (!puckComingFast || py > 195)) {
    // Attack! Line up behind puck aiming for open corners or spicy bank shots
    const opp = seat === 1 ? world.p2 : world.p1;
    const oppX = flip ? TABLE_W - opp.x : opp.x;
    const openSide = oppX > HALF_W ? -1 : 1;
    const wantBank = Math.sin(world.simTime * 2.3 + memory.jitterSeed) > 0.55;
    const goalAimX = wantBank
      ? openSide < 0
        ? -HALF_W * 0.35
        : TABLE_W + HALF_W * 0.35
      : HALF_W + openSide * 86 + memory.aimOffset * 0.4;
    const dirX = goalAimX - px;
    const dirY = TABLE_H - py;
    const len = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / len;
    const uy = dirY / len;

    const lead = clamp(puckSpeed * 0.045, 0, 36);
    const predX = px + (puckSpeed > 1 ? (pvx / puckSpeed) * lead : 0);
    const predY = py + (puckSpeed > 1 ? (pvy / puckSpeed) * lead : 0);

    const distToPuck = Math.hypot(predX - mx, predY - my);
    if (distToPuck < 145 && my < predY - 8) {
      // Drive straight through the puck for a punchy shot
      tx = predX + ux * 36;
      ty = predY + uy * 48;
      speed = cfg.attackSpeed;
      if (distToPuck < MALLET_R + PUCK_R + 10 && pvy > 260) {
        memory.retreatTimer = 0.22;
      }
    } else {
      // Position behind the puck along the shot line
      tx = predX - ux * 46 + memory.aimOffset * 0.25;
      ty = Math.max(MALLET_R + 10, predY - uy * 52);
      speed = cfg.maxSpeed * 1.05;
    }
  } else if (puckComingFast) {
    // Intercept incoming shot near defensive crease (with human-like reaction lag & aim error)
    const interceptY = clamp(cfg.defenseY + 24, 96, 195);
    const predX = predictPuckX(px, py, pvx, pvy, interceptY, cfg.predictBounces);
    tx = clamp(predX + memory.aimOffset * 0.85, GOAL_LEFT - 24, GOAL_RIGHT + 24);
    ty = interceptY;
    speed = cfg.maxSpeed * 0.96;
  } else {
    // Calm active patrol mirroring puck slightly
    const sway = Math.sin(world.simTime * 2.1 + memory.jitterSeed) * 42;
    tx = clamp(
      HALF_W + (px - HALF_W) * 0.48 + sway,
      GOAL_LEFT + 8,
      GOAL_RIGHT - 8
    );
    ty = cfg.defenseY + Math.cos(world.simTime * 1.6 + memory.jitterSeed) * 18;
    speed = cfg.maxSpeed * 0.72;
  }

  // Smooth toward target with difficulty-appropriate reaction responsiveness
  const blend = clamp(dt * cfg.trackBlend, 0, 1);
  memory.targetX += (tx - memory.targetX) * blend;
  memory.targetY += (ty - memory.targetY) * blend;

  const outX = flip ? TABLE_W - memory.targetX : memory.targetX;
  const outY = flip ? TABLE_H - memory.targetY : memory.targetY;
  return {
    target: clampMalletPos(outX, outY, seat),
    maxSpeed: speed,
  };
}

export function computeScoreBreakdown(params: {
  playPoints: number;
  myGoals: number;
  oppGoals: number;
  won: boolean;
  durationSec: number;
  mode: GameMode;
  difficulty: Difficulty | null;
}): ScoreBreakdown {
  const { playPoints, myGoals, oppGoals, won, durationSec, mode, difficulty } =
    params;
  const multiplier =
    mode === "ai"
      ? DIFFICULTY_MULTIPLIER[difficulty ?? "normal"]
      : MODE_MULTIPLIER[mode];

  const victoryBonus = won ? Math.round(2000 * multiplier) : 0;
  const marginBonus = won ? Math.max(0, myGoals - oppGoals) * 400 : 0;
  const speedBonus =
    won && myGoals >= 3
      ? Math.round(Math.max(0, 180 - Math.min(durationSec, 180)) * 14)
      : 0;
  const shutoutBonus = won && oppGoals === 0 && myGoals >= 3 ? 1500 : 0;
  const scaledPlay = Math.round(playPoints * (mode === "ai" ? 0.75 + multiplier * 0.25 : 1));
  const total = Math.max(
    0,
    scaledPlay + victoryBonus + marginBonus + speedBonus + shutoutBonus
  );

  return {
    playPoints: scaledPlay,
    victoryBonus,
    marginBonus,
    speedBonus,
    shutoutBonus,
    multiplier,
    total,
  };
}
