import { resolve } from "node:path";

const env = process.env;

export const config = {
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? "0.0.0.0",
  databaseUrl:
    env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/demand_request",
  jwtSecret: env.JWT_SECRET ?? "dev-only-secret-change-me",
  uploadDir: resolve(env.UPLOAD_DIR ?? "./uploads"),
  maxFileSize: 5 * 1024 * 1024, // 5MB per file
  cookieSecure: env.COOKIE_SECURE === "true",
  sessionHours: 12,
  // Zona waktu untuk menentukan bulan (YYMM) pada nomor request
  timezone: env.APP_TIMEZONE ?? "Asia/Jakarta",
  admin: {
    username: env.ADMIN_USERNAME ?? "admin",
    password: env.ADMIN_PASSWORD ?? "admin123",
    fullName: env.ADMIN_FULLNAME ?? "Project Admin",
  },
};

if (env.NODE_ENV === "production" && config.jwtSecret === "dev-only-secret-change-me") {
  throw new Error("JWT_SECRET is required when NODE_ENV=production");
}
