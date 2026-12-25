"use client";

import { Play, Trophy, Users, Wifi } from "lucide-react";
import { TARGET_SCORE_OPTIONS } from "@/game/constants";
import { t } from "@/game/i18n";
import type { Difficulty, Locale } from "@/game/types";
import { BrandMark } from "./BrandMark";

interface StartOverlayProps {
  locale: Locale;
  difficulty: Difficulty;
  targetScore: 3 | 5 | 7;
  localBest: number;
  onChangeDifficulty: (d: Difficulty) => void;
  onChangeTargetScore: (s: 3 | 5 | 7) => void;
  onStartAi: () => void;
  onStartLocal: () => void;
  onOpenOnline: () => void;
  onOpenLeaderboard: () => void;
}

const DIFFS: Difficulty[] = ["easy", "normal", "hard"];

export function StartOverlay({
  locale,
  difficulty,
  targetScore,
  localBest,
  onChangeDifficulty,
  onChangeTargetScore,
  onStartAi,
  onStartLocal,
  onOpenOnline,
  onOpenLeaderboard,
}: StartOverlayProps) {
  const copy = t(locale);

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
      <div className="glass-panel animate-panel-in pointer-events-auto w-full max-w-[396px] rounded-3xl p-5 sm:p-6">
        {/* Title lockup */}
        <div className="flex flex-col items-center text-center">
          <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/12 bg-white/[0.06] shadow-inner">
            <BrandMark size={32} />
          </div>
          <h1 className="text-4xl sm:text-[42px] font-bold leading-none tracking-tight text-white">
            {copy.title}
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm font-medium text-slate-300">
            {copy.subtitle}
          </p>
        </div>

        {/* Compact match tuning pills */}
        <div className="mt-5 grid grid-cols-[1fr_auto] gap-2">
          <div className="flex items-center rounded-xl border border-white/10 bg-slate-950/65 p-1">
            {DIFFS.map((d) => {
              const active = difficulty === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangeDifficulty(d)}
                  data-testid={`diff-${d}`}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-white text-slate-950 shadow-sm"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {copy.diff[d]}
                </button>
              );
            })}
          </div>

          <div
            className="flex items-center rounded-xl border border-white/10 bg-slate-950/65 p-1"
            aria-label={copy.targetScore}
          >
            {TARGET_SCORE_OPTIONS.map((s) => {
              const active = targetScore === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChangeTargetScore(s)}
                  data-testid={`target-${s}`}
                  className={`rounded-lg px-2.5 py-1.5 font-mono text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-amber-400 text-slate-950 shadow-sm"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {s}
                  {copy.goalsUnit}
                </button>
              );
            })}
          </div>
        </div>

        {/* Primary actions */}
        <div className="mt-3.5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onStartAi}
            data-testid="start-ai-btn"
            className="btn-primary-cobalt flex h-12 w-full items-center justify-between rounded-2xl px-5 text-white cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-base font-bold tracking-wide">
              <Play className="h-4 w-4 fill-current" />
              {copy.playAi}
            </span>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-100 whitespace-nowrap">
              {copy.playAiSub}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenOnline}
            data-testid="open-online-btn"
            className="btn-online-emerald flex h-12 w-full items-center justify-between rounded-2xl px-5 text-emerald-50 cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-base font-bold tracking-wide">
              <Wifi className="h-4 w-4 text-emerald-300" />
              {copy.playOnline}
            </span>
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200 whitespace-nowrap">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              {copy.playOnlineSub}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onStartLocal}
              data-testid="start-local-btn"
              className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3 text-sm font-semibold text-slate-100 transition hover:border-white/25 hover:bg-white/[0.12] active:scale-[0.99] cursor-pointer whitespace-nowrap"
            >
              <Users className="h-4 w-4 text-rose-300 shrink-0" />
              {copy.playLocal}
            </button>

            <button
              type="button"
              onClick={onOpenLeaderboard}
              data-testid="open-leaderboard-btn"
              className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3 text-sm font-semibold text-slate-100 transition hover:border-amber-300/40 hover:bg-white/[0.12] active:scale-[0.99] cursor-pointer whitespace-nowrap"
            >
              <Trophy className="h-4 w-4 text-amber-300 shrink-0" />
              <span>{copy.leaderboard}</span>
              {localBest > 0 && (
                <span className="hidden sm:inline font-mono text-[10px] font-bold text-amber-300/90 tabular-nums">
                  {localBest >= 10000
                    ? `${(localBest / 1000).toFixed(1)}k`
                    : localBest.toLocaleString()}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Minimal controls line */}
        <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-400">
          <span className="hidden sm:inline">{copy.controlsHintDesktop}</span>
          <span className="sm:hidden">{copy.controlsHintTouch}</span>
        </p>
      </div>
    </div>
  );
}
