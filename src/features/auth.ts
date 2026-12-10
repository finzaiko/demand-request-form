import { Elysia, t } from "elysia";
import { sql } from "../db";
import { config } from "../config";
import { auth, need, loadMe } from "../lib/auth";
import { badRequest, HttpError } from "../lib/errors";

// Pembatas percobaan login sederhana (in-memory): 10x gagal / 5 menit per username
const attempts = new Map<string, { n: number; reset: number }>();
const LIMIT = 10;
const WINDOW = 5 * 60 * 1000;

function checkLimit(key: string) {
  const a = attempts.get(key);
  if (a && a.reset > Date.now() && a.n >= LIMIT)
    throw new HttpError(429, "Too many login attempts, please try again in a few minutes");
}
function fail(key: string) {
  const a = attempts.get(key);
  if (!a || a.reset < Date.now()) attempts.set(key, { n: 1, reset: Date.now() + WINDOW });
  else a.n++;
}

export const authRoutes = new Elysia({ prefix: "/api/auth" })
  .use(auth)
  .post(
    "/login",
    ({ body, jwt, cookie }) => {
      const username = body.username.trim().toLowerCase();
      checkLimit(username);
      return sql`SELECT id, password_hash FROM users WHERE lower(username) = ${username} AND is_active`
        .then(([u]) =>
          u
            ? Bun.password.verify(body.password, u.password_hash).then((ok) => (ok ? u : null))
            : null,
        )
        .then((u) => {
          if (!u) {
            fail(username);
            throw new HttpError(401, "Incorrect username or password");
          }
          attempts.delete(username);
          return jwt.sign({ sub: String(u.id) }).then((token) => {
            cookie.token.set({
              value: token,
              httpOnly: true,
              sameSite: "lax",
              path: "/",
              secure: config.cookieSecure,
              maxAge: config.sessionHours * 3600,
            });
            return loadMe(u.id).then((me) => ({ user: me }));
          });
        });
    },
    { body: t.Object({ username: t.String({ minLength: 1 }), password: t.String({ minLength: 1 }) }) },
  )
  .post("/logout", ({ cookie }) => {
    cookie.token.remove();
    return { ok: true };
  })
  .get("/me", ({ me }) => ({ user: need(me) }))
  .post(
    "/change-password",
    ({ me, body }) => {
      const u = need(me);
      if (body.new_password.length < 6) throw badRequest("New password must be at least 6 characters");
      return sql`SELECT password_hash FROM users WHERE id = ${u.id}`
        .then(([row]) => Bun.password.verify(body.old_password, row.password_hash))
        .then((ok) => {
          if (!ok) throw badRequest("Current password is incorrect");
          return Bun.password.hash(body.new_password);
        })
        .then((hash) => sql`UPDATE users SET password_hash = ${hash}, modified_at = now() WHERE id = ${u.id}`)
        .then(() => ({ ok: true }));
    },
    { body: t.Object({ old_password: t.String(), new_password: t.String() }) },
  );
