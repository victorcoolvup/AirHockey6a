import {
  boolean,
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: varchar("code", { length: 8 }).notNull().unique(),
    status: varchar("status", { length: 20 }).notNull().default("waiting"),
    isPublic: boolean("is_public").notNull().default(true),
    targetScore: integer("target_score").notNull().default(7),
    hostName: varchar("host_name", { length: 24 }).notNull(),
    hostToken: varchar("host_token", { length: 64 }).notNull(),
    guestName: varchar("guest_name", { length: 24 }),
    guestToken: varchar("guest_token", { length: 64 }),
    hostScore: integer("host_score").notNull().default(0),
    guestScore: integer("guest_score").notNull().default(0),
    winnerSeat: integer("winner_seat"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("rooms_status_public_updated_idx").on(
      table.status,
      table.isPublic,
      table.updatedAt
    ),
  ]
);

export const highScores = pgTable(
  "high_scores",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    matchKey: varchar("match_key", { length: 80 }).notNull().unique(),
    playerName: varchar("player_name", { length: 24 }).notNull(),
    mode: varchar("mode", { length: 16 }).notNull(),
    difficulty: varchar("difficulty", { length: 16 }),
    score: integer("score").notNull(),
    goalsFor: integer("goals_for").notNull(),
    goalsAgainst: integer("goals_against").notNull(),
    won: boolean("won").notNull().default(false),
    maxSpeedKmh: integer("max_speed_kmh").notNull().default(0),
    bestRally: integer("best_rally").notNull().default(0),
    durationSec: integer("duration_sec").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("high_scores_score_idx").on(table.score),
    index("high_scores_mode_score_idx").on(table.mode, table.score),
  ]
);

export const matches = pgTable(
  "matches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roomCode: varchar("room_code", { length: 8 }),
    mode: varchar("mode", { length: 16 }).notNull(),
    p1Name: varchar("p1_name", { length: 24 }).notNull(),
    p2Name: varchar("p2_name", { length: 24 }).notNull(),
    p1Goals: integer("p1_goals").notNull(),
    p2Goals: integer("p2_goals").notNull(),
    p1Points: integer("p1_points").notNull().default(0),
    p2Points: integer("p2_points").notNull().default(0),
    winnerSeat: integer("winner_seat").notNull(),
    durationSec: integer("duration_sec").notNull().default(0),
    maxSpeedKmh: integer("max_speed_kmh").notNull().default(0),
    bestRally: integer("best_rally").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("matches_created_idx").on(table.createdAt)]
);

export type RoomRow = typeof rooms.$inferSelect;
export type HighScoreRow = typeof highScores.$inferSelect;
export type MatchRow = typeof matches.$inferSelect;
