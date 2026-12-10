import { Elysia, t } from "elysia";
import { sql } from "../db";
import { auth, need } from "../lib/auth";
import { badRequest, mapDuplicate, notFound } from "../lib/errors";

const body = t.Object({
  username: t.String({ minLength: 3, maxLength: 50, pattern: "^[A-Za-z0-9._-]+$" }),
  full_name: t.String({ minLength: 1, maxLength: 150 }),
  email: t.Optional(t.Union([t.String({ maxLength: 150 }), t.Null()])),
  password: t.Optional(t.Union([t.String(), t.Null()])),
  department_id: t.Optional(t.Union([t.Number(), t.Null()])),
  is_active: t.Boolean(),
  role_ids: t.Array(t.Number()),
});

const listQuery = () => sql`
  SELECT u.id, u.username, u.full_name, u.email, u.department_id, d.name AS department_name,
         u.is_active, u.created_at,
         COALESCE((SELECT array_agg(ur.role_id ORDER BY ur.role_id) FROM user_roles ur WHERE ur.user_id = u.id), '{}') AS role_ids,
         COALESCE((SELECT string_agg(r.name, ', ' ORDER BY r.name) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '') AS role_names
  FROM users u LEFT JOIN departments d ON d.id = u.department_id
  ORDER BY u.full_name`;

/** Pastikan masih ada minimal satu user aktif yang memegang user.manage. */
const assertAdminRemains = (tx: any) =>
  tx`SELECT count(DISTINCT u.id)::int AS n
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id AND p.code = 'user.manage'
     WHERE u.is_active`.then(([r]: any) => {
    if (r.n < 1) throw badRequest("At least one active user must keep the user-management permission");
  });

const setRoles = (tx: any, userId: number, roleIds: number[]) =>
  tx`DELETE FROM user_roles WHERE user_id = ${userId}`.then(() => {
    const rows = [...new Set(roleIds)].map((role_id) => ({ user_id: userId, role_id }));
    return rows.length ? tx`INSERT INTO user_roles ${sql(rows, "user_id", "role_id")}` : null;
  });

export const userRoutes = new Elysia({ prefix: "/api/users" })
  .use(auth)
  .get("/", ({ me }) => {
    need(me, "user.manage");
    return listQuery().then((rows) => rows.map((r: any) => ({ ...r, role_ids: [...r.role_ids] })));
  })
  .post(
    "/",
    ({ me, body: b }) => {
      need(me, "user.manage");
      if (!b.password || b.password.length < 6) throw badRequest("Password must be at least 6 characters");
      return Bun.password
        .hash(b.password)
        .then((hash) =>
          sql.begin((tx) =>
            tx`INSERT INTO users (username, full_name, email, password_hash, department_id, is_active)
               VALUES (${b.username.toLowerCase()}, ${b.full_name.trim()}, ${b.email ?? null}, ${hash},
                       ${b.department_id ?? null}, ${b.is_active})
               RETURNING id`.then(([u]) => setRoles(tx, u.id, b.role_ids).then(() => ({ id: u.id }))),
          ),
        )
        .catch(mapDuplicate("Username is already taken"));
    },
    { body },
  )
  .put(
    "/:id",
    ({ me, params, body: b }) => {
      const admin = need(me, "user.manage");
      const id = Number(params.id);
      if (id === admin.id && !b.is_active) throw badRequest("You cannot deactivate your own account");
      if (b.password && b.password.length < 6) throw badRequest("Password must be at least 6 characters");
      return (b.password ? Bun.password.hash(b.password) : Promise.resolve(null))
        .then((hash) =>
          sql.begin((tx) =>
            tx`UPDATE users SET username = ${b.username.toLowerCase()}, full_name = ${b.full_name.trim()},
                 email = ${b.email ?? null}, department_id = ${b.department_id ?? null},
                 is_active = ${b.is_active}, modified_at = now()
               WHERE id = ${id} RETURNING id`
              .then(([u]) => {
                if (!u) throw notFound();
                return hash ? tx`UPDATE users SET password_hash = ${hash} WHERE id = ${id}` : null;
              })
              .then(() => setRoles(tx, id, b.role_ids))
              .then(() => assertAdminRemains(tx))
              .then(() => ({ id })),
          ),
        )
        .catch(mapDuplicate("Username is already taken"));
    },
    { body },
  );
