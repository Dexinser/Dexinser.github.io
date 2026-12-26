import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const shouldPush = process.argv.includes("--push");
const repoRoot = process.cwd();
const distDir = path.join(repoRoot, "dist");
const worktreeDir = fs.mkdtempSync(path.join(os.tmpdir(), "dexinser-pages-master-"));

function run(cmd, cwd = repoRoot) {
  console.log(`$ ${cmd}`);
  return execSync(cmd, { cwd, stdio: "inherit" });
}

function runCapture(cmd, cwd = repoRoot) {
  return execSync(cmd, { cwd, encoding: "utf-8" }).trim();
}

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

function readSyncedAt(filePath) {
  try {
    const j = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    return typeof j?.syncedAt === "number" ? j.syncedAt : 0;
  } catch {
    return 0;
  }
}

try {
  // 1. Build fresh static bundle
  run("pnpm build");
  if (!fs.existsSync(path.join(distDir, "index.html"))) {
    throw new Error("dist/index.html not found after build");
  }

  // 2. Attach temporary worktree for `master`
  run(`git worktree add "${worktreeDir}" master`);

  // Preserve newer live state.json if GitHub Actions already updated master more recently
  const masterStatePath = path.join(worktreeDir, "state.json");
  const distStatePath = path.join(distDir, "state.json");
  let preservedStateText = null;
  if (fs.existsSync(masterStatePath) && fs.existsSync(distStatePath)) {
    const masterTs = readSyncedAt(masterStatePath);
    const distTs = readSyncedAt(distStatePath);
    if (masterTs > distTs) {
      console.log(`Preserving newer master/state.json (${masterTs} > ${distTs})`);
      preservedStateText = fs.readFileSync(masterStatePath, "utf-8");
    }
  }

  // 3. Remove previous files in master worktree (keep .git file)
  for (const entry of fs.readdirSync(worktreeDir)) {
    if (entry === ".git") continue;
    fs.rmSync(path.join(worktreeDir, entry), { recursive: true, force: true });
  }

  // 4. Copy built dist/* + .nojekyll + README.md
  copyRecursive(distDir, worktreeDir);
  if (preservedStateText) {
    fs.writeFileSync(path.join(worktreeDir, "state.json"), preservedStateText, "utf-8");
  }
  fs.writeFileSync(path.join(worktreeDir, ".nojekyll"), "", "utf-8");
  const readmeSrc = path.join(repoRoot, "README.md");
  if (fs.existsSync(readmeSrc)) {
    fs.copyFileSync(readmeSrc, path.join(worktreeDir, "README.md"));
  }

  // 5. Copy sync workflow + zero-dep fetch script onto default branch `master`
  // so GitHub Actions cron runs automatically once `V2EX_WORLD_COOKIE` Secret is configured
  const workflowSrc = path.join(repoRoot, ".github/workflows/sync-ore-state.yml");
  const fetchScriptSrc = path.join(repoRoot, "scripts/fetch-live-state.mjs");
  if (fs.existsSync(workflowSrc)) {
    fs.mkdirSync(path.join(worktreeDir, ".github/workflows"), { recursive: true });
    fs.copyFileSync(workflowSrc, path.join(worktreeDir, ".github/workflows/sync-ore-state.yml"));
  }
  if (fs.existsSync(fetchScriptSrc)) {
    fs.mkdirSync(path.join(worktreeDir, "scripts"), { recursive: true });
    fs.copyFileSync(fetchScriptSrc, path.join(worktreeDir, "scripts/fetch-live-state.mjs"));
  }

  // 6. Commit if changed
  run("git add -A", worktreeDir);
  const status = runCapture("git status --porcelain", worktreeDir);
  if (!status) {
    console.log("master branch is already up to date.");
  } else {
    const srcSha = runCapture("git rev-parse --short HEAD", repoRoot);
    run(`git commit -m "deploy: publish built V2EX WORLD Atlas from ${srcSha}"`, worktreeDir);
  }

  // 7. Push only when --push flag is passed
  if (shouldPush) {
    run("git push origin master");
  } else {
    console.log("Local master updated (dry mode; pass --push to push origin master).");
  }
} finally {
  try {
    execSync(`git worktree remove --force "${worktreeDir}"`, { cwd: repoRoot, stdio: "ignore" });
  } catch {
    fs.rmSync(worktreeDir, { recursive: true, force: true });
  }
}
