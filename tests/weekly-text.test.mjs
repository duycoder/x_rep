import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createWeeklyPlan } from "../weekly-planner.mjs";
import {
  buildDailyPrompt, buildMasterPrompt, estimateWeightedCount, parseDailyResponse,
  prepareTextImport, sameTextContent, selectConfirmedContext, TEXT_SCHEMA
} from "../weekly-text.mjs";
import { getTextBatch, WEEKLY_DATABASE_VERSION } from "../weekly-store.mjs";

const plan = createWeeklyPlan({ accountLabel: "@fixture", weekStartDate: "2026-11-30", targetPostsPerDay: 11 });
const batch = getTextBatch({ ...plan, revisions: [] }, 1);
const question = "Bạn thường nghĩ gì khi gặp tình huống như vậy?";
const fixture = () => ({
  schema_version: TEXT_SCHEMA, weekly_job_id: plan.job.id, day_index: 1, date: "2026-11-30",
  posts: batch.items.map(({ id, category }, index) => ({
    post_id: id, category, topic: `Góc nhìn ${index}`, hook: `Quan sát số ${index}`,
    text: `Quan sát số ${index}\nCó nhiều cách hiểu cho một việc nhỏ.\n${question}`, ending_question: question,
    personal_context_ids: [], image_prompt: "A quiet room with warm window light and a wooden table",
    image_role: "illustrative_ai", alt_text: "Bàn gỗ cạnh cửa sổ."
  }))
});
const prepare = (mutate = () => {}, options = batch) => {
  const response = fixture();
  mutate(response);
  return prepareTextImport(JSON.stringify(response), options);
};
const codes = (report, name = "errors") => report[name].map(({ code }) => code);

test("master prompt contains the V2 strategy, authenticity rules and JSON contract", () => {
  const prompt = buildMasterPrompt();
  for (const fragment of ["50/30/20", "tiếng Việt", "tiếng Anh", "3–6 dòng", "tuổi 20–30", "cà phê",
    "mối quan hệ", "Không bịa", "boundary", "lặp nội dung", "illustrative_ai", TEXT_SCHEMA, '"personal_context_ids"', '"ending_question"']) {
    assert.ok(prompt.includes(fragment), fragment);
  }
});

test("seven daily prompts use saved IDs, categories, date, theme and actual target", () => {
  for (const day of plan.days) {
    const current = getTextBatch({ ...plan, revisions: [] }, day.dayIndex);
    const prompt = buildDailyPrompt(current);
    assert.match(prompt, /tiếng Việt.*tiếng Anh/);
    assert.match(prompt, /không bịa trải nghiệm/);
    assert.doesNotMatch(prompt, /Làm theo hướng dẫn chung V2/);
    for (const required of [
      "relatable_honest", "food_everyday_humor", "mindset_question", "3–6 dòng",
      "post_id", "category", "topic", "hook", "text", "ending_question",
      "personal_context_ids", "image_prompt", "image_role", "alt_text", "illustrative_ai", TEXT_SCHEMA
    ]) {
      assert.ok(prompt.includes(required), `daily prompt missing self-contained instruction: ${required}`);
    }
    const payload = JSON.parse(prompt.slice(prompt.indexOf("{")));
    assert.equal(payload.weekly_job_id, plan.job.id);
    assert.equal(payload.day_index, day.dayIndex);
    assert.equal(payload.date, day.date);
    assert.equal(payload.day_theme, day.topicTheme);
    assert.equal(payload.expected_count, 11);
    assert.deepEqual(payload.plan_items, current.items.map((item) => ({
      post_id: item.id, category: item.category, topic_suggestion: item.topicSuggestion
    })));
    assert.deepEqual(payload.confirmed_context, []);
  }
});

test("context requires explicit selection and confirmation and is scoped to the day", () => {
  const confirmed = selectConfirmedContext([
    { id: "confirmed", text: "Một ghi chú đã xác nhận", selected: true, confirmed: true },
    { id: "unconfirmed", text: "Nội dung nhập cũ", selected: true, origin: "imported" },
    { id: "unselected", text: "Nội dung suy ra", confirmed: true, origin: "derived" },
    { id: "boundary", text: "Tránh kể về nơi làm việc", type: "boundary", selected: true, confirmed: true }
  ]);
  const scoped = { ...batch, day: { ...batch.day, textContext: { items: confirmed } } };
  const prompt = buildDailyPrompt(scoped);
  assert.match(prompt, /Một ghi chú đã xác nhận/);
  assert.match(prompt, /Tránh kể về nơi làm việc/);
  assert.doesNotMatch(prompt, /unconfirmed|unselected|Nội dung nhập cũ|Nội dung suy ra/);
  assert.deepEqual(prepare((r) => { r.posts[0].personal_context_ids = ["confirmed"]; }, scoped).errors, []);
  for (const id of ["unconfirmed", "unselected", "boundary"]) {
    assert.ok(codes(prepare((r) => { r.posts[0].personal_context_ids = [id]; }, scoped)).includes("invalid_context_ids"));
  }
  assert.ok(codes(prepare((r) => { r.posts[0].personal_context_ids = ["confirmed"]; })).includes("invalid_context_ids"));
});

