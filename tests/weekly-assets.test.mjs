import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createWeeklyPlan } from "../weekly-planner.mjs";
import { WEEKLY_DATABASE_VERSION } from "../weekly-store.mjs";
import {
  IMAGE_LIMITS, IMAGE_RAW_COMPRESS_LIMIT, imageProgress, imageStatus, prepareImageFile,
  requireValidatedImage, validateImageAssociation, validateImageFile
} from "../weekly-assets.mjs";

export const fixtures = {"png":"iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAIUlEQVR4nGP8y0AaYCFRPcOoBmIAC1GqkMCoBmIAyaEEAGgAATusqEGCAAAAAElFTkSuQmCC","jpeg":"/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEwAAQEAAAAAAAAAAAAAAAAAAAAGAQEBAAAAAAAAAAAAAAAAAAAGBxABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIABAAEAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AIsATX9//9k=","webp":"UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoQABAAAgA0JaACdLoB+AADsAD+8Oj3/yC5YXXI1/8gP+QH/ID/+PIAAAA="};
const bytes = (type) => Buffer.from(fixtures[type], "base64");
const file = (type, options = {}) => new File(
  [options.data ?? bytes(type)], options.name ?? `test.${type}`, { type: options.mime ?? `image/${type}` }
);
function mockDecode(t, decode) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "createImageBitmap");
  Object.defineProperty(globalThis, "createImageBitmap", { value: decode, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "createImageBitmap", original);
    else delete globalThis.createImageBitmap;
  });
}

test("static JPEG, PNG and WebP have validated metadata, bytes and stable SHA-256", async (t) => {
  const close = t.mock.fn();
  mockDecode(t, async () => ({ width: 16, height: 16, close }));
  for (const type of ["jpeg", "png", "webp"]) {
    const image = await validateImageFile(file(type));
    assert.equal(image.mimeType, `image/${type}`);
    assert.equal(image.fileName, `test.${type}`);
    assert.equal(image.sizeBytes, bytes(type).length);
    assert.deepEqual([image.width, image.height], [16, 16]);
    assert.match(image.hash, /^[a-f0-9]{64}$/);
    assert.deepEqual(Buffer.from(await image.blob.arrayBuffer()), bytes(type));
    assert.doesNotThrow(() => requireValidatedImage(image));
    assert.throws(() => requireValidatedImage({ ...image }), /kiểm tra/);
    assert.equal(image.hash, (await validateImageFile(file(type, { name: `renamed.${type}` }))).hash);
  }
  assert.equal(close.mock.callCount(), 6);
});

test("empty, unsupported, mislabeled, corrupt and oversized files are rejected before decoding", async () => {
  await assert.rejects(validateImageFile(new File([], "empty.png", { type: "image/png" })), /trống/);
  await assert.rejects(validateImageFile(file("png", { data: "<svg/>" })), /JPEG, PNG hoặc WebP/);
  await assert.rejects(validateImageFile(file("png", { mime: "image/jpeg" })), /MIME/);
  await assert.rejects(validateImageFile(file("png", { name: "renamed.jpg" })), /Đuôi tệp/);
  await assert.rejects(validateImageFile(file("jpeg", { data: bytes("jpeg").subarray(0, -2) })), /hỏng/);
  const corrupt = bytes("png");
  corrupt[52] ^= 128;
  await assert.rejects(validateImageFile(file("png", { data: corrupt })), /hỏng/);
  await assert.rejects(validateImageFile(file("png", { data: new Uint8Array(IMAGE_LIMITS.bytes + 1) })), /8 MiB/);
});

test("zero, oversized dimensions and excessive pixel count are rejected pre-decode", async () => {
  for (const [width, height] of [[0, 8], [8193, 8], [8192, 8192]]) {
    const data = bytes("png");
    data.writeUInt32BE(width, 16);
    data.writeUInt32BE(height, 20);
    await assert.rejects(validateImageFile(file("png", { data })), /Kích thước ảnh/);
  }
});

test("a browser decode error rejects a file even when the headers are valid", async (t) => {
  mockDecode(t, async () => { throw Error("fixture decode failure"); });
  await assert.rejects(validateImageFile(file("png")), /không giải mã/);
});

const post = { id: "post-1", weeklyJobId: "job-1", status: "text_ready", currentTextRevisionId: "rev-1" };
const revision = { id: "rev-1", postId: post.id, weeklyJobId: post.weeklyJobId, imagePrompt: "An empty cup" };

