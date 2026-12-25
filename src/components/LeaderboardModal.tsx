"use client";

import { useEffect, useState } from "react";
import { Globe, HardDrive, Loader2, Trash2, Trophy, X } from "lucide-react";
import { t } from "@/game/i18n";
import type { GameMode, Locale, ScoreEntry } from "@/game/types";

interface LeaderboardModalProps {
  locale: Locale;
  localScores: ScoreEntry[];
  highlightMatchKey?: string | null;
  initialTab?: "local" | "global";
  onClearLocal: () => void;
  onClose: () => void;
}

type ModeFilter = "all" | GameMode;

export function LeaderboardModal({
  locale,
  localScores,
  highlightMatchKey,
  initialTab = "local",
  onClearLocal,
  onClose,
}: LeaderboardModalProps) {
  const copy = t(locale);
  const [tab, setTab] = useState<"local" | "global">(initialTab);
  const [filter, setFilter] = useState<ModeFilter>("all");
  const [fetchState, setFetchState] = useState<{
    key: string;
    scores: ScoreEntry[];
    error: string | null;
  }>({ key: "", scores: [], error: null });
  const [confirmingClear, setConfirmingClear] = useState(false);
  const requestKey = `${tab}:${filter}`;
  const loading = tab === "global" && fetchState.key !== requestKey;
  const error = fetchState.key === requestKey ? fetchState.error : null;
  const globalScores = fetchState.key === requestKey ? fetchState.scores : [];

  useEffect(() => {
    if (tab !== "global") return;
    let cancelled = false;
    const key = `${tab}:${filter}`;
    fetch(`/api/scores?mode=${filter}&limit=20`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("fetch failed");
        return (await res.json()) as { scores: ScoreEntry[] };
      })
      .then((data) => {
        if (!cancelled) {
          setFetchState({ key, scores: data.scores ?? [], error: null });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFetchState({ key, scores: [], error: copy.errGeneric });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tab, filter, copy.errGeneric]);

  const rows =
    tab === "local"
      ? filter === "all"
        ? localScores
        : localScores.filter((s) => s.mode === filter)
      : globalScores;

  const filters: { id: ModeFilter; label: string }[] = [
    { id: "all", label: copy.filterAll },
    { id: "ai", label: copy.modeLabel.ai },
    { id: "online", label: copy.modeLabel.online },
    { id: "local2p", label: copy.modeLabel.local2p },
  ];

  const rankBadge = (idx: number) => {
    if (idx === 0) return "bg-amber-400 text-slate-950";
    if (idx === 1) return "bg-slate-200 text-slate-950";
    if (idx === 2) return "bg-amber-700 text-amber-100";
    return "bg-white/8 text-slate-300";
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-sm"
      data-testid="leaderboard-modal"
    >
      <div className="glass-panel animate-panel-in flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[540px] flex-col rounded-3xl p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/15 border border-amber-300/30 text-amber-300">
              <Trophy className="h-4 w-4" />
            </span>
            <h2 className="text-xl font-bold text-white">{copy.lbTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.close}
            data-testid="close-leaderboard-btn"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Local / Global tabs */}
        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-slate-950/70 p-1">
          <button
            type="button"
            onClick={() => setTab("local")}
            data-testid="lb-tab-local"
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
              tab === "local"
                ? "bg-white text-slate-950 shadow-sm"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            {copy.tabLocal} ({localScores.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("global")}
            data-testid="lb-tab-global"
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
              tab === "global"
                ? "bg-white text-slate-950 shadow-sm"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            {copy.tabGlobal}
          </button>
        </div>

        {/* Mode filters */}
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                filter === f.id
                  ? "bg-sky-500/25 border border-sky-400/50 text-sky-200"
                  : "bg-white/[0.04] border border-white/8 text-slate-400 hover:text-white"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Table */}
        <div className="thin-scroll mt-3 min-h-[200px] flex-1 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/55">
          {tab === "global" && loading ? (
            <div className="flex h-48 items-center justify-center text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : tab === "global" && error ? (
            <div className="flex h-48 items-center justify-center px-4 text-center text-xs text-rose-300">
              {error}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center px-6 text-center text-xs text-slate-400">
              <Trophy className="mb-2 h-6 w-6 text-slate-600" />
              {tab === "local" ? copy.emptyLocal : copy.emptyGlobal}
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-900/95 text-[10px] uppercase tracking-wider text-slate-400">
                <tr className="border-b border-white/10">
                  <th className="py-2.5 pl-3 pr-1.5 w-10">{copy.colRank}</th>
                  <th className="py-2.5 px-2">{copy.colPlayer}</th>
                  <th className="py-2.5 px-2 hidden sm:table-cell">{copy.colMode}</th>
                  <th className="py-2.5 px-2 text-center">{copy.colMatch}</th>
                  <th className="py-2.5 px-2 text-right hidden sm:table-cell">
                    {copy.colSpeed}
                  </th>
                  <th className="py-2.5 pl-2 pr-3 text-right">{copy.colScore}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {rows.map((row, idx) => {
                  const isHighlighted =
                    Boolean(highlightMatchKey) &&
                    row.matchKey === highlightMatchKey;
                  return (
                    <tr
                      key={row.matchKey || row.id}
                      className={
                        isHighlighted
                          ? "bg-sky-500/15"
                          : "hover:bg-white/[0.03]"
                      }
                    >
                      <td className="py-2.5 pl-3 pr-1.5">
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded-md font-mono text-[11px] font-bold ${rankBadge(idx)}`}
                        >
                          {idx + 1}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 font-semibold text-white max-w-[130px] truncate">
                        {row.playerName}
                      </td>
                      <td className="py-2.5 px-2 hidden sm:table-cell text-[11px] text-slate-300 whitespace-nowrap">
                        {row.mode === "ai" && row.difficulty
                          ? `${copy.aiPrefix} · ${copy.diff[row.difficulty]}`
                          : copy.modeLabel[row.mode]}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono font-semibold tabular-nums whitespace-nowrap">
                        <span className={row.won ? "text-sky-300" : "text-rose-300"}>
                          {row.goalsFor}
                        </span>
                        <span className="text-slate-500 mx-0.5">–</span>
                        <span className="text-slate-300">{row.goalsAgainst}</span>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[11px] text-slate-400 tabular-nums hidden sm:table-cell whitespace-nowrap">
                        {row.maxSpeedKmh} km/h
                      </td>
                      <td className="py-2.5 pl-2 pr-3 text-right font-mono font-bold text-amber-300 tabular-nums whitespace-nowrap">
                        {row.score.toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer for local clear */}
        {tab === "local" && localScores.length > 0 && (
          <div className="mt-3 flex items-center justify-end gap-2">
            {confirmingClear ? (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmingClear(false)}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                >
                  {copy.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearLocal();
                    setConfirmingClear(false);
                  }}
                  className="rounded-lg bg-rose-500/25 border border-rose-400/50 px-3 py-1 text-xs font-semibold text-rose-200 hover:bg-rose-500/35 cursor-pointer"
                >
                  {copy.confirmClear}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingClear(true)}
                className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400 transition hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {copy.clearLocal}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
