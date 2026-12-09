// Đóng gói extension thành zip trong thư mục release/.
// VERSION=1.0.7 npm run build         -> ghi đè version trong manifest của bản zip (file gốc không đổi).
// node scripts/build.mjs --check      -> chỉ kiểm tra gói mặc định (không cần node_modules, không ghi file).
// node scripts/build.mjs --target=v2  -> đóng gói bản V2 tuân thủ AT-070 (không chứa đường dẫn script DOM X).
// node scripts/build.mjs --target=v2 --check -> chỉ kiểm tra gói V2 và cổng AT-070.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "..");
const FILES = [
  "manifest.json", "background.js", "content.js", "templates.js",
  "options.html", "options.js", "popup.html", "popup.js",
  "studio.html", "studio.js", "studio-core.js", "imagekit.js", "xhook.js", "postopts.js",
  "weekly-planner.mjs", "weekly-store.mjs", "weekly-text.mjs", "weekly-assets.mjs", "weekly-review.mjs",
  "weekly-schedule.mjs", "x-native-handoff.mjs", "weekly-execute.mjs",
  "fbhook.js", "fbsave.js", "thhook.js", "thsave.js", "tthook.js", "ttsave.js", "ttlink.js", "ighook.js", "igsave.js", "iglink.js", "fbdata.html", "fbdata.js", "pager.js", "tabs.js", "fbxguide.js", "fbxpanel.js",
];
const V2_EXCLUDED_FILES = new Set(["xhook.js", "content.js"]);
const DIRS = ["icons"];

// Không bao giờ được đóng gói (đường dẫn tương đối, dấu "/").
const EXCLUDE = [
  /(^|\/)\.env[^/]*(\/|$)/, /(^|\/)train(\/|$)/, /\.gguf$/, /(^|\/)native(\/|$)/,
  /(^|\/)scripts(\/|$)/, /(^|\/)node_modules(\/|$)/, /(^|\/)release(\/|$)/, /(^|\/)\.git(\/|$)/,
  /(^|\/)\.claude(\/|$)/, /(^|\/)\.agents(\/|$)/, /^package\.json$/, /^package-lock\.json$/,
  /(^|\/)tests(\/|$)/,
  /\.md$/i, /\.ipynb$/i,
];

const targetArg = process.argv.find((a) => a.startsWith("--target="));
const target = targetArg ? targetArg.slice("--target=".length) : "legacy";
if (!["legacy", "v2"].includes(target)) {
  console.error(`Unknown --target=${target} (expected "legacy" or "v2").`);
  process.exit(1);
}
const isV2 = target === "v2";

const baseManifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
if (process.env.VERSION) baseManifest.version = process.env.VERSION;

const X_HOST_RE = /^https?:\/\/([^/]*\.)?(x\.com|twitter\.com)(\/|$)/i;
const FORBIDDEN_V2_HOST_RE = /^https?:\/\/([^/]*\.)?(x\.com|twitter\.com|chatgpt\.com|chat\.openai\.com|gemini\.google\.com)(\/|$)/i;
const FORBIDDEN_V2_TOKEN_RE = /\b(xcs-fill-post|schedPending|runScheduled|CreateScheduledTweet|FetchScheduledTweets)\b/;

function transformManifestForV2(m) {
  const copy = structuredClone(m);
  copy.content_scripts = (copy.content_scripts || []).filter(
    (cs) => !(cs.matches || []).some((pattern) => X_HOST_RE.test(pattern))
  );
  copy.host_permissions = (copy.host_permissions || []).filter((pattern) => !X_HOST_RE.test(pattern));
  return copy;
}

function replaceBalancedBlock(src, anchorRe, replacement, label) {
  const match = anchorRe.exec(src);
  if (!match) throw new Error(`V2 transform failed: ${label} not found`);
  const start = match.index;
  const openBrace = src.lastIndexOf("{", match.index + match[0].length - 1);
  if (openBrace < start) throw new Error(`V2 transform failed: opening brace for ${label} not found`);
  let depth = 0;
  let quote = null;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;
  let end = -1;
  for (let i = openBrace; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") { inBlockComment = false; i++; }
      continue;
    }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && next === "/") { inLineComment = true; i++; continue; }
    if (ch === "/" && next === "*") { inBlockComment = true; i++; continue; }
    if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) { end = i + 1; break; }
    }
  }
  if (end < 0) throw new Error(`V2 transform failed: closing brace for ${label} not found`);
  return src.slice(0, start) + replacement + src.slice(end);
}

