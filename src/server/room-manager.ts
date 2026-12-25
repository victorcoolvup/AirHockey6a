import crypto from "node:crypto";
import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { highScores, matches, rooms } from "@/db/schema";
import {
  COUNTDOWN_STEP_SEC,
  GOAL_CELEBRATION_SEC,
  MAX_MALLET_SPEED,
  ROOM_CODE_ALPHABET,
} from "@/game/constants";
import {
  clampMalletPos,
  computeScoreBreakdown,
  createWorld,
  resetForServe,
  stepPhysics,
} from "@/game/physics";
import type {
  EmoteId,
  FxEvent,
  PhysicsWorld,
  PublicRoomSummary,
  RoomMeta,
  RoomStatePacket,
  RoomStatus,
  ScoreBreakdown,
  Seat,
  Vec2,
} from "@/game/types";

type Subscriber = {
  id: string;
  seat: Seat;
  send: (event: string, data: unknown) => void;
  close: () => void;
};

interface RoomSession {
  code: string;
  status: RoomStatus;
  isPublic: boolean;
  targetScore: number;
  hostName: string;
  hostToken: string;
  guestName: string | null;
  guestToken: string | null;
  world: PhysicsWorld;
  p1Target: Vec2 | null;
  p2Target: Vec2 | null;
  ack1: number;
  ack2: number;
  ackT1: number;
  ackT2: number;
  seq: number;
  roundId: number;
  matchKeyBase: string;
  winnerSeat: Seat | null;
  finishReason: "score" | "forfeit" | "disconnect" | null;
  p1Breakdown: ScoreBreakdown | null;
  p2Breakdown: ScoreBreakdown | null;
  rematchVotes: { p1: boolean; p2: boolean };
  phaseTimer: number;
  lastCountdownStep: number;
  nextServeSeat: Seat | null;
  lastTickAt: number;
  lastBroadcastAt: number;
  lastHeartbeatAt: number;
  lastActivityAt: number;
  hostDisconnectedAt: number | null;
  guestDisconnectedAt: number | null;
  lastEmoteAt: [number, number];
  subscribers: Map<string, Subscriber>;
  timer: ReturnType<typeof setInterval> | null;
  createdAt: Date;
  persistedRoundId: number;
}

const TICK_MS = 16; // ~60Hz authoritative physics
const BROADCAST_MS = 22; // ~45Hz SSE state snapshots for tighter online sync
const HEARTBEAT_MS = 5000;
const DISCONNECT_GRACE_MS = 18000;
const WAITING_TTL_MS = 10 * 60 * 1000;
const FINISHED_TTL_MS = 3 * 60 * 1000;

const globalForRooms = globalThis as typeof globalThis & {
  __glacierRooms?: Map<string, RoomSession>;
  __glacierCleanupTimer?: ReturnType<typeof setInterval>;
};

function getStore(): Map<string, RoomSession> {
  if (!globalForRooms.__glacierRooms) {
    globalForRooms.__glacierRooms = new Map();
  }
  if (!globalForRooms.__glacierCleanupTimer) {
    globalForRooms.__glacierCleanupTimer = setInterval(() => {
      cleanupIdleRooms();
    }, 30_000);
    // Do not prevent Node shutdown
    globalForRooms.__glacierCleanupTimer.unref?.();
  }
  return globalForRooms.__glacierRooms;
}