test("actual job, explicit post, current text revision and a nonempty prompt are required for attachment", () => {
  assert.doesNotThrow(() => validateImageAssociation(post, post.weeklyJobId, revision, { promptRequired: true }));
  assert.throws(() => validateImageAssociation(null, post.weeklyJobId, revision), /không thuộc/);
  assert.throws(() => validateImageAssociation(post, "other-job", revision), /không thuộc/);
  assert.throws(() => validateImageAssociation(post, post.weeklyJobId, null), /văn bản/);
  assert.throws(() => validateImageAssociation(post, post.weeklyJobId, { ...revision, postId: "wrong-post" }), /văn bản/);
  assert.throws(() => validateImageAssociation(post, post.weeklyJobId, { ...revision, id: "stale" }), /văn bản/);
  assert.throws(() => validateImageAssociation(post, post.weeklyJobId, { ...revision, imagePrompt: "" }, { promptRequired: true }), /prompt/);
});

test("progress separates stale images, missing prompts, errors, warnings and exceptions", () => {
  const asset = { basedOnTextRevisionId: revision.id };
  assert.equal(imageStatus(post, revision, null), "image_needed");
  assert.equal(imageStatus(post, revision, asset), "image_ready");
  assert.equal(imageStatus(post, { ...revision, id: "rev-2" }, asset), "stale_image");
  assert.equal(imageStatus(post, { ...revision, imagePrompt: "" }, null), "missing_prompt");
  const exception = { ...post, imageStatus: "no_image_exception" };
  assert.equal(imageStatus(exception, revision, asset), "no_image_exception");
  assert.equal(exception.status, "text_ready");
  const totals = imageProgress([
    { item: post, revision, asset },
    { item: { ...post, imageImportErrorCount: 2 }, revision: { ...revision, id: "rev-2" }, asset },
    { item: post, revision: { ...revision, imagePrompt: "" } },
    { item: exception, revision, asset },
    { item: post, revision, asset: { ...asset, reusedFromAssetId: "existing" } }
  ]);
  assert.deepEqual(totals, { textReady: 5, imported: 3, ready: 2, remaining: 2, stale: 1, exceptions: 1, errors: 2, warnings: 3 });
});

test("prepareImageFile passes valid <= 8 MiB images directly and rejects >32 MiB or corrupt >8 MiB files", async (t) => {
  mockDecode(t, async () => ({ width: 16, height: 16, close() {} }));
  const normal = await prepareImageFile(file("png"));
  assert.equal(normal.compressed, false);
  assert.equal(normal.image.mimeType, "image/png");
  await assert.rejects(prepareImageFile(file("png", { data: new Uint8Array(IMAGE_RAW_COMPRESS_LIMIT + 1) })), /32 MiB/);
  await assert.rejects(prepareImageFile(file("png", { data: new Uint8Array(IMAGE_LIMITS.bytes + 10) })), /JPEG, PNG hoặc WebP/);
});

