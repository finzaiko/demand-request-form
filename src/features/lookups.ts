import { Elysia } from "elysia";
import { sql } from "../db";
import { auth, need } from "../lib/auth";
import { PRIORITIES, STATUSES, REQUEST_TYPES } from "../lib/constants";

/** Data untuk combo di frontend (semua user yang login). */
export const lookupRoutes = new Elysia({ prefix: "/api" })
  .use(auth)
  .get("/lookups", ({ me }) => {
    need(me);
    return Promise.all([
      sql`SELECT id, full_name AS value FROM users WHERE is_active ORDER BY full_name`,
      sql`SELECT id, name AS value, code FROM departments ORDER BY name`,
      sql`SELECT id, name AS value, color FROM tags ORDER BY name`,
    ]).then(([users, departments, tags]) => ({
      users,
      departments,
      tags,
      priorities: PRIORITIES,
      statuses: STATUSES,
      request_types: REQUEST_TYPES,
    }));
  });
