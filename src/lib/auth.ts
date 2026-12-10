import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { sql } from "../db";
import { config } from "../config";
import { forbidden, unauthorized, HttpError } from "./errors";

export type Me = {
  id: number;
  username: string;
  full_name: string;
  department_id: number | null;
  roles: string[];
  permissions: string[];
};

export const can = (me: Me | null, perm: string): boolean =>
  !!me && me.permissions.includes(perm);

/** Pastikan sudah login; opsional cek permission. */
export function need(me: Me | null, perm?: string): Me {
  if (!me) throw unauthorized();
  if (perm && !can(me, perm)) throw forbidden();
  return me;
}

export function loadMe(id: number): Promise<Me | null> {
  return sql`
    SELECT u.id, u.username, u.full_name, u.department_id,
           COALESCE((SELECT array_agg(r.code ORDER BY r.code)
                     FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                     WHERE ur.user_id = u.id), '{}') AS roles,
           COALESCE((SELECT array_agg(DISTINCT p.code)
                     FROM user_roles ur
                     JOIN role_permissions rp ON rp.role_id = ur.role_id
                     JOIN permissions p ON p.id = rp.permission_id
                     WHERE ur.user_id = u.id), '{}') AS permissions
    FROM users u
    WHERE u.id = ${id} AND u.is_active`.then((rows) => {
    const u = rows[0];
    if (!u) return null;
    return { ...u, roles: [...u.roles], permissions: [...u.permissions] } as Me;
  });
}

/** Plugin auth: JWT di httpOnly cookie + `me` (dimuat dari DB tiap request, jadi perubahan role langsung berlaku). */
export const auth = new Elysia({ name: "auth" })
  .use(jwt({ name: "jwt", secret: config.jwtSecret, exp: `${config.sessionHours}h` }))
  .derive({ as: "global" }, ({ jwt, cookie }): Promise<{ me: Me | null }> => {
    const token = cookie.token?.value as string | undefined;
    if (!token) return Promise.resolve({ me: null });
    return jwt
      .verify(token)
      .then((payload) => (payload && payload.sub ? loadMe(Number(payload.sub)) : null))
      .then((me) => ({ me }))
      .catch(() => ({ me: null }));
  });

/** Plugin penanganan error → JSON { error }. Harus di-use sebelum fitur lain. */
export const errorHandler = new Elysia({ name: "error-handler" }).onError(
  { as: "global" },
  ({ error, code, set }) => {
    if (error instanceof HttpError) {
      set.status = error.status;
      return { error: error.message };
    }
    if (code === "VALIDATION") {
      set.status = 422;
      return { error: "Invalid data: " + String((error as any).message ?? "").slice(0, 300) };
    }
    if (code === "NOT_FOUND") {
      set.status = 404;
      return { error: "Not found" };
    }
    if (code === "PARSE") {
      set.status = 400;
      return { error: "Invalid data format" };
    }
    console.error("[onError]", code, error);
    set.status = 500;
    return { error: "Internal server error" };
  },
);
