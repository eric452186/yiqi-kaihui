#!/usr/bin/env node
/**
 * 金鑰外洩檢查（階段 5，`pnpm check:secrets`）。
 *
 * 把兩個 .env.local 裡的金鑰讀進記憶體（絕不印出），搜尋：
 *   1. 目前所有進 git 的檔案
 *   2. 完整 git 歷史（每個 commit 的變更內容與 commit 訊息）
 *   3. 前端建置產物 .next/static（瀏覽器會下載的程式；要先 `pnpm build`）
 * 另外搜尋常見的金鑰格式（Google API key、私鑰）。
 * 只回報「有沒有找到、在哪裡、是哪個變數」，找到就以錯誤結束（exit 1）。
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENV_FILES = [".env.local", "translator/.env.local"];
const SECRET_NAMES = ["LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "GEMINI_API_KEY"];
const PATTERNS = [
  { name: "Google API key", regex: /AIza[0-9A-Za-z_-]{35}/ },
  { name: "private key", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** 要找的金鑰值（變數名稱 → 值）；值太短的不找（避免誤判）。 */
function loadSecrets() {
  const secrets = new Map();
  for (const file of ENV_FILES) {
    const full = path.join(ROOT, file);
    if (!existsSync(full)) {
      console.log(`（沒有 ${file}，略過它的金鑰）`);
      continue;
    }
    const values = parseEnv(readFileSync(full, "utf8"));
    for (const name of SECRET_NAMES) {
      const value = (values[name] ?? "").trim();
      if (value.length >= 8) secrets.set(value, `${name}（${file}）`);
    }
  }
  return secrets;
}

function findIn(text, secrets) {
  const found = new Set();
  for (const [value, label] of secrets) if (text.includes(value)) found.add(label);
  for (const { name, regex } of PATTERNS) if (regex.test(text)) found.add(`像${name}的字串`);
  return [...found];
}

function git(...args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
}

function listFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

const secrets = loadSecrets();
console.log(`要找的金鑰：${secrets.size} 個（${[...new Set(secrets.values())].join("、") || "無"}），外加常見金鑰格式`);
const problems = [];

// 1. 目前進 git 的檔案，加上還沒 commit、但會被 commit 的新檔（.gitignore 排除的不算）
const tracked = git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0").filter(Boolean);
let scanned = 0;
for (const file of tracked) {
  const full = path.join(ROOT, file);
  if (!existsSync(full) || statSync(full).size > MAX_FILE_BYTES) continue;
  scanned += 1;
  for (const label of findIn(readFileSync(full, "utf8"), secrets)) problems.push(`git 檔案 ${file}：${label}`);
}
console.log(`1. git 追蹤的檔案（含還沒 commit 的新檔）：檢查 ${scanned} 個`);

// 2. 完整 git 歷史（所有分支的每個 commit 的變更與訊息）
const history = git("log", "--all", "-p", "--no-color", "--no-ext-diff", "--format=commit %H%n%B");
let commit = "";
const commits = new Set();
for (const chunk of history.split(/^(?=commit [0-9a-f]{40}$)/m)) {
  commit = chunk.slice(7, 14);
  if (commit) commits.add(commit);
  for (const label of findIn(chunk, secrets)) problems.push(`git 歷史 commit ${commit}：${label}`);
}
console.log(`2. git 歷史：檢查 ${commits.size} 個 commit`);

// 3. 前端建置產物（瀏覽器下載的程式）
const staticDir = path.join(ROOT, ".next", "static");
if (!existsSync(path.join(ROOT, ".next", "BUILD_ID")) || !existsSync(staticDir)) {
  problems.push("找不到前端建置產物：請先執行 pnpm build 再檢查");
} else {
  const files = listFiles(staticDir);
  for (const full of files) {
    if (statSync(full).size > MAX_FILE_BYTES) continue;
    for (const label of findIn(readFileSync(full, "utf8"), secrets)) {
      problems.push(`前端程式 ${path.relative(ROOT, full)}：${label}`);
    }
  }
  console.log(`3. 前端建置產物（.next/static）：檢查 ${files.length} 個檔案`);
}

if (problems.length > 0) {
  console.error("\n找到可能外洩的金鑰：");
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log("\n沒有找到外洩的金鑰。");
