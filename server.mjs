import { createServer } from "node:http";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 5500);
const dbDir = process.env.GUAXI_DATA_DIR || process.env.RENDER_DISK_MOUNT_PATH || join(root, "db");
const uploadDir = join(dbDir, "uploads");
const dbPath = join(dbDir, "guaxi-local.sqlite");
const stateKey = "guaxi-social";
const storyTtlMs = 60 * 60 * 1000;

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".sql": "text/plain; charset=utf-8"
};

await mkdir(uploadDir, { recursive: true });

const database = new DatabaseSync(dbPath);
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY NOT NULL,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY NOT NULL,
    owner_id TEXT,
    blob_key TEXT NOT NULL UNIQUE,
    file_name TEXT NOT NULL DEFAULT 'upload',
    content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
    media_type TEXT NOT NULL DEFAULT 'file',
    size INTEGER NOT NULL DEFAULT 0,
    public_path TEXT NOT NULL DEFAULT '/api/media',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const getState = database.prepare("SELECT data, updated_at FROM app_state WHERE key = ?");
const upsertState = database.prepare(`
  INSERT INTO app_state (key, data, updated_at)
  VALUES (?, ?, datetime('now'))
  ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  RETURNING data, updated_at
`);
const insertMedia = database.prepare(`
  INSERT INTO media (id, owner_id, blob_key, file_name, content_type, media_type, size, public_path)
  VALUES (?, ?, ?, ?, ?, ?, ?, '/api/media')
  RETURNING id, file_name, content_type, media_type, size
`);
const getMedia = database.prepare("SELECT * FROM media WHERE id = ?");

function shutdown(signal) {
  console.log(`${signal} recebido. Encerrando Guaxi.`);
  database.close();
  process.exit(0);
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

function sendJson(res, body, status = 200) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(body));
}

function sendText(res, body, status = 200) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(body);
}

function cleanName(name) {
  return String(name || "upload").replace(/[^a-z0-9._-]/gi, "_").slice(0, 120) || "upload";
}

function mediaTypeFrom(contentType) {
  if (contentType.startsWith("image/")) return "image";
  if (contentType.startsWith("video/")) return "video";
  return "file";
}

function storyIsActive(story) {
  const createdAt = new Date(story?.createdAt || 0).getTime();
  return Boolean(
    story?.userId &&
    !story.hidden &&
    (story.mediaUrl || story.mediaRef) &&
    Number.isFinite(createdAt) &&
    Date.now() - createdAt <= storyTtlMs
  );
}

function cleanStateData(data) {
  if (!data || typeof data !== "object") return data;
  if (!Array.isArray(data.stories)) {
    data.stories = [];
    return data;
  }
  data.stories = data.stories.filter(storyIsActive);
  return data;
}

function requestFromNode(req) {
  return new Request(`http://localhost${req.url}`, {
    method: req.method,
    headers: req.headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : Readable.toWeb(req),
    duplex: "half"
  });
}

async function handleState(req, res) {
  if (req.method === "GET") {
    const record = getState.get(stateKey);
    const data = record?.data ? cleanStateData(JSON.parse(record.data)) : null;
    if (record?.data && JSON.stringify(data) !== record.data) {
      upsertState.get(stateKey, JSON.stringify(data));
    }
    return sendJson(res, {
      data,
      updatedAt: record?.updated_at ?? null
    });
  }

  if (req.method === "PUT" || req.method === "POST") {
    const request = requestFromNode(req);
    const payload = await request.json().catch(() => null);
    if (!payload || typeof payload !== "object") return sendJson(res, { error: "Payload invalido." }, 400);

    const data = cleanStateData("data" in payload ? payload.data : payload);
    if (!data || typeof data !== "object") return sendJson(res, { error: "Dados invalidos." }, 400);

    const record = upsertState.get(stateKey, JSON.stringify(data));
    return sendJson(res, { data: JSON.parse(record.data), updatedAt: record.updated_at });
  }

  return sendJson(res, { error: "Metodo nao permitido." }, 405);
}

function handleHealth(res) {
  return sendJson(res, {
    ok: true,
    service: "guaxi-social",
    storage: dbPath,
    time: new Date().toISOString()
  });
}

async function handleMedia(req, res, url) {
  const id = url.searchParams.get("id");

  if (req.method === "GET" && id) {
    const record = getMedia.get(id);
    if (!record) return sendText(res, "Arquivo nao encontrado", 404);

    const filePath = join(uploadDir, record.blob_key);
    let fileInfo;
    try {
      fileInfo = await stat(filePath);
    } catch {
      return sendText(res, "Arquivo nao encontrado", 404);
    }

    res.writeHead(200, {
      "Content-Type": record.content_type,
      "Content-Length": fileInfo.size,
      "Content-Disposition": `inline; filename="${String(record.file_name).replace(/"/g, "")}"`,
      "Cache-Control": "public, max-age=31536000, immutable"
    });
    createReadStream(filePath).pipe(res);
    return;
  }

  if (req.method === "POST") {
    const request = requestFromNode(req);
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const ownerId = String(form?.get("ownerId") || "");
    if (!(file instanceof File)) return sendJson(res, { error: "Envie um arquivo no campo file." }, 400);
    if (file.size > 500 * 1024 * 1024) return sendJson(res, { error: "Arquivo maior que 500 MB." }, 413);

    const id = crypto.randomUUID();
    const fileName = cleanName(file.name);
    const contentType = file.type || "application/octet-stream";
    const mediaType = mediaTypeFrom(contentType);
    const blobKey = `${Date.now()}-${id}-${fileName}`;
    await writeFile(join(uploadDir, blobKey), Buffer.from(await file.arrayBuffer()));

    const record = insertMedia.get(id, ownerId || null, blobKey, fileName, contentType, mediaType, file.size);
    return sendJson(res, {
      id: record.id,
      url: `/api/media?id=${record.id}`,
      name: record.file_name,
      size: record.size,
      type: record.content_type,
      mediaType: record.media_type
    }, 201);
  }

  return sendJson(res, { error: "Metodo nao permitido." }, 405);
}

async function handleStatic(url, res) {
  const requested = normalize(url.pathname === "/" ? "index.html" : url.pathname.slice(1));
  const file = join(root, requested);
  if (!file.startsWith(root + sep) && file !== root) throw new Error("Invalid path");
  const body = await readFile(file);
  res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" });
  res.end(body);
}

if (process.argv.includes("--init-db")) {
  console.log(`Banco SQL local pronto em: ${dbPath}`);
  database.close();
  process.exit(0);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/health") return handleHealth(res);
    if (url.pathname === "/api/state") return await handleState(req, res);
    if (url.pathname === "/api/media") return await handleMedia(req, res, url);
    await handleStatic(url, res);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) sendText(res, "Arquivo nao encontrado", 404);
  }
}).listen(port, "0.0.0.0", () => {
  console.log(`Guaxi rodando em http://localhost:${port}`);
  console.log(`Banco SQL local: ${dbPath}`);
});