test("parser accepts one JSON object and one outer JSON fence and rejects surrounding prose", () => {
  const raw = JSON.stringify(fixture());
  assert.deepEqual(parseDailyResponse(raw), fixture());
  const fence = "```json\r\n" + raw + "\r\n```";
  assert.deepEqual(parseDailyResponse(fence), fixture());
  for (const invalid of ["{", "Lời dẫn " + raw, raw + raw, fence + "\nGiải thích", "[]", "null", "19"]) {
    assert.throws(() => parseDailyResponse(invalid), Error);
    assert.ok(codes(prepareTextImport(invalid, batch)).includes("invalid_json"));
  }
});

test("valid content preserves plan IDs and categories and reads HTML-like input as text", () => {
  const inert = "<img src=x onerror=globalThis.executed=true>";
  const result = prepare((r) => { r.posts[0].text = `${inert}\nDòng thứ hai\n${question}`; });
  assert.deepEqual(result.errors, []);
  assert.equal(result.receivedCount, 11);
  assert.ok(result.posts[0].text.startsWith(inert));
  assert.deepEqual(result.posts.map(({ postId, category }) => [postId, category]),
    batch.items.map(({ id, category }) => [id, category]));
});

test("schema, job, day, date, post count and each planned ID and category are required", () => {
  const cases = [
    ["schema_version", (r) => { r.schema_version = "xca.posts.v2"; }],
    ["weekly_job_id", (r) => { r.weekly_job_id = "other"; }],
    ["day_index", (r) => { r.day_index = 2; }],
    ["date", (r) => { r.date = "2026-12-01"; }],
    ["post_count", (r) => { r.posts.pop(); }],
    ["post_count", (r) => { delete r.posts; }],
    ["duplicate_post_id", (r) => { r.posts[1].post_id = r.posts[0].post_id; }],
    ["missing_post_id", (r) => { delete r.posts[0].post_id; }],
    ["unknown_post_id", (r) => { r.posts[0].post_id = plan.items.find(({ dayIndex }) => dayIndex === 2).id; }],
    ["missing_expected_post", (r) => { r.posts[0].post_id = "unexpected"; }],
    ["category_mismatch", (r) => { r.posts[0].category = "mindset_question"; }],
    ["invalid_field", (r) => { r.posts[0].text = " "; }],
    ["invalid_field", (r) => { delete r.posts[0].hook; }],
    ["invalid_field", (r) => { delete r.posts[0].alt_text; }],
    ["invalid_context_ids", (r) => { delete r.posts[0].personal_context_ids; }]
  ];
  for (const [expected, mutate] of cases) assert.ok(codes(prepare(mutate)).includes(expected), expected);
});

test("questions, line guidance, emoji, personal claims and image relevance produce warnings", () => {
  const result = prepare((r) => {
    r.posts[0].text = "Sáng nay mình vừa uống cà phê. 😂😂😂😂";
    delete r.posts[0].ending_question;
    r.posts[0].image_prompt = "A distant blue whale surfacing in an open ocean with dramatic evening lighting";
    r.posts[1].ending_question = "Bạn có đồng ý?";
    const mindset = r.posts.find(({ category }) => category === "mindset_question");
    delete mindset.ending_question;
    delete mindset.image_prompt;
  });
  assert.deepEqual(result.errors, []);
  for (const expected of ["line_guidance", "missing_question", "weak_mindset_question", "question_mismatch",
    "potential_unsupported_personal_claim", "excessive_emoji", "weak_image_prompt", "potential_unrelated_image_prompt"]) {
    assert.ok(codes(result, "warnings").includes(expected), expected);
  }
});

test("duplicate warnings include normalized exact matches, near matches, hooks and endings across days", () => {
  const result = prepare((r) => {
    r.posts[1].text = r.posts[0].text.toUpperCase();
    r.posts[2].hook = r.posts[0].hook;
  }, { ...batch, otherPosts: [{
    postId: "other-day", text: fixture().posts[0].text.replace("việc nhỏ", "chuyện nhỏ"), hook: "Khác", endingQuestion: question
  }] });
  for (const expected of ["exact_duplicate", "near_duplicate", "repeated_hook", "repeated_question"]) {
    assert.ok(codes(result, "warnings").includes(expected), expected);
  }
  assert.ok(codes(prepare((r) => { r.posts[0].text = r.posts[1].text = "😂"; }), "warnings").includes("exact_duplicate"));
});