function safeTokenEqual(a: string | null, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

function generateCode(): string {
  const bytes = crypto.randomBytes(4);
  let out = "";
  for (let i = 0; i < 4; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function isSeatConnected(session: RoomSession, seat: Seat): boolean {
  for (const sub of session.subscribers.values()) {
    if (sub.seat === seat) return true;
  }
  return false;
}

export function buildRoomMeta(session: RoomSession): RoomMeta {
  return {
    code: session.code,
    status: session.status,
    isPublic: session.isPublic,
    targetScore: session.targetScore,
    hostName: session.hostName,
    guestName: session.guestName,
    hostConnected: isSeatConnected(session, 1),
    guestConnected: isSeatConnected(session, 2),
    winnerSeat: session.winnerSeat,
    finishReason: session.finishReason,
    rematchVotes: { ...session.rematchVotes },
    roundId: session.roundId,
    matchKeyBase: session.matchKeyBase,
    countdownValue: session.status === "countdown" ? session.lastCountdownStep : 0,
    p1Breakdown: session.p1Breakdown,
    p2Breakdown: session.p2Breakdown,
  };
}

export function buildStatePacket(session: RoomSession): RoomStatePacket {
  const { puck, p1, p2, stats } = session.world;
  return {
    t: Date.now(),
    seq: session.seq,
    ack1: session.ack1,
    ack2: session.ack2,
    ackT1: session.ackT1,
    ackT2: session.ackT2,
    status: session.status,
    cd: session.status === "countdown" ? session.lastCountdownStep : 0,
    px: round1(puck.x),
    py: round1(puck.y),
    pvx: round1(puck.vx),
    pvy: round1(puck.vy),
    pa: Math.round(puck.angle * 100) / 100,
    plh: puck.lastHitSeat,
    m1x: round1(p1.x),
    m1y: round1(p1.y),
    m1vx: round1(p1.vx),
    m1vy: round1(p1.vy),
    m2x: round1(p2.x),
    m2y: round1(p2.y),
    m2vx: round1(p2.vx),
    m2vy: round1(p2.vy),
    g1: stats.p1Goals,
    g2: stats.p2Goals,
    pts1: stats.p1Points,
    pts2: stats.p2Points,
    rally: stats.rally,
    bestRally: stats.bestRally,
    maxKmh: stats.maxSpeedKmh,
    elapsed: Math.round(stats.elapsedSec * 10) / 10,
    s1: stats.p1Saves,
    s2: stats.p2Saves,
    b1: stats.p1BankGoals,
    b2: stats.p2BankGoals,
  };
}

function broadcast(session: RoomSession, event: string, data: unknown): void {
  for (const sub of session.subscribers.values()) {
    try {
      sub.send(event, data);
    } catch {
      // Subscriber cleanup handled by stream close
    }
  }
}

function persistRoom(session: RoomSession): void {
  const dbStatus = session.status === "goal" ? "playing" : session.status;
  db.update(rooms)
    .set({
      status: dbStatus,
      guestName: session.guestName,
      guestToken: session.guestToken,
      hostScore: session.world.stats.p1Goals,
      guestScore: session.world.stats.p2Goals,
      winnerSeat: session.winnerSeat,
      updatedAt: new Date(),
    })
    .where(eq(rooms.code, session.code))
    .catch((err) => {
      console.error("Failed to persist room:", session.code, err);
    });
}

async function persistMatchResult(session: RoomSession): Promise<void> {
  if (session.persistedRoundId === session.roundId) return;
  if (!session.winnerSeat || !session.guestName) return;
  session.persistedRoundId = session.roundId;

  const stats = session.world.stats;
  const durationSec = Math.max(1, Math.round(stats.elapsedSec));
  const p1Pts = session.p1Breakdown?.total ?? stats.p1Points;
  const p2Pts = session.p2Breakdown?.total ?? stats.p2Points;

  try {
    await db.insert(matches).values({
      roomCode: session.code,
      mode: "online",
      p1Name: session.hostName,
      p2Name: session.guestName,
      p1Goals: stats.p1Goals,
      p2Goals: stats.p2Goals,
      p1Points: p1Pts,
      p2Points: p2Pts,
      winnerSeat: session.winnerSeat,
      durationSec,
      maxSpeedKmh: stats.maxSpeedKmh,
      bestRally: stats.bestRally,
    });

    // Only add real completed matches (or matches with actual points) to global high scores
    if (session.finishReason === "score" || stats.p1Goals + stats.p2Goals > 0) {
      const entries = [
        {
          matchKey: `${session.matchKeyBase}-p1`,
          playerName: session.hostName,
          mode: "online",
          difficulty: null,
          score: p1Pts,
          goalsFor: stats.p1Goals,
          goalsAgainst: stats.p2Goals,
          won: session.winnerSeat === 1,
          maxSpeedKmh: stats.maxSpeedKmh,
          bestRally: stats.bestRally,
          durationSec,
        },
        {
          matchKey: `${session.matchKeyBase}-p2`,
          playerName: session.guestName,
          mode: "online",
          difficulty: null,
          score: p2Pts,
          goalsFor: stats.p2Goals,
          goalsAgainst: stats.p1Goals,
          won: session.winnerSeat === 2,
          maxSpeedKmh: stats.maxSpeedKmh,
          bestRally: stats.bestRally,
          durationSec,
        },
      ].filter((e) => e.score > 0);

      for (const entry of entries) {
        await db
          .insert(highScores)
          .values(entry)
          .onConflictDoNothing({ target: highScores.matchKey });
      }
    }
  } catch (err) {
    console.error("Failed to persist online match:", session.code, err);
  }
}

function startCountdown(session: RoomSession): void {
  session.roundId += 1;
  session.matchKeyBase = `online-${session.code}-${session.roundId}-${crypto.randomUUID().slice(0, 8)}`;
  const initialServe: Seat = session.roundId % 2 === 1 ? 1 : 2;
  session.world = createWorld(initialServe);
  session.p1Target = { x: session.world.p1.x, y: session.world.p1.y };
  session.p2Target = { x: session.world.p2.x, y: session.world.p2.y };
  session.winnerSeat = null;
  session.finishReason = null;
  session.p1Breakdown = null;
  session.p2Breakdown = null;
  session.rematchVotes = { p1: false, p2: false };
  session.status = "countdown";
  session.phaseTimer = COUNTDOWN_STEP_SEC * 3 + 0.45;
  session.lastCountdownStep = 3;
  session.lastActivityAt = Date.now();

  ensureLoop(session);
  broadcast(session, "meta", buildRoomMeta(session));
  broadcast(session, "fx", [
    { type: "drop", x: session.world.puck.x, y: session.world.puck.y },
    { type: "countdown", step: 3 },
  ] satisfies FxEvent[]);
  broadcast(session, "state", buildStatePacket(session));
  persistRoom(session);
}

function finishMatch(
  session: RoomSession,
  winnerSeat: Seat,
  reason: "score" | "forfeit" | "disconnect"
): void {
  if (session.status === "finished" || session.status === "abandoned") return;
  session.status = "finished";
  session.winnerSeat = winnerSeat;
  session.finishReason = reason;
  const stats = session.world.stats;
  const dur = Math.max(1, Math.round(stats.elapsedSec));

  session.p1Breakdown = computeScoreBreakdown({
    playPoints: stats.p1Points,
    myGoals: stats.p1Goals,
    oppGoals: stats.p2Goals,
    won: winnerSeat === 1 && reason === "score",
    durationSec: dur,
    mode: "online",
    difficulty: null,
  });
  session.p2Breakdown = computeScoreBreakdown({
    playPoints: stats.p2Points,
    myGoals: stats.p2Goals,
    oppGoals: stats.p1Goals,
    won: winnerSeat === 2 && reason === "score",
    durationSec: dur,
    mode: "online",
    difficulty: null,
  });

  // Give a small victory bonus if opponent forfeited after play began
  if (reason !== "score" && stats.p1Goals + stats.p2Goals > 0) {
    const wb = winnerSeat === 1 ? session.p1Breakdown : session.p2Breakdown;
    wb.victoryBonus = 1000;
    wb.total += 1000;
  }

  session.lastActivityAt = Date.now();
  broadcast(session, "state", buildStatePacket(session));
  broadcast(session, "meta", buildRoomMeta(session));
  persistRoom(session);
  void persistMatchResult(session);
}

function ensureLoop(session: RoomSession): void {
  if (session.timer) return;
  session.lastTickAt = Date.now();
  session.timer = setInterval(() => tickRoom(session), TICK_MS);
  session.timer.unref?.();
}

function stopLoop(session: RoomSession): void {
  if (session.timer) {
    clearInterval(session.timer);
    session.timer = null;
  }
}

function tickRoom(session: RoomSession): void {
  const now = Date.now();
  const dt = Math.min((now - session.lastTickAt) / 1000, 0.05);
  session.lastTickAt = now;

  // Heartbeat for SSE keep-alive
  if (now - session.lastHeartbeatAt >= HEARTBEAT_MS) {
    session.lastHeartbeatAt = now;
    broadcast(session, "ping", { t: now });
  }

  // Check disconnect grace during active match
  const isActive =
    session.status === "countdown" ||
    session.status === "playing" ||
    session.status === "goal";
  if (isActive && session.guestToken) {
    if (
      session.hostDisconnectedAt &&
      now - session.hostDisconnectedAt > DISCONNECT_GRACE_MS
    ) {
      finishMatch(session, 2, "disconnect");
      return;
    }
    if (
      session.guestDisconnectedAt &&
      now - session.guestDisconnectedAt > DISCONNECT_GRACE_MS
    ) {
      finishMatch(session, 1, "disconnect");
      return;
    }
  }

  if (session.status === "waiting" || session.status === "finished" || session.status === "abandoned") {
    if (session.subscribers.size === 0) {
      stopLoop(session);
    }
    return;
  }

  const outFx: FxEvent[] = [];

  if (session.status === "countdown") {
    session.phaseTimer -= dt;
    // Allow players to glide their mallets during countdown
    stepPhysics(session.world, session.p1Target, session.p2Target, dt, {
      simulatePuck: false,
      trackElapsed: false,
      p1MaxSpeed: MAX_MALLET_SPEED,
      p2MaxSpeed: MAX_MALLET_SPEED,
    });

    const nextStep = Math.max(0, Math.ceil(session.phaseTimer / COUNTDOWN_STEP_SEC));
    if (nextStep < session.lastCountdownStep && nextStep >= 1 && nextStep <= 3) {
      session.lastCountdownStep = nextStep;
      outFx.push({ type: "countdown", step: nextStep as 1 | 2 | 3 });
    }
    if (session.phaseTimer <= 0) {
      session.status = "playing";
      session.lastCountdownStep = 0;
      outFx.push({ type: "countdown", step: 0 });
      broadcast(session, "meta", buildRoomMeta(session));
      persistRoom(session);
    }
  } else if (session.status === "playing") {
    const res = stepPhysics(session.world, session.p1Target, session.p2Target, dt, {
      simulatePuck: true,
      trackElapsed: true,
      antiStuck: true,
      p1MaxSpeed: MAX_MALLET_SPEED,
      p2MaxSpeed: MAX_MALLET_SPEED,
    });
    if (res.events.length > 0) {
      outFx.push(...res.events);
    }
    if (res.goalScorer) {
      session.lastActivityAt = now;
      const g1 = session.world.stats.p1Goals;
      const g2 = session.world.stats.p2Goals;
      if (outFx.length > 0) {
        broadcast(session, "fx", outFx);
        outFx.length = 0;
      }
      if (g1 >= session.targetScore || g2 >= session.targetScore) {
        finishMatch(session, g1 >= session.targetScore ? 1 : 2, "score");
        return;
      }
      session.status = "goal";
      session.phaseTimer = GOAL_CELEBRATION_SEC;
      // Conceding player gets the next serve
      session.nextServeSeat = res.goalScorer === 1 ? 2 : 1;
      broadcast(session, "meta", buildRoomMeta(session));
      persistRoom(session);
    }
  } else if (session.status === "goal") {
    session.phaseTimer -= dt;
    stepPhysics(session.world, session.p1Target, session.p2Target, dt, {
      simulatePuck: false,
      trackElapsed: false,
    });
    if (session.phaseTimer <= 0) {
      resetForServe(session.world, session.nextServeSeat, false);
      session.status = "playing";
      outFx.push({
        type: "drop",
        x: session.world.puck.x,
        y: session.world.puck.y,
      });
      broadcast(session, "meta", buildRoomMeta(session));
    }
  }

  if (outFx.length > 0) {
    broadcast(session, "fx", outFx);
  }

  if (now - session.lastBroadcastAt >= BROADCAST_MS) {
    session.lastBroadcastAt = now;
    session.seq += 1;
    broadcast(session, "state", buildStatePacket(session));
  }
}

function cleanupIdleRooms(): void {
  const store = getStore();
  const now = Date.now();
  for (const [code, session] of store.entries()) {
    const ttl =
      session.status === "waiting" ? WAITING_TTL_MS : FINISHED_TTL_MS;
    const idle = now - session.lastActivityAt;
    if (
      (session.subscribers.size === 0 && idle > ttl) ||
      (session.status === "waiting" && idle > WAITING_TTL_MS * 2)
    ) {
      stopLoop(session);
      for (const sub of session.subscribers.values()) {
        sub.close();
      }
      store.delete(code);
      if (session.status === "waiting") {
        db.update(rooms)
          .set({ status: "abandoned", updatedAt: new Date() })
          .where(eq(rooms.code, code))
          .catch(() => {});
      }
    }
  }
}

export async function createRoom(params: {
  hostName: string;
  targetScore: 3 | 5 | 7;
  isPublic: boolean;
}): Promise<{ code: string; seat: Seat; token: string; meta: RoomMeta }> {
  const store = getStore();
  let code = generateCode();
  for (let attempt = 0; attempt < 12; attempt++) {
    if (!store.has(code)) {
      const existing = await db
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.code, code))
        .limit(1);
      if (existing.length === 0) break;
    }
    code = generateCode();
  }

  const hostToken = crypto.randomUUID();
  const now = Date.now();
  const createdAt = new Date(now);

  await db.insert(rooms).values({
    code,
    status: "waiting",
    isPublic: params.isPublic,
    targetScore: params.targetScore,
    hostName: params.hostName,
    hostToken,
    createdAt,
    updatedAt: createdAt,
  });

  const world = createWorld(1);
  const session: RoomSession = {
    code,
    status: "waiting",
    isPublic: params.isPublic,
    targetScore: params.targetScore,
    hostName: params.hostName,
    hostToken,
    guestName: null,
    guestToken: null,
    world,
    p1Target: { x: world.p1.x, y: world.p1.y },
    p2Target: { x: world.p2.x, y: world.p2.y },
    ack1: 0,
    ack2: 0,
    ackT1: 0,
    ackT2: 0,
    seq: 0,
    roundId: 0,
    matchKeyBase: `online-${code}-0`,
    winnerSeat: null,
    finishReason: null,
    p1Breakdown: null,
    p2Breakdown: null,
    rematchVotes: { p1: false, p2: false },
    phaseTimer: 0,
    lastCountdownStep: 0,
    nextServeSeat: 1,
    lastTickAt: now,
    lastBroadcastAt: now,
    lastHeartbeatAt: now,
    lastActivityAt: now,
    hostDisconnectedAt: null,
    guestDisconnectedAt: null,
    lastEmoteAt: [0, 0],
    subscribers: new Map(),
    timer: null,
    createdAt,
    persistedRoundId: -1,
  };

  store.set(code, session);
  return { code, seat: 1, token: hostToken, meta: buildRoomMeta(session) };
}

async function getOrHydrateSession(rawCode: string): Promise<RoomSession | null> {
  const code = rawCode.trim().toUpperCase();
  const store = getStore();
  const existing = store.get(code);
  if (existing) return existing;

  const rows = await db
    .select()
    .from(rooms)
    .where(eq(rooms.code, code))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.status === "abandoned") return null;

  const now = Date.now();
  const world = createWorld(1);
  world.stats.p1Goals = row.hostScore;
  world.stats.p2Goals = row.guestScore;

  const status: RoomStatus =
    row.status === "waiting" ||
    row.status === "countdown" ||
    row.status === "playing" ||
    row.status === "finished"
      ? row.status
      : "waiting";

  const session: RoomSession = {
    code: row.code,
    status,
    isPublic: row.isPublic,
    targetScore: row.targetScore,
    hostName: row.hostName,
    hostToken: row.hostToken,
    guestName: row.guestName,
    guestToken: row.guestToken,
    world,
    p1Target: { x: world.p1.x, y: world.p1.y },
    p2Target: { x: world.p2.x, y: world.p2.y },
    ack1: 0,
    ack2: 0,
    ackT1: 0,
    ackT2: 0,
    seq: 0,
    roundId: 1,
    matchKeyBase: `online-${row.code}-1-${crypto.randomUUID().slice(0, 8)}`,
    winnerSeat: row.winnerSeat === 1 || row.winnerSeat === 2 ? row.winnerSeat : null,
    finishReason: status === "finished" ? "score" : null,
    p1Breakdown: null,
    p2Breakdown: null,
    rematchVotes: { p1: false, p2: false },
    phaseTimer: 0,
    lastCountdownStep: 0,
    nextServeSeat: 1,
    lastTickAt: now,
    lastBroadcastAt: now,
    lastHeartbeatAt: now,
    lastActivityAt: now,
    hostDisconnectedAt: null,
    guestDisconnectedAt: null,
    lastEmoteAt: [0, 0],
    subscribers: new Map(),
    timer: null,
    createdAt: row.createdAt,
    persistedRoundId: status === "finished" ? 1 : -1,
  };
  store.set(code, session);
  return session;
}

