"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Globe,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { TARGET_SCORE_OPTIONS } from "@/game/constants";
import { t } from "@/game/i18n";
import type {
  Locale,
  PublicRoomSummary,
  RoomMeta,
  Seat,
} from "@/game/types";

interface OnlineModalProps {
  locale: Locale;
  playerName: string;
  defaultTargetScore: 3 | 5 | 7;
  initialJoinCode: string;
  waitingRoom: RoomMeta | null;
  onChangePlayerName: (name: string) => void;
  onJoinedRoom: (payload: {
    code: string;
    seat: Seat;
    token: string;
    meta: RoomMeta;
    playerName: string;
  }) => void;
  onLeaveWaiting: () => void;
  onClose: () => void;
}

export function OnlineModal({
  locale,
  playerName,
  defaultTargetScore,
  initialJoinCode,
  waitingRoom,
  onChangePlayerName,
  onJoinedRoom,
  onLeaveWaiting,
  onClose,
}: OnlineModalProps) {
  const copy = t(locale);
  const [name, setName] = useState(
    playerName === "PLAYER 1" ? "" : playerName
  );
  const [targetScore, setTargetScore] = useState<3 | 5 | 7>(defaultTargetScore);
  const [isPublic, setIsPublic] = useState(true);
  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase());
  const [openRooms, setOpenRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [busy, setBusy] = useState<"quick" | "create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  const resolveName = (): string => {
    const cleaned = name.trim().slice(0, 16);
    if (cleaned) {
      onChangePlayerName(cleaned);
      return cleaned;
    }
    const fallback = `P-${Math.floor(100 + Math.random() * 900)}`;
    setName(fallback);
    onChangePlayerName(fallback);
    return fallback;
  };

  const fetchRooms = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoadingRooms(true);
    try {
      const res = await fetch("/api/rooms", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { rooms?: PublicRoomSummary[] };
      if (Array.isArray(data.rooms)) {
        setOpenRooms(data.rooms);
      }
    } catch {
      // Ignore transient refresh error
    } finally {
      if (showSpinner) setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (waitingRoom) return;
    let cancelled = false;
    const poll = () => {
      fetch("/api/rooms", { cache: "no-store" })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as { rooms?: PublicRoomSummary[] };
          if (!cancelled && Array.isArray(data.rooms)) {
            setOpenRooms(data.rooms);
          }
        })
        .catch(() => {});
    };
    poll();
    const id = window.setInterval(poll, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [waitingRoom]);

  const handleQuickMatch = async () => {
    setError(null);
    setBusy("quick");
    const chosenName = resolveName();
    try {
      const res = await fetch("/api/rooms/quick-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName: chosenName, targetScore }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(copy.errGeneric);
        return;
      }
      onJoinedRoom({
        code: data.code,
        seat: data.seat,
        token: data.token,
        meta: data.meta,
        playerName: chosenName,
      });
    } catch {
      setError(copy.errGeneric);
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = async () => {
    setError(null);
    setBusy("create");
    const chosenName = resolveName();
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hostName: chosenName,
          targetScore,
          isPublic,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(copy.errGeneric);
        return;
      }
      onJoinedRoom({
        code: data.code,
        seat: data.seat,
        token: data.token,
        meta: data.meta,
        playerName: chosenName,
      });
    } catch {
      setError(copy.errGeneric);
    } finally {
      setBusy(null);
    }
  };

  const handleJoin = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (code.length < 4) {
      setError(copy.errRoomNotFound);
      return;
    }
    setError(null);
    setBusy("join");
    const chosenName = resolveName();
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName: chosenName }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 404) setError(copy.errRoomNotFound);
        else if (res.status === 409) setError(copy.errRoomFull);
        else setError(copy.errGeneric);
        return;
      }
      onJoinedRoom({
        code: data.code,
        seat: data.seat,
        token: data.token,
        meta: data.meta,
        playerName: chosenName,
      });
    } catch {
      setError(copy.errGeneric);
    } finally {
      setBusy(null);
    }
  };

  const copyText = async (text: string, kind: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  if (waitingRoom) {
    const inviteUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/?room=${waitingRoom.code}`
        : `/?room=${waitingRoom.code}`;

    return (
      <div
        className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        data-testid="waiting-room-modal"
      >
        <div className="glass-panel animate-panel-in w-full max-w-[390px] rounded-3xl p-6 text-center">
          <div className="relative mx-auto mb-4 flex h-14 w-14 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-emerald-400/25 animate-ping" />
            <span className="relative flex h-12 w-12 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-500/20 text-emerald-300">
              <Wifi className="h-5 w-5" />
            </span>
          </div>

          <h2 className="text-xl font-bold text-white">{copy.waitingTitle}</h2>
          <div className="mt-2 flex items-center justify-center gap-2 text-xs text-slate-300">
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-medium">
              {waitingRoom.hostName}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono">
              {copy.targetScore} {waitingRoom.targetScore}
              {copy.goalsUnit}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5">
              {waitingRoom.isPublic ? copy.publicRoom : copy.privateRoom}
            </span>
          </div>

          <div className="mt-5 rounded-2xl border border-emerald-400/30 bg-slate-950/75 px-4 py-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
              {copy.roomCode}
            </div>
            <div
              className="mt-1 font-mono text-4xl font-extrabold tracking-[0.28em] text-white pl-[0.28em]"
              data-testid="waiting-room-code"
            >
              {waitingRoom.code}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void copyText(waitingRoom.code, "code")}
              className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/14 bg-white/[0.08] text-xs font-semibold text-white transition hover:bg-white/[0.14] cursor-pointer whitespace-nowrap"
            >
              {copied === "code" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  {copy.copied}
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  {copy.copyCode}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void copyText(inviteUrl, "link")}
              className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/25 cursor-pointer whitespace-nowrap"
            >
              {copied === "link" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                  {copy.copied}
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  {copy.copyLink}
                </>
              )}
            </button>
          </div>

          <p className="mt-3.5 text-xs leading-relaxed text-slate-400">
            {copy.waitingHint}
          </p>

          <button
            type="button"
            onClick={onLeaveWaiting}
            data-testid="leave-waiting-btn"
            className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/12 text-xs font-semibold text-slate-300 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            {copy.leaveRoom}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-sm"
      data-testid="online-modal"
    >
      <div className="glass-panel animate-panel-in thin-scroll flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[440px] flex-col overflow-y-auto rounded-3xl p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
              <h2 className="text-xl font-bold text-white">{copy.onlineTitle}</h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">{copy.onlineDesc}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.close}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nickname */}
        <div className="mt-4">
          <label
            htmlFor="online-nickname"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-300"
          >
            {copy.callsign}
          </label>
          <input
            id="online-nickname"
            type="text"
            maxLength={16}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={copy.callsignPlaceholder}
            data-testid="online-name-input"
            className="h-10 w-full rounded-xl border border-white/14 bg-slate-950/75 px-3.5 text-sm font-semibold text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        {/* Join by code */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleJoin(joinCode);
          }}
          className="mt-3.5"
        >
          <label
            htmlFor="online-code"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-300"
          >
            {copy.joinByCode}
          </label>
          <div className="flex gap-2">
            <input
              id="online-code"
              type="text"
              maxLength={6}
              value={joinCode}
              onChange={(e) =>
                setJoinCode(
                  e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")
                )
              }
              placeholder={copy.codePlaceholder}
              data-testid="join-code-input"
              className="h-10 min-w-0 flex-1 rounded-xl border border-white/14 bg-slate-950/75 px-3.5 font-mono text-sm font-bold uppercase tracking-[0.22em] text-white placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy !== null || joinCode.trim().length < 4}
              data-testid="join-room-btn"
              className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white px-4 text-sm font-bold text-slate-950 transition hover:bg-slate-200 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              {busy === "join" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {busy === "join" ? copy.joining : copy.join}
            </button>
          </div>
        </form>

        {/* Room settings + Create / Quick Match */}
        <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/50 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-900/90 p-0.5 border border-white/8">
              {TARGET_SCORE_OPTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTargetScore(s)}
                  className={`rounded-md px-2.5 py-1 font-mono text-xs font-bold transition cursor-pointer ${
                    targetScore === s
                      ? "bg-amber-400 text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  {s}
                  {copy.goalsUnit}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setIsPublic((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-slate-900/90 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/25 cursor-pointer whitespace-nowrap"
            >
              {isPublic ? (
                <>
                  <Globe className="h-3.5 w-3.5 text-emerald-400" />
                  {copy.publicRoom}
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5 text-amber-300" />
                  {copy.privateRoom}
                </>
              )}
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleQuickMatch()}
              data-testid="quick-match-btn"
              className="btn-online-emerald flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-bold text-emerald-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {busy === "quick" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4 text-emerald-300" />
              )}
              {busy === "quick" ? copy.quickMatching : copy.quickMatch}
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleCreate()}
              data-testid="create-room-btn"
              className="btn-primary-cobalt flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-bold text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {busy === "create" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              {busy === "create" ? copy.creating : copy.createRoom}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Open public rooms */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              {copy.openRooms} ({openRooms.length})
            </span>
            <button
              type="button"
              onClick={() => void fetchRooms()}
              className="flex items-center gap-1 text-[11px] font-medium text-slate-400 transition hover:text-white cursor-pointer"
            >
              <RefreshCw
                className={`h-3 w-3 ${loadingRooms ? "animate-spin" : ""}`}
              />
              {copy.refresh}
            </button>
          </div>

          <div className="thin-scroll max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
            {openRooms.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/12 bg-slate-950/35 px-3 py-4 text-center text-xs text-slate-400">
                {copy.noOpenRooms}
              </div>
            ) : (
              openRooms.map((room) => (
                <div
                  key={room.code}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold tracking-wider text-emerald-300">
                        {room.code}
                      </span>
                      <span className="truncate text-xs font-semibold text-white">
                        {room.hostName}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {copy.targetScore} {room.targetScore}
                      {copy.goalsUnit}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleJoin(room.code)}
                    className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-3 py-1 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/35 cursor-pointer whitespace-nowrap"
                  >
                    {copy.join}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
