import type {
  Difficulty,
  Locale,
  OrientationPref,
  ScoreEntry,
  Seat,
} from "./types";

const KEYS = {
  localScores: "glacier_hockey_scores_v1",
  prefs: "glacier_hockey_prefs_v1",
  roomSession: "glacier_hockey_room_v1",
} as const;

const MAX_LOCAL_SCORES = 15;

export interface UserPrefs {
  playerName: string;
  muted: boolean;
  locale: Locale;
  difficulty: Difficulty;
  targetScore: 3 | 5 | 7;
  orientation: OrientationPref;
}

export const DEFAULT_PREFS: UserPrefs = {
  playerName: "PLAYER 1",
  muted: false,
  locale: "zh",
  difficulty: "normal",
  targetScore: 7,
  orientation: "auto",
};

export interface SavedRoomSession {
  code: string;
  seat: Seat;
  token: string;
  playerName: string;
  savedAt: number;
}

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadPrefs(): UserPrefs {
  if (!canUseStorage()) return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(KEYS.prefs);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    return {
      playerName:
        typeof parsed.playerName === "string" && parsed.playerName.trim()
          ? parsed.playerName.trim().slice(0, 16)
          : DEFAULT_PREFS.playerName,
      muted: Boolean(parsed.muted),
      locale: parsed.locale === "en" ? "en" : "zh",
      difficulty:
        parsed.difficulty === "easy" ||
        parsed.difficulty === "normal" ||
        parsed.difficulty === "hard"
          ? parsed.difficulty
          : "normal",
      targetScore:
        parsed.targetScore === 3 ||
        parsed.targetScore === 5 ||
        parsed.targetScore === 7
          ? parsed.targetScore
          : 7,
      orientation:
        parsed.orientation === "landscape" || parsed.orientation === "portrait"
          ? parsed.orientation
          : "auto",
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: UserPrefs): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(KEYS.prefs, JSON.stringify(prefs));
  } catch {
    // Ignore quota errors
  }
}

export function loadLocalScores(): ScoreEntry[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(KEYS.localScores);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as ScoreEntry[])
      .filter(
        (item) =>
          item &&
          typeof item.matchKey === "string" &&
          typeof item.playerName === "string" &&
          typeof item.score === "number" &&
          Number.isFinite(item.score)
      )
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_LOCAL_SCORES);
  } catch {
    return [];
  }
}

export function upsertLocalScore(entry: ScoreEntry): {
  scores: ScoreEntry[];
  rank: number | null;
  isNewBest: boolean;
} {
  const existing = loadLocalScores();
  const prevWithout = existing.filter((s) => s.matchKey !== entry.matchKey);
  const prevBest = prevWithout.length > 0 ? prevWithout[0].score : -1;
  const isNewBest = entry.score > prevBest && entry.score > 0;

  const merged = [...prevWithout, entry]
    .sort((a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_LOCAL_SCORES);

  if (canUseStorage()) {
    try {
      window.localStorage.setItem(KEYS.localScores, JSON.stringify(merged));
    } catch {
      // Ignore quota errors
    }
  }

  const idx = merged.findIndex((s) => s.matchKey === entry.matchKey);
  return {
    scores: merged,
    rank: idx >= 0 ? idx + 1 : null,
    isNewBest,
  };
}

export function clearLocalScores(): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(KEYS.localScores);
  } catch {
    // Ignore
  }
}

export function saveRoomSession(session: SavedRoomSession | null): void {
  if (!canUseStorage()) return;
  try {
    if (!session) {
      window.sessionStorage.removeItem(KEYS.roomSession);
    } else {
      window.sessionStorage.setItem(KEYS.roomSession, JSON.stringify(session));
    }
  } catch {
    // Ignore
  }
}

export function loadRoomSession(): SavedRoomSession | null {
  if (!canUseStorage()) return null;
  try {
    const raw = window.sessionStorage.getItem(KEYS.roomSession);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedRoomSession;
    if (
      !parsed ||
      typeof parsed.code !== "string" ||
      typeof parsed.token !== "string" ||
      (parsed.seat !== 1 && parsed.seat !== 2)
    ) {
      return null;
    }
    if (Date.now() - parsed.savedAt > 1000 * 60 * 15) {
      window.sessionStorage.removeItem(KEYS.roomSession);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function makeMatchKey(prefix = "local"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
