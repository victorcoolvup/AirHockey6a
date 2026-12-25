"use client";

import { useState } from "react";
import {
  Check,
  Home,
  Loader2,
  RotateCcw,
  Sparkles,
  Trophy,
  Upload,
} from "lucide-react";
import { formatDuration, t } from "@/game/i18n";
import type {
  GameOverSummary,
  Locale,
  RoomMeta,
  ScoreEntry,
} from "@/game/types";

interface GameOverOverlayProps {
  locale: Locale;
  summary: GameOverSummary;
  initialName: string;
  localScores: ScoreEntry[];
  roomMeta: RoomMeta | null;
  onSaveGlobal: (name: string) => Promise<boolean>;
  onRestart: () => void;
  onRematch: () => void;
  onOpenLeaderboard: () => void;
  onMainMenu: () => void;
}

export function GameOverOverlay({
  locale,
  summary,
  initialName,
  localScores,
  roomMeta,
  onSaveGlobal,
  onRestart,
  onRematch,
  onOpenLeaderboard,
  onMainMenu,
}: GameOverOverlayProps) {
  const copy = t(locale);
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(summary.savedToGlobal);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  const isOnline = summary.mode === "online";
  const isLocal2p = summary.mode === "local2p";

  const headline = isLocal2p
    ? summary.winnerSeat === 1
      ? copy.p1Wins
      : copy.p2Wins
    : summary.won
      ? copy.victory
      : copy.defeat;

  const headlineTone = isLocal2p
    ? summary.winnerSeat === 1
      ? "text-sky-300"
      : "text-rose-400"
    : summary.won
      ? "text-amber-300"
      : "text-rose-400";

  const myVoted =
    isOnline && roomMeta
      ? summary.mySeat === 1
        ? roomMeta.rematchVotes.p1
        : roomMeta.rematchVotes.p2
      : false;
  const oppVoted =
    isOnline && roomMeta
      ? summary.mySeat === 1
        ? roomMeta.rematchVotes.p2
        : roomMeta.rematchVotes.p1
      : false;
  const roomClosed =
    isOnline &&
    (!roomMeta ||
      roomMeta.status === "abandoned" ||
      summary.reason === "forfeit" ||
      summary.reason === "disconnect");

  const homeName = summary.mySeat === 1 ? summary.p1Name : summary.p2Name;
  const awayName = summary.mySeat === 1 ? summary.p2Name : summary.p1Name;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim().slice(0, 16);
    if (!cleaned) {
      setSaveErr(copy.errNameRequired);
      return;
    }
    setSaveErr(null);
    setSaving(true);
    const ok = await onSaveGlobal(cleaned);
    setSaving(false);
    if (ok) setSaved(true);
    else setSaveErr(copy.errGeneric);
  };

  const bonusChips: Array<{ label: string; value: number }> = [
    { label: copy.winBonus, value: summary.breakdown.victoryBonus },
    { label: copy.marginBonus, value: summary.breakdown.marginBonus },
    { label: copy.speedBonus, value: summary.breakdown.speedBonus },
    { label: copy.shutoutBonus, value: summary.breakdown.shutoutBonus },
  ].filter((b) => b.value > 0);

  const topLocal = localScores.slice(0, 4);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-sm"
      data-testid="gameover-overlay"
    >
      <div className="glass-panel animate-panel-in thin-scroll flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[430px] flex-col overflow-y-auto rounded-3xl p-5 sm:p-6">
        {/* Header */}
        <div className="text-center">
          {summary.isNewLocalBest && (
            <div className="mb-2 inline-flex items-center gap-1 rounded-full border border-amber-300/45 bg-amber-400/15 px-3 py-0.5 text-[11px] font-bold text-amber-200">
              <Sparkles className="h-3 w-3" />
              {copy.newBest}
            </div>
          )}
          <h2
            className={`text-3xl sm:text-4xl font-extrabold tracking-tight ${headlineTone}`}
            data-testid="gameover-headline"
          >
            {headline}
          </h2>
          {summary.reason && summary.reason !== "score" && (
            <p className="mt-1 text-xs text-slate-300">
              {summary.won ? copy.wonByForfeit : copy.lostByForfeit}
            </p>
          )}

          {/* Match score */}
          <div className="mt-3 flex items-center justify-center gap-4">
            <div className="text-right min-w-0">
              <div className="max-w-[100px] truncate text-xs font-semibold text-sky-300">
                {homeName}
              </div>
            </div>
            <div className="flex items-baseline gap-2.5 font-mono text-4xl font-extrabold tabular-nums">
              <span className="text-white">{summary.myGoals}</span>
              <span className="text-xl text-slate-500">:</span>
              <span className="text-white">{summary.oppGoals}</span>
            </div>
            <div className="text-left min-w-0">
              <div className="max-w-[100px] truncate text-xs font-semibold text-rose-300">
                {awayName}
              </div>
            </div>
          </div>
        </div>

        {/* Arcade score card */}
        <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/65 p-3.5">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-semibold text-slate-400">
              {copy.finalScore}
            </span>
            <span
              className="font-mono text-2xl font-extrabold text-amber-300 tabular-nums"
              data-testid="gameover-total-score"
            >
              {summary.breakdown.total.toLocaleString()}
            </span>
          </div>

          {bonusChips.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {bonusChips.map((chip) => (
                <span
                  key={chip.label}
                  className="rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-200 tabular-nums"
                >
                  {chip.label}{" "}
                  <span className="font-mono font-bold text-amber-300">
                    +{chip.value.toLocaleString()}
                  </span>
                </span>
              ))}
            </div>
          )}

          <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-white/8 pt-2.5 text-center">
            <div>
              <div className="font-mono text-xs font-bold text-white tabular-nums">
                {summary.maxSpeedKmh}
              </div>
              <div className="text-[10px] text-slate-400">km/h</div>
            </div>
            <div>
              <div className="font-mono text-xs font-bold text-white tabular-nums">
                ×{summary.bestRally}
              </div>
              <div className="text-[10px] text-slate-400">{copy.bestRally}</div>
            </div>
            <div>
              <div className="font-mono text-xs font-bold text-white tabular-nums">
                {summary.saves}
              </div>
              <div className="text-[10px] text-slate-400">{copy.saves}</div>
            </div>
            <div>
              <div className="font-mono text-xs font-bold text-white tabular-nums">
                {formatDuration(summary.durationSec)}
              </div>
              <div className="text-[10px] text-slate-400">{copy.duration}</div>
            </div>
          </div>
        </div>

        {/* Save callsign to Global Leaderboard (offline modes) */}
        {!isOnline && summary.breakdown.total > 0 && (
          <form onSubmit={(e) => void handleSave(e)} className="mt-3 flex gap-2">
            <input
              type="text"
              maxLength={16}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (saved) setSaved(false);
              }}
              placeholder={copy.callsignPlaceholder}
              aria-label={copy.callsign}
              data-testid="gameover-name-input"
              className="h-9 min-w-0 flex-1 rounded-xl border border-white/12 bg-slate-950/75 px-3 text-xs font-semibold text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving || saved}
              data-testid="save-score-btn"
              className={`flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition whitespace-nowrap ${
                saved
                  ? "border border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
                  : "border border-amber-300/45 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30 cursor-pointer"
              }`}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : saved ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {saving ? copy.saving : saved ? copy.savedScore : copy.saveScore}
            </button>
          </form>
        )}
        {saveErr && (
          <p className="mt-1 text-[11px] text-rose-300">{saveErr}</p>
        )}

        {/* Mini local high-score table */}
        {topLocal.length > 0 && (
          <div className="mt-3 rounded-2xl border border-white/8 bg-slate-950/45 px-3 py-2.5">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <Trophy className="h-3 w-3 text-amber-300" />
                {copy.localTop}
              </span>
              <button
                type="button"
                onClick={onOpenLeaderboard}
                className="text-[11px] font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                {copy.leaderboard} →
              </button>
            </div>
            <div className="space-y-1">
              {topLocal.map((entry, idx) => {
                const isCurrent = entry.matchKey === summary.matchKey;
                return (
                  <div
                    key={entry.matchKey}
                    className={`flex items-center justify-between rounded-lg px-2 py-1 text-[11px] ${
                      isCurrent ? "bg-sky-500/20 text-white" : "text-slate-300"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-slate-400 w-3.5">
                        {idx + 1}
                      </span>
                      <span className="truncate font-semibold">
                        {entry.playerName}
                      </span>
                    </span>
                    <span className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                      <span className="text-slate-400">
                        {entry.goalsFor}–{entry.goalsAgainst}
                      </span>
                      <span className="font-bold text-amber-300">
                        {entry.score.toLocaleString()}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Primary CTA row */}
        <div className="mt-4 grid grid-cols-[1fr_auto] gap-2.5">
          {isOnline ? (
            <button
              type="button"
              disabled={roomClosed || myVoted}
              onClick={onRematch}
              data-testid="rematch-btn"
              className="btn-primary-cobalt flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              {roomClosed
                ? copy.opponentLeft
                : myVoted
                  ? copy.rematchWaiting
                  : oppVoted
                    ? copy.rematchAccept
                    : copy.rematch}
            </button>
          ) : (
            <button
              type="button"
              onClick={onRestart}
              data-testid="restart-btn"
              className="btn-primary-cobalt flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              {copy.playAgain}
              <span className="hidden sm:inline rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">
                R
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onMainMenu}
            data-testid="gameover-menu-btn"
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/14 bg-white/[0.06] px-4 text-sm font-semibold text-slate-200 transition hover:bg-white/[0.14] hover:text-white cursor-pointer whitespace-nowrap"
          >
            <Home className="h-4 w-4" />
            <span className="hidden sm:inline">{copy.mainMenu}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
