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
  assertPostApprovedForCurrentSnapshot, prepareApproval, prepareReviewRevision, reviewProgress, reviewReadiness, reviewSnapshot, HUMAN_CHECKS
} from "../weekly-review.mjs";

const job = { id: "job" };
const item = { id: "post", weeklyJobId: job.id, currentTextRevisionId: "text", currentImageAssetId: "asset", imageChangeId: "image-op" };
const revision = { id: "text", postId: item.id, weeklyJobId: job.id, text: "Một dòng.", imagePrompt: "Coffee", warnings: [] };
const asset = { id: "asset", postId: item.id, weeklyJobId: job.id, basedOnTextRevisionId: revision.id,
  role: "illustrative_ai", source: "gemini_web_user_download", altText: "Cà phê" };
const entry = { job, item, revision, asset };
const checks = Object.fromEntries(HUMAN_CHECKS.map((key) => [key, true]));
const request = { postId: item.id, snapshot: reviewSnapshot(item), checks, decisions: {} };
const personal = { code: "potential_unsupported_personal_claim", message: "Kiểm tra trải nghiệm" };
const ordinary = { code: "missing_question", message: "Thiếu câu hỏi" };

test("readiness requires a valid job, post, current revision and fresh image or exact exception", () => {
  assert.deepEqual(reviewReadiness(entry).issues, []);
  for (const invalid of [{ job: null }, { job: { id: "wrong" } }, { item: null }, { revision: null }, { asset: null },
    { asset: { ...asset, basedOnTextRevisionId: "old" } }, { asset: { ...asset, postId: "wrong" } },
    { asset: { ...asset, weeklyJobId: "wrong" } }, { asset: { ...asset, source: "" } }, { asset: { ...asset, role: "" } },
    { asset: { ...asset, altText: "" } }, { item: { ...item, imageStatus: "no_image_exception", imageChangeId: null }, asset: null }]) {
    assert.ok(reviewReadiness({ ...entry, ...invalid }).issues.length, JSON.stringify(invalid));
  }
  const exception = reviewReadiness({ ...entry, asset: null, item: { ...item, imageStatus: "no_image_exception", imageExceptionReason: "Optional image" } });
  assert.deepEqual(exception, { issues: [], warnings: [], attachment: { imageAssetId: null, noImageExceptionId: "image-op", noImageExceptionReason: "Optional image" } });
});

test("approval requires explicit individual checks, a fresh snapshot and a pending decision", () => {
  assert.deepEqual(prepareApproval(entry, request).issues, []);
  for (const key of HUMAN_CHECKS) {
    assert.ok(prepareApproval(entry, { ...request, checks: { ...checks, [key]: false } }).issues.length);
  }
  assert.ok(prepareApproval(entry, { ...request, checks: {} }).issues.length);
  assert.ok(prepareApproval(entry, { ...request, snapshot: { ...request.snapshot, reviewChangeId: "new" } }).issues.length);
  for (const reviewStatus of ["approved", "rejected", "deferred"]) {
    assert.ok(prepareApproval({ ...entry, item: { ...item, reviewStatus } }, request).issues.length);
  }
});

test("warnings remain visible, ordinary warnings require acknowledgement, and a personal claim requires grounding", () => {
  const subject = { ...entry, revision: { ...revision, warnings: [personal, ordinary] } };
  const [p, q] = reviewReadiness(subject).warnings;
  assert.deepEqual([p.severity, q.severity], ["blocking", "acknowledgement"]);
  assert.equal(prepareApproval(subject, request).issues.length, 2);
  assert.equal(prepareApproval(subject, { ...request, decisions: { [p.id]: { state: "acknowledged" }, [q.id]: { state: "acknowledged" } } }).issues.length, 1);
  const resolved = prepareApproval(subject, { ...request, decisions: {
    [p.id]: { state: "grounded", evidence: "  Tôi uống cà phê tại nhà hôm qua.  " }, [q.id]: { state: "acknowledged" }
  } });
  assert.deepEqual(resolved.issues, []);
  assert.deepEqual(resolved.reviewedWarnings, [
    { id: p.id, code: personal.code, state: "grounded", evidence: "Tôi uống cà phê tại nhà hôm qua." },
    { id: q.id, code: ordinary.code, state: "acknowledged" }
  ]);
  const newer = { ...subject, item: { ...item, currentTextRevisionId: "new" },
    revision: { ...subject.revision, id: "new" }, asset: { ...asset, basedOnTextRevisionId: "new" } };
  const oldDecisions = Object.fromEntries(resolved.reviewedWarnings.map((warning) => [warning.id, warning]));
  assert.equal(prepareApproval(newer, { ...request, snapshot: reviewSnapshot(newer.item), decisions: oldDecisions }).issues.length, 2);
});