function transformSourceForV2(rel, src) {
  if (rel === "studio-core.js") {
    let replaced = replaceBalancedBlock(
      src,
      /async function fillOnX\(postId\)\s*\{/,
      'async function fillOnX() {\n  throw new Error("Điền tự động vào X đã tắt trong bản phát hành V2 (AT-070). Hãy dùng Lịch đăng & bàn giao thủ công X trong Kế hoạch tuần.");\n}',
      "fillOnX(postId) in studio-core.js"
    );
    if (!/const LEGACY_X_SCHEDULE_ENABLED = true;/.test(replaced)) {
      throw new Error("V2 transform failed: LEGACY_X_SCHEDULE_ENABLED not found in studio-core.js");
    }
    replaced = replaced.replace("const LEGACY_X_SCHEDULE_ENABLED = true;", "const LEGACY_X_SCHEDULE_ENABLED = false;");
    replaced = replaceBalancedBlock(
      replaced,
      /async function scheduleOnX\([^)]*\)\s*\{/,
      'async function scheduleOnX() {\n  throw new Error("Điền tự động hộp hẹn giờ X đã tắt trong bản phát hành V2 (AT-070). Hãy dùng bàn giao thủ công.");\n}',
      "scheduleOnX in studio-core.js"
    );
    new vm.Script(replaced, { filename: rel });
    return replaced;
  }
  if (rel === "fbxpanel.js") {
    const replaced = replaceBalancedBlock(
      src,
      /case "sched":\s*\{/,
      'case "sched": {\n        const t = textOf(i);\n        if (!t) break;\n        await navigator.clipboard.writeText(t).catch(() => {});\n        window.open("https://x.com/home", "_blank", "noopener,noreferrer");\n        flash(i, "✓ Đã sao chép. Tự dán và hẹn giờ thủ công trên X (bản V2)");\n        pick(i, "post");\n        break;\n      }',
      'case "sched" in fbxpanel.js'
    );
    new vm.Script(replaced, { filename: rel });
    return replaced;
  }
  return src;
}

const manifest = isV2 ? transformManifestForV2(baseManifest) : baseManifest;
const targetFiles = isV2 ? FILES.filter((f) => !V2_EXCLUDED_FILES.has(f)) : FILES;

const readPackagedText = (rel) => {
  if (rel === "manifest.json") return JSON.stringify(manifest, null, 2);
  const raw = fs.readFileSync(path.join(root, rel), "utf8");
  return isV2 ? transformSourceForV2(rel, raw) : raw;
};

const walk = (rel) => fs.readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((e) => {
  const p = `${rel}/${e.name}`;
  return e.isDirectory() ? walk(p) : [p];
});

function validate() {
  const problems = [];
  const packaged = new Set(targetFiles);
  for (const d of DIRS) for (const f of walk(d)) packaged.add(f);
  for (const f of packaged) if (EXCLUDE.some((re) => re.test(f))) problems.push(`${f} (excluded pattern)`);

  const refs = []; // [ref tính từ root, nguồn]
  const add = (ref, from) => { if (typeof ref === "string" && ref) refs.push([ref.replace(/^\//, ""), from]); };
  const m = manifest;
  add(m.background?.service_worker, "manifest");
  for (const cs of m.content_scripts || []) for (const f of [...(cs.js || []), ...(cs.css || [])]) add(f, "manifest");
  add(m.options_page, "manifest");
  add(m.options_ui?.page, "manifest");
  add(m.action?.default_popup, "manifest");
  const di = m.action?.default_icon;
  if (typeof di === "string") add(di, "manifest");
  else if (di) for (const v of Object.values(di)) add(v, "manifest");
  for (const v of Object.values(m.icons || {})) add(v, "manifest");
  for (const w of m.web_accessible_resources || []) {
    for (const r of w.resources || []) if (!r.includes("*")) add(r, "manifest");
  }

  const seen = new Set();
  const scanned = new Set();
  const skip = /^(http:|https:|\/\/|data:|chrome-extension:|mailto:|javascript:|#)/i;
  while (refs.length) {
    const [ref, from] = refs.shift();
    const key = `${ref}\0${from}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const exists = fs.existsSync(path.join(root, ref));
    if (!exists || !packaged.has(ref)) {
      problems.push(`${ref} (from ${from})${exists ? " [not packaged]" : " [missing on disk]"}`);
      continue;
    }
    if (scanned.has(ref)) continue; // đã quét file này rồi
    scanned.add(ref);
    const ext = path.extname(ref).toLowerCase();
    if (![".js", ".mjs", ".html"].includes(ext)) continue;
    const src = readPackagedText(ref);
    if (ext !== ".html") {
      const moduleRefs = /\bimport\s*\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)|^\s*(?:import|export)\s+(?:[^"'\n]*?\bfrom\s*)?["'](\.{1,2}\/[^"']+)["']/gm;
      for (const match of src.matchAll(moduleRefs)) {
        const specifier = (match[1] || match[2]).split(/[?#]/)[0];
        add(path.posix.join(path.posix.dirname(ref), specifier), ref);
      }
      for (const call of src.matchAll(/importScripts\s*\(([^)]*)\)/g)) {
        for (const s of call[1].matchAll(/(["'])([^"']+)\1/g)) add(s[2].split(/[?#]/)[0], ref);
      }
      for (const g of src.matchAll(/chrome\.runtime\.getURL\(\s*(["'`])([^"'`$]*)\1\s*\)/g)) {
        const p = g[2].split(/[?#]/)[0];
        if (p) add(p, ref);
      }
    } else {
      const dir = path.posix.dirname(ref);
      for (const tag of src.matchAll(/<(?:script|link|img)\b[^>]*>/gi)) {
        const a = tag[0].match(/\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const v = ((a && (a[1] ?? a[2])) || "").trim();
        if (!v || skip.test(v)) continue;
        const p = v.split(/[?#]/)[0];
        if (!p) continue;
        add(p.startsWith("/") ? p : path.posix.normalize(path.posix.join(dir === "." ? "" : dir, p)), ref);
      }
    }
  }

  if (isV2) {
    for (const forbidden of V2_EXCLUDED_FILES) {
      if (packaged.has(forbidden)) problems.push(`AT-070 violation: ${forbidden} must not be packaged in V2`);
    }
    for (const cs of manifest.content_scripts || []) {
      for (const pattern of cs.matches || []) {
        if (FORBIDDEN_V2_HOST_RE.test(pattern)) problems.push(`AT-070/AT-073 violation: content_script matches forbidden host ${pattern}`);
      }
    }
    for (const pattern of manifest.host_permissions || []) {
      if (FORBIDDEN_V2_HOST_RE.test(pattern)) problems.push(`AT-070/AT-073 violation: host_permissions contains forbidden host ${pattern}`);
    }
    for (const rel of targetFiles) {
      const ext = path.extname(rel).toLowerCase();
      if (![".js", ".mjs"].includes(ext)) continue;
      const src = readPackagedText(rel);
      const hit = src.match(FORBIDDEN_V2_TOKEN_RE);
      if (hit) problems.push(`AT-070 violation: forbidden X-scripting token "${hit[0]}" found in V2 ${rel}`);
    }
  }

  if (problems.length) {
    console.error("Validation failed:");
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  return scanned.size;
}

const count = validate();
if (process.argv.includes("--check")) {
  console.log(`OK (${target}): ${count} files referenced, all packaged${isV2 ? ", AT-070/AT-073 clean" : ""}`);
  process.exit(0);
}

const { default: AdmZip } = await import("adm-zip");
const zip = new AdmZip();
for (const f of targetFiles) {
  if (f === "manifest.json" || (isV2 && (f === "studio-core.js" || f === "fbxpanel.js"))) {
    zip.addFile(f, Buffer.from(readPackagedText(f), "utf8"));
  } else {
    zip.addLocalFile(path.join(root, f));
  }
}
for (const d of DIRS) zip.addLocalFolder(path.join(root, d), d);

const out = path.join(root, "release");
fs.mkdirSync(out, { recursive: true });
if (isV2) {
  const name = `x-content-studio-v2-v${manifest.version}.zip`;
  zip.writeZip(path.join(out, name));
  console.log(`Built release/${name} (AT-070 compliant)`);
} else {
  zip.writeZip(path.join(out, `x-comment-extension-v${manifest.version}.zip`));
  zip.writeZip(path.join(out, "latest.zip"));
  console.log(`Built release/x-comment-extension-v${manifest.version}.zip`);
}