export async function listOpenRooms(): Promise<PublicRoomSummary[]> {
  const cutoff = new Date(Date.now() - WAITING_TTL_MS);
  const rows = await db
    .select({
      code: rooms.code,
      status: rooms.status,
      isPublic: rooms.isPublic,
      targetScore: rooms.targetScore,
      hostName: rooms.hostName,
      guestName: rooms.guestName,
      hostScore: rooms.hostScore,
      guestScore: rooms.guestScore,
      createdAt: rooms.createdAt,
    })
    .from(rooms)
    .where(
      and(
        eq(rooms.status, "waiting"),
        eq(rooms.isPublic, true),
        gt(rooms.updatedAt, cutoff)
      )
    )
    .orderBy(desc(rooms.createdAt))
    .limit(12);

  const store = getStore();
  return rows
    .filter((r) => {
      const live = store.get(r.code);
      if (!live) return true;
      return live.status === "waiting" && !live.guestToken;
    })
    .map((r) => ({
      code: r.code,
      status: "waiting" as const,
      isPublic: r.isPublic,
      targetScore: r.targetScore,
      hostName: r.hostName,
      guestName: r.guestName,
      hostScore: r.hostScore,
      guestScore: r.guestScore,
      createdAt: r.createdAt.toISOString(),
    }));
}