test("character counting uses labeled weights and only warns when a limit is configured", () => {
  assert.equal(estimateWeightedCount("cafe\u0301 👨‍👩‍👧‍👦 界"), 10);
  assert.equal(estimateWeightedCount("https://example.com/paths/a/b"), 23);
  assert.equal(estimateWeightedCount("👋🏽🇻🇳"), 4);
  assert.ok(prepare().posts.every(({ characterCount }) => characterCount > 0));
  assert.ok(!codes(prepare(), "warnings").includes("estimated_over_character_limit"));
  const limited = prepare(() => {}, { ...batch, job: { ...batch.job, textCharacterLimit: 12 } });
  assert.deepEqual(limited.errors, []);
  assert.ok(codes(limited, "warnings").includes("estimated_over_character_limit"));
});

test("replay compares content fields rather than warning metadata or input JSON formatting", () => {
  const post = prepare().posts[0];
  assert.ok(sameTextContent(post, { ...post, warnings: [{ code: "other" }], id: "existing-revision" }));
  assert.ok(!sameTextContent(post, { ...post, imagePrompt: "Edited description" }));
  assert.ok(!sameTextContent(post, { ...post, personalContextIds: ["other"] }));
  assert.ok(!sameTextContent(post, null));
});

// Run the real IndexedDB test when XCS_TEST_BRAVE points to Brave's executable.
const brave = process.env.XCS_TEST_BRAVE;
test("Brave IndexedDB preserves Phase 1 and atomically rejects, replays, revises, and rolls back text batches", {
  skip: !brave && "Set XCS_TEST_BRAVE to run the isolated browser test", timeout: 40_000
}, async () => {
  const tempRoot = await realpath(tmpdir());
  const profile = await mkdtemp(path.join(tempRoot, "xcs-text-test-"));
  const root = fileURLToPath(new URL("../", import.meta.url)).replace(/[\\/]$/, "");
  let browser;
  let connection;
  try {
    browser = spawn(brave, [
      "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
      "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost",
      "--user-data-dir=" + profile, "--remote-debugging-port=0",
      "--disable-extensions-except=" + root, "--load-extension=" + root, "about:blank"
    ], { stdio: "ignore", windowsHide: true });
    let spawnError;
    browser.on("error", (error) => { spawnError = error; });
    const portFile = await until(async () => {
      if (spawnError) throw spawnError;
      return readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
    }, "Brave DevTools port");
    const devTools = "http://127.0.0.1:" + portFile.split(/\r?\n/)[0];
    const targets = () => fetch(devTools + "/json/list").then((response) => response.json());
    const worker = await until(async () => (await targets()).find(({ type, url }) =>
      type === "service_worker" && /^chrome-extension:\/\/.+\/background\.js$/.test(url)), "extension worker");
    const tab = await until(async () => (await targets()).find(({ type, url }) => type === "page" && url === "about:blank"), "blank tab");
    connection = await connectDevTools(tab.webSocketDebuggerUrl);
    await connection.call("Page.navigate", { url: new URL("popup.html", worker.url).href });
    await until(async () => {
      const { result } = await connection.call("Runtime.evaluate", { expression: "location.pathname", returnByValue: true });
      return result.value === "/popup.html";
    }, "extension page");
    const { result, exceptionDetails } = await connection.call("Runtime.evaluate", {
      expression: `(${exerciseIndexedDb})(${JSON.stringify(plan)}, ${JSON.stringify(fixture())})`,
      awaitPromise: true, returnByValue: true
    });
    assert.equal(exceptionDetails, undefined, result.description);
    assert.deepEqual(result.value, {
      version: WEEKLY_DATABASE_VERSION, sameIdsAndCategories: true, imported: 11, rawPreserved: true, rejectionIsAtomic: true,
      replayIsIdempotent: true, oneConcurrentWinner: true, revisionNumbers: [1, 2], forcedRollback: true
    });
  } finally {
    if (connection) {
      await connection.call("Browser.close").catch(() => {});
      connection.close();
    }
    if (browser?.exitCode === null) browser.kill();
    const target = await realpath(profile).catch(() => "");
    if (path.dirname(target).toLowerCase() === tempRoot.toLowerCase() && path.basename(target).startsWith("xcs-text-test-")) {
      await rm(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  }
});

async function until(read, label) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await delay(100);
  }
  throw new Error("Timed out waiting for " + label);
}

