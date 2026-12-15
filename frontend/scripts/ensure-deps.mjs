// Runs before `npm run dev` / `npm run build`. After a `git pull` that adds
// packages, Vite fails with "Failed to resolve import". This installs any
// package from package.json that is missing in node_modules first.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
const missing = names.filter(
  (n) => !existsSync(join(root, "node_modules", ...n.split("/"), "package.json")),
);

if (missing.length) {
  console.log(`[deps] missing ${missing.length} package(s): ${missing.join(", ")}`);
  console.log("[deps] running npm install ...");
  const r = spawnSync("npm", ["install", "--no-audit", "--no-fund"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (r.status !== 0) {
    console.error("[deps] npm install failed - run it yourself in the frontend folder.");
    process.exit(r.status ?? 1);
  }
}