test("review edit validates fields, retains context IDs and recalculates personal-claim warnings", () => {
  const current = { ...revision, topic: "Cà phê", hook: "Cà phê", text: "Sáng nay mình vừa uống cà phê.\nBàn có nắng.\nBạn nghĩ sao?",
    endingQuestion: "Bạn nghĩ sao?", imageRole: "illustrative_ai", altText: "Cốc", personalContextIds: [] };
  const inputs = { job, day: { dayIndex: 1, date: "2026-11-30" }, item: { ...item, category: "relatable_honest" },
    current, source: current, context: [], otherPosts: [] };
  const edited = prepareReviewRevision({ ...inputs, changes: { text: "Cà phê buổi sáng.\nBàn có nắng.\nBạn nghĩ sao?", personalContextIds: ["bad"] } });
  assert.deepEqual(edited.personalContextIds, []);
  assert.ok(!edited.warnings.some(({ code }) => code === personal.code));
  const claims = prepareReviewRevision({ ...inputs, changes: { text: "Hôm qua mình đã mua cà phê." } });
  assert.ok(claims.warnings.some(({ code }) => code === personal.code));
  assert.throws(() => prepareReviewRevision({ ...inputs, changes: { text: "" } }), /text/);
});

test("approval guard rejects missing, invalidated, mismatched, stale, rejected and deferred snapshots", () => {
  const approvedItem = { ...item, currentApprovalId: "approval", reviewStatus: "approved", reviewChangeId: "review-op" };
  const approval = { id: "approval", decision: "approved", weeklyJobId: job.id, postId: item.id, contentRevisionId: revision.id,
    imageAssetId: asset.id, noImageExceptionId: null, noImageExceptionReason: null, imageChangeId: item.imageChangeId,
    reviewChangeId: approvedItem.reviewChangeId, checks, reviewedWarnings: [], reviewedWarningIds: [] };
  const input = { ...entry, item: approvedItem, weeklyJobId: job.id, approval };
  assert.equal(assertPostApprovedForCurrentSnapshot(input).ok, true);
  for (const changed of [{ approval: null }, { weeklyJobId: "wrong" }, { approval: { ...approval, invalidatedAt: "date" } },
    { approval: { ...approval, contentRevisionId: "other" } }, { approval: { ...approval, imageAssetId: "wrong" } },
    { asset: { ...asset, basedOnTextRevisionId: "old" } }, { item: { ...approvedItem, currentApprovalId: null } },
    { item: { ...approvedItem, reviewStatus: "rejected" } }, { item: { ...approvedItem, reviewStatus: "deferred" } }]) {
    assert.equal(assertPostApprovedForCurrentSnapshot({ ...input, ...changed }).ok, false);
  }
  const except = { ...input, item: { ...approvedItem, imageStatus: "no_image_exception", imageExceptionReason: "Reason" }, asset: null,
    approval: { ...approval, imageAssetId: null, noImageExceptionId: "image-op", noImageExceptionReason: "Reason" } };
  assert.equal(assertPostApprovedForCurrentSnapshot(except).ok, true);
  assert.equal(assertPostApprovedForCurrentSnapshot({ ...except, item: { ...except.item, imageChangeId: "different" } }).ok, false);
});

test("rejection and deferral preserve planned items and explicit daily shortfalls", () => {
  const progress = reviewProgress([entry, { ...entry, item: { ...item, reviewStatus: "rejected" } },
    { ...entry, item: { ...item, reviewStatus: "deferred" } }, { ...entry, asset: null }]);
  assert.deepEqual(progress, { planned: 4, text: 4, image: 3, ready: 1, approved: 0, rejected: 1, deferred: 1, attention: 1, remaining: 4 });
});

