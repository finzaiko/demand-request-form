import { Elysia } from "elysia";
import { config } from "./config";
import { frontendFiles } from "./embedded";
import { runMigrations } from "./migrate";
import { auth, errorHandler } from "./lib/auth";
import { authRoutes } from "./features/auth";
import { lookupRoutes } from "./features/lookups";
import { departmentRoutes, tagRoutes } from "./features/masters";
import { userRoutes } from "./features/users";
import { roleRoutes } from "./features/roles";
import { requestRoutes } from "./features/requests";
import { attachmentRoutes } from "./features/attachments";

const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  woff: "font/woff",
  woff2: "font/woff2",
  txt: "text/plain; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  ico: "image/x-icon",
};

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "same-origin",
};

function serveFrontend(pathname: string): Response {
  if (pathname.startsWith("/api/"))
    return Response.json({ error: "Endpoint not found" }, { status: 404 });
  const key = pathname === "/" ? "/index.html" : pathname;
  const file = frontendFiles[key];
  if (!file) return new Response("Not found", { status: 404 });
  const ext = key.split(".").pop() ?? "";
  return new Response(Bun.file(file), {
    headers: {
      ...SECURITY,
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Cache-Control": key.startsWith("/vendor/") ? "public, max-age=86400" : "no-cache",
    },
  });
}

function start() {
  const app = new Elysia()
    .use(errorHandler)
    .use(auth)
    .onAfterHandle({ as: "global" }, ({ set }) => {
      Object.assign(set.headers, SECURITY);
    })
    .get("/healthz", () => ({ ok: true }))
    .use(authRoutes)
    .use(lookupRoutes)
    .use(departmentRoutes)
    .use(tagRoutes)
    .use(userRoutes)
    .use(roleRoutes)
    .use(requestRoutes)
    .use(attachmentRoutes)
    // Frontend yang tertanam di binary
    .get("/", ({ request }) => serveFrontend(new URL(request.url).pathname))
    .get("/*", ({ request }) => serveFrontend(new URL(request.url).pathname))
    .listen({
      port: config.port,
      hostname: config.host,
      maxRequestBodySize: config.maxFileSize + 1024 * 1024, // file 5MB + overhead multipart
    });

  console.log(`Demand Request Form berjalan di http://${config.host}:${config.port}`);
  console.log(`Folder upload: ${config.uploadDir}`);
  return app;
}

runMigrations()
  .then(() => {
    if (process.argv.includes("--migrate-only")) {
      console.log("[migrate] selesai");
      process.exit(0);
    }
    start();
  })
  .catch((e) => {
    console.error("Failed to start:", e);
    process.exit(1);
  });
