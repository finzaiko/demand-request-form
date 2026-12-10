import { Elysia, t } from "elysia";
import { sql } from "../db";
import { auth, need } from "../lib/auth";
import { badRequest, conflict, mapDuplicate, notFound } from "../lib/errors";

const body = t.Object({
  code: t.String({ minLength: 2, maxLength: 50, pattern: "^[a-z0-9_.-]+$" }),
  name: t.String({ minLength: 1, maxLength: 100 }),
  description: t.Optional(t.String({ maxLength: 300 })),
  permission_ids: t.Array(t.Number()),
});

const setPermissions = (tx: any, roleId: number, permIds: number[]) =>
  tx`DELETE FROM role_permissions WHERE role_id = ${roleId}`.then(() => {
    const rows = [...new Set(permIds)].map((permission_id) => ({ role_id: roleId, permission_id }));
    return rows.length ? tx`INSERT INTO role_permissions ${sql(rows, "role_id", "permission_id")}` : null;
  });

function deleteRole(id: number): Promise<{ ok: true }> {
  return sql`SELECT is_system, (SELECT count(*)::int FROM user_roles WHERE role_id = ${id}) AS n
             FROM roles WHERE id = ${id}`.then(([r]) => {
    if (!r) throw notFound();
    if (r.is_system) throw badRequest("System roles cannot be deleted");
    if (r.n > 0) throw conflict(`Role is still assigned to ${r.n} user(s)`);
    return sql`DELETE FROM roles WHERE id = ${id}`.then(() => ({ ok: true as const }));
  });
}

export const roleRoutes = new Elysia({ prefix: "/api" })
  .use(auth)
  .get("/permissions", ({ me }) => {
    need(me, "role.manage");
    return sql`SELECT id, code, name FROM permissions ORDER BY id`;
  })
  .get("/roles", ({ me }) => {
    need(me);
    return sql`
      SELECT r.id, r.code, r.name, r.description, r.is_system,
             COALESCE((SELECT array_agg(rp.permission_id ORDER BY rp.permission_id) FROM role_permissions rp WHERE rp.role_id = r.id), '{}') AS permission_ids,
             COALESCE((SELECT string_agg(p.code, ', ' ORDER BY p.id) FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id), '') AS permission_codes,
             (SELECT count(*)::int FROM user_roles ur WHERE ur.role_id = r.id) AS user_count
      FROM roles r ORDER BY r.id`.then((rows) =>
      rows.map((r: any) => ({ ...r, permission_ids: [...r.permission_ids] })),
    );
  })
  .post(
    "/roles",
    ({ me, body: b }) => {
      need(me, "role.manage");
      return sql
        .begin((tx) =>
          tx`INSERT INTO roles (code, name, description) VALUES (${b.code}, ${b.name.trim()}, ${b.description ?? ""})
             RETURNING id`.then(([r]) => setPermissions(tx, r.id, b.permission_ids).then(() => ({ id: r.id }))),
        )
        .catch(mapDuplicate("Role code is already in use"));
    },
    { body },
  )
  .put(
    "/roles/:id",
    ({ me, params, body: b }) => {
      need(me, "role.manage");
      const id = Number(params.id);
      return sql
        .begin((tx) =>
          tx`SELECT id, code, is_system FROM roles WHERE id = ${id} FOR UPDATE`.then(([role]) => {
            if (!role) throw notFound();
            if (role.is_system) {
              // role sistem: hanya nama & deskripsi yang boleh diubah
              return tx`UPDATE roles SET name = ${b.name.trim()}, description = ${b.description ?? ""} WHERE id = ${id}`;
            }
            return tx`UPDATE roles SET code = ${b.code}, name = ${b.name.trim()}, description = ${b.description ?? ""}
                      WHERE id = ${id}`.then(() => setPermissions(tx, id, b.permission_ids));
          }),
        )
        .then(() => ({ id }))
        .catch(mapDuplicate("Role code is already in use"));
    },
    { body },
  )
  .delete("/roles/:id", ({ me, params }) => {
    need(me, "role.manage");
    return deleteRole(Number(params.id));
  });
