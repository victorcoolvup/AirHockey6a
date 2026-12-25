import "dotenv/config";
import { db, pool } from "./index";
import { highScores } from "./schema";

const SEED_SCORES = [
  {
    matchKey: "seed-glacier-01",
    playerName: "KAIRO",
    mode: "ai",
    difficulty: "hard",
    score: 16450,
    goalsFor: 7,
    goalsAgainst: 1,
    won: true,
    maxSpeedKmh: 164,
    bestRally: 19,
    durationSec: 68,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 42),
  },
  {
    matchKey: "seed-glacier-02",
    playerName: "冰嵐小宇",
    mode: "online",
    difficulty: null,
    score: 15120,
    goalsFor: 7,
    goalsAgainst: 2,
    won: true,
    maxSpeedKmh: 158,
    bestRally: 16,
    durationSec: 79,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 31),
  },
  {
    matchKey: "seed-glacier-03",
    playerName: "SORA_99",
    mode: "ai",
    difficulty: "hard",
    score: 14280,
    goalsFor: 7,
    goalsAgainst: 3,
    won: true,
    maxSpeedKmh: 152,
    bestRally: 14,
    durationSec: 84,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24),
  },
  {
    matchKey: "seed-glacier-04",
    playerName: "阿哲",
    mode: "online",
    difficulty: null,
    score: 13390,
    goalsFor: 7,
    goalsAgainst: 4,
    won: true,
    maxSpeedKmh: 149,
    bestRally: 21,
    durationSec: 96,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 18),
  },
  {
    matchKey: "seed-glacier-05",
    playerName: "MINA",
    mode: "ai",
    difficulty: "normal",
    score: 12150,
    goalsFor: 7,
    goalsAgainst: 0,
    won: true,
    maxSpeedKmh: 143,
    bestRally: 11,
    durationSec: 72,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 12),
  },
  {
    matchKey: "seed-glacier-06",
    playerName: "疾風小晴",
    mode: "ai",
    difficulty: "normal",
    score: 10840,
    goalsFor: 7,
    goalsAgainst: 2,
    won: true,
    maxSpeedKmh: 137,
    bestRally: 13,
    durationSec: 91,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 7),
  },
  {
    matchKey: "seed-glacier-07",
    playerName: "RENJI",
    mode: "online",
    difficulty: null,
    score: 9960,
    goalsFor: 7,
    goalsAgainst: 5,
    won: true,
    maxSpeedKmh: 146,
    bestRally: 15,
    durationSec: 114,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 4),
  },
  {
    matchKey: "seed-glacier-08",
    playerName: "NOVA",
    mode: "ai",
    difficulty: "easy",
    score: 8620,
    goalsFor: 7,
    goalsAgainst: 1,
    won: true,
    maxSpeedKmh: 128,
    bestRally: 9,
    durationSec: 88,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2),
  },
];

async function seed() {
  for (const row of SEED_SCORES) {
    await db
      .insert(highScores)
      .values(row)
      .onConflictDoNothing({ target: highScores.matchKey });
  }
  console.log(`Seeded ${SEED_SCORES.length} high score records (idempotent).`);
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