export async function joinRoom(params: {
  code: string;
  playerName: string;
  existingToken?: string;
}): Promise<
  | { ok: true; code: string; seat: Seat; token: string; meta: RoomMeta }
  | { ok: false; error: "not_found" | "full" | "closed" }
> {
  const session = await getOrHydrateSession(params.code);
  if (!session) return { ok: false, error: "not_found" };
  if (session.status === "abandoned") return { ok: false, error: "closed" };

  // Reconnect with existing token
  if (params.existingToken) {
    if (safeTokenEqual(session.hostToken, params.existingToken)) {
      session.lastActivityAt = Date.now();
      return {
        ok: true,
        code: session.code,
        seat: 1,
        token: session.hostToken,
        meta: buildRoomMeta(session),
      };
    }
    if (safeTokenEqual(session.guestToken, params.existingToken)) {
      session.lastActivityAt = Date.now();
      return {
        ok: true,
        code: session.code,
        seat: 2,
        token: session.guestToken!,
        meta: buildRoomMeta(session),
      };
    }
  }

  if (session.status !== "waiting" || session.guestToken) {
    return { ok: false, error: "full" };
  }

  const guestToken = crypto.randomUUID();
  session.guestName = params.playerName;
  session.guestToken = guestToken;
  session.lastActivityAt = Date.now();
  session.guestDisconnectedAt = null;

  startCountdown(session);

  return {
    ok: true,
    code: session.code,
    seat: 2,
    token: guestToken,
    meta: buildRoomMeta(session),
  };
}

