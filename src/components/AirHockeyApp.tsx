"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { WifiOff } from "lucide-react";
import { sound } from "@/game/audio";
import {
  COUNTDOWN_STEP_SEC,
  DASH_COOLDOWN,
  DASH_DURATION,
  DASH_SPEED,
  EMOTE_LIST,
  FIXED_DT,
  GOAL_CELEBRATION_SEC,
  HALF_H,
  KEY_ACCEL,
  KEY_DECEL,
  KEY_MAX_SPEED,
  MAX_FRAME_DT,
  MAX_MALLET_SPEED,
} from "@/game/constants";
import { t } from "@/game/i18n";
import {
  clamp,
  clampMalletPos,
  computeAiStep,
  computeScoreBreakdown,
  createAiMemory,
  createWorld,
  resetForServe,
  stepPhysics,
  viewToCanonical,
  viewVecToCanonical,
} from "@/game/physics";
import { ArenaRenderer } from "@/game/renderer";
import {
  DEFAULT_PREFS,
  type UserPrefs,
  clearLocalScores,
  loadLocalScores,
  loadPrefs,
  loadRoomSession,
  makeMatchKey,
  savePrefs,
  saveRoomSession,
  upsertLocalScore,
} from "@/game/storage";
import type {
  ActiveGoalBanner,
  AiMemory,
  Difficulty,
  EmoteId,
  FxEvent,
  GameMode,
  GameOverSummary,
  GamePhase,
  OrientationPref,
  PhysicsWorld,
  RoomMeta,
  RoomStatePacket,
  ScoreEntry,
  Seat,
  Vec2,
  ViewOrientation,
} from "@/game/types";
import { GameOverOverlay } from "./GameOverOverlay";
import { LeaderboardModal } from "./LeaderboardModal";
import { OnlineModal } from "./OnlineModal";
import { PauseOverlay } from "./PauseOverlay";
import { StartOverlay } from "./StartOverlay";
import { TopHud } from "./TopHud";

interface HudSnapshot {
  p1Goals: number;
  p2Goals: number;
  p1Points: number;
  p2Points: number;
  rally: number;
  elapsedSec: number;
}

interface OnlineSessionRef {
  code: string;
  seat: Seat;
  token: string;
  es: EventSource | null;
  remoteState: RoomStatePacket | null;
  remoteReceivedAt: number;
  seq: number;
  lastSentAt: number;
  lastSentX: number;
  lastSentY: number;
  inFlight: boolean;
  pendingDash: { dx: number; dy: number } | null;
  recordedMatchKey: string | null;
  pingSmoothed: number | null;
  roundId: number;
}

const INITIAL_HUD: HudSnapshot = {
  p1Goals: 0,
  p2Goals: 0,
  p1Points: 0,
  p2Points: 0,
  rally: 0,
  elapsedSec: 0,
};

