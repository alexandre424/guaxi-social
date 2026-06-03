import type { Config } from "@netlify/functions";
import { eq, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { appState } from "../../db/schema.js";

const STATE_KEY = "guaxi-social";
const STORY_TTL_MS = 60 * 60 * 1000;

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function storyIsActive(story: any) {
  const createdAt = new Date(story?.createdAt || 0).getTime();
  return Boolean(
    story?.userId &&
    !story.hidden &&
    (story.mediaUrl || story.mediaRef) &&
    Number.isFinite(createdAt) &&
    Date.now() - createdAt <= STORY_TTL_MS
  );
}

function cleanStateData(data: any) {
  if (!data || typeof data !== "object") return data;
  data.stories = Array.isArray(data.stories) ? data.stories.filter(storyIsActive) : [];
  return data;
}

export default async (req: Request) => {
  if (req.method === "GET") {
    const [record] = await db.select().from(appState).where(eq(appState.key, STATE_KEY)).limit(1);
    const data = record?.data ? cleanStateData(record.data) : null;
    if (record?.data && JSON.stringify(data) !== JSON.stringify(record.data)) {
      await db
        .insert(appState)
        .values({ key: STATE_KEY, data })
        .onConflictDoUpdate({
          target: appState.key,
          set: { data, updatedAt: sql`now()` },
        });
    }
    return json({ data, updatedAt: record?.updatedAt ?? null });
  }

  if (req.method === "PUT" || req.method === "POST") {
    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== "object") return json({ error: "Payload invalido." }, 400);

    const data = cleanStateData("data" in payload ? payload.data : payload);
    if (!data || typeof data !== "object") return json({ error: "Dados invalidos." }, 400);

    const [record] = await db
      .insert(appState)
      .values({ key: STATE_KEY, data })
      .onConflictDoUpdate({
        target: appState.key,
        set: { data, updatedAt: sql`now()` },
      })
      .returning();

    return json({ data: record.data, updatedAt: record.updatedAt });
  }

  return json({ error: "Metodo nao permitido." }, 405);
};

export const config: Config = {
  path: "/api/state",
};