const brave = process.env.XCS_TEST_BRAVE;
const png = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAIUlEQVR4nGP8y0AaYCFRPcOoBmIAC1GqkMCoBmIAyaEEAGgAATusqEGCAAAAAElFTkSuQmCC";
test("isolated Brave migrates a populated v3 database and verifies version-bound review transactions", {
  skip: !brave && "Set XCS_TEST_BRAVE for the real browser test", timeout: 40_000
}, async () => {
  const temp = await realpath(tmpdir());
  const profile = await mkdtemp(path.join(temp, "xcs-review-test-"));
  const root = fileURLToPath(new URL("../", import.meta.url)).replace(/[\\/]$/, "");
  const child = spawn(brave, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost", "--user-data-dir=" + profile, "--remote-debugging-port=0",
    "--disable-extensions-except=" + root, "--load-extension=" + root, "about:blank"], { stdio: "ignore", windowsHide: true });
  let launchError;
  child.on("error", (error) => { launchError = error; });
  let page;
  try {
    const port = await poll(async () => {
      if (launchError) throw launchError;
      return readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
    });
    const url = "http://127.0.0.1:" + port.split(/\r?\n/)[0] + "/json/list";
    const targets = () => fetch(url).then((response) => response.json());
    const worker = await poll(async () => (await targets()).find((t) => t.type === "service_worker" && t.url.endsWith("/background.js")));
    const blank = await poll(async () => (await targets()).find((t) => t.type === "page" && t.url === "about:blank"));
    page = await connect(blank.webSocketDebuggerUrl);
    await page.call("Page.navigate", { url: new URL("popup.html", worker.url).href });
    await poll(async () => (await page.call("Runtime.evaluate", { expression: "location.pathname", returnByValue: true })).result.value === "/popup.html");
    const plan = createWeeklyPlan({ accountLabel: "Review fixture", weekStartDate: "2026-11-30" });
    const { result, exceptionDetails } = await page.call("Runtime.evaluate", {
      expression: `(${exerciseStore})(${JSON.stringify(plan)},${JSON.stringify(png)})`, awaitPromise: true, returnByValue: true
    });
    assert.equal(exceptionDetails, undefined, result.description);
    assert.deepEqual(result.value, { version: WEEKLY_DATABASE_VERSION, migration: true, approved: true, batchBlocked: true, batchApproved: true,
      rejectDefer: true, invalidation: true, restore: true, concurrency: true, rollback: true, phaseTwoInvalidation: true });
  } finally {
    if (page) {
      await page.call("Browser.close").catch(() => {});
      page.close();
    }
    if (child.exitCode === null) child.kill();
    const target = await realpath(profile).catch(() => "");
    if (path.dirname(target).toLowerCase() === temp.toLowerCase() && path.basename(target).startsWith("xcs-review-test-")) {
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
        const done = (error, result) => {
          clearTimeout(timer);
          requests.delete(id);
          if (error) reject(error);
          else resolve(result);
        };
        const timer = setTimeout(() => done(new Error("DevTools timed out: " + method)), 8000);
        requests.set(id, done);
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
  };
}

async function exerciseStore(plan, encoded) {
  const names = ["weeklyJobs", "weeklyDays", "weeklyPlanItems", "weeklyTextImports", "weeklyPostRevisions", "weeklyAssets"];
  const { openWeeklyStore, getTextBatch } = await import("./weekly-store.mjs");
  const { reviewSnapshot, reviewWarnings, HUMAN_CHECKS } = await import("./weekly-review.mjs");
  const { validateImageFile, imageStatus } = await import("./weekly-assets.mjs");
  const blob = new Blob([Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))], { type: "image/png" });
  const checkedImage = await validateImageFile(new File([blob], "fixture.png", { type: blob.type }));
  const jobId = plan.job.id;
  const timestamp = new Date().toISOString();
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("xcs-weekly-planner", 3);
    open.onupgradeneeded = () => {
      const v3 = open.result;
      v3.createObjectStore(names[0], { keyPath: "id" }).createIndex("accountWeek", ["accountRef", "weekStartDate"]);
      v3.createObjectStore(names[1], { keyPath: ["weeklyJobId", "dayIndex"] }).createIndex("job", "weeklyJobId");
      for (const name of names.slice(2)) v3.createObjectStore(name, { keyPath: "id" }).createIndex("job", "weeklyJobId");
      open.transaction.objectStore("weeklyAssets").createIndex("hash", "hash");
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const revisions = plan.items.slice(0, 10).map((item, i) => ({
    id: "revision-" + i, postId: item.id, weeklyJobId: jobId, importId: "original-text-import", category: item.category,
    revisionNumber: 1, topic: "Chủ đề " + i, hook: "Hook " + i,
    text: (i === 4 ? "Sáng nay mình đã uống cà phê." : "Quan sát " + i) + "\nMỗi người có một lựa chọn.\nBạn nghĩ sao?",
    endingQuestion: "Bạn nghĩ sao?", imagePrompt: "One coffee mug on a wooden table near a window", altText: "Cốc trên bàn",
    imageRole: "illustrative_ai", personalContextIds: [], characterCount: 100, createdAt: timestamp,
    warnings: i === 4 ? [{ code: "potential_unsupported_personal_claim", message: "Dữ kiện thật" }] :
      i === 0 ? [{ code: "repeated_question", message: "Câu hỏi lặp" }] : []
  }));
  await new Promise((resolve, reject) => {
    const tx = db.transaction(names, "readwrite");
    tx.objectStore(names[0]).add(plan.job);
    for (const day of plan.days) tx.objectStore(names[1]).add(day);
    for (const [i, item] of plan.items.entries()) {
      const revision = revisions[i];
      if (revision) tx.objectStore(names[4]).add(revision);
      if (revision && ![1, 2].includes(i)) {
        const asset = { ...checkedImage, id: "asset-" + i, postId: item.id, weeklyJobId: jobId, createdAt: timestamp,
          basedOnTextRevisionId: revision.id, source: "user_upload", role: "illustrative_ai", altText: "Đã xác nhận" };
        tx.objectStore(names[5]).add(asset);
        if (i === 0) tx.objectStore(names[5]).add({ ...asset, id: "historical-image" });
      }
      const imageFields = i === 1 ? { imageStatus: "no_image_exception", imageChangeId: "exception-original", imageExceptionReason: "Chỉ dùng chữ" } :
        revision && i !== 2 ? { imageStatus: "image_ready", currentImageAssetId: "asset-" + i, imageChangeId: "original-image-" + i } : {};
      tx.objectStore(names[2]).add(revision ? { ...item, ...imageFields, status: "text_ready", currentTextRevisionId: revision.id } : item);
    }
    tx.objectStore(names[4]).add({ ...revisions[0], id: "older-text", revisionNumber: 0, text: "Bản trước.\nBàn có nắng.\nBạn nghĩ sao?" });
    const importedPostIds = revisions.map(({ postId }) => postId);
    tx.objectStore(names[3]).add({ schemaVersion: 1, id: "original-text-import", weeklyJobId: jobId, dayIndex: 1,
      date: plan.days[0].date, raw: "v3 raw", createdAt: timestamp, status: "imported", receivedCount: importedPostIds.length,
      warnings: [], errors: [], confirmedContext: [], importedPostIds, changedPostIds: importedPostIds, replay: false });
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  const a = await openWeeklyStore();
  const b = await openWeeklyStore();
  const board = () => b.getReviewBoard(jobId);
  const entryAt = async (i) => (await board()).entries[i];
  const id = (i) => plan.items[i].id;
  const request = (row, ground = true) => ({
    postId: row.item.id, snapshot: reviewSnapshot(row.item), checks: Object.fromEntries(HUMAN_CHECKS.map((key) => [key, true])),
    decisions: Object.fromEntries(reviewWarnings(row.revision).map((warning) => [warning.id,
      { state: warning.severity === "blocking" && ground ? "grounded" : "acknowledged", evidence: ground ? "Tôi xác nhận dữ kiện thật." : "" }]))
  });
  const approve = (row, connection = a) => connection.approvePosts(jobId, [request(row)]);
  const imageTarget = (row) => ({ ...reviewSnapshot(row.item), weeklyJobId: jobId, postId: row.item.id });
  const metadata = { source: "user_upload", role: "illustrative_ai", altText: "Ảnh thay thế" };
  const safe = async (action) => {
    try { return (await action()) ?? true; } catch { return false; }
  };
  try {
    const initial = await board();
    const text = await b.getTextState(jobId);
    const oldBlob = await b.getImageAsset(jobId, id(0), "historical-image");
    const migration = initial.entries.map((row) => row.item.id).join() === plan.items.map((item) => item.id).join() &&
      initial.entries[0].textHistory.length === 2 && initial.entries[0].imageHistory.length === 2 &&
      oldBlob.blob.size === blob.size && text.imports[0].raw === "v3 raw" && initial.entries[1].item.imageChangeId === "exception-original";
    const batchDenied = await a.approvePosts(jobId, [request(initial.entries[0]), request(initial.entries[2]), request(initial.entries[4], false)]);
    const batchBlocked = batchDenied.blocked.map((x) => x.postId).join() === [id(2), id(4)].join() &&
      !(await a.checkPostApproval(jobId, id(0))).ok;
    const accepted = await a.approvePosts(jobId, [request(initial.entries[0]), request(initial.entries[1]), request(initial.entries[4])]);
    const batchApproved = accepted.approved.length === 3 && accepted.approved[0].imageAssetId === "asset-0" &&
      accepted.approved[1].imageAssetId === null && accepted.approved[1].noImageExceptionId === "exception-original" &&
      accepted.approved[2].reviewedWarnings[0].state === "grounded";
    const reopened = await openWeeklyStore();
    const approved = (await reopened.checkPostApproval(jobId, id(0))).ok && (await reopened.checkPostApproval(jobId, id(1))).ok &&
      (await reopened.checkPostApproval(jobId, id(4))).ok && accepted.approved[0].contentRevisionId === "revision-0";
    reopened.close();
    const existing = await entryAt(0);
    await a.saveImage(imageTarget(existing), checkedImage, metadata, { allowReuse: true });
    const replaced = await entryAt(0);
    const replacedApproval = !(await a.checkPostApproval(jobId, id(0))).ok && replaced.approvals.length === 1 &&
      replaced.events.some((event) => event.type === "approval_invalidated");
    const newApproval = await approve(replaced);
    await a.restoreImage(imageTarget(await entryAt(0)), "historical-image");
    const restoredImage = await entryAt(0);
    const restoredImageInvalidated = restoredImage.asset.id === "historical-image" && restoredImage.approvals.length === 2 &&
      newApproval.approved[0].imageAssetId === replaced.asset.id && !(await a.checkPostApproval(jobId, id(0))).ok;
    await approve(restoredImage);
    const editTarget = await entryAt(0);
    const edited = await a.reviseReviewedText(jobId, id(0), reviewSnapshot(editTarget.item), { changes: { hook: "Hook mới" } });
    const editedEntry = await entryAt(0);
    const invalidation = replacedApproval && restoredImageInvalidated && editedEntry.approvals.length === 3 &&
      edited.id !== "revision-0" && imageStatus(editedEntry.item, editedEntry.revision, editedEntry.asset) === "stale_image" &&
      !(await a.checkPostApproval(jobId, id(0))).ok;
    const exceptionEntry = await entryAt(1);
    const restoration = await a.reviseReviewedText(jobId, id(0), reviewSnapshot(editedEntry.item), { restoreId: "older-text" });
    const exceptionEdit = await a.reviseReviewedText(jobId, id(1), reviewSnapshot(exceptionEntry.item), { changes: { hook: "Đổi nội dung" } });
    const refreshed = await entryAt(0);
    const restore = restoration.restoredFromRevisionId === "older-text" && restoration.id !== "older-text" &&
      restoration.revisionNumber === edited.revisionNumber + 1 && refreshed.textHistory.length === 4 &&
      imageStatus(refreshed.item, refreshed.revision, refreshed.asset) === "stale_image" && !!exceptionEdit.id &&
      !(await a.checkPostApproval(jobId, id(1))).ok && (await entryAt(1)).item.imageStatus !== "no_image_exception";

    const reject = async (i, decision, reason) => {
      await a.setReviewDecision(jobId, id(i), reviewSnapshot((await entryAt(i)).item), decision, reason);
      const blocked = await approve(await entryAt(i));
      await a.setReviewDecision(jobId, id(i), reviewSnapshot((await entryAt(i)).item), "pending");
      const row = await entryAt(i);
      return blocked.blocked.length === 1 && row.events.some((event) => event.type === decision) &&
        row.events.some((event) => event.type === "reopened") && row.item.reviewStatus === "pending";
    };
    const rejectDefer = await reject(2, "rejected", "Needs correction") && await reject(3, "deferred", "") &&
      (await board()).entries.length === 70;
    const editRace = await entryAt(3);
    const imageRace = await entryAt(5);
    const restoreRace = await entryAt(6);
    const race = async (row, mutation) => {
      const [result, changed] = await Promise.all([safe(() => approve(row)), safe(mutation)]);
      const fresh = await entryAt(plan.items.findIndex((item) => item.id === row.item.id));
      const approvalWon = !!result?.approved.length;
      return approvalWon !== !!changed && (await a.checkPostApproval(jobId, row.item.id)).ok === approvalWon &&
        (!approvalWon || fresh.approval.contentRevisionId === fresh.revision.id);
    };
    const concurrency =
      await race(editRace, () => b.reviseReviewedText(jobId, id(3), reviewSnapshot(editRace.item), { changes: { hook: "Concurrent edit" } })) &&
      await race(imageRace, () => b.saveImage(imageTarget(imageRace), checkedImage, metadata, { allowReuse: true })) &&
      await race(restoreRace, () => b.restoreImage(imageTarget(restoreRace), "asset-6")) &&
      (await approve(editRace)).blocked.length === 1;
    const approvals = [request(await entryAt(7)), request(await entryAt(8))];
    const oldPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...args) {
      if (this.name === "weeklyPlanItems" && value.id === id(8) && value.currentApprovalId) throw Error("Forced rollback");
      return oldPut.call(this, value, ...args);
    };
    let rolled;
    try { rolled = await safe(() => a.approvePosts(jobId, approvals)); }
    finally { IDBObjectStore.prototype.put = oldPut; }
    const rollback = rolled === false && (await entryAt(7)).approvals.length === 0 && (await entryAt(8)).events.length === 0;
    await approve(await entryAt(9));
    const state = await b.getTextState(jobId);
    const batch = getTextBatch(state, 1);
    const response = { schema_version: "xca.posts.v1", weekly_job_id: jobId, day_index: 1, date: batch.day.date,
      posts: batch.items.map((item) => {
        const row = batch.current.get(item.id);
        return { post_id: item.id, category: item.category, topic: row.topic, hook: item.id === id(9) ? "Import edit" : row.hook,
          text: row.text, ending_question: row.endingQuestion, personal_context_ids: row.personalContextIds,
          image_prompt: row.imagePrompt, image_role: row.imageRole, alt_text: row.altText };
      }) };
    const imported = await b.importText({ weeklyJobId: jobId, dayIndex: 1, raw: JSON.stringify(response), preview: {
      characterLimit: null, contextId: null,
      revisionIds: Object.fromEntries(batch.items.map((item) => [item.id, item.currentTextRevisionId])),
      reviewChangeIds: Object.fromEntries(batch.items.map((item) => [item.id, item.reviewChangeId || null]))
    } });
    const phaseTwoInvalidation = imported.status === "imported" && (await entryAt(9)).events.some((event) => event.reason === "text_imported") &&
      !(await a.checkPostApproval(jobId, id(9))).ok;
    return { version: a.db.version, migration, approved, batchBlocked, batchApproved, rejectDefer, invalidation, restore, concurrency, rollback, phaseTwoInvalidation };
  } finally {
    a.close();
    b.close();
  }
}
