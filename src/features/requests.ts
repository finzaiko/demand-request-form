import { Elysia, t } from "elysia";
import { sql } from "../db";
import { config } from "../config";
import { auth, can, need, type Me } from "../lib/auth";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { randomKey } from "../lib/slug";
import { ids, PRIORITIES, REQUEST_TYPES, STATUSES } from "../lib/constants";

// ---------- helpers ----------
const SELECT_REQUEST = `
  SELECT r.id, r.request_no, r.unique_slug, r.title, r.request_type, r.requestor_id, ru.full_name AS requestor_name,
         r.department_id, d.name AS department_name, r.background, r.as_is, r.to_be, r.impact_analysis,
         r.expected_completion_date::text AS expected_completion_date, r.priority, r.benefit, r.notes,
         r.status, r.progress, r.assign_to, au.full_name AS assignee_name, r.revision, r.lock_version,
         r.published_at, r.content_modified_at, r.created_by, cu.full_name AS created_by_name, r.created_at,
         r.modified_by, mu.full_name AS modified_by_name, r.modified_at,
         COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) ORDER BY t.name)
                   FROM request_tags rt JOIN tags t ON t.id = rt.tag_id WHERE rt.request_id = r.id), '[]'::json) AS tags
  FROM requests r
  JOIN users ru ON ru.id = r.requestor_id
  JOIN users cu ON cu.id = r.created_by
  LEFT JOIN users au ON au.id = r.assign_to
  LEFT JOIN users mu ON mu.id = r.modified_by
  LEFT JOIN departments d ON d.id = r.department_id`;

const json = (v: any) => (typeof v === "string" ? JSON.parse(v) : v);

function findBySlug(slug: string, tx: any = sql): Promise<any> {
  return tx.unsafe(`${SELECT_REQUEST} WHERE r.unique_slug = $1 AND r.deleted_at IS NULL`, [slug]).then((rows: any[]) => {
    const r = rows[0];
    if (!r) throw notFound("Request not found");
    r.tags = json(r.tags);
    return r;
  });
}

/** Owner = pembuat request (created_by). */
const isOwner = (me: Me, r: any) => r.created_by === me.id;
const isDraft = (r: any) => !r.published_at;

function canView(me: Me, r: any) {
  if (can(me, "request.view_all") || can(me, "request.edit_all")) return true;
  if (can(me, "request.view_own") && isOwner(me, r)) return true;
  return can(me, "request.work") && !isDraft(r) && r.assign_to === me.id;
}
const canEditContent = (me: Me, r: any) =>
  can(me, "request.edit_all") ||
  (isOwner(me, r) && !["done", "cancelled"].includes(r.status));
const canWork = (me: Me, r: any) =>
  !isDraft(r) && (can(me, "request.edit_all") || (can(me, "request.work") && r.assign_to === me.id));
const canAssign = (me: Me, r: any) => !isDraft(r) && can(me, "request.edit_all");
const canDelete = (me: Me, r: any) =>
  can(me, "request.edit_all") || (isOwner(me, r) && isDraft(r));
const hasUnpublished = (r: any) =>
  isDraft(r) || new Date(r.content_modified_at) > new Date(r.published_at);

function loadForUser(slug: string, me: Me, tx: any = sql) {
  return findBySlug(slug, tx).then((r) => {
    if (!canView(me, r)) throw forbidden();
    return r;
  });
}

const log = (tx: any, requestId: number, userId: number, message: string, kind = "event") =>
  tx`INSERT INTO request_activity (request_id, user_id, kind, message) VALUES (${requestId}, ${userId}, ${kind}, ${message})`;

const attachmentsOf = (requestId: number, tx: any = sql) =>
  tx`SELECT id, field, original_name, mime, size, created_at FROM request_attachments
     WHERE request_id = ${requestId} AND removed_at IS NULL ORDER BY id`;

/** Isi lengkap request pada saat publish -> disimpan sebagai JSONB. */
function buildSnapshot(r: any, revision: number, tx: any) {
  return attachmentsOf(r.id, tx).then((atts: any[]) => ({
    revision,
    request_no: r.request_no,
    title: r.title,
    request_type: r.request_type,
    requestor: { id: r.requestor_id, name: r.requestor_name },
    department: r.department_id ? { id: r.department_id, name: r.department_name } : null,
    background: r.background,
    as_is: r.as_is,
    to_be: r.to_be,
    impact_analysis: r.impact_analysis,
    expected_completion_date: r.expected_completion_date,
    priority: r.priority,
    benefit: r.benefit,
    tags: r.tags,
    attachments: atts.map((a) => ({ id: a.id, field: a.field, original_name: a.original_name, size: a.size })),
  }));
}