export async function quickMatch(params: {
  playerName: string;
  targetScore: 3 | 5 | 7;
}): Promise<{
  code: string;
  seat: Seat;
  token: string;
  meta: RoomMeta;
  matched: boolean;
}> {
  const open = await listOpenRooms();
  // Prefer oldest live waiting room with a connected host
  const store = getStore();
  const ordered = [...open].reverse();
  for (const r of ordered) {
    const live = store.get(r.code);
    if (live && !isSeatConnected(live, 1)) continue;
    const joined = await joinRoom({ code: r.code, playerName: params.playerName });
    if (joined.ok) {
      return {
        code: joined.code,
        seat: joined.seat,
        token: joined.token,
        meta: joined.meta,
        matched: true,
      };
    }
  }

  const created = await createRoom({
    hostName: params.playerName,
    targetScore: params.targetScore,
    isPublic: true,
  });
  return { ...created, matched: false };
}

export async function getRoomSnapshot(
  code: string
): Promise<{ meta: RoomMeta; state: RoomStatePacket } | null> {
  const session = await getOrHydrateSession(code);
  if (!session) return null;
  return { meta: buildRoomMeta(session), state: buildStatePacket(session) };
}

function resolveSeat(session: RoomSession, token: string): Seat | null {
  if (safeTokenEqual(session.hostToken, token)) return 1;
  if (safeTokenEqual(session.guestToken, token)) return 2;
  return null;
}

