CREATE TABLE IF NOT EXISTS "users" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "username" text NOT NULL,
  "email" text NOT NULL,
  "password" text DEFAULT '' NOT NULL,
  "bio" text DEFAULT 'Novo perfil no Guaxi.' NOT NULL,
  "avatar" text DEFAULT 'GU' NOT NULL,
  "photo_url" text DEFAULT '' NOT NULL,
  "photo_ref" text DEFAULT '' NOT NULL,
  "cover_url" text DEFAULT '' NOT NULL,
  "cover_ref" text DEFAULT '' NOT NULL,
  "verified" boolean DEFAULT false NOT NULL,
  "banned" boolean DEFAULT false NOT NULL,
  "device_id" text DEFAULT '' NOT NULL,
  "last_device_id" text DEFAULT '' NOT NULL,
  "followers" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "following" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "saved" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_id" text,
  "blob_key" text NOT NULL,
  "file_name" text DEFAULT 'upload' NOT NULL,
  "content_type" text DEFAULT 'application/octet-stream' NOT NULL,
  "media_type" text DEFAULT 'file' NOT NULL,
  "size" integer DEFAULT 0 NOT NULL,
  "public_path" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "app_state" (
  "key" text PRIMARY KEY NOT NULL,
  "data" jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "users_username_unique" ON "users" ("username");
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_unique" ON "users" ("email");
CREATE UNIQUE INDEX IF NOT EXISTS "media_blob_key_unique" ON "media" ("blob_key");
