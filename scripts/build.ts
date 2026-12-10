/**
 * Compile jadi single binary (frontend + migrasi tertanam; folder uploads tetap di luar).
 *   bun run build        -> dist/demand-request-form        (platform saat ini)
 *   bun run build:all    -> linux-x64, windows-x64, macos-arm64
 *   bun run build:linux  -> linux-x64 (server Linux biasa)
 *   bun run build:linux-baseline -> linux-x64 untuk CPU lama tanpa AVX2
 */
import { mkdirSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const all = process.argv.includes("--all");
const only = process.argv.find((a) => a.startsWith("--target="))?.slice("--target=".length);

const run = (cmd: string[]) => {
  const p = Bun.spawnSync(cmd, { cwd: root, stdout: "inherit", stderr: "inherit" });
  if (p.exitCode !== 0) process.exit(p.exitCode ?? 1);
};

run(["bun", "run", "scripts/gen-embedded.ts"]);
mkdirSync(`${root}dist`, { recursive: true });

const targets = only
  ? [[only, `demand-request-form-${only.replace("bun-", "")}`]]
  : all
  ? [
      ["bun-linux-x64", "demand-request-form-linux-x64"],
      ["bun-windows-x64", "demand-request-form-windows-x64.exe"],
      ["bun-darwin-arm64", "demand-request-form-macos-arm64"],
    ]
  : [[null, "demand-request-form"]];

for (const [target, out] of targets) {
  console.log(`[build] ${out}`);
  run([
    "bun", "build", "--compile", "--minify",
    ...(target ? [`--target=${target}`] : []),
    "src/index.ts", "--outfile", `dist/${out}`,
  ]);
}
console.log("[build] selesai -> dist/");