export function AirHockeyApp() {
  const [prefs, setPrefs] = useState<UserPrefs>(DEFAULT_PREFS);
  const [localScores, setLocalScores] = useState<ScoreEntry[]>([]);
  const [phase, setPhase] = useState<GamePhase>("start");
  const [mode, setMode] = useState<GameMode>("ai");
  const [viewerSeat, setViewerSeat] = useState<Seat>(1);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [countdownDisplay, setCountdownDisplay] = useState<string | null>(null);
  const [countdownKey, setCountdownKey] = useState(0);
  const [goalBanner, setGoalBanner] = useState<ActiveGoalBanner | null>(null);
  const [gameOver, setGameOver] = useState<GameOverSummary | null>(null);
  const [onlineMenuOpen, setOnlineMenuOpen] = useState(false);
  const [showOnlineModal, setShowOnlineModal] = useState(false);
  const [initialJoinCode, setInitialJoinCode] = useState("");
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [lbInitialTab, setLbInitialTab] = useState<"local" | "global">("local");
  const [roomMeta, setRoomMeta] = useState<RoomMeta | null>(null);
  const [onlineConnected, setOnlineConnected] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [lastMatchKey, setLastMatchKey] = useState<string | null>(null);
  const [emoteCooldown, setEmoteCooldown] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ArenaRenderer | null>(null);

  const prefsRef = useRef<UserPrefs>(DEFAULT_PREFS);
  const phaseRef = useRef<GamePhase>("start");
  const prevPhaseRef = useRef<GamePhase>("playing");
  const modeRef = useRef<GameMode>("ai");
  const viewerSeatRef = useRef<Seat>(1);
  const orientationRef = useRef<ViewOrientation>("landscape");
  const targetScoreRef = useRef<number>(7);
  const matchKeyRef = useRef<string>("");

  const worldRef = useRef<PhysicsWorld>(createWorld(1));
  const ai1Ref = useRef<AiMemory>(createAiMemory(1));
  const ai2Ref = useRef<AiMemory>(createAiMemory(2));
  const phaseTimerRef = useRef(0);
  const lastCdStepRef = useRef(0);
  const nextServeRef = useRef<Seat | null>(1);
  const hitstopRef = useRef(0);
  const attractResetTimerRef = useRef(0);
  const hudSyncAtRef = useRef(0);
  const goHideTimerRef = useRef<number | null>(null);
  const goalHideTimerRef = useRef<number | null>(null);

  // Input refs
  const keysRef = useRef<Set<string>>(new Set());
  const keyVelRef = useRef<[Vec2, Vec2]>([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
  const pointerTargetRef = useRef<[Vec2 | null, Vec2 | null]>([null, null]);
  const inputSourceRef = useRef<["pointer" | "key", "pointer" | "key"]>([
    "pointer",
    "pointer",
  ]);
  const activePointersRef = useRef<Map<number, Seat>>(new Map());
  // Relative touch tracking: last finger position in view space per touch pointerId
  const touchLastViewRef = useRef<Map<number, Vec2>>(new Map());

  const onlineRef = useRef<OnlineSessionRef | null>(null);
  const roomMetaRef = useRef<RoomMeta | null>(null);

  const setPhaseSync = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const updatePrefs = useCallback((patch: Partial<UserPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      prefsRef.current = next;
      savePrefs(next);
      if (typeof patch.muted === "boolean") {
        sound.setMuted(patch.muted);
      }
      return next;
    });
  }, []);

  const flashCountdown = useCallback((step: 3 | 2 | 1 | 0) => {
    if (goHideTimerRef.current) {
      window.clearTimeout(goHideTimerRef.current);
      goHideTimerRef.current = null;
    }
    const label = step === 0 ? "GO!" : String(step);
    setCountdownDisplay(label);
    setCountdownKey((k) => k + 1);
    if (step === 0) {
      goHideTimerRef.current = window.setTimeout(() => {
        setCountdownDisplay(null);
      }, 460);
    }
  }, []);

  const showGoalBanner = useCallback(
    (ev: Extract<FxEvent, { type: "goal" }>) => {
      if (goalHideTimerRef.current) {
        window.clearTimeout(goalHideTimerRef.current);
      }
      setGoalBanner({
        scorer: ev.scorer,
        isMine: ev.scorer === viewerSeatRef.current,
        speedKmh: ev.speedKmh,
        isPower: ev.isPower,
        isBank: ev.isBank,
        isOwnGoal: ev.isOwnGoal,
        pointsAwarded: ev.pointsAwarded,
        startedAt: performance.now(),
      });
      goalHideTimerRef.current = window.setTimeout(() => {
        setGoalBanner(null);
      }, 1220);
    },
    []
  );

  const syncHudNow = useCallback((force = false) => {
    const now = performance.now();
    if (!force && now - hudSyncAtRef.current < 110) return;
    hudSyncAtRef.current = now;
    const s = worldRef.current.stats;
    setHud({
      p1Goals: s.p1Goals,
      p2Goals: s.p2Goals,
      p1Points: s.p1Points,
      p2Points: s.p2Points,
      rally: s.rally,
      elapsedSec: s.elapsedSec,
    });
  }, []);

  const dispatchFx = useCallback(
    (events: FxEvent[], isAttract: boolean, fromServer = false) => {
      const renderer = rendererRef.current;
      const seat = viewerSeatRef.current;
      const locale = prefsRef.current.locale;
      const isLocal2p = modeRef.current === "local2p";

      for (const ev of events) {
        // Avoid double-playing own dash FX echoed back from server
        if (fromServer && ev.type === "dash" && ev.seat === seat) continue;

        renderer?.emitFx(ev, seat, locale, isAttract);

        if (!isAttract) {
          const pan =
            "x" in ev && "y" in ev && renderer
              ? renderer.getPanForCanonical(ev.x, ev.y, seat)
              : 0;
          sound.playFx(ev, seat, pan, isLocal2p);

          if (ev.type === "hit" && ev.power && !fromServer) {
            hitstopRef.current = Math.max(hitstopRef.current, 0.032);
          } else if (ev.type === "goal") {
            if (!fromServer) {
              hitstopRef.current = Math.max(hitstopRef.current, 0.06);
            } else {
              worldRef.current.stats.p1Goals = ev.p1Goals;
              worldRef.current.stats.p2Goals = ev.p2Goals;
              syncHudNow(true);
            }
            showGoalBanner(ev);
          } else if (ev.type === "countdown") {
            flashCountdown(ev.step);
          }
        }
      }
    },
    [flashCountdown, showGoalBanner, syncHudNow]
  );

  const resetInputs = useCallback(() => {
    keysRef.current.clear();
    keyVelRef.current = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];
    pointerTargetRef.current = [null, null];
    activePointersRef.current.clear();
    touchLastViewRef.current.clear();
  }, []);

  const disconnectOnline = useCallback((sendLeave: boolean) => {
    const sess = onlineRef.current;
    if (!sess) return;
    onlineRef.current = null;
    try {
      sess.es?.close();
    } catch {
      // Ignore
    }
    if (sendLeave) {
      void fetch(`/api/rooms/${encodeURIComponent(sess.code)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: sess.token, action: "leave" }),
        keepalive: true,
      }).catch(() => {});
    }
    saveRoomSession(null);
    setOnlineConnected(false);
    setPingMs(null);
    setRoomMeta(null);
    roomMetaRef.current = null;
    setOnlineMenuOpen(false);
  }, []);

  const finishOfflineMatch = useCallback(
    (winnerSeat: Seat) => {
      const m = modeRef.current;
      const p = prefsRef.current;
      const stats = worldRef.current.stats;
      const dur = Math.max(1, Math.round(stats.elapsedSec));
      const diff = m === "ai" ? p.difficulty : null;
      const copy = t(p.locale);

      const trackedSeat: Seat = m === "local2p" ? winnerSeat : 1;
      const won = m === "local2p" ? true : winnerSeat === 1;
      const trackedGoals = trackedSeat === 1 ? stats.p1Goals : stats.p2Goals;
      const trackedOpp = trackedSeat === 1 ? stats.p2Goals : stats.p1Goals;
      const trackedPts = trackedSeat === 1 ? stats.p1Points : stats.p2Points;
      const trackedSaves = trackedSeat === 1 ? stats.p1Saves : stats.p2Saves;
      const trackedBanks =
        trackedSeat === 1 ? stats.p1BankGoals : stats.p2BankGoals;

      const breakdown = computeScoreBreakdown({
        playPoints: trackedPts,
        myGoals: trackedGoals,
        oppGoals: trackedOpp,
        won,
        durationSec: dur,
        mode: m,
        difficulty: diff,
      });

      const matchKey = matchKeyRef.current || makeMatchKey(m);
      const recordName =
        m === "local2p"
          ? winnerSeat === 1
            ? "P1"
            : "P2"
          : p.playerName || "PLAYER 1";

      let isNewLocalBest = false;
      let localRank: number | null = null;
      if (breakdown.total > 0) {
        const res = upsertLocalScore({
          id: matchKey,
          matchKey,
          playerName: recordName,
          mode: m,
          difficulty: diff,
          score: breakdown.total,
          goalsFor: trackedGoals,
          goalsAgainst: trackedOpp,
          won,
          maxSpeedKmh: stats.maxSpeedKmh,
          bestRally: stats.bestRally,
          durationSec: dur,
          createdAt: new Date().toISOString(),
        });
        setLocalScores(res.scores);
        isNewLocalBest = res.isNewBest;
        localRank = res.rank;
      }

      setLastMatchKey(matchKey);
      setCountdownDisplay(null);
      setGameOver({
        matchKey,
        mode: m,
        difficulty: diff,
        targetScore: targetScoreRef.current,
        mySeat: 1,
        winnerSeat,
        won,
        p1Name: m === "local2p" ? copy.p1 : p.playerName || copy.you,
        p2Name:
          m === "local2p"
            ? copy.p2
            : `${copy.aiPrefix} · ${copy.diff[p.difficulty]}`,
        p1Goals: stats.p1Goals,
        p2Goals: stats.p2Goals,
        myGoals: stats.p1Goals,
        oppGoals: stats.p2Goals,
        breakdown,
        maxSpeedKmh: stats.maxSpeedKmh,
        bestRally: stats.bestRally,
        saves: trackedSaves,
        bankGoals: trackedBanks,
        durationSec: dur,
        isNewLocalBest,
        localRank,
        savedToGlobal: false,
        reason: "score",
      });
      setPhaseSync("gameover");
      syncHudNow(true);
      sound.playMatchEnd(won);
    },
    [setPhaseSync, syncHudNow]
  );

  const startOfflineMatch = useCallback(
    (nextMode: "ai" | "local2p") => {
      sound.unlock();
      sound.playUiClick(740);
      if (onlineRef.current) {
        disconnectOnline(true);
      }
      const p = prefsRef.current;
      modeRef.current = nextMode;
      setMode(nextMode);
      viewerSeatRef.current = 1;
      setViewerSeat(1);
      targetScoreRef.current = p.targetScore;
      matchKeyRef.current = makeMatchKey(nextMode);

      // Serve to player 1 for instant first-second action!
      const w = createWorld(nextMode === "ai" ? 1 : null);
      worldRef.current = w;
      ai1Ref.current = createAiMemory(1);
      ai2Ref.current = createAiMemory(2);
      resetInputs();
      rendererRef.current?.resetFx();
      rendererRef.current?.triggerPuckDrop(w.puck.x, w.puck.y);

      setGameOver(null);
      setGoalBanner(null);
      setShowOnlineModal(false);
      setShowLeaderboard(false);
      setOnlineMenuOpen(false);
      hitstopRef.current = 0;

      phaseTimerRef.current = COUNTDOWN_STEP_SEC * 3;
      lastCdStepRef.current = 3;
      setPhaseSync("countdown");
      flashCountdown(3);
      sound.playCountdown(3);
      syncHudNow(true);
    },
    [disconnectOnline, flashCountdown, resetInputs, setPhaseSync, syncHudNow]
  );

  const returnToMenu = useCallback(() => {
    sound.playUiClick(520);
    if (onlineRef.current) {
      disconnectOnline(true);
    }
    modeRef.current = "ai";
    setMode("ai");
    viewerSeatRef.current = 1;
    setViewerSeat(1);
    setGameOver(null);
    setGoalBanner(null);
    setCountdownDisplay(null);
    setOnlineMenuOpen(false);
    setShowOnlineModal(false);
    resetInputs();

    const w = createWorld(1);
    // Give attract puck a lively initial serve
    w.puck.vx = (Math.random() > 0.5 ? 1 : -1) * 320;
    w.puck.vy = -520;
    worldRef.current = w;
    ai1Ref.current = createAiMemory(1);
    ai2Ref.current = createAiMemory(2);
    rendererRef.current?.resetFx();
    setPhaseSync("start");
  }, [disconnectOnline, resetInputs, setPhaseSync]);

  const applyOnlineMeta = useCallback(
    (meta: RoomMeta, seat: Seat) => {
      const sess = onlineRef.current;
      if (!sess || sess.code !== meta.code) return;
      roomMetaRef.current = meta;
      setRoomMeta(meta);
      targetScoreRef.current = meta.targetScore;

      if (meta.status === "waiting") {
        setPhaseSync("waiting");
        setShowOnlineModal(true);
        return;
      }

      if (meta.status === "countdown") {
        if (sess.roundId !== meta.roundId) {
          sess.roundId = meta.roundId;
          const fresh = createWorld(meta.roundId % 2 === 1 ? 1 : 2);
          worldRef.current = fresh;
          resetInputs();
          rendererRef.current?.resetFx();
          setGameOver(null);
          setGoalBanner(null);
          setOnlineMenuOpen(false);
        }
        setShowOnlineModal(false);
        setPhaseSync("countdown");
        if (meta.countdownValue >= 1 && meta.countdownValue <= 3) {
          flashCountdown(meta.countdownValue as 1 | 2 | 3);
        }
        return;
      }

      if (meta.status === "playing") {
        setShowOnlineModal(false);
        setGameOver(null);
        setPhaseSync("playing");
        return;
      }

      if (meta.status === "goal") {
        setShowOnlineModal(false);
        setPhaseSync("goal");
        return;
      }

      if (meta.status === "finished" && meta.winnerSeat) {
        setShowOnlineModal(false);
        setOnlineMenuOpen(false);
        setCountdownDisplay(null);
        const mk = `${meta.matchKeyBase}-p${seat}`;
        if (sess.recordedMatchKey === mk) return;
        sess.recordedMatchKey = mk;

        const stats = worldRef.current.stats;
        const myGoals = seat === 1 ? stats.p1Goals : stats.p2Goals;
        const oppGoals = seat === 1 ? stats.p2Goals : stats.p1Goals;
        const won = meta.winnerSeat === seat;
        const dur = Math.max(1, Math.round(stats.elapsedSec));
        const breakdown =
          (seat === 1 ? meta.p1Breakdown : meta.p2Breakdown) ??
          computeScoreBreakdown({
            playPoints: seat === 1 ? stats.p1Points : stats.p2Points,
            myGoals,
            oppGoals,
            won,
            durationSec: dur,
            mode: "online",
            difficulty: null,
          });

        const myName = seat === 1 ? meta.hostName : (meta.guestName ?? "P2");
        let isNewLocalBest = false;
        let localRank: number | null = null;
        if (breakdown.total > 0) {
          const res = upsertLocalScore({
            id: mk,
            matchKey: mk,
            playerName: myName,
            mode: "online",
            difficulty: null,
            score: breakdown.total,
            goalsFor: myGoals,
            goalsAgainst: oppGoals,
            won,
            maxSpeedKmh: stats.maxSpeedKmh,
            bestRally: stats.bestRally,
            durationSec: dur,
            createdAt: new Date().toISOString(),
          });
          setLocalScores(res.scores);
          isNewLocalBest = res.isNewBest;
          localRank = res.rank;
        }

        setLastMatchKey(mk);
        setGameOver({
          matchKey: mk,
          mode: "online",
          difficulty: null,
          targetScore: meta.targetScore,
          mySeat: seat,
          winnerSeat: meta.winnerSeat,
          won,
          p1Name: meta.hostName,
          p2Name: meta.guestName ?? "P2",
          p1Goals: stats.p1Goals,
          p2Goals: stats.p2Goals,
          myGoals,
          oppGoals,
          breakdown,
          maxSpeedKmh: stats.maxSpeedKmh,
          bestRally: stats.bestRally,
          saves: seat === 1 ? stats.p1Saves : stats.p2Saves,
          bankGoals: seat === 1 ? stats.p1BankGoals : stats.p2BankGoals,
          durationSec: dur,
          isNewLocalBest,
          localRank,
          savedToGlobal: true,
          reason: meta.finishReason ?? "score",
        });
        setPhaseSync("gameover");
        syncHudNow(true);
        sound.playMatchEnd(won);
      }
    },
    [flashCountdown, resetInputs, setPhaseSync, syncHudNow]
  );

  const applyStateStats = useCallback((pkt: RoomStatePacket) => {
    const s = worldRef.current.stats;
    s.p1Goals = pkt.g1;
    s.p2Goals = pkt.g2;
    s.p1Points = pkt.pts1;
    s.p2Points = pkt.pts2;
    s.rally = pkt.rally;
    s.bestRally = pkt.bestRally;
    s.maxSpeedKmh = pkt.maxKmh;
    s.elapsedSec = pkt.elapsed;
    s.p1Saves = pkt.s1;
    s.p2Saves = pkt.s2;
    s.p1BankGoals = pkt.b1;
    s.p2BankGoals = pkt.b2;
  }, []);

  const connectOnlineRoom = useCallback(
    (payload: {
      code: string;
      seat: Seat;
      token: string;
      meta: RoomMeta;
      playerName: string;
    }) => {
      sound.unlock();
      if (onlineRef.current) {
        disconnectOnline(false);
      }

      modeRef.current = "online";
      setMode("online");
      viewerSeatRef.current = payload.seat;
      setViewerSeat(payload.seat);
      targetScoreRef.current = payload.meta.targetScore;
      setGameOver(null);
      setGoalBanner(null);
      setOnlineMenuOpen(false);
      resetInputs();

      saveRoomSession({
        code: payload.code,
        seat: payload.seat,
        token: payload.token,
        playerName: payload.playerName,
        savedAt: Date.now(),
      });

      // Clean ?room= from URL so reloads don't try to join as a 3rd player
      if (typeof window !== "undefined" && window.location.search.includes("room=")) {
        window.history.replaceState({}, "", window.location.pathname);
      }

      const sess: OnlineSessionRef = {
        code: payload.code,
        seat: payload.seat,
        token: payload.token,
        es: null,
        remoteState: null,
        remoteReceivedAt: 0,
        seq: 0,
        lastSentAt: 0,
        lastSentX: -999,
        lastSentY: -999,
        inFlight: false,
        pendingDash: null,
        recordedMatchKey: null,
        pingSmoothed: null,
        roundId: -1,
      };
      onlineRef.current = sess;

      applyOnlineMeta(payload.meta, payload.seat);

      const url = `/api/rooms/${encodeURIComponent(payload.code)}/stream?token=${encodeURIComponent(payload.token)}`;
      const es = new EventSource(url);
      sess.es = es;

      es.onopen = () => {
        if (onlineRef.current === sess) setOnlineConnected(true);
      };
      es.onerror = () => {
        if (onlineRef.current === sess) setOnlineConnected(false);
      };

      es.addEventListener("init", (raw) => {
        if (onlineRef.current !== sess) return;
        try {
          const data = JSON.parse((raw as MessageEvent).data) as {
            seat: Seat;
            meta: RoomMeta;
            state: RoomStatePacket;
          };
          setOnlineConnected(true);
          const w = worldRef.current;
          w.puck.x = data.state.px;
          w.puck.y = data.state.py;
          w.puck.vx = data.state.pvx;
          w.puck.vy = data.state.pvy;
          w.p1.x = data.state.m1x;
          w.p1.y = data.state.m1y;
          w.p2.x = data.state.m2x;
          w.p2.y = data.state.m2y;
          applyStateStats(data.state);
          sess.remoteState = data.state;
          sess.remoteReceivedAt = performance.now();
          applyOnlineMeta(data.meta, data.seat);
          syncHudNow(true);
        } catch {
          // Ignore malformed packet
        }
      });

      es.addEventListener("meta", (raw) => {
        if (onlineRef.current !== sess) return;
        try {
          const meta = JSON.parse((raw as MessageEvent).data) as RoomMeta;
          applyOnlineMeta(meta, sess.seat);
        } catch {
          // Ignore
        }
      });

      es.addEventListener("state", (raw) => {
        if (onlineRef.current !== sess) return;
        try {
          const pkt = JSON.parse((raw as MessageEvent).data) as RoomStatePacket;
          sess.remoteState = pkt;
          sess.remoteReceivedAt = performance.now();
          applyStateStats(pkt);

          const ackT = sess.seat === 1 ? pkt.ackT1 : pkt.ackT2;
          if (ackT > 0) {
            const rtt = clamp(Date.now() - ackT, 1, 999);
            sess.pingSmoothed =
              sess.pingSmoothed === null
                ? rtt
                : sess.pingSmoothed * 0.75 + rtt * 0.25;
            setPingMs(Math.round(sess.pingSmoothed));
          }
          syncHudNow(false);
        } catch {
          // Ignore
        }
      });

      es.addEventListener("fx", (raw) => {
        if (onlineRef.current !== sess) return;
        try {
          const events = JSON.parse((raw as MessageEvent).data) as FxEvent[];
          if (Array.isArray(events)) {
            dispatchFx(events, false, true);
          }
        } catch {
          // Ignore
        }
      });
    },
    [applyOnlineMeta, applyStateStats, disconnectOnline, dispatchFx, resetInputs, syncHudNow]
  );

  const sendOnlineAction = useCallback(
    async (action: "rematch" | "emote", emote?: EmoteId) => {
      const sess = onlineRef.current;
      if (!sess) return;
      try {
        await fetch(`/api/rooms/${encodeURIComponent(sess.code)}/action`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: sess.token, action, emote }),
        });
      } catch {
        // Ignore
      }
    },
    []
  );

  const handleEmote = useCallback(
    (emote: EmoteId) => {
      if (emoteCooldown) return;
      sound.playUiClick(820);
      setEmoteCooldown(true);
      window.setTimeout(() => setEmoteCooldown(false), 950);
      void sendOnlineAction("emote", emote);
    },
    [emoteCooldown, sendOnlineAction]
  );

  const togglePause = useCallback(() => {
    const p = phaseRef.current;
    if (modeRef.current === "online") {
      if (p === "countdown" || p === "playing" || p === "goal") {
        sound.playUiClick(600);
        setOnlineMenuOpen((v) => !v);
      }
      return;
    }
    if (p === "playing" || p === "countdown" || p === "goal") {
      sound.playUiClick(520);
      prevPhaseRef.current = p;
      keysRef.current.clear();
      setPhaseSync("paused");
    } else if (p === "paused") {
      sound.playUiClick(700);
      setPhaseSync(prevPhaseRef.current);
    }
  }, [setPhaseSync]);

  const handleSaveGlobalScore = useCallback(
    async (name: string): Promise<boolean> => {
      if (!gameOver || gameOver.mode === "online") return false;
      updatePrefs({ playerName: name });

      const trackedGoals =
        gameOver.mode === "local2p"
          ? gameOver.winnerSeat === 1
            ? gameOver.p1Goals
            : gameOver.p2Goals
          : gameOver.myGoals;
      const trackedOpp =
        gameOver.mode === "local2p"
          ? gameOver.winnerSeat === 1
            ? gameOver.p2Goals
            : gameOver.p1Goals
          : gameOver.oppGoals;

      // Update local score entry display name too
      const localRes = upsertLocalScore({
        id: gameOver.matchKey,
        matchKey: gameOver.matchKey,
        playerName: name,
        mode: gameOver.mode,
        difficulty: gameOver.difficulty,
        score: gameOver.breakdown.total,
        goalsFor: trackedGoals,
        goalsAgainst: trackedOpp,
        won: gameOver.won,
        maxSpeedKmh: gameOver.maxSpeedKmh,
        bestRally: gameOver.bestRally,
        durationSec: gameOver.durationSec,
        createdAt: new Date().toISOString(),
      });
      setLocalScores(localRes.scores);

      try {
        const res = await fetch("/api/scores", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            matchKey: gameOver.matchKey,
            playerName: name,
            mode: gameOver.mode,
            difficulty: gameOver.difficulty,
            score: gameOver.breakdown.total,
            goalsFor: trackedGoals,
            goalsAgainst: trackedOpp,
            won: gameOver.won,
            maxSpeedKmh: gameOver.maxSpeedKmh,
            bestRally: gameOver.bestRally,
            durationSec: gameOver.durationSec,
          }),
        });
        if (!res.ok) return false;
        setGameOver((prev) => (prev ? { ...prev, savedToGlobal: true } : prev));
        return true;
      } catch {
        return false;
      }
    },
    [gameOver, updatePrefs]
  );

  // Hydrate prefs, local scores, ?room= invite link, and session reconnect
  useEffect(() => {
    let cancelled = false;
    // Give initial attract-mode puck an immediate crisp serve
    worldRef.current.puck.vx = 280;
    worldRef.current.puck.vy = -540;

    const hydrateTimer = window.setTimeout(() => {
      if (cancelled) return;
      const loaded = loadPrefs();
      prefsRef.current = loaded;
      setPrefs(loaded);
      sound.setMuted(loaded.muted);
      targetScoreRef.current = loaded.targetScore;
      setLocalScores(loadLocalScores());

      const params = new URLSearchParams(window.location.search);
      const invite = params.get("room")?.trim().toUpperCase() ?? "";
      if (/^[A-Z0-9]{4,8}$/.test(invite)) {
        setInitialJoinCode(invite);
        setShowOnlineModal(true);
        return;
      }

      const saved = loadRoomSession();
      if (saved) {
        fetch(`/api/rooms/${encodeURIComponent(saved.code)}/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            playerName: saved.playerName,
            token: saved.token,
          }),
        })
          .then(async (res) => {
            if (cancelled) return;
            if (!res.ok) {
              saveRoomSession(null);
              return;
            }
            const data = (await res.json()) as {
              code: string;
              seat: Seat;
              token: string;
              meta: RoomMeta;
            };
            if (
              data.meta.status === "waiting" ||
              data.meta.status === "countdown" ||
              data.meta.status === "playing" ||
              data.meta.status === "goal"
            ) {
              connectOnlineRoom({ ...data, playerName: saved.playerName });
            } else {
              saveRoomSession(null);
            }
          })
          .catch(() => {});
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(hydrateTimer);
      onlineRef.current?.es?.close();
    };
  }, [connectOnlineRoom]);

  // Trigger resize whenever container size or orientation pref changes
  const computeOrientation = useCallback(
    (w: number, h: number, pref: OrientationPref): ViewOrientation => {
      if (pref === "landscape" || pref === "portrait") return pref;
      return w >= h * 1.02 ? "landscape" : "portrait";
    },
    []
  );

  const syncCanvasSize = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!container || !canvas || !renderer) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const orient = computeOrientation(
      rect.width,
      rect.height,
      prefsRef.current.orientation
    );
    orientationRef.current = orient;
    renderer.resize(canvas, rect.width, rect.height, orient);
  }, [computeOrientation]);

  useEffect(() => {
    syncCanvasSize();
  }, [prefs.orientation, syncCanvasSize]);

  // Keyboard & visibility listeners
  useEffect(() => {
    const triggerDash = (seat: Seat, dirView: Vec2) => {
      const m = seat === 1 ? worldRef.current.p1 : worldRef.current.p2;
      if (m.dashCooldown > 0) return;
      let dvx = dirView.x;
      let dvy = dirView.y;
      if (Math.hypot(dvx, dvy) < 0.1) {
        // Default dash toward opponent goal!
        const isHome = seat === viewerSeatRef.current;
        if (orientationRef.current === "landscape") {
          dvx = isHome ? 1 : -1;
          dvy = 0;
        } else {
          dvx = 0;
          dvy = isHome ? -1 : 1;
        }
      }
      const len = Math.hypot(dvx, dvy) || 1;
      const cDir = viewVecToCanonical(
        dvx / len,
        dvy / len,
        viewerSeatRef.current,
        orientationRef.current
      );
      m.dashTimer = DASH_DURATION;
      m.dashCooldown = DASH_COOLDOWN;
      m.dashDirX = cDir.x;
      m.dashDirY = cDir.y;
      inputSourceRef.current[seat - 1] = "key";

      dispatchFx(
        [{ type: "dash", x: m.x, y: m.y, seat, dx: cDir.x, dy: cDir.y }],
        false,
        false
      );
      if (modeRef.current === "online" && onlineRef.current?.seat === seat) {
        onlineRef.current.pendingDash = { dx: cDir.x, dy: cDir.y };
      }
    };

    const readSeatAxis = (seat: Seat): Vec2 => {
      const k = keysRef.current;
      const isLocal2p = modeRef.current === "local2p";
      let x = 0;
      let y = 0;
      if (!isLocal2p || seat === 1) {
        if (k.has("KeyA")) x -= 1;
        if (k.has("KeyD")) x += 1;
        if (k.has("KeyW")) y -= 1;
        if (k.has("KeyS")) y += 1;
      }
      if (!isLocal2p || seat === 2) {
        if (k.has("ArrowLeft")) x -= 1;
        if (k.has("ArrowRight")) x += 1;
        if (k.has("ArrowUp")) y -= 1;
        if (k.has("ArrowDown")) y += 1;
      }
      return { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      sound.unlock();
      const code = e.code;

      if (
        code === "ArrowUp" ||
        code === "ArrowDown" ||
        code === "ArrowLeft" ||
        code === "ArrowRight" ||
        code === "Space"
      ) {
        e.preventDefault();
      }

      if (code === "Escape" || code === "KeyP") {
        if (showLeaderboard) {
          setShowLeaderboard(false);
          return;
        }
        if (showOnlineModal && phaseRef.current !== "waiting") {
          setShowOnlineModal(false);
          return;
        }
        togglePause();
        return;
      }

      if (code === "KeyR" && !e.repeat) {
        if (
          modeRef.current !== "online" &&
          (phaseRef.current === "paused" || phaseRef.current === "gameover")
        ) {
          startOfflineMatch(modeRef.current);
          return;
        }
      }

      keysRef.current.add(code);

      const isActive =
        phaseRef.current === "countdown" ||
        phaseRef.current === "playing" ||
        phaseRef.current === "goal";
      if (!isActive) return;

      const isLocal2p = modeRef.current === "local2p";
      const isWasd =
        code === "KeyW" || code === "KeyA" || code === "KeyS" || code === "KeyD";
      const isArrow =
        code === "ArrowUp" ||
        code === "ArrowDown" ||
        code === "ArrowLeft" ||
        code === "ArrowRight";

      if (isLocal2p) {
        if (isWasd) inputSourceRef.current[0] = "key";
        if (isArrow) inputSourceRef.current[1] = "key";
        if (!e.repeat && (code === "ShiftLeft" || code === "KeyF" || code === "Space")) {
          triggerDash(1, readSeatAxis(1));
        }
        if (!e.repeat && (code === "ShiftRight" || code === "Slash" || code === "Enter")) {
          triggerDash(2, readSeatAxis(2));
        }
      } else {
        const mySeat = viewerSeatRef.current;
        if (isWasd || isArrow) {
          inputSourceRef.current[mySeat - 1] = "key";
        }
        if (
          !e.repeat &&
          (code === "Space" || code === "ShiftLeft" || code === "ShiftRight")
        ) {
          triggerDash(mySeat, readSeatAxis(mySeat));
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
    };

    const onVisibility = () => {
      if (
        document.hidden &&
        modeRef.current !== "online" &&
        phaseRef.current === "playing"
      ) {
        prevPhaseRef.current = "playing";
        keysRef.current.clear();
        setPhaseSync("paused");
      }
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [
    dispatchFx,
    setPhaseSync,
    showLeaderboard,
    showOnlineModal,
    startOfflineMatch,
    togglePause,
  ]);

  // Main 60fps requestAnimationFrame loop & ResizeObserver
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const renderer = new ArenaRenderer();
    rendererRef.current = renderer;
    syncCanvasSize();

    const ro = new ResizeObserver(() => syncCanvasSize());
    ro.observe(container);

    const computeHumanTarget = (seat: Seat, dt: number): Vec2 | null => {
      const idx = seat - 1;
      const m = seat === 1 ? worldRef.current.p1 : worldRef.current.p2;
      const isLocal2p = modeRef.current === "local2p";

      if (m.dashTimer > 0) {
        return clampMalletPos(
          m.x + m.dashDirX * DASH_SPEED * dt,
          m.y + m.dashDirY * DASH_SPEED * dt,
          seat
        );
      }

      if (inputSourceRef.current[idx] === "key") {
        const k = keysRef.current;
        let ax = 0;
        let ay = 0;
        if (!isLocal2p || seat === 1) {
          if (k.has("KeyA")) ax -= 1;
          if (k.has("KeyD")) ax += 1;
          if (k.has("KeyW")) ay -= 1;
          if (k.has("KeyS")) ay += 1;
        }
        if (!isLocal2p || seat === 2) {
          if (k.has("ArrowLeft")) ax -= 1;
          if (k.has("ArrowRight")) ax += 1;
          if (k.has("ArrowUp")) ay -= 1;
          if (k.has("ArrowDown")) ay += 1;
        }
        const len = Math.hypot(ax, ay);
        if (len > 0) {
          ax /= len;
          ay /= len;
        }
        const kv = keyVelRef.current[idx];
        const targetVx = ax * KEY_MAX_SPEED;
        const targetVy = ay * KEY_MAX_SPEED;
        const rate = len > 0 ? KEY_ACCEL : KEY_DECEL;
        const maxDelta = rate * dt;
        const dvx = targetVx - kv.x;
        const dvy = targetVy - kv.y;
        const dLen = Math.hypot(dvx, dvy);
        if (dLen <= maxDelta) {
          kv.x = targetVx;
          kv.y = targetVy;
        } else if (dLen > 0) {
          kv.x += (dvx / dLen) * maxDelta;
          kv.y += (dvy / dLen) * maxDelta;
        }
        const cVel = viewVecToCanonical(
          kv.x,
          kv.y,
          viewerSeatRef.current,
          orientationRef.current
        );
        return clampMalletPos(m.x + cVel.x * dt, m.y + cVel.y * dt, seat);
      }

      return pointerTargetRef.current[idx];
    };

    const maybeSendOnlineInput = (nowMs: number, myX: number, myY: number) => {
      const sess = onlineRef.current;
      if (!sess || sess.inFlight) return;
      const moved =
        Math.hypot(myX - sess.lastSentX, myY - sess.lastSentY) > 0.25;
      const hasDash = sess.pendingDash !== null;
      const since = nowMs - sess.lastSentAt;
      if (!hasDash && ((moved && since < 16) || (!moved && since < 220))) {
        return;
      }

      sess.inFlight = true;
      sess.lastSentAt = nowMs;
      sess.lastSentX = myX;
      sess.lastSentY = myY;
      sess.seq += 1;
      const dash = sess.pendingDash;
      sess.pendingDash = null;

      fetch(`/api/rooms/${encodeURIComponent(sess.code)}/input`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: sess.token,
          x: Math.round(myX * 10) / 10,
          y: Math.round(myY * 10) / 10,
          seq: sess.seq,
          t: Date.now(),
          dash,
        }),
      })
        .catch(() => {})
        .finally(() => {
          sess.inFlight = false;
        });
    };

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      rafId = window.requestAnimationFrame(frame);
      const rawDt = Math.min((now - lastTime) / 1000, MAX_FRAME_DT);
      lastTime = now;

      const curPhase = phaseRef.current;
      const curMode = modeRef.current;
      const world = worldRef.current;
      const isAttract = curPhase === "start" || curPhase === "waiting";

      if (curPhase === "paused") {
        renderer.render(ctx, {
          puck: world.puck,
          p1: world.p1,
          p2: world.p2,
          viewerSeat: viewerSeatRef.current,
          orientation: orientationRef.current,
          showHomeHint: false,
          showPuck: prevPhaseRef.current !== "goal",
          isAttract: false,
          locale: prefsRef.current.locale,
          dt: 0,
        });
        return;
      }

      if (isAttract) {
        if (attractResetTimerRef.current > 0) {
          attractResetTimerRef.current -= rawDt;
          if (attractResetTimerRef.current <= 0) {
            resetForServe(world, Math.random() > 0.5 ? 1 : 2, false);
            renderer.triggerPuckDrop(world.puck.x, world.puck.y);
          }
        } else {
          const a1 = computeAiStep(world, 1, "normal", ai1Ref.current, rawDt);
          const a2 = computeAiStep(world, 2, "normal", ai2Ref.current, rawDt);
          const res = stepPhysics(world, a1.target, a2.target, rawDt, {
            simulatePuck: true,
            trackElapsed: false,
            p1MaxSpeed: a1.maxSpeed,
            p2MaxSpeed: a2.maxSpeed,
          });
          if (res.events.length > 0) {
            dispatchFx(res.events, true, false);
          }
          if (res.goalScorer) {
            attractResetTimerRef.current = 0.85;
          }
        }
      } else if (curMode === "online" && onlineRef.current) {
        const sess = onlineRef.current;
        const mySeat = sess.seat;
        const myMallet = mySeat === 1 ? world.p1 : world.p2;
        const oppMallet = mySeat === 1 ? world.p2 : world.p1;

        // Decay local cosmetic timers
        myMallet.hitPulse = Math.max(0, myMallet.hitPulse - rawDt * 5.2);
        oppMallet.hitPulse = Math.max(0, oppMallet.hitPulse - rawDt * 5.2);
        myMallet.dashCooldown = Math.max(0, myMallet.dashCooldown - rawDt);
        myMallet.dashTimer = Math.max(0, myMallet.dashTimer - rawDt);
        world.puck.squash = Math.max(0, world.puck.squash - rawDt * 6.5);

        if (
          curPhase === "countdown" ||
          curPhase === "playing" ||
          curPhase === "goal"
        ) {
          const target = computeHumanTarget(mySeat, rawDt);
          if (target) {
            const cl = clampMalletPos(target.x, target.y, mySeat);
            myMallet.vx = rawDt > 0 ? (cl.x - myMallet.x) / rawDt : 0;
            myMallet.vy = rawDt > 0 ? (cl.y - myMallet.y) / rawDt : 0;
            myMallet.x = cl.x;
            myMallet.y = cl.y;
          }
          maybeSendOnlineInput(now, myMallet.x, myMallet.y);
        }

        // Smoothly interpolate puck & opponent mallet from latest authoritative packet
        const pkt = sess.remoteState;
        if (pkt) {
          const age = clamp((now - sess.remoteReceivedAt) / 1000, 0, 0.06);
          const ox = mySeat === 1 ? pkt.m2x : pkt.m1x;
          const oy = mySeat === 1 ? pkt.m2y : pkt.m1y;
          const ovx = mySeat === 1 ? pkt.m2vx : pkt.m1vx;
          const ovy = mySeat === 1 ? pkt.m2vy : pkt.m1vy;
          const predOx = ox + ovx * age * 0.45;
          const predOy = oy + ovy * age * 0.45;
          const oppBlend = 1 - Math.exp(-42 * rawDt);
          const clampedOpp = clampMalletPos(
            oppMallet.x + (predOx - oppMallet.x) * oppBlend,
            oppMallet.y + (predOy - oppMallet.y) * oppBlend,
            mySeat === 1 ? 2 : 1
          );
          oppMallet.x = clampedOpp.x;
          oppMallet.y = clampedOpp.y;
          oppMallet.vx = ovx;
          oppMallet.vy = ovy;

          const predPx = pkt.px + pkt.pvx * age * 0.65;
          const predPy = pkt.py + pkt.pvy * age * 0.65;
          const pDist = Math.hypot(predPx - world.puck.x, predPy - world.puck.y);
          if (pDist > 210 || pkt.status === "countdown") {
            world.puck.x = pkt.px;
            world.puck.y = pkt.py;
            renderer.clearTrail();
          } else {
            const pBlend = 1 - Math.exp(-40 * rawDt);
            world.puck.x += (predPx - world.puck.x) * pBlend;
            world.puck.y += (predPy - world.puck.y) * pBlend;
          }
          world.puck.vx = pkt.pvx;
          world.puck.vy = pkt.pvy;
          world.puck.angle = pkt.pa;
          world.puck.lastHitSeat = pkt.plh;
        }
      } else if (
        curPhase === "countdown" ||
        curPhase === "playing" ||
        curPhase === "goal"
      ) {
        if (hitstopRef.current > 0) {
          hitstopRef.current = Math.max(0, hitstopRef.current - rawDt);
          // Keep player's hand 1:1 responsive even during brief impact hitstop
          const p1Live =
            inputSourceRef.current[0] === "pointer"
              ? pointerTargetRef.current[0]
              : computeHumanTarget(1, rawDt);
          const p2Live =
            curMode === "local2p"
              ? inputSourceRef.current[1] === "pointer"
                ? pointerTargetRef.current[1]
                : computeHumanTarget(2, rawDt)
              : null;
          stepPhysics(world, p1Live, p2Live, rawDt, {
            simulatePuck: false,
            trackElapsed: false,
            p1MaxSpeed: Infinity,
            p2MaxSpeed: Infinity,
          });
        } else {
          // Adaptive fixed sub-stepping matches exact frame timestamp with zero accumulator jitter
          // so direct pointer input reaches 100% of hand position within the very same rendered frame.
          const stepCount = clamp(Math.ceil(rawDt / FIXED_DT), 1, 6);
          const stepDt = rawDt / stepCount;
          const p1Ptr =
            inputSourceRef.current[0] === "pointer"
              ? pointerTargetRef.current[0]
              : null;
          const p1StartX = world.p1.x;
          const p1StartY = world.p1.y;
          const p2Ptr =
            curMode === "local2p" && inputSourceRef.current[1] === "pointer"
              ? pointerTargetRef.current[1]
              : null;
          const p2StartX = world.p2.x;
          const p2StartY = world.p2.y;

          for (let s = 1; s <= stepCount; s++) {
            const alpha = s / stepCount;
            const p = phaseRef.current;
            const p1Target = p1Ptr
              ? {
                  x: p1StartX + (p1Ptr.x - p1StartX) * alpha,
                  y: p1StartY + (p1Ptr.y - p1StartY) * alpha,
                }
              : computeHumanTarget(1, stepDt);
            let p2Target: Vec2 | null = null;
            let p2Max = MAX_MALLET_SPEED;

            if (curMode === "local2p") {
              p2Target = p2Ptr
                ? {
                    x: p2StartX + (p2Ptr.x - p2StartX) * alpha,
                    y: p2StartY + (p2Ptr.y - p2StartY) * alpha,
                  }
                : computeHumanTarget(2, stepDt);
              p2Max = Infinity;
            } else if (p === "playing") {
              const ai = computeAiStep(
                world,
                2,
                prefsRef.current.difficulty,
                ai2Ref.current,
                stepDt
              );
              p2Target = ai.target;
              p2Max = ai.maxSpeed;
            }

            if (p === "countdown") {
              phaseTimerRef.current -= stepDt;
              stepPhysics(world, p1Target, p2Target, stepDt, {
                simulatePuck: false,
                trackElapsed: false,
                p1MaxSpeed: Infinity,
                p2MaxSpeed: curMode === "local2p" ? Infinity : MAX_MALLET_SPEED,
              });
              const step = Math.max(
                0,
                Math.ceil(phaseTimerRef.current / COUNTDOWN_STEP_SEC)
              );
              if (step < lastCdStepRef.current && step >= 1 && step <= 3) {
                lastCdStepRef.current = step;
                flashCountdown(step as 1 | 2 | 3);
                sound.playCountdown(step as 1 | 2 | 3);
              }
              if (phaseTimerRef.current <= 0) {
                setPhaseSync("playing");
                flashCountdown(0);
                sound.playCountdown(0);
              }
            } else if (p === "playing") {
              const res = stepPhysics(world, p1Target, p2Target, stepDt, {
                simulatePuck: true,
                trackElapsed: true,
                p1MaxSpeed: Infinity,
                p2MaxSpeed: p2Max,
              });
              if (res.events.length > 0) {
                dispatchFx(res.events, false, false);
              }
              if (res.goalScorer) {
                syncHudNow(true);
                const g1 = world.stats.p1Goals;
                const g2 = world.stats.p2Goals;
                if (
                  g1 >= targetScoreRef.current ||
                  g2 >= targetScoreRef.current
                ) {
                  finishOfflineMatch(g1 >= targetScoreRef.current ? 1 : 2);
                  break;
                }
                nextServeRef.current = res.goalScorer === 1 ? 2 : 1;
                phaseTimerRef.current = GOAL_CELEBRATION_SEC;
                setPhaseSync("goal");
                break;
              }
            } else if (p === "goal") {
              phaseTimerRef.current -= stepDt;
              stepPhysics(world, p1Target, p2Target, stepDt, {
                simulatePuck: false,
                trackElapsed: false,
                p1MaxSpeed: Infinity,
                p2MaxSpeed: curMode === "local2p" ? Infinity : MAX_MALLET_SPEED,
              });
              if (phaseTimerRef.current <= 0) {
                resetForServe(world, nextServeRef.current, false);
                renderer.triggerPuckDrop(world.puck.x, world.puck.y);
                setPhaseSync("playing");
              }
            }
          }
          syncHudNow(false);
        }
      }

      const showPuck = isAttract
        ? attractResetTimerRef.current <= 0
        : phaseRef.current !== "goal";

      renderer.render(ctx, {
        puck: world.puck,
        p1: world.p1,
        p2: world.p2,
        viewerSeat: viewerSeatRef.current,
        orientation: orientationRef.current,
        showHomeHint: phaseRef.current === "countdown",
        showPuck,
        isAttract,
        locale: prefsRef.current.locale,
        dt: rawDt,
      });
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [
    dispatchFx,
    finishOfflineMatch,
    flashCountdown,
    setPhaseSync,
    syncCanvasSize,
    syncHudNow,
  ]);

  // Pointer handlers: mouse = absolute 1:1, touch = relative (delta-based, never jumps)
  const mapPointerToCanonical = (
    e: React.PointerEvent<HTMLCanvasElement>,
    seat: Seat
  ): Vec2 | null => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer) return null;
    const rect = canvas.getBoundingClientRect();
    const v = renderer.screenToView(e.clientX, e.clientY, rect);
    const c = viewToCanonical(
      v.x,
      v.y,
      viewerSeatRef.current,
      orientationRef.current
    );
    return clampMalletPos(c.x, c.y, seat);
  };

  const viewPointOf = (e: React.PointerEvent<HTMLCanvasElement>): Vec2 | null => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer) return null;
    return renderer.screenToView(e.clientX, e.clientY, canvas.getBoundingClientRect());
  };

  const applyTouchDelta = (dx: number, dy: number, seat: Seat) => {
    const m = seat === 1 ? worldRef.current.p1 : worldRef.current.p2;
    const base = pointerTargetRef.current[seat - 1] ?? { x: m.x, y: m.y };
    // Convert the finger's on-screen displacement into canonical table units.
    // Clamp after adding so reversing direction from a wall has zero deadzone.
    const d = viewVecToCanonical(
      dx,
      dy,
      viewerSeatRef.current,
      orientationRef.current
    );
    pointerTargetRef.current[seat - 1] = clampMalletPos(
      base.x + d.x,
      base.y + d.y,
      seat
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    sound.unlock();
    const p = phaseRef.current;
    if (p !== "countdown" && p !== "playing" && p !== "goal") return;
    const v = viewPointOf(e);
    if (!v) return;
    const c = viewToCanonical(
      v.x,
      v.y,
      viewerSeatRef.current,
      orientationRef.current
    );

    const seat: Seat =
      modeRef.current === "local2p"
        ? c.y >= HALF_H
          ? 1
          : 2
        : viewerSeatRef.current;

    activePointersRef.current.set(e.pointerId, seat);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic
    }
    inputSourceRef.current[seat - 1] = "pointer";

    if (e.pointerType === "touch") {
      // Relative touch: keep mallet where it is and remember finger start position
      const m = seat === 1 ? worldRef.current.p1 : worldRef.current.p2;
      pointerTargetRef.current[seat - 1] = clampMalletPos(m.x, m.y, seat);
      touchLastViewRef.current.set(e.pointerId, v);
    } else {
      pointerTargetRef.current[seat - 1] = mapPointerToCanonical(e, seat);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = phaseRef.current;
    if (p !== "countdown" && p !== "playing" && p !== "goal") return;

    const ownedSeat = activePointersRef.current.get(e.pointerId);
    if (ownedSeat) {
      inputSourceRef.current[ownedSeat - 1] = "pointer";
      if (e.pointerType === "touch") {
        const v = viewPointOf(e);
        if (!v) return;
        const last = touchLastViewRef.current.get(e.pointerId);
        if (last) applyTouchDelta(v.x - last.x, v.y - last.y, ownedSeat);
        touchLastViewRef.current.set(e.pointerId, v);
      } else {
        pointerTargetRef.current[ownedSeat - 1] = mapPointerToCanonical(
          e,
          ownedSeat
        );
      }
      return;
    }

    // Effortless hover tracking for desktop mouse in 1P and Online modes (zero deadzone)
    if (e.pointerType === "mouse" && modeRef.current !== "local2p") {
      const seat = viewerSeatRef.current;
      inputSourceRef.current[seat - 1] = "pointer";
      pointerTargetRef.current[seat - 1] = mapPointerToCanonical(e, seat);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    touchLastViewRef.current.delete(e.pointerId);
    try {
      if (canvasRef.current?.hasPointerCapture(e.pointerId)) {
        canvasRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const copy = t(prefs.locale);
  const homeGoals = viewerSeat === 1 ? hud.p1Goals : hud.p2Goals;
  const awayGoals = viewerSeat === 1 ? hud.p2Goals : hud.p1Goals;
  const homePoints = viewerSeat === 1 ? hud.p1Points : hud.p2Points;

  const homeName =
    mode === "online" && roomMeta
      ? viewerSeat === 1
        ? roomMeta.hostName
        : (roomMeta.guestName ?? copy.you)
      : mode === "local2p"
        ? copy.p1
        : prefs.playerName === "PLAYER 1"
          ? copy.you
          : prefs.playerName;

  const awayName =
    mode === "online" && roomMeta
      ? viewerSeat === 1
        ? (roomMeta.guestName ?? copy.p2)
        : roomMeta.hostName
      : mode === "local2p"
        ? copy.p2
        : `${copy.aiPrefix} · ${copy.diff[prefs.difficulty]}`;

  const isInMatch =
    phase === "countdown" ||
    phase === "playing" ||
    phase === "goal" ||
    phase === "paused";

  const opponentDisconnected =
    mode === "online" &&
    roomMeta !== null &&
    (phase === "playing" || phase === "countdown" || phase === "goal") &&
    (viewerSeat === 1 ? !roomMeta.guestConnected : !roomMeta.hostConnected);

  const localBest = localScores.length > 0 ? localScores[0].score : 0;

  return (
    <main className="relative flex h-dvh w-screen flex-col overflow-hidden select-none bg-[#090F1C]">
      {/* Architectural dark slate ambient backdrop */}
      <Image
        src="/images/arena-floor.jpg"
        alt=""
        aria-hidden="true"
        fill
        priority
        sizes="100vw"
        className="pointer-events-none object-cover opacity-90"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(15,23,42,0.08)_0%,rgba(6,10,20,0.68)_100%)]"
      />

      {/* Top HUD */}
      <TopHud
        phase={phase}
        mode={mode}
        difficulty={prefs.difficulty}
        locale={prefs.locale}
        muted={prefs.muted}
        homeName={homeName}
        awayName={awayName}
        homeGoals={homeGoals}
        awayGoals={awayGoals}
        targetScore={
          mode === "online" && roomMeta ? roomMeta.targetScore : prefs.targetScore
        }
        homePoints={homePoints}
        rally={hud.rally}
        elapsedSec={hud.elapsedSec}
        roomCode={mode === "online" ? (roomMeta?.code ?? null) : null}
        pingMs={pingMs}
        onlineConnected={onlineConnected}
        onToggleMute={() => {
          sound.unlock();
          updatePrefs({ muted: !prefs.muted });
        }}
        onToggleLocale={() => {
          sound.unlock();
          sound.playUiClick(660);
          updatePrefs({ locale: prefs.locale === "zh" ? "en" : "zh" });
        }}
        onTogglePause={togglePause}
        onOpenLeaderboard={() => {
          sound.unlock();
          sound.playUiClick(680);
          setLbInitialTab("local");
          setShowLeaderboard(true);
        }}
      />

      {/* Arena canvas stage */}
      <div
        ref={containerRef}
        className="relative flex min-h-0 flex-1 w-full items-center justify-center"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          data-testid="arena-canvas"
          className={`block h-full w-full touch-none ${
            isInMatch && phase !== "paused"
              ? mode === "local2p"
                ? "cursor-crosshair"
                : "cursor-none"
              : "cursor-default"
          }`}
        />

        {/* Subtle dim scrim only on start screen so overlay pops while live match stays vivid */}
        {phase === "start" && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-slate-950/28"
          />
        )}

        {/* Opponent reconnecting notice */}
        {opponentDisconnected && (
          <div className="pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2">
            <div className="glass-pill flex items-center gap-2 rounded-full border-amber-400/40 px-3.5 py-1.5 text-xs font-semibold text-amber-200 whitespace-nowrap">
              <WifiOff className="h-3.5 w-3.5 animate-pulse" />
              {copy.opponentReconnecting}
            </div>
          </div>
        )}

        {/* Countdown 3-2-1-GO! */}
        {countdownDisplay && (phase === "countdown" || phase === "playing") && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <span
              key={countdownKey}
              data-testid="countdown-badge"
              className={`animate-count-beat font-mono text-7xl sm:text-8xl font-extrabold tracking-tight drop-shadow-[0_10px_28px_rgba(2,6,23,0.72)] ${
                countdownDisplay === "GO!"
                  ? "text-amber-400 [-webkit-text-stroke:3px_#0F172A]"
                  : "text-slate-900 [-webkit-text-stroke:3px_#FFFFFF]"
              }`}
            >
              {countdownDisplay}
            </span>
          </div>
        )}

        {/* Goal celebration banner */}
        {goalBanner && phase !== "gameover" && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-4">
            <div
              key={goalBanner.startedAt}
              className="animate-goal-slam flex flex-col items-center text-center"
            >
              <div
                className={`rounded-3xl border-2 px-7 py-3 shadow-[0_20px_50px_rgba(2,6,23,0.65)] backdrop-blur-md ${
                  goalBanner.isMine
                    ? "border-sky-300 bg-slate-950/88 text-sky-300"
                    : "border-rose-400 bg-slate-950/88 text-rose-400"
                }`}
              >
                <div className="text-4xl sm:text-5xl font-extrabold tracking-tight">
                  {mode === "local2p"
                    ? `${goalBanner.scorer === 1 ? "P1" : "P2"} ${copy.goal}`
                    : goalBanner.isMine
                      ? copy.goal
                      : copy.conceded}
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold">
                  <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-white">
                    {goalBanner.speedKmh} KM/H
                  </span>
                  {goalBanner.isPower && (
                    <span className="rounded-full bg-amber-400/25 px-2 py-0.5 text-amber-300">
                      {copy.powerShot}
                    </span>
                  )}
                  {goalBanner.isBank && (
                    <span className="rounded-full bg-emerald-400/25 px-2 py-0.5 text-emerald-300">
                      {copy.bankShot}
                    </span>
                  )}
                  {goalBanner.isOwnGoal && (
                    <span className="rounded-full bg-rose-500/25 px-2 py-0.5 text-rose-200">
                      {copy.ownGoal}
                    </span>
                  )}
                  {(goalBanner.isMine || mode === "local2p") && (
                    <span className="rounded-full bg-amber-400 px-2 py-0.5 font-mono text-slate-950">
                      +{goalBanner.pointsAwarded}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Start screen overlay */}
        {phase === "start" && !showOnlineModal && !showLeaderboard && (
          <StartOverlay
            locale={prefs.locale}
            difficulty={prefs.difficulty}
            targetScore={prefs.targetScore}
            localBest={localBest}
            onChangeDifficulty={(d: Difficulty) => {
              sound.unlock();
              sound.playUiClick(640);
              updatePrefs({ difficulty: d });
            }}
            onChangeTargetScore={(s) => {
              sound.unlock();
              sound.playUiClick(680);
              targetScoreRef.current = s;
              updatePrefs({ targetScore: s });
            }}
            onStartAi={() => startOfflineMatch("ai")}
            onStartLocal={() => startOfflineMatch("local2p")}
            onOpenOnline={() => {
              sound.unlock();
              sound.playUiClick(720);
              setShowOnlineModal(true);
            }}
            onOpenLeaderboard={() => {
              sound.unlock();
              sound.playUiClick(680);
              setLbInitialTab("local");
              setShowLeaderboard(true);
            }}
          />
        )}
      </div>

      {/* Slim bottom strip: mobile/tablet arcade points in solo AI */}
      {isInMatch && mode === "ai" && (
        <div className="relative z-20 flex lg:hidden h-10 shrink-0 items-center justify-center gap-2 px-3 pb-2">
          <div className="glass-pill flex items-center gap-3 rounded-full px-3.5 py-1 text-xs">
            <span className="text-slate-400 font-medium">
              {copy.aiPrefix} · {copy.diff[prefs.difficulty]}
            </span>
            <span className="h-3 w-px bg-white/15" />
            <span className="text-slate-400 font-medium">{copy.score}</span>
            <span className="font-mono font-bold text-amber-300 tabular-nums">
              {homePoints.toLocaleString()}
            </span>
          </div>
        </div>
      )}

      {/* Slim bottom strip: online quick emotes */}
      {isInMatch && mode === "online" && (
        <div className="relative z-20 flex h-11 shrink-0 items-center justify-center gap-2 px-3 pb-2">
          <div className="glass-pill flex items-center gap-1 rounded-full px-2 py-1">
            {EMOTE_LIST.map((em) => (
              <button
                key={em.id}
                type="button"
                disabled={emoteCooldown}
                onClick={() => handleEmote(em.id)}
                data-testid={`emote-${em.id}`}
                className="flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold text-slate-200 transition hover:bg-white/15 active:scale-95 disabled:opacity-45 cursor-pointer"
              >
                <span>{em.glyph}</span>
                <span className="hidden sm:inline text-[10px] tracking-wide">
                  {em.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Online Lobby & Waiting Room */}
      {showOnlineModal && (
        <OnlineModal
          locale={prefs.locale}
          playerName={prefs.playerName}
          defaultTargetScore={prefs.targetScore}
          initialJoinCode={initialJoinCode}
          waitingRoom={phase === "waiting" ? roomMeta : null}
          onChangePlayerName={(name) => updatePrefs({ playerName: name })}
          onJoinedRoom={connectOnlineRoom}
          onLeaveWaiting={returnToMenu}
          onClose={() => {
            setShowOnlineModal(false);
            setInitialJoinCode("");
            if (
              typeof window !== "undefined" &&
              window.location.search.includes("room=")
            ) {
              window.history.replaceState({}, "", window.location.pathname);
            }
          }}
        />
      )}

      {/* Pause / Online Menu Overlay */}
      {(phase === "paused" || (mode === "online" && onlineMenuOpen)) && (
        <PauseOverlay
          locale={prefs.locale}
          mode={mode}
          muted={prefs.muted}
          orientationPref={prefs.orientation}
          onResume={() => {
            if (mode === "online") setOnlineMenuOpen(false);
            else togglePause();
          }}
          onRestart={() => {
            if (mode !== "online") startOfflineMatch(mode);
          }}
          onToggleMute={() => updatePrefs({ muted: !prefs.muted })}
          onChangeOrientation={(pref) => updatePrefs({ orientation: pref })}
          onExit={returnToMenu}
        />
      )}

      {/* Game Over Overlay */}
      {phase === "gameover" && gameOver && !showLeaderboard && (
        <GameOverOverlay
          locale={prefs.locale}
          summary={gameOver}
          initialName={
            gameOver.mode === "local2p"
              ? gameOver.winnerSeat === 1
                ? "P1"
                : "P2"
              : prefs.playerName
          }
          localScores={localScores}
          roomMeta={roomMeta}
          onSaveGlobal={handleSaveGlobalScore}
          onRestart={() => {
            if (mode !== "online") startOfflineMatch(mode);
          }}
          onRematch={() => {
            sound.playUiClick(740);
            void sendOnlineAction("rematch");
          }}
          onOpenLeaderboard={() => {
            setLbInitialTab("local");
            setShowLeaderboard(true);
          }}
          onMainMenu={returnToMenu}
        />
      )}

      {/* Leaderboard Modal */}
      {showLeaderboard && (
        <LeaderboardModal
          locale={prefs.locale}
          localScores={localScores}
          highlightMatchKey={lastMatchKey}
          initialTab={lbInitialTab}
          onClearLocal={() => {
            clearLocalScores();
            setLocalScores([]);
          }}
          onClose={() => setShowLeaderboard(false)}
        />
      )}
    </main>
  );
}