const brave = process.env.XCS_TEST_BRAVE;
test("isolated Brave verifies real decode, v2 migration and atomic image history, races and rollback", {
  skip: !brave && "Set XCS_TEST_BRAVE to run the isolated browser test", timeout: 40_000
}, async () => {
  const temp = await realpath(tmpdir());
  const profile = await mkdtemp(path.join(temp, "xcs-assets-test-"));
  const root = fileURLToPath(new URL("../", import.meta.url)).replace(/[\\/]$/, "");
  const child = spawn(brave, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost", "--user-data-dir=" + profile, "--remote-debugging-port=0",
    "--disable-extensions-except=" + root, "--load-extension=" + root, "about:blank"], { stdio: "ignore", windowsHide: true });
  let launchError;
  child.on("error", (error) => { launchError = error; });
  let page;
  try {
    const portFile = await poll(async () => {
      if (launchError) throw launchError;
      return readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
    });
    const url = "http://127.0.0.1:" + portFile.split(/\r?\n/)[0] + "/json/list";
    const targets = () => fetch(url).then((response) => response.json());
    const worker = await poll(async () => (await targets()).find((t) => t.type === "service_worker" && t.url.endsWith("/background.js")));
    const blank = await poll(async () => (await targets()).find((t) => t.type === "page" && t.url === "about:blank"));
    page = await connect(blank.webSocketDebuggerUrl);
    await page.call("Page.navigate", { url: new URL("popup.html", worker.url).href });
    await poll(async () => (await page.call("Runtime.evaluate", { expression: "location.pathname", returnByValue: true })).result.value === "/popup.html");
    const plan = createWeeklyPlan({ accountLabel: "Fixture", weekStartDate: "2026-11-30" });
    const { result, exceptionDetails } = await page.call("Runtime.evaluate", {
      expression: `(${exerciseStore})(${JSON.stringify(plan)},${JSON.stringify(fixtures)})`,
      awaitPromise: true, returnByValue: true
    });
    assert.equal(exceptionDetails, undefined, result.description);
    assert.deepEqual(result.value, {
      version: WEEKLY_DATABASE_VERSION, migration: true, originalBytes: true, previous: true, duplicate: true, rejected: true, rollback: true,
      concurrent: true, stale: true, refreshed: true, exception: true, restored: true
    });
  } finally {
    if (page) {
      await page.call("Browser.close").catch(() => {});
      page.close();
    }
    if (child.exitCode === null) child.kill();
    const target = await realpath(profile).catch(() => "");
    if (path.dirname(target).toLowerCase() === temp.toLowerCase() && path.basename(target).startsWith("xcs-assets-test-")) {
      await rm(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  }
});

async function poll(read) {
  for (let i = 0; i < 100; i++) {
    const result = await read();
    if (result) return result;
    await delay(100);
  }
  throw new Error("Timed out waiting for the isolated browser.");
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let sequence = 0;
  const requests = new Map();
  socket.addEventListener("message", ({ data }) => {
    const { id, error, result } = JSON.parse(data);
    requests.get(id)?.(error && new Error(error.message), result);
  });
  socket.addEventListener("close", () => {
    for (const done of requests.values()) done(new Error("DevTools connection closed"));
  });
  return {
    close: () => socket.close(),
    call(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => done(new Error("DevTools timed out: " + method)), 5000);
        const done = (error, result) => {
          clearTimeout(timer);
          requests.delete(id);
          if (error) reject(error);
          else resolve(result);
        };
        requests.set(id, done);
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
  };
}

async function exerciseStore(plan, images) {
  const names = ["weeklyJobs", "weeklyDays", "weeklyPlanItems", "weeklyTextImports", "weeklyPostRevisions"];
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("xcs-weekly-planner", 2);
    open.onupgradeneeded = () => {
      const v2 = open.result;
      v2.createObjectStore(names[0], { keyPath: "id" }).createIndex("accountWeek", ["accountRef", "weekStartDate"]);
      v2.createObjectStore(names[1], { keyPath: ["weeklyJobId", "dayIndex"] }).createIndex("job", "weeklyJobId");
      for (const name of names.slice(2)) v2.createObjectStore(name, { keyPath: "id" }).createIndex("job", "weeklyJobId");
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const jobId = plan.job.id;
  const revisions = plan.items.slice(0, 3).map((item, index) => ({
    id: "text-" + index, postId: item.id, weeklyJobId: jobId, imagePrompt: index === 2 ? "" : "Photo prompt", revisionNumber: 1
  }));
  await new Promise((resolve, reject) => {
    const tx = db.transaction(names, "readwrite");
    tx.objectStore(names[0]).add(plan.job);
    for (const day of plan.days) tx.objectStore(names[1]).add(day);
    for (const [index, item] of plan.items.entries()) {
      const revision = revisions[index];
      tx.objectStore(names[2]).add(revision ? { ...item, status: "text_ready", currentTextRevisionId: revision.id } : item);
      if (revision) tx.objectStore(names[4]).add(revision);
    }
    tx.objectStore(names[3]).add({ id: "import", weeklyJobId: jobId, raw: "Phase 2 raw", createdAt: new Date().toISOString() });
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  const { openWeeklyStore } = await import("./weekly-store.mjs");
  const { imageProgress, imageStatus, validateImageFile } = await import("./weekly-assets.mjs");
  const a = await openWeeklyStore();
  const b = await openWeeklyStore();
  const queue = () => b.getImageQueue(jobId);
  const target = ({ item, revision }) => ({
    weeklyJobId: jobId, postId: item.id, textRevisionId: revision.id, imageChangeId: item.imageChangeId || null
  });
  const metadata = { source: "gemini_web_user_download", role: "illustrative_ai", altText: "Original alt" };
  const rejects = async (action) => {
    try { await action(); return false; } catch { return true; }
  };
  try {
    const [png, jpg, webp] = await Promise.all(["png", "jpeg", "webp"].map((type) =>
      validateImageFile(new File([Uint8Array.from(atob(images[type]), (x) => x.charCodeAt(0))], "same-name." + type, { type: "image/" + type }))));
    const initial = await queue();
    const text = await b.getTextState(jobId);
    const first = target(initial.posts[0]);
    const second = target(initial.posts[1]);
    const rejected = (await Promise.all([
      rejects(() => a.saveImage({ ...first, postId: "unknown" }, png, metadata)),
      rejects(() => a.saveImage({ ...first, weeklyJobId: "wrong" }, png, metadata)),
      rejects(() => a.saveImage({ ...first, postId: plan.items[5].id }, png, metadata)),
      rejects(() => a.saveImage(target(initial.posts[2]), png, metadata))
    ])).every(Boolean);
    const saved = await a.saveImage(first, png, metadata);
    const afterFirst = await queue();
    const reused = await b.saveImage(second, png, metadata);
    const confirmed = await b.saveImage(second, png, metadata, { allowReuse: true });
    const replacement = await a.saveImage(target(afterFirst.posts[0]), jpg, metadata);
    const afterReplacement = await queue();
    const original = await b.getImageAsset(jobId, first.postId, saved.assetId);
    const prior = target(afterReplacement.posts[0]);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (record, ...args) {
      if (this.name === "weeklyPlanItems" && record.currentImageAssetId) throw new Error("Forced rollback");
      return put.call(this, record, ...args);
    };
    let failed;
    try { failed = await rejects(() => a.saveImage(prior, webp, metadata)); }
    finally { IDBObjectStore.prototype.put = put; }
    const afterFailure = await queue();
    const race = await Promise.all([a, b].map((store) => rejects(() => store.saveImage(prior, webp, metadata))));
    const afterRace = await queue();
    await new Promise((resolve, reject) => {
      const tx = a.db.transaction(["weeklyPlanItems", "weeklyPostRevisions"], "readwrite");
      const item = afterRace.posts[0].item;
      tx.objectStore("weeklyPostRevisions").add({ ...revisions[0], id: "text-new", revisionNumber: 2 });
      tx.objectStore("weeklyPlanItems").put({ ...item, currentTextRevisionId: "text-new" });
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    const needsUpdate = await queue();
    const stale = imageStatus(needsUpdate.posts[0].item, needsUpdate.posts[0].revision, needsUpdate.posts[0].asset) === "stale_image" &&
      imageProgress(needsUpdate.posts).ready === 1;
    await a.saveImage(target(needsUpdate.posts[0]), jpg, metadata);
    const fresh = await queue();
    await b.setImageException(target(fresh.posts[1]), "Confirmed exception");
    const reopened = await openWeeklyStore();
    let exception;
    try {
      const state = await reopened.getImageQueue(jobId);
      const secondPost = state.posts[1];
      exception = secondPost.item.imageExceptionReason === "Confirmed exception" && secondPost.item.status === "text_ready" &&
        imageProgress(state.posts).imported === 1 && imageProgress(state.posts).exceptions === 1;
      await reopened.setImageException(target(secondPost), null);
    } finally { reopened.close(); }
    return {
      version: a.db.version, migration: text.items.length === 70 && initial.posts[0].item.id === plan.items[0].id &&
        text.imports[0].raw === "Phase 2 raw" && text.revisions.length === 3,
      originalBytes: original.blob instanceof Blob && original.sizeBytes === png.blob.size &&
        new Uint8Array(await original.blob.arrayBuffer()).every((byte, index) => byte === atob(images.png).charCodeAt(index)),
      previous: afterReplacement.posts[0].asset.replacesAssetId === original.id && original.altText === metadata.altText,
      duplicate: reused.status === "duplicate" && confirmed.status === "imported",
      rejected, rollback: failed && afterFailure.posts[0].history.length === 2 && afterFailure.posts[0].asset.id === replacement.assetId,
      concurrent: race.filter(Boolean).length === 1 && afterRace.posts[0].history.length === 3,
      stale, refreshed: fresh.posts[0].asset.basedOnTextRevisionId === "text-new" && imageProgress(fresh.posts).ready === 2,
      exception, restored: imageProgress((await queue()).posts).ready === 2
    };
  } finally {
    a.close();
    b.close();
  }
}