export async function subscribeToRoom(
  code: string,
  token: string,
  send: (event: string, data: unknown) => void,
  close: () => void
): Promise<
  | { ok: true; seat: Seat; unsubscribe: () => void }
  | { ok: false; error: "not_found" | "unauthorized" }
> {
  const session = await getOrHydrateSession(code);
  if (!session) return { ok: false, error: "not_found" };
  const seat = resolveSeat(session, token);
  if (!seat) return { ok: false, error: "unauthorized" };

  const id = crypto.randomUUID();
  session.subscribers.set(id, { id, seat, send, close });
  session.lastActivityAt = Date.now();
  if (seat === 1) session.hostDisconnectedAt = null;
  else session.guestDisconnectedAt = null;

  ensureLoop(session);

  // Send immediate init snapshot to the new subscriber
  send("init", {
    seat,
    meta: buildRoomMeta(session),
    state: buildStatePacket(session),
  });
  // Notify both sides of updated connection status
  broadcast(session, "meta", buildRoomMeta(session));

  const unsubscribe = () => {
    if (!session.subscribers.delete(id)) return;
    if (!isSeatConnected(session, seat)) {
      if (seat === 1) session.hostDisconnectedAt = Date.now();
      else session.guestDisconnectedAt = Date.now();
      broadcast(session, "meta", buildRoomMeta(session));
    }
    if (
      session.subscribers.size === 0 &&
      (session.status === "waiting" ||
        session.status === "finished" ||
        session.status === "abandoned")
    ) {
      stopLoop(session);
    }
  };

  return { ok: true, seat, unsubscribe };
}

