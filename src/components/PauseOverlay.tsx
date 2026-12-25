"use client";

import {
  Home,
  LogOut,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { t } from "@/game/i18n";
import type { GameMode, Locale, OrientationPref } from "@/game/types";

interface PauseOverlayProps {
  locale: Locale;
  mode: GameMode;
  muted: boolean;
  orientationPref: OrientationPref;
  onResume: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onChangeOrientation: (pref: OrientationPref) => void;
  onExit: () => void;
}

export function PauseOverlay({
  locale,
  mode,
  muted,
  orientationPref,
  onResume,
  onRestart,
  onToggleMute,
  onChangeOrientation,
  onExit,
}: PauseOverlayProps) {
  const copy = t(locale);
  const isOnline = mode === "online";

  const orientOptions: { value: OrientationPref; label: string }[] = [
    { value: "auto", label: copy.orientAuto },
    { value: "landscape", label: copy.orientLand },
    { value: "portrait", label: copy.orientPort },
  ];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
      data-testid="pause-overlay"
    >
      <div className="glass-panel animate-panel-in w-full max-w-[350px] rounded-3xl p-5 sm:p-6">
        <div className="text-center">
          <h2 className="text-2xl font-bold tracking-tight text-white">
            {isOnline ? copy.onlineMenu : copy.paused}
          </h2>
          {isOnline && (
            <p className="mt-1 text-xs text-amber-200/85">
              {copy.onlineMenuNote}
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            data-testid="resume-btn"
            className="btn-primary-cobalt flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold text-white cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            {copy.resume}
          </button>

          {!isOnline && (
            <button
              type="button"
              onClick={onRestart}
              data-testid="pause-restart-btn"
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/14 bg-white/[0.07] text-sm font-semibold text-white transition hover:bg-white/[0.14] cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              {copy.restart}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-slate-950/55 text-xs font-semibold text-slate-200 transition hover:border-white/25 cursor-pointer"
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-slate-400" />
            ) : (
              <Volume2 className="h-4 w-4 text-sky-300" />
            )}
            {muted ? copy.soundOff : copy.soundOn}
          </button>

          {/* Orientation preference */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/55 p-1.5 pl-3">
            <span className="text-xs font-medium text-slate-300 whitespace-nowrap">
              {copy.orientation}
            </span>
            <div className="flex items-center gap-1">
              {orientOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeOrientation(opt.value)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    orientationPref === opt.value
                      ? "bg-white text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onExit}
            data-testid="pause-exit-btn"
            className={`mt-1 flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
              isOnline
                ? "border-rose-400/35 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                : "border-white/10 bg-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            {isOnline ? (
              <>
                <LogOut className="h-3.5 w-3.5" />
                {copy.forfeit}
              </>
            ) : (
              <>
                <Home className="h-3.5 w-3.5" />
                {copy.mainMenu}
              </>
            )}
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-white/8 bg-slate-950/45 p-3 text-[11px] leading-relaxed text-slate-400">
          <div className="mb-1 font-semibold text-slate-200">
            {copy.controlsTitle}
          </div>
          <p>{copy.ctrl1p}</p>
          <p>{copy.ctrlDash}</p>
          {mode === "local2p" && <p>{copy.ctrl2p}</p>}
          <p>{copy.ctrlPause}</p>
        </div>
      </div>
    </div>
  );
}
