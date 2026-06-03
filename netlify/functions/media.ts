import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { media } from "../../db/schema.js";

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
const store = getStore("guaxi-media");

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function cleanName(name: string) {
  return name.replace(/[^a-z0-9._-]/gi, "_").slice(0, 120) || "upload";
}

function typeFromContent(contentType: string) {
  if (contentType.startsWith("image/")) return "image";
  if (contentType.startsWith("video/")) return "video";
  return "file";
}

export default async (req: Request) => {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");

  if (req.method === "GET" && id) {
    const [record] = await db.select().from(media).where(eq(media.id, id)).limit(1);
    if (!record) return new Response("Arquivo nao encontrado", { status: 404 });

    const blob = await store.get(record.blobKey, { type: "blob" });
    if (!blob) return new Response("Arquivo nao encontrado", { status: 404 });

    return new Response(blob.stream(), {
      headers: {
        "Content-Type": record.contentType,
        "Content-Disposition": `inline; filename="${record.fileName.replace(/"/g, "")}"`,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }

  if (req.method === "POST") {
    const form = await req.formData();
    const file = form.get("file");
    const ownerId = String(form.get("ownerId") || "");
    if (!(file instanceof File)) return json({ error: "Envie um arquivo no campo file." }, 400);
    if (file.size > MAX_UPLOAD_BYTES) return json({ error: "Arquivo maior que 500 MB." }, 413);

    const fileName = cleanName(file.name || "upload");
    const contentType = file.type || "application/octet-stream";
    const mediaType = typeFromContent(contentType);
    const blobKey = `${ownerId || "anonymous"}/${Date.now()}-${crypto.randomUUID()}-${fileName}`;
    await store.set(blobKey, await file.arrayBuffer());

    const [record] = await db
      .insert(media)
      .values({
        ownerId: ownerId || null,
        blobKey,
        fileName,
        contentType,
        mediaType,
        size: file.size,
        publicPath: "/api/media",
      })
      .returning();

    return json({
      id: record.id,
      url: `/api/media?id=${record.id}`,
      name: record.fileName,
      size: record.size,
      type: record.contentType,
      mediaType: record.mediaType,
    }, 201);
  }

  return json({ error: "Metodo nao permitido." }, 405);
};

export const config: Config = {
  path: "/api/media",
};