export function applyRoomInput(params: {
  code: string;
  token: string;
  x: number;
  y: number;
  dash?: { dx: number; dy: number } | null;
  seq: number;
  t: number;
}): { ok: true; serverTime: number } | { ok: false; error: "not_found" | "unauthorized" } {
  const session = getStore().get(params.code.trim().toUpperCase());
  if (!session) return { ok: false, error: "not_found" };
  const seat = resolveSeat(session, params.token);
  if (!seat) return { ok: false, error: "unauthorized" };

  const clamped = clampMalletPos(params.x, params.y, seat);
  if (seat === 1) {
    if (params.seq >= session.ack1) {
      session.p1Target = clamped;
      session.ack1 = params.seq;
      session.ackT1 = params.t;
    }
  } else {
    if (params.seq >= session.ack2) {
      session.p2Target = clamped;
      session.ack2 = params.seq;
      session.ackT2 = params.t;
    }
  }

  if (params.dash) {
    const m = seat === 1 ? session.world.p1 : session.world.p2;
    broadcast(session, "fx", [
      {
        type: "dash",
        x: m.x,
        y: m.y,
        seat,
        dx: params.dash.dx,
        dy: params.dash.dy,
      },
    ] satisfies FxEvent[]);
  }

  session.lastActivityAt = Date.now();
  return { ok: true, serverTime: Date.now() };
}

