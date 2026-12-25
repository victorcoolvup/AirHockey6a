"use client";

import {
  Flame,
  Pause,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { formatDuration, t } from "@/game/i18n";
import type { Difficulty, GameMode, GamePhase, Locale } from "@/game/types";
import { BrandMark } from "./BrandMark";

interface TopHudProps {
  phase: GamePhase;
  mode: GameMode;
  difficulty: Difficulty;
  locale: Locale;
  muted: boolean;
  homeName: string;
  awayName: string;
  homeGoals: number;
  awayGoals: number;
  targetScore: number;
  homePoints: number;
  rally: number;
  elapsedSec: number;
  roomCode: string | null;
  pingMs: number | null;
  onlineConnected: boolean;
  onToggleMute: () => void;
  onToggleLocale: () => void;
  onTogglePause: () => void;
  onOpenLeaderboard: () => void;
}

function GoalPips({
  scored,
  target,
  tone,
  reverse,
}: {
  scored: number;
  target: number;
  tone: "home" | "away";
  reverse?: boolean;
}) {
  const activeClass =
    tone === "home"
      ? "bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]"
      : "bg-rose-500 shadow-[0_0_8px_rgba(251,113,133,0.85)]";
  return (
    <div
      className={`hidden md:flex items-center gap-1 ${reverse ? "flex-row-reverse" : ""}`}
      aria-hidden="true"
    >
      {Array.from({ length: target }).map((_, i) => (
        <span
          key={i}
          className={`h-1.5 w-2.5 rounded-full transition-all duration-200 ${
            i < scored ? activeClass : "bg-white/15"
          }`}
        />
      ))}
    </div>
  );
}

export function TopHud({
  phase,
  mode,
  difficulty,
  locale,
  muted,
  homeName,
  awayName,
  homeGoals,
  awayGoals,
  targetScore,
  homePoints,
  rally,
  elapsedSec,
  roomCode,
  pingMs,
  onlineConnected,
  onToggleMute,
  onToggleLocale,
  onTogglePause,
  onOpenLeaderboard,
}: TopHudProps) {
  const copy = t(locale);
  const isInMatch =
    phase === "countdown" ||
    phase === "playing" ||
    phase === "goal" ||
    phase === "paused";

  return (
    <header className="relative z-20 flex h-14 sm:h-16 w-full shrink-0 items-center justify-between gap-2 px-3 sm:px-5">
      {/* Left slot */}
      <div className="flex min-w-0 items-center gap-2 sm:w-56">
        {!isInMatch ? (
          <div className="glass-pill flex items-center gap-2 rounded-full px-3 py-1.5">
            <BrandMark size={22} />
            <span className="text-xs font-bold tracking-[0.2em] text-slate-100 whitespace-nowrap">
              {copy.brand}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 min-w-0">
            {mode === "online" && roomCode ? (
              <div className="glass-pill flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono font-semibold text-slate-200 whitespace-nowrap">
                {onlineConnected ? (
                  <Wifi className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-amber-400 shrink-0 animate-pulse" />
                )}
                <span className="tracking-wider">{roomCode}</span>
                {pingMs !== null && (
                  <span className="hidden sm:inline text-slate-400 tabular-nums">
                    {pingMs}ms
                  </span>
                )}
              </div>
            ) : (
              <div className="glass-pill hidden sm:flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-slate-200 whitespace-nowrap">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                <span>
                  {mode === "ai"
                    ? `${copy.aiPrefix} · ${copy.diff[difficulty]}`
                    : copy.playLocal}
                </span>
              </div>
            )}

            {mode !== "local2p" && (
              <div
                className="glass-pill hidden lg:flex items-center gap-1.5 rounded-full px-3 py-1 text-xs whitespace-nowrap"
                data-testid="hud-points"
              >
                <span className="text-slate-400 font-medium">{copy.score}</span>
                <span className="font-mono font-bold text-amber-300 tabular-nums">
                  {homePoints.toLocaleString()}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Center scoreboard (only during active match) */}
      {isInMatch ? (
        <div
          className="glass-pill flex items-center gap-2 sm:gap-3.5 rounded-2xl px-3 sm:px-5 py-1.5 min-w-0"
          data-testid="scoreboard"
        >
          {/* Home (Cobalt) */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex flex-col items-end min-w-0">
              <span className="max-w-[68px] sm:max-w-[110px] truncate text-[11px] sm:text-xs font-bold tracking-wide text-sky-300">
                {homeName}
              </span>
              <GoalPips
                scored={homeGoals}
                target={targetScore}
                tone="home"
                reverse
              />
            </div>
            <span
              className="font-mono text-2xl sm:text-3xl font-extrabold leading-none text-white tabular-nums w-6 sm:w-8 text-center drop-shadow-[0_0_12px_rgba(0,184,255,0.5)]"
              data-testid="score-home"
            >
              {homeGoals}
            </span>
          </div>

          {/* Center timer / rally */}
          <div className="flex flex-col items-center justify-center px-1.5 sm:px-2 border-x border-white/10 min-w-[46px] sm:min-w-[58px]">
            {rally >= 3 ? (
              <span className="flex items-center gap-0.5 text-[10px] sm:text-[11px] font-mono font-extrabold text-amber-300 tabular-nums whitespace-nowrap">
                <Flame className="h-3 w-3 text-amber-400" />×{rally}
              </span>
            ) : (
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 whitespace-nowrap">
                FT {targetScore}
              </span>
            )}
            <span className="font-mono text-[11px] sm:text-xs font-semibold text-slate-200 tabular-nums leading-tight">
              {formatDuration(elapsedSec)}
            </span>
          </div>

          {/* Away (Coral) */}
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="font-mono text-2xl sm:text-3xl font-extrabold leading-none text-white tabular-nums w-6 sm:w-8 text-center drop-shadow-[0_0_12px_rgba(255,59,48,0.5)]"
              data-testid="score-away"
            >
              {awayGoals}
            </span>
            <div className="flex flex-col items-start min-w-0">
              <span className="max-w-[68px] sm:max-w-[110px] truncate text-[11px] sm:text-xs font-bold tracking-wide text-rose-300">
                {awayName}
              </span>
              <GoalPips scored={awayGoals} target={targetScore} tone="away" />
            </div>
          </div>
        </div>
      ) : (
        <div className="hidden sm:block" />
      )}

      {/* Right utility controls */}
      <div className="flex items-center justify-end gap-1.5 sm:gap-2 sm:w-56 shrink-0">
        {!isInMatch && (
          <button
            type="button"
            onClick={onOpenLeaderboard}
            aria-label={copy.leaderboard}
            className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-amber-300 transition hover:border-amber-300/50 hover:bg-slate-800/90 cursor-pointer"
          >
            <Trophy className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleLocale}
          aria-label="Switch language"
          className={`glass-pill h-9 rounded-full px-2.5 text-[11px] font-bold tracking-wider text-slate-200 transition hover:border-white/30 hover:text-white cursor-pointer whitespace-nowrap ${
            isInMatch ? "hidden sm:flex items-center justify-center" : "flex items-center justify-center"
          }`}
        >
          {locale === "zh" ? "EN" : "繁中"}
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? copy.soundOff : copy.soundOn}
          className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-slate-200 transition hover:border-white/30 hover:text-white cursor-pointer"
        >
          {muted ? (
            <VolumeX className="h-4 w-4 text-slate-400" />
          ) : (
            <Volume2 className="h-4 w-4 text-sky-300" />
          )}
        </button>

        {isInMatch && (
          <button
            type="button"
            onClick={onTogglePause}
            aria-label={copy.pause}
            data-testid="pause-btn"
            className="glass-pill flex h-9 w-9 sm:w-auto sm:px-3 items-center justify-center gap-1.5 rounded-full text-slate-100 transition hover:border-white/35 hover:bg-slate-800/90 cursor-pointer whitespace-nowrap"
          >
            <Pause className="h-4 w-4" />
            <span className="hidden sm:inline text-xs font-semibold">
              {copy.pause}
            </span>
          </button>
        )}
      </div>
    </header>
  );
}