function requiredForPublish(r: any): string[] {
  const missing: string[] = [];
  const need_ = (ok: boolean, label: string) => ok || missing.push(label);
  need_(!!r.title?.trim(), "Title");
  need_(!!r.department_id, "Department");
  need_(!!r.background?.trim(), "Background");
  need_(!!r.as_is?.trim(), "As-Is");
  need_(!!r.to_be?.trim(), "To-Be");
  need_(!!r.impact_analysis?.trim(), "Impact Analysis");
  need_(!!r.expected_completion_date, "Expected Completion Date");
  need_(!!r.benefit?.trim(), "Benefit");
  return missing;
}

/** Nomor berikutnya DR-YYMM-XXX. Dipanggil di dalam transaksi yang sama dengan INSERT request (atomik, tanpa duplikat). */
function nextRequestNo(tx: any): Promise<string> {
  return tx`INSERT INTO request_counters (period, last_value)
            VALUES (to_char(now() AT TIME ZONE ${config.timezone}, 'YYMM'), 1)
            ON CONFLICT (period) DO UPDATE SET last_value = request_counters.last_value + 1
            RETURNING period, last_value`.then(
    ([c]: any) => `DR-${c.period}-${String(c.last_value).padStart(3, "0")}`,
  );
}

function uniqueSlug(): Promise<string> {
  const slug = randomKey(12);
  return sql`SELECT 1 FROM requests WHERE unique_slug = ${slug}`.then((rows) =>
    rows.length ? uniqueSlug() : slug,
  );
}

// ---------- schemas ----------
const contentBody = t.Object({
  title: t.String({ minLength: 1, maxLength: 200 }),
  request_type: t.String(),
  requestor_id: t.Number(),
  department_id: t.Union([t.Number(), t.Null()]),
  background: t.String({ maxLength: 20000 }),
  as_is: t.String({ maxLength: 20000 }),
  to_be: t.String({ maxLength: 20000 }),
  impact_analysis: t.String({ maxLength: 20000 }),
  expected_completion_date: t.Union([t.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }), t.Null()]),
  priority: t.String(),
  benefit: t.String({ maxLength: 20000 }),
});

function validateContent(b: any) {
  if (!ids(REQUEST_TYPES).includes(b.request_type)) throw badRequest("Invalid request type");
  if (!ids(PRIORITIES).includes(b.priority)) throw badRequest("Invalid priority");
}