export async function handleRoomAction(params: {
  code: string;
  token: string;
  action: "rematch" | "leave" | "emote";
  emote?: EmoteId;
}): Promise<
  | { ok: true; meta: RoomMeta }
  | { ok: false; error: "not_found" | "unauthorized" | "invalid" }
> {
  const session = await getOrHydrateSession(params.code);
  if (!session) return { ok: false, error: "not_found" };
  const seat = resolveSeat(session, params.token);
  if (!seat) return { ok: false, error: "unauthorized" };

  session.lastActivityAt = Date.now();

  if (params.action === "emote") {
    if (!params.emote) return { ok: false, error: "invalid" };
    const now = Date.now();
    const idx = seat - 1;
    if (now - session.lastEmoteAt[idx] >= 900) {
      session.lastEmoteAt[idx] = now;
      broadcast(session, "fx", [
        { type: "emote", seat, emote: params.emote },
      ] satisfies FxEvent[]);
    }
    return { ok: true, meta: buildRoomMeta(session) };
  }

  if (params.action === "rematch") {
    if (session.status !== "finished" || !session.guestToken) {
      return { ok: false, error: "invalid" };
    }
    if (seat === 1) session.rematchVotes.p1 = true;
    else session.rematchVotes.p2 = true;

    if (session.rematchVotes.p1 && session.rematchVotes.p2) {
      startCountdown(session);
    } else {
      broadcast(session, "meta", buildRoomMeta(session));
    }
    return { ok: true, meta: buildRoomMeta(session) };
  }

  if (params.action === "leave") {
    if (
      session.status === "countdown" ||
      session.status === "playing" ||
      session.status === "goal"
    ) {
      finishMatch(session, seat === 1 ? 2 : 1, "forfeit");
    } else if (session.status === "waiting") {
      session.status = "abandoned";
      broadcast(session, "meta", buildRoomMeta(session));
      persistRoom(session);
      stopLoop(session);
      getStore().delete(session.code);
    } else if (session.status === "finished") {
      session.status = "abandoned";
      broadcast(session, "meta", buildRoomMeta(session));
      persistRoom(session);
    }
    return { ok: true, meta: buildRoomMeta(session) };
  }

  return { ok: false, error: "invalid" };
}
