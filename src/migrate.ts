import { sql } from "./db";
import { config } from "./config";
import { migrations } from "./embedded";

/** Menjalankan migrasi yang belum pernah dijalankan (tercatat di schema_migrations). */
export function runMigrations(): Promise<void> {
  return sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`
    .then(() => sql`SELECT name FROM schema_migrations`)
    .then((rows) => {
      const done = new Set(rows.map((r: any) => r.name));
      return migrations
        .filter((m) => !done.has(m.name))
        .reduce<Promise<void>>(
          (chain, m) =>
            chain.then(() => {
              console.log(`[migrate] ${m.name}`);
              return sql
                .begin((tx) =>
                  tx.unsafe(m.sql).then(() => tx`INSERT INTO schema_migrations (name) VALUES (${m.name})`),
                )
                .then(() => undefined);
            }),
          Promise.resolve(),
        );
    })
    .then(() => seedAdmin());
}

/** Membuat admin awal jika belum ada user sama sekali. */
function seedAdmin(): Promise<void> {
  return sql`SELECT count(*)::int AS n FROM users`.then(([row]) => {
    if (row.n > 0) return;
    const a = config.admin;
    return Bun.password.hash(a.password).then((hash) =>
      sql.begin((tx) =>
        tx`INSERT INTO users (username, full_name, password_hash)
           VALUES (${a.username}, ${a.fullName}, ${hash}) RETURNING id`.then(([u]) =>
          tx`INSERT INTO user_roles (user_id, role_id)
             SELECT ${u.id}, id FROM roles WHERE code = 'admin'`,
        ),
      ).then(() => {
        console.log(`[seed] initial admin created: ${a.username} / ${a.password} (change the password right away)`);
      }),
    );
  });
}
