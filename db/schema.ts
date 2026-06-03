import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text().primaryKey(),
  name: text().notNull(),
  username: text().notNull().unique(),
  email: text().notNull().unique(),
  password: text("password").notNull().default(""),
  bio: text().notNull().default("Novo perfil no Guaxi."),
  avatar: text().notNull().default("GU"),
  photoUrl: text("photo_url").notNull().default(""),
  photoRef: text("photo_ref").notNull().default(""),
  coverUrl: text("cover_url").notNull().default(""),
  coverRef: text("cover_ref").notNull().default(""),
  verified: boolean().notNull().default(false),
  banned: boolean().notNull().default(false),
  deviceId: text("device_id").notNull().default(""),
  lastDeviceId: text("last_device_id").notNull().default(""),
  followers: jsonb().notNull().default([]),
  following: jsonb().notNull().default([]),
  saved: jsonb().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const media = pgTable("media", {
  id: uuid().defaultRandom().primaryKey(),
  ownerId: text("owner_id"),
  blobKey: text("blob_key").notNull().unique(),
  fileName: text("file_name").notNull().default("upload"),
  contentType: text("content_type").notNull().default("application/octet-stream"),
  mediaType: text("media_type").notNull().default("file"),
  size: integer().notNull().default(0),
  publicPath: text("public_path").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const appState = pgTable("app_state", {
  key: text().primaryKey(),
  data: jsonb().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