async function connectDevTools(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const done = pending.get(message.id);
    if (done) done(message.error && new Error(message.error.message), message.result);
  });
  socket.addEventListener("close", () => {
    for (const done of pending.values()) done(new Error("DevTools connection closed"));
  });
  return {
    close: () => socket.close(),
    call(method, params = {}) {
      return new Promise((resolve, reject) => {
        const request = ++id;
        const done = (error, result) => {
          clearTimeout(timer);
          pending.delete(request);
          if (error) reject(error);
          else resolve(result);
        };
        const timer = setTimeout(() => done(new Error("DevTools timed out on " + method)), 5000);
        pending.set(request, done);
        socket.send(JSON.stringify({ id: request, method, params }));
      });
    }
  };
}

async function exerciseIndexedDb(plan, response) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("xcs-weekly-planner", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("weeklyJobs", { keyPath: "id" }).createIndex("accountWeek", ["accountRef", "weekStartDate"]);
      request.result.createObjectStore("weeklyDays", { keyPath: ["weeklyJobId", "dayIndex"] }).createIndex("job", "weeklyJobId");
      request.result.createObjectStore("weeklyPlanItems", { keyPath: "id" }).createIndex("job", "weeklyJobId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction(["weeklyJobs", "weeklyDays", "weeklyPlanItems"], "readwrite");
    tx.objectStore("weeklyJobs").add(plan.job);
    for (const day of plan.days) tx.objectStore("weeklyDays").add(day);
    for (const item of plan.items) tx.objectStore("weeklyPlanItems").add(item);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  const { openWeeklyStore, getTextBatch } = await import("./weekly-store.mjs");
  const a = await openWeeklyStore();
  const b = await openWeeklyStore();
  const weeklyJobId = plan.job.id;
  const read = (store = a) => store.getTextState(weeklyJobId);
  const dayIndex = 1;
  const options = (raw, state) => ({
    weeklyJobId, dayIndex, raw,
    preview: { contextId: null, characterLimit: null, revisionIds:
      Object.fromEntries([...getTextBatch(state, dayIndex).current].map(([id, revision]) => [id, revision?.id || null])) }
  });
  try {
    const raw = JSON.stringify(response);
    const saved = await a.importText(options(raw, await read()));
    const initial = await read(b);
    const bad = structuredClone(response);
    bad.posts[10].category = "invalid";
    const invalid = JSON.stringify(bad);
    const rejected = await a.importText(options(invalid, initial));
    const afterRejected = await read(b);
    const replay = await b.importText(options(raw, afterRejected));
    const afterReplay = await read();
    const left = structuredClone(response);
    const right = structuredClone(response);
    left.posts[0].hook = "Đổi hook từ tab thứ nhất";
    right.posts[0].hook = "Đổi hook từ tab thứ hai";
    const race = await Promise.all([
      a.importText(options(JSON.stringify(left), afterReplay)), b.importText(options(JSON.stringify(right), afterReplay))
    ]);
    const beforeFailure = await read(b);
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (row, ...args) {
      return original.call(this, this.name === "weeklyPostRevisions" ? { ...row, id: beforeFailure.revisions[0].id } : row, ...args);
    };
    let failure;
    try {
      await a.importText(options(raw, beforeFailure));
    } catch (error) {
      failure = error.name;
    } finally {
      IDBObjectStore.prototype.add = original;
    }
    const final = await read(b);
    const planKeys = (items) => JSON.stringify(items.map(({ id, category }) => [id, category]));
    return {
      version: b.db.version, sameIdsAndCategories: planKeys(final.items) === planKeys(plan.items),
      imported: saved.importedPostIds.length,
      rawPreserved: afterRejected.imports.some((item) => item.status === "rejected" && item.raw === invalid),
      rejectionIsAtomic: rejected.status === "rejected" && JSON.stringify(initial.items) === JSON.stringify(afterRejected.items) &&
        initial.revisions.length === afterRejected.revisions.length,
      replayIsIdempotent: replay.replay && afterReplay.revisions.length === initial.revisions.length,
      oneConcurrentWinner: race.filter((item) => item.status === "imported").length === 1 &&
        race.some((item) => item.errors.some(({ code }) => code === "stale_preview")),
      revisionNumbers: final.revisions.filter(({ postId }) => postId === response.posts[0].post_id)
        .map(({ revisionNumber }) => revisionNumber).sort(),
      forcedRollback: failure === "ConstraintError" && JSON.stringify(final) === JSON.stringify(beforeFailure)
    };
  } finally {
    a.close();
    b.close();
  }
}
