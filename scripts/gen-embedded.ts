/**
 * Menghasilkan src/embedded.ts: daftar semua file frontend & migrasi SQL
 * yang ditanam ke dalam binary (`import ... with { type: "file" | "text" }`).
 * Dijalankan otomatis oleh `bun run dev|start|build`.
 */
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = join(import.meta.dir, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const frontend = walk(join(root, "frontend")).sort();
const migrations = readdirSync(join(root, "migrations"))
  .filter((f) => f.endsWith(".sql"))
  .sort();

let out = "// @ts-nocheck\n// AUTO-GENERATED oleh scripts/gen-embedded.ts - jangan diedit manual\n\n";

frontend.forEach((f, i) => {
  const rel = relative(root, f).split(sep).join("/");
  out += `import f${i} from "../${rel}" with { type: "file" };\n`;
});
migrations.forEach((f, i) => {
  out += `import m${i} from "../migrations/${f}" with { type: "text" };\n`;
});

out += "\nexport const frontendFiles: Record<string, string> = {\n";
frontend.forEach((f, i) => {
  const url = "/" + relative(join(root, "frontend"), f).split(sep).join("/");
  out += `  ${JSON.stringify(url)}: f${i},\n`;
});
out += "};\n\nexport const migrations: { name: string; sql: string }[] = [\n";
migrations.forEach((f, i) => {
  out += `  { name: ${JSON.stringify(f)}, sql: m${i} },\n`;
});
out += "];\n";

writeFileSync(join(root, "src", "embedded.ts"), out);
console.log(`[gen] ${frontend.length} file frontend, ${migrations.length} migrasi`);
