import { Elysia, t } from "elysia";
import { sql } from "../db";
import { auth, need } from "../lib/auth";
import { badRequest, conflict, mapDuplicate, notFound } from "../lib/errors";

type Cfg = {
  prefix: string;
  table: "departments" | "tags";
  extra: "code" | "color";
  usage: string; // query count pemakaian, $1 = id
  label: string;
};

/** CRUD master sederhana (department & tag). Baca: semua user login. Tulis: master.manage. */
function master(cfg: Cfg) {
  const body = t.Object({
    name: t.String({ minLength: 1, maxLength: 150 }),
    code: t.Optional(t.String({ maxLength: 20 })),
    color: t.Optional(t.String({ maxLength: 9 })),
  });
  const dupMsg = `A ${cfg.label.toLowerCase()} with that name/code already exists`;
  const extraOf = (b: { code?: string; color?: string }) => {
    if (cfg.extra === "code") {
      const c = (b.code ?? "").trim().toUpperCase();
      if (!c) throw badRequest("Code is required");
      return c;
    }
    return /^#[0-9a-fA-F]{6}$/.test(b.color ?? "") ? b.color! : "#64748b";
  };

  return new Elysia({ prefix: cfg.prefix })
    .use(auth)
    .get("/", ({ me }) => {
      need(me);
      return sql.unsafe(`SELECT * FROM ${cfg.table} ORDER BY name`);
    })
    .post(
      "/",
      ({ me, body: b }) => {
        need(me, "master.manage");
        return sql
          .unsafe(`INSERT INTO ${cfg.table} (name, ${cfg.extra}) VALUES ($1, $2) RETURNING *`, [
            b.name.trim(),
            extraOf(b),
          ])
          .then((r) => r[0])
          .catch(mapDuplicate(dupMsg));
      },
      { body },
    )
    .put(
      "/:id",
      ({ me, params, body: b }) => {
        need(me, "master.manage");
        return sql
          .unsafe(`UPDATE ${cfg.table} SET name = $1, ${cfg.extra} = $2 WHERE id = $3 RETURNING *`, [
            b.name.trim(),
            extraOf(b),
            Number(params.id),
          ])
          .then((r) => r[0] ?? Promise.reject(notFound()))
          .catch(mapDuplicate(dupMsg));
      },
      { body },
    )
    .delete("/:id", ({ me, params }) => {
      need(me, "master.manage");
      const id = Number(params.id);
      return sql.unsafe(cfg.usage, [id]).then(([u]) => {
        if (u.n > 0) throw conflict(`${cfg.label} is still in use (${u.n} records) and cannot be deleted`);
        return sql.unsafe(`DELETE FROM ${cfg.table} WHERE id = $1`, [id]).then(() => ({ ok: true }));
      });
    });
}

export const departmentRoutes = master({
  prefix: "/api/departments",
  table: "departments",
  extra: "code",
  label: "Department",
  usage: `SELECT ((SELECT count(*) FROM requests WHERE department_id = $1)
                + (SELECT count(*) FROM users WHERE department_id = $1))::int AS n`,
});

export const tagRoutes = master({
  prefix: "/api/tags",
  table: "tags",
  extra: "color",
  label: "Tag",
  usage: `SELECT count(*)::int AS n FROM request_tags WHERE tag_id = $1`,
});
