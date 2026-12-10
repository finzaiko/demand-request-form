import { Elysia } from "elysia";
import { join, extname } from "node:path";
import { mkdirSync, existsSync } from "node:fs";
import { sql } from "../db";
import { config } from "../config";
import { auth, need } from "../lib/auth";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { ATTACHMENT_FIELDS } from "../lib/constants";
import { attachmentsOf, canEditContent, canView, findBySlug, loadForUser, log } from "./requests";

mkdirSync(config.uploadDir, { recursive: true });

const ALLOWED: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);

/** Cek magic bytes, bukan hanya ekstensi. */
function signatureOk(ext: string, b: Uint8Array): boolean {
  if (ext === ".pdf") return startsWith(b, [0x25, 0x50, 0x44, 0x46]);
  if (ext === ".png") return startsWith(b, [0x89, 0x50, 0x4e, 0x47]);
  if (ext === ".jpg" || ext === ".jpeg") return startsWith(b, [0xff, 0xd8, 0xff]);
  return startsWith(b, [0x50, 0x4b, 0x03, 0x04]); // docx / xlsx = zip
}

const cleanName = (name: string) =>
  name.replace(/[\\/\u0000-\u001f"<>|:*?]/g, "_").trim().slice(0, 200) || "file";

export const attachmentRoutes = new Elysia({ prefix: "/api" })
  .use(auth)

  // ===== Upload =====
  .post("/requests/:slug/attachments", ({ me, params, body }) => {
    const u = need(me);
    const form = (body ?? {}) as Record<string, unknown>;
    const file = Object.values(form).find((v) => v instanceof File) as File | undefined;
    if (!file) throw badRequest("No file found in the request");
    const field = typeof form.field === "string" ? form.field : "general";
    if (!(ATTACHMENT_FIELDS as readonly string[]).includes(field)) throw badRequest("Invalid attachment field");

    const ext = extname(file.name).toLowerCase();
    if (!ALLOWED[ext]) throw badRequest("File type not allowed (pdf, docx, xlsx, png, jpg)");
    if (file.size === 0) throw badRequest("File is empty");
    if (file.size > config.maxFileSize) throw badRequest("Maximum file size is 5MB");

    return loadForUser(params.slug, u).then((r) => {
      if (!canEditContent(u, r)) throw forbidden("You cannot add attachments to this request");
      return file.arrayBuffer().then((buf) => {
        if (!signatureOk(ext, new Uint8Array(buf.slice(0, 8)))) throw badRequest("File content does not match its extension");
        const stored = `${crypto.randomUUID()}${ext}`;
        const original = cleanName(file.name);
        return Bun.write(join(config.uploadDir, stored), buf).then(() =>
          sql.begin((tx) =>
            tx`INSERT INTO request_attachments (request_id, field, original_name, stored_name, mime, size, uploaded_by)
               VALUES (${r.id}, ${field}, ${original}, ${stored}, ${ALLOWED[ext]}, ${file.size}, ${u.id})
               RETURNING id, field, original_name, mime, size, created_at`.then(([a]) =>
              tx`UPDATE requests SET content_modified_at = now(), modified_by = ${u.id}, modified_at = now() WHERE id = ${r.id}`
                .then(() => log(tx, r.id, u.id, `Attachment added: ${original}`))
                .then(() => a),
            ),
          ),
        );
      });
    });
  })

  .get("/requests/:slug/attachments", ({ me, params }) => {
    const u = need(me);
    return loadForUser(params.slug, u).then((r) => attachmentsOf(r.id));
  })

  // ===== Hapus lampiran (soft; file fisik dipertahankan untuk revisi lama) =====
  .delete("/requests/:slug/attachments/:id", ({ me, params }) => {
    const u = need(me);
    return findBySlug(params.slug).then((r) => {
      if (!canView(u, r)) throw forbidden();
      if (!canEditContent(u, r)) throw forbidden("You cannot remove attachments from this request");
      return sql.begin((tx) =>
        tx`UPDATE request_attachments SET removed_at = now()
           WHERE id = ${Number(params.id)} AND request_id = ${r.id} AND removed_at IS NULL
           RETURNING original_name`.then(([a]) => {
          if (!a) throw notFound("Attachment not found");
          return tx`UPDATE requests SET content_modified_at = now(), modified_by = ${u.id}, modified_at = now() WHERE id = ${r.id}`
            .then(() => log(tx, r.id, u.id, `Attachment removed: ${a.original_name}`))
            .then(() => ({ ok: true }));
        }),
      );
    });
  })

  // ===== Download / preview (cek permission, bukan static) =====
  .get("/files/:id", ({ me, params, query }) => {
    const u = need(me);
    return sql`SELECT a.original_name, a.stored_name, a.mime, a.request_id, r.unique_slug
               FROM request_attachments a JOIN requests r ON r.id = a.request_id
               WHERE a.id = ${Number(params.id)} AND r.deleted_at IS NULL`.then(([a]) => {
      if (!a) throw notFound("File not found");
      return loadForUser(a.unique_slug, u).then(() => {
        const path = join(config.uploadDir, a.stored_name);
        if (!existsSync(path)) throw notFound("The file is missing from the upload folder");
        const inlineOk = a.mime === "application/pdf" || a.mime.startsWith("image/");
        const disp = inlineOk && query.download !== "1" ? "inline" : "attachment";
        return new Response(Bun.file(path), {
          headers: {
            "Content-Type": a.mime,
            "Content-Disposition": `${disp}; filename*=UTF-8''${encodeURIComponent(a.original_name)}`,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=0, must-revalidate",
          },
        });
      });
    });
  });