// ---------- routes ----------
export const requestRoutes = new Elysia({ prefix: "/api/requests" })
  .use(auth)

  // ===== List =====
  .get("/", ({ me, query }) => {
    const u = need(me);
    const q = (query.q ?? "").trim();
    const seeAll = can(u, "request.view_all") || can(u, "request.edit_all");
    const limit = Math.min(Number(query.limit) || 1000, 1000);
    const num = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);
    const department = num(query.department_id);
    const assignTo = num(query.assign_to);
    const requestor = num(query.requestor_id);
    const tag = num(query.tag_id);
    return sql`
      SELECT r.id, r.request_no, r.unique_slug, r.title, r.request_type, ru.full_name AS requestor_name, d.name AS department_name,
             r.priority, r.status, r.progress, au.full_name AS assignee_name, r.revision,
             r.expected_completion_date::text AS expected_completion_date, r.published_at, r.modified_at,
             (r.published_at IS NULL OR r.content_modified_at > r.published_at) AS has_unpublished,
             COALESCE((SELECT string_agg(t.name, ', ' ORDER BY t.name) FROM request_tags rt
                       JOIN tags t ON t.id = rt.tag_id WHERE rt.request_id = r.id), '') AS tag_names
      FROM requests r
      JOIN users ru ON ru.id = r.requestor_id
      LEFT JOIN users au ON au.id = r.assign_to
      LEFT JOIN departments d ON d.id = r.department_id
      WHERE r.deleted_at IS NULL
        ${seeAll ? sql`` : sql`AND (${can(u, "request.view_own") ? sql`r.created_by = ${u.id}` : sql`false`}
                                    OR ${can(u, "request.work") ? sql`(r.assign_to = ${u.id} AND r.published_at IS NOT NULL)` : sql`false`})`}
        ${query.mine === "1" ? sql`AND r.created_by = ${u.id}` : sql``}
        ${query.assigned_to_me === "1" ? sql`AND r.assign_to = ${u.id}` : sql``}
        ${q ? sql`AND (r.request_no ILIKE ${"%" + q + "%"} OR r.title ILIKE ${"%" + q + "%"} OR r.background ILIKE ${"%" + q + "%"} OR r.unique_slug = ${q})` : sql``}
        ${query.status ? sql`AND r.status = ${query.status}` : sql``}
        ${query.priority ? sql`AND r.priority = ${query.priority}` : sql``}
        ${department ? sql`AND r.department_id = ${department}` : sql``}
        ${assignTo ? sql`AND r.assign_to = ${assignTo}` : sql``}
        ${requestor ? sql`AND r.requestor_id = ${requestor}` : sql``}
        ${tag ? sql`AND EXISTS (SELECT 1 FROM request_tags x WHERE x.request_id = r.id AND x.tag_id = ${tag})` : sql``}
      ORDER BY r.modified_at DESC, r.id DESC
      LIMIT ${limit}`.then((rows) => ({ data: rows, total: rows.length }));
  })

  // ===== Create (draft) =====
  .post(
    "/",
    ({ me, body: b }) => {
      const u = need(me, "request.create");
      validateContent(b);
      // hanya admin yang boleh membuatkan atas nama orang lain
      if (b.requestor_id !== u.id && !can(u, "request.edit_all"))
        throw forbidden("You can only create requests on your own behalf");
      return uniqueSlug().then((slug) =>
        sql.begin((tx) =>
          nextRequestNo(tx).then((no) => tx`INSERT INTO requests (request_no, unique_slug, title, request_type, requestor_id, department_id, background, as_is, to_be,
               impact_analysis, expected_completion_date, priority, benefit, created_by, modified_by)
             VALUES (${no}, ${slug}, ${b.title.trim()}, ${b.request_type}, ${b.requestor_id}, ${b.department_id}, ${b.background},
               ${b.as_is}, ${b.to_be}, ${b.impact_analysis}, ${b.expected_completion_date}, ${b.priority}, ${b.benefit},
               ${u.id}, ${u.id}) RETURNING id, unique_slug, request_no`.then(([r]) =>
            log(tx, r.id, u.id, "Draft created").then(() => ({ id: r.id, unique_slug: r.unique_slug, request_no: r.request_no })),
          )),
        ),
      );
    },
    { body: contentBody },
  )

  // ===== Detail =====
  .get("/:slug", ({ me, params }) => {
    const u = need(me);
    return loadForUser(params.slug, u).then((r) =>
      Promise.all([
        attachmentsOf(r.id),
        sql`SELECT v.revision, v.created_at, cu.full_name AS created_by_name
            FROM request_revisions v JOIN users cu ON cu.id = v.created_by
            WHERE v.request_id = ${r.id} ORDER BY v.revision DESC`,
        sql`SELECT a.id, a.kind, a.message, a.created_at, uu.full_name AS user_name
            FROM request_activity a JOIN users uu ON uu.id = a.user_id
            WHERE a.request_id = ${r.id} ORDER BY a.id DESC LIMIT 300`,
      ]).then(([attachments, revisions, activity]) => ({
        request: { ...r, tag_ids: r.tags.map((x: any) => x.id) },
        attachments,
        revisions,
        activity,
        perms: {
          can_edit: canEditContent(u, r),
          can_publish: canEditContent(u, r),
          can_work: canWork(u, r),
          can_assign: canAssign(u, r),
          can_delete: canDelete(u, r),
          has_unpublished: hasUnpublished(r),
        },
      })),
    );
  })

  // ===== Update isi (working copy) =====
  .put(
    "/:slug",
    ({ me, params, body }) => {
      const u = need(me);
      const { lock_version, ...b } = body;
      validateContent(b);
      return sql.begin((tx) =>
        findBySlug(params.slug, tx).then((r) => {
          if (!canView(u, r)) throw forbidden();
          if (!canEditContent(u, r)) throw forbidden("You cannot edit this request");
          if (r.lock_version !== lock_version)
            throw conflict("This request was changed by someone else. Reload the page and re-apply your changes.");
          if (b.requestor_id !== r.requestor_id && !can(u, "request.edit_all"))
            throw forbidden("Only admins can change the requestor");
          return tx`UPDATE requests SET title = ${b.title.trim()}, request_type = ${b.request_type},
                      requestor_id = ${b.requestor_id}, department_id = ${b.department_id}, background = ${b.background},
                      as_is = ${b.as_is}, to_be = ${b.to_be}, impact_analysis = ${b.impact_analysis},
                      expected_completion_date = ${b.expected_completion_date}, priority = ${b.priority},
                      benefit = ${b.benefit}, lock_version = lock_version + 1,
                      content_modified_at = now(), modified_by = ${u.id}, modified_at = now()
                    WHERE id = ${r.id} RETURNING lock_version`.then(([x]) =>
            log(tx, r.id, u.id, "Request content updated").then(() => ({ unique_slug: r.unique_slug, lock_version: x.lock_version })),
          );
        }),
      );
    },
    { body: t.Composite([contentBody, t.Object({ lock_version: t.Number() })]) },
  )

  // ===== Publish / Re-publish =====
  .post(
    "/:slug/publish",
    ({ me, params, body }) => {
      const u = need(me);
      return sql.begin((tx) =>
        tx`SELECT id FROM requests WHERE unique_slug = ${params.slug} AND deleted_at IS NULL FOR UPDATE`.then(([lock]) => {
          if (!lock) throw notFound("Request not found");
          return findBySlug(params.slug, tx).then((r) => {
            if (!canView(u, r)) throw forbidden();
            if (!canEditContent(u, r)) throw forbidden("You cannot publish this request");
            if (r.lock_version !== body.lock_version)
              throw conflict("This request was changed by someone else. Reload the page.");
            if (!hasUnpublished(r)) throw badRequest("There are no new changes to publish");
            const missing = requiredForPublish(r);
            if (missing.length) throw badRequest("Please complete these fields first: " + missing.join(", "));
            const first = isDraft(r);
            const next = first ? 0 : r.revision + 1;
            return buildSnapshot(r, next, tx).then((snap) =>
              tx`INSERT INTO request_revisions (request_id, revision, snapshot, created_by)
                 VALUES (${r.id}, ${next}, ${JSON.stringify(snap)}::jsonb, ${u.id})`
                .then(() =>
                  tx`UPDATE requests SET revision = ${next}, published_at = now(),
                       status = ${first ? "published" : r.status}, lock_version = lock_version + 1,
                       modified_by = ${u.id}, modified_at = now()
                     WHERE id = ${r.id} RETURNING lock_version`,
                )
                .then(([x]) =>
                  log(tx, r.id, u.id, first ? "Published (revision 0)" : `Re-published (revision ${next})`).then(() => ({
                    unique_slug: r.unique_slug,
                    revision: next,
                    lock_version: x.lock_version,
                  })),
                ),
            );
          });
        }),
      );
    },
    { body: t.Object({ lock_version: t.Number() }) },
  )

  // ===== Update pekerjaan: status, progress, notes, assign, tags =====
  .put(
    "/:slug/work",
    ({ me, params, body: b }) => {
      const u = need(me);
      return sql.begin((tx) =>
        findBySlug(params.slug, tx).then((r) => {
          if (!canView(u, r)) throw forbidden();
          if (!canWork(u, r)) throw forbidden("You cannot update the work on this request");
          const patch: Record<string, any> = {};
          const events: string[] = [];
          const label = (list: { id: string; value: string }[], id: string) => list.find((x) => x.id === id)?.value ?? id;

          if (b.status !== undefined && b.status !== r.status) {
            if (!ids(STATUSES).includes(b.status) || b.status === "draft") throw badRequest("Invalid status");
            patch.status = b.status;
            events.push(`Status: ${label(STATUSES, r.status)} → ${label(STATUSES, b.status)}`);
          }
          if (b.progress !== undefined) {
            if (!Number.isInteger(b.progress) || b.progress < 0 || b.progress > 100) throw badRequest("Progress must be between 0 and 100");
            if (b.progress !== r.progress) {
              patch.progress = b.progress;
              events.push(`Progress: ${r.progress}% → ${b.progress}%`);
            }
          }
          if ((patch.status ?? r.status) === "done" && (patch.progress ?? r.progress) !== 100) {
            patch.progress = 100;
            events.push("Progress set to 100% because status is Done");
          }
          if (b.notes !== undefined && b.notes !== r.notes) {
            patch.notes = b.notes;
            events.push("Notes updated");
          }
          let assignChanged = false;
          if (b.assign_to !== undefined && b.assign_to !== r.assign_to) {
            if (!canAssign(u, r)) throw forbidden("Only admins can change the assignee");
            patch.assign_to = b.assign_to;
            assignChanged = true;
          }

          const run = Object.keys(patch).length
            ? tx`UPDATE requests SET ${sql(patch)}, modified_by = ${u.id}, modified_at = now() WHERE id = ${r.id}`
            : Promise.resolve(null);

          return run
            .then(() => {
              if (!assignChanged) return null;
              return (patch.assign_to
                ? tx`SELECT full_name FROM users WHERE id = ${patch.assign_to} AND is_active`.then(([x]) => {
                    if (!x) throw badRequest("Invalid assignee");
                    events.push(`Assigned to ${x.full_name}`);
                  })
                : Promise.resolve(events.push("Assignee cleared")));
            })
            .then(() => {
              if (!Array.isArray(b.tag_ids)) return null;
              const next = [...new Set(b.tag_ids)].sort((x, y) => x - y);
              const cur = r.tags.map((x: any) => x.id).sort((x: number, y: number) => x - y);
              if (JSON.stringify(next) === JSON.stringify(cur)) return null;
              return tx`DELETE FROM request_tags WHERE request_id = ${r.id}`
                .then(() => {
                  const rows = next.map((tag_id) => ({ request_id: r.id, tag_id }));
                  return rows.length ? tx`INSERT INTO request_tags ${sql(rows, "request_id", "tag_id")}` : null;
                })
                .then(() => tx`UPDATE requests SET modified_by = ${u.id}, modified_at = now() WHERE id = ${r.id}`)
                .then(() => events.push("Tags updated"));
            })
            .then(() => (events.length ? log(tx, r.id, u.id, events.join("; ")) : null))
            .then(() => ({ ok: true }));
        }),
      );
    },
    {
      body: t.Object({
        status: t.Optional(t.String()),
        progress: t.Optional(t.Number()),
        notes: t.Optional(t.String({ maxLength: 20000 })),
        assign_to: t.Optional(t.Union([t.Number(), t.Null()])),
        tag_ids: t.Optional(t.Array(t.Number())),
      }),
    },
  )

  // ===== Hapus (soft delete) =====
  .delete("/:slug", ({ me, params }) => {
    const u = need(me);
    return findBySlug(params.slug).then((r) => {
      if (!canView(u, r)) throw forbidden();
      if (!canDelete(u, r)) throw forbidden("You cannot delete this request");
      return sql`UPDATE requests SET deleted_at = now(), modified_by = ${u.id}, modified_at = now() WHERE id = ${r.id}`.then(
        () => ({ ok: true }),
      );
    });
  })

  // ===== Revisi lama (snapshot) =====
  .get("/:slug/revisions/:rev", ({ me, params }) => {
    const u = need(me);
    return loadForUser(params.slug, u).then((r) =>
      sql`SELECT v.revision, v.snapshot, v.created_at, cu.full_name AS created_by_name
          FROM request_revisions v JOIN users cu ON cu.id = v.created_by
          WHERE v.request_id = ${r.id} AND v.revision = ${Number(params.rev)}`.then(([v]) => {
        if (!v) throw notFound("Revision not found");
        return { ...v, snapshot: json(v.snapshot) };
      }),
    );
  })

  // ===== Komentar =====
  .post(
    "/:slug/comments",
    ({ me, params, body }) => {
      const u = need(me);
      const msg = body.message.trim();
      if (!msg) throw badRequest("Comment is empty");
      return loadForUser(params.slug, u).then((r) => log(sql, r.id, u.id, msg, "comment").then(() => ({ ok: true })));
    },
    { body: t.Object({ message: t.String({ maxLength: 5000 }) }) },
  );

export { findBySlug, loadForUser, canView, canEditContent, attachmentsOf, log, isDraft };
