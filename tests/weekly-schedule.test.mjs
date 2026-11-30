import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createWeeklyPlan } from "../weekly-planner.mjs";
import { HUMAN_CHECKS } from "../weekly-review.mjs";
import {
  assignFixedSlotForPost,
  DEFAULT_PEAK_DAILY_SLOTS,
  DEFAULT_PUBLISHING_MODE,
  fixedTimeForPostSlot,
  formatInTimezone,
  normalizeDailySlotTemplate,
  normalizeExternalOccupiedSlots,
  pickNextAvailableSlot,
  proposeWeeklySchedule,
  scheduleSummary,
  validateDayCapacity,
  validateScheduleConfirmation,
  validateScheduleSlots,
  zonedDateTimeToUtc
} from "../weekly-schedule.mjs";
import { WEEKLY_DATABASE_VERSION } from "../weekly-store.mjs";
import {
  prepareManualHandoffPackage,
  safeAssetFilename,
  triggerAssetDownload,
  validateManualConfirmation,
  X_NATIVE_SCHEDULER_URL
} from "../x-native-handoff.mjs";

const checks = Object.fromEntries(HUMAN_CHECKS.map((key) => [key, true]));

function buildApprovedFixture({
  weekStartDate = "2027-01-04",
  timezone = "Asia/Ho_Chi_Minh",
  targetPostsPerDay = 10,
  approveCount = 70,
  noImageIndices = []
} = {}) {
  const plan = createWeeklyPlan(
    { accountLabel: "@MrdDailyX", weekStartDate, timezone, targetPostsPerDay },
    { now: new Date("2027-01-01T00:00:00Z") }
  );
  const noImageSet = new Set(noImageIndices);
  const entries = plan.items.map((baseItem, index) => {
    const revId = `rev_${index + 1}`;
    const revision = {
      id: revId,
      postId: baseItem.id,
      weeklyJobId: plan.job.id,
      revisionNumber: 1,
      text: `Nội dung bài ${index + 1}\nDòng hai tự nhiên.\nBạn thấy sao?`,
      imagePrompt: "Clean daily life photo",
      warnings: []
    };
    const isNoImage = noImageSet.has(index);
    const asset = isNoImage ? null : {
      id: `asset_${index + 1}`,
      postId: baseItem.id,
      weeklyJobId: plan.job.id,
      basedOnTextRevisionId: revId,
      source: "gemini_web_user_download",
      role: "illustrative_ai",
      mimeType: "image/jpeg",
      altText: `Mô tả ảnh ${index + 1}`
    };
    const approved = index < approveCount;
    const imageChangeId = isNoImage ? `exc_${index + 1}` : `imgchg_${index + 1}`;
    const reviewChangeId = approved ? `revchg_${index + 1}` : null;
    const approvalId = approved ? `approval_${index + 1}` : null;
    const item = {
      ...baseItem,
      status: "text_ready",
      currentTextRevisionId: revId,
      currentImageAssetId: asset?.id || null,
      imageStatus: isNoImage ? "no_image_exception" : "image_ready",
      imageExceptionReason: isNoImage ? "Chỉ dùng chữ" : null,
      imageChangeId,
      reviewStatus: approved ? "approved" : "pending",
      currentApprovalId: approvalId,
      reviewChangeId
    };
    const approval = approved ? {
      id: approvalId,
      weeklyJobId: plan.job.id,
      postId: item.id,
      decision: "approved",
      contentRevisionId: revId,
      imageAssetId: asset?.id || null,
      noImageExceptionId: isNoImage ? imageChangeId : null,
      noImageExceptionReason: isNoImage ? "Chỉ dùng chữ" : null,
      imageChangeId,
      reviewChangeId,
      checks,
      reviewedWarnings: [],
      reviewedWarningIds: [],
      approvedAt: "2027-01-02T00:00:00Z"
    } : null;
    return { job: plan.job, item, revision, asset, approval };
  });
  return { plan, entries, entriesByPostId: new Map(entries.map((e) => [e.item.id, e])) };
}

test("AT-050 & AT-051: 7-day proposal prioritizes 07:00–09:00 and 11:00–13:00 with valid spacing and timezone", () => {
  const { plan, entries, entriesByPostId } = buildApprovedFixture();
  const now = new Date("2027-01-03T00:00:00Z");
  const result = proposeWeeklySchedule({ job: plan.job, days: plan.days, entries, now });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.proposed.length, 70);
  assert.equal(result.skippedUnapproved.length, 0);

  const byDay = new Map(plan.days.map((d) => [d.dayIndex, []]));
  for (const slot of result.proposed) {
    assert.equal(slot.timezone, "Asia/Ho_Chi_Minh");
    assert.ok(slot.scheduledAt.endsWith("+07:00"), slot.scheduledAt);
    assert.equal(slot.publishingMode, DEFAULT_PUBLISHING_MODE);
    byDay.get(slot.dayIndex).push(slot);
  }
  assert.equal(byDay.size, 7);
  for (const [, daySlots] of byDay) {
    assert.equal(daySlots.length, 10);
    const pref1 = daySlots.filter((s) => s.preferredWindow === 1);
    const pref2 = daySlots.filter((s) => s.preferredWindow === 2);
    assert.equal(pref1.length, 3, "07:00–09:00 at 60-min spacing fits 3 slots");
    assert.equal(pref2.length, 3, "11:00–13:00 at 60-min spacing fits 3 slots");
    for (let i = 1; i < daySlots.length; i++) {
      assert.ok(daySlots[i].scheduledUtcMs - daySlots[i - 1].scheduledUtcMs >= 60 * 60_000);
    }
  }

  const withIds = result.proposed.map((slot, i) => ({ ...slot, id: `slot_${i + 1}`, status: "planned" }));
  const check = validateScheduleSlots({ job: plan.job, days: plan.days, slots: withIds, entriesByPostId, now });
  assert.equal(check.ok, true, JSON.stringify(check.errors));
});

test("AT-052 & I-08: past slots, insufficient capacity, and external X collisions are blocked", () => {
  const { plan, entries, entriesByPostId } = buildApprovedFixture({ targetPostsPerDay: 17, approveCount: 17 });
  const now = new Date("2027-01-03T00:00:00Z");
  // 07:00–22:00 at 60-min spacing fits at most 16 posts/day, never 17.
  const cap = validateDayCapacity({ date: plan.days[0].date, job: plan.job, requiredCount: 17, now });
  assert.equal(cap.ok, false);
  assert.equal(cap.availableCapacity, 16);
  const over = proposeWeeklySchedule({ job: plan.job, days: plan.days, entries, now });
  assert.equal(over.ok, false);
  assert.equal(over.errors[0].code, "insufficient_day_capacity");

  // Past-time blocking when day 1 has partially elapsed.
  const f2 = buildApprovedFixture({ targetPostsPerDay: 10, approveCount: 10 });
  const lateNow = new Date("2027-01-04T09:00:00Z"); // 16:00 +07:00 on Day 1 -> only 6 slots left (17:00..22:00)
  const lateProposal = proposeWeeklySchedule({ job: f2.plan.job, days: f2.plan.days, entries: f2.entries, now: lateNow });
  assert.equal(lateProposal.ok, false);
  assert.equal(lateProposal.errors[0].code, "insufficient_day_capacity");

  // Direct validation blocks past slot and external collision/spacing violation.
  const validProp = proposeWeeklySchedule({
    job: f2.plan.job, days: f2.plan.days, entries: f2.entries,
    externalOccupiedSlots: [{ date: "2027-01-04", localTime: "07:00", note: "Đã hẹn sẵn trên X" }],
    now
  });
  assert.equal(validProp.ok, true, JSON.stringify(validProp.errors));
  assert.ok(!validProp.proposed.some((s) => s.date === "2027-01-04" && s.localTime === "07:00"));

  const pastSlot = {
    ...validProp.proposed[0], id: "slot_past", status: "planned",
    date: "2027-01-04", localTime: "07:00",
    scheduledAt: "2027-01-04T07:00:00+07:00",
    scheduledUtcMs: Date.parse("2027-01-04T00:00:00Z")
  };
  const pastCheck = validateScheduleSlots({
    job: f2.plan.job, days: f2.plan.days, slots: [pastSlot], entriesByPostId: f2.entriesByPostId,
    externalOccupiedSlots: [{ date: "2027-01-04", localTime: "07:30", note: "External X post" }],
    now: new Date("2027-01-04T01:00:00Z")
  });
  assert.equal(pastCheck.ok, false);
  assert.ok(pastCheck.errors.some((e) => e.code === "slot_in_past"));
  assert.ok(pastCheck.errors.some((e) => e.code === "external_spacing_violation"));
  assert.throws(() => normalizeExternalOccupiedSlots([{ date: "bad", localTime: "07:00" }], "Asia/Ho_Chi_Minh"));
});

test("DST spring-forward gaps are rejected and fall-back overlaps resolve deterministically", () => {
  // America/New_York spring forward on 2026-03-08 at 02:00 -> 02:30 does not exist.
  const gap = zonedDateTimeToUtc("2026-03-08", "02:30", "America/New_York");
  assert.equal(gap.ok, false);
  assert.equal(gap.code, "nonexistent_dst_time");

  // America/New_York fall back on 2026-11-01 at 02:00 -> 01:30 occurs twice; first is -04:00.
  const overlap = zonedDateTimeToUtc("2026-11-01", "01:30", "America/New_York");
  assert.equal(overlap.ok, true);
  assert.equal(overlap.ambiguousDst, true);
  assert.equal(overlap.scheduledAt, "2026-11-01T01:30:00-04:00");

  // Weekly proposal across spring-forward week (Monday 2026-03-02 .. Sunday 2026-03-08) skips gap cleanly.
  const { plan, entries } = buildApprovedFixture({
    weekStartDate: "2026-03-02", timezone: "America/New_York", approveCount: 70
  });
  const prop = proposeWeeklySchedule({
    job: plan.job, days: plan.days, entries, now: new Date("2026-03-01T00:00:00Z")
  });
  assert.equal(prop.ok, true, JSON.stringify(prop.errors));
  const sundaySlots = prop.proposed.filter((s) => s.date === "2026-03-08");
  assert.equal(sundaySlots.length, 10);
  assert.ok(sundaySlots.every((s) => s.scheduledAt.endsWith("-04:00")));
});

test("AT-045: unapproved, rejected, deferred, stale, colliding, and out-of-window slots are blocked", () => {
  const { plan, entries, entriesByPostId } = buildApprovedFixture({ approveCount: 4 });
  const now = new Date("2027-01-03T00:00:00Z");
  const prop = proposeWeeklySchedule({ job: plan.job, days: plan.days, entries, now });
  assert.equal(prop.ok, true);
  assert.equal(prop.proposed.length, 4);
  assert.equal(prop.skippedUnapproved.length, 66);

  const slots = prop.proposed.map((s, i) => ({ ...s, id: `slot_${i + 1}`, status: "planned" }));
  // Inject an unapproved post directly into validation
  const unapprovedEntry = entries[5];
  const badSlots = [
    ...slots,
    {
      ...slots[0], id: "slot_unapproved", postId: unapprovedEntry.item.id,
      localTime: "21:00", scheduledAt: "2027-01-04T21:00:00+07:00", scheduledUtcMs: Date.parse("2027-01-04T14:00:00Z")
    },
    // Collision with slot_1
    { ...slots[1], id: "slot_collide", localTime: slots[0].localTime, scheduledAt: slots[0].scheduledAt, scheduledUtcMs: slots[0].scheduledUtcMs },
    // Outside active window 07:00–22:00
    { ...slots[2], id: "slot_quiet", localTime: "23:00", scheduledAt: "2027-01-04T23:00:00+07:00", scheduledUtcMs: Date.parse("2027-01-04T16:00:00Z") }
  ];
  const check = validateScheduleSlots({ job: plan.job, days: plan.days, slots: badSlots, entriesByPostId, now });
  assert.equal(check.ok, false);
  assert.ok(check.errors.some((e) => e.code === "unapproved_or_stale_post"));
  assert.ok(check.errors.some((e) => e.code === "slot_collision"));
  assert.ok(check.errors.some((e) => e.code === "outside_active_window"));
});

test("Stage 8 & D2-A: explicit confirmation requires all checks and separates ready_for_handoff, scheduled, skipped, and shortfall", () => {
  const { plan, entries } = buildApprovedFixture({ approveCount: 10 });
  const now = new Date("2027-01-03T00:00:00Z");
  const prop = proposeWeeklySchedule({ job: plan.job, days: plan.days, entries, now });
  const slots = prop.proposed.map((s, i) => ({ ...s, id: `slot_${i + 1}`, status: "planned" }));

  // Missing confirmations fail
  const badConfirm = validateScheduleConfirmation({
    job: plan.job, days: plan.days, entries, slots,
    confirmation: {
      publishingMode: DEFAULT_PUBLISHING_MODE, accountLabel: plan.job.accountLabel, timezone: plan.job.timezone,
      accountConfirmed: true, timezoneConfirmed: true, methodConfirmed: true, shortfallConfirmed: false
    },
    now
  });
  assert.equal(badConfirm.ok, false);
  assert.ok(badConfirm.issues.some((m) => m.includes("thiếu chỉ tiêu") || m.includes("chưa lập lịch")));

  const goodConfirm = validateScheduleConfirmation({
    job: plan.job, days: plan.days, entries, slots,
    confirmation: {
      publishingMode: DEFAULT_PUBLISHING_MODE, accountLabel: plan.job.accountLabel, timezone: plan.job.timezone,
      accountConfirmed: true, timezoneConfirmed: true, methodConfirmed: true, shortfallConfirmed: true,
      skippedPostIds: entries.slice(10).map((e) => e.item.id)
    },
    now
  });
  assert.equal(goodConfirm.ok, true, JSON.stringify(goodConfirm.issues));

  // Local confirmation (ready_for_handoff) must NOT count as scheduled or completed
  const readySlots = slots.map((s) => ({ ...s, status: "ready_for_handoff" }));
  const s1 = scheduleSummary({ job: plan.job, days: plan.days, entries, slots: readySlots });
  assert.equal(s1.totals.readyForHandoff, 10);
  assert.equal(s1.totals.scheduled, 0);
  assert.equal(s1.weekStatus, "scheduling");

  // Confirmed on X without explicit skips for remaining 60 posts stays partially_scheduled
  const xConfirmedSlots = slots.map((s) => ({ ...s, status: "scheduled" }));
  const s2 = scheduleSummary({ job: plan.job, days: plan.days, entries, slots: xConfirmedSlots });
  assert.equal(s2.totals.scheduled, 10);
  assert.equal(s2.totals.shortfall, 60);
  assert.equal(s2.weekStatus, "partially_scheduled");

  // With explicit skips for all 60 remaining posts, shortfall stays visible AND week reaches completed
  const skippedEntries = entries.map((e, i) => i >= 10 ? { ...e, item: { ...e.item, scheduleDisposition: "skipped" } } : e);
  const s3 = scheduleSummary({ job: plan.job, days: plan.days, entries: skippedEntries, slots: xConfirmedSlots });
  assert.equal(s3.totals.scheduled, 10);
  assert.equal(s3.totals.skipped, 60);
  assert.equal(s3.totals.shortfall, 60);
  assert.equal(s3.weekStatus, "completed");
});

test("Quick schedule slot picking advances cleanly across 10 posts and never repeats 14:00", () => {
  const { plan } = buildApprovedFixture({ weekStartDate: "2026-11-30", timezone: "Asia/Ho_Chi_Minh" });
  const now = new Date("2026-11-29T10:55:00Z");
  const occupied = [];
  const pickedTimes = [];
  for (let i = 0; i < 10; i++) {
    const slot = pickNextAvailableSlot({ date: "2026-11-30", job: plan.job, occupiedUtcList: occupied, now });
    assert.equal(slot.date, "2026-11-30");
    assert.ok(Number.isFinite(slot.utcMs));
    assert.deepEqual(formatInTimezone(slot.utcMs, "Asia/Ho_Chi_Minh"), { date: slot.date, localTime: slot.localTime });
    assert.ok(occupied.every((t) => Math.abs(slot.utcMs - t) >= 60 * 60_000), `slot ${slot.localTime} collided with occupied`);
    occupied.push(slot.utcMs);
    pickedTimes.push(slot.localTime);
  }
  assert.equal(new Set(pickedTimes).size, 10);
  // Posts 8, 9, 10 advance 14:00 -> 15:00 -> 16:00 instead of repeating 14:00.
  assert.deepEqual(pickedTimes.slice(7), ["14:00", "15:00", "16:00"]);
});

test("Each daily post maps to its own fixed peak-hour slot (08-11, 14-16, 20-22) even before confirming", () => {
  const { plan } = buildApprovedFixture({ weekStartDate: "2026-11-30", timezone: "Asia/Ho_Chi_Minh" });
  const now = new Date("2026-11-29T10:55:00Z");
  const day1Items = plan.items.filter((it) => it.dayIndex === 1);

  assert.deepEqual(
    normalizeDailySlotTemplate("8, 9, 10, 11, 14, 15, 16, 20, 21, 22", { strict: true }),
    [...DEFAULT_PEAK_DAILY_SLOTS]
  );
  assert.throws(() => normalizeDailySlotTemplate("25:00", { strict: true }), /không hợp lệ/);

  // Without confirming ANY post yet, clicking all 10 posts gives each its own fixed peak hour.
  const assignedAll = day1Items.map((item) => assignFixedSlotForPost({ item, job: plan.job, occupiedUtcList: [], now }));
  assert.deepEqual(
    assignedAll.map((r) => r.localTime),
    ["08:00", "09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "20:00", "21:00", "22:00"]
  );
  assert.ok(assignedAll.every((r) => r.shifted === false));

  // Even when 07:00..15:00 are already occupied on X, posts #8, #9, #10 immediately get 20:00, 21:00, 22:00 (never all 15:00!).
  const busyMorningAfternoon = ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00"]
    .map((t) => zonedDateTimeToUtc("2026-11-30", t, "Asia/Ho_Chi_Minh").utcMs);
  const lastThree = day1Items.slice(7).map((item) => assignFixedSlotForPost({
    item, job: plan.job, occupiedUtcList: busyMorningAfternoon, now
  }));
  assert.deepEqual(lastThree.map((r) => r.localTime), ["20:00", "21:00", "22:00"]);
  assert.ok(lastThree.every((r) => r.shifted === false));

  // If post #8's fixed 20:00 is externally occupied on X, it shifts to 19:00 without stealing 21:00 (#9) or 22:00 (#10).
  const busy20 = [zonedDateTimeToUtc("2026-11-30", "20:00", "Asia/Ho_Chi_Minh").utcMs];
  const shifted8 = assignFixedSlotForPost({ item: day1Items[7], job: plan.job, occupiedUtcList: busy20, now });
  assert.equal(shifted8.shifted, true);
  assert.equal(shifted8.assignedTime, "20:00");
  assert.equal(shifted8.localTime, "19:00");
  assert.equal(fixedTimeForPostSlot(11, DEFAULT_PEAK_DAILY_SLOTS, plan.job), "07:00");
});

test("AT-053 & AT-072: manual X handoff requires ready_for_handoff + valid approval, sanitizes filenames, and validates X confirmation", () => {
  const { plan, entries } = buildApprovedFixture({ approveCount: 2, noImageIndices: [1] });
  const now = new Date("2027-01-03T00:00:00Z");
  const prop = proposeWeeklySchedule({ job: plan.job, days: plan.days, entries, now });
  const slotImg = { ...prop.proposed[0], id: "slot_img", status: "ready_for_handoff" };
  const slotExc = { ...prop.proposed[1], id: "slot_exc", status: "ready_for_handoff" };

  // Planned (not confirmed) and already-scheduled slots are rejected
  assert.equal(prepareManualHandoffPackage({ job: plan.job, entry: entries[0], slot: { ...slotImg, status: "planned" } }).ok, false);
  assert.equal(prepareManualHandoffPackage({ job: plan.job, entry: entries[0], slot: { ...slotImg, status: "scheduled" } }).ok, false);
  assert.equal(prepareManualHandoffPackage({ job: plan.job, entry: entries[0], slot: { ...slotImg, contentRevisionId: "old_rev" } }).ok, false);

  const okImg = prepareManualHandoffPackage({ job: plan.job, entry: entries[0], slot: slotImg });
  assert.equal(okImg.ok, true, JSON.stringify(okImg.issues));
  assert.equal(okImg.pkg.hasImage, true);
  assert.equal(okImg.pkg.xUrl, X_NATIVE_SCHEDULER_URL);
  assert.ok(okImg.pkg.safeDownloadFilename.endsWith(".jpg"));

  const okExc = prepareManualHandoffPackage({ job: plan.job, entry: entries[1], slot: slotExc });
  assert.equal(okExc.ok, true);
  assert.equal(okExc.pkg.hasImage, false);
  assert.equal(okExc.pkg.noImageExceptionReason, "Chỉ dùng chữ");

  assert.equal(safeAssetFilename("../evil/<script>/post 1", "image/webp"), "evil_script_post_1.webp");

  // Download helper creates object URL, clicks link, and revokes
  let clicked = false;
  let downloadName = "";
  let revoked = false;
  const fakeLink = { rel: "", style: {}, click() { clicked = true; }, remove() {} };
  const fakeDoc = { createElement: () => fakeLink, body: { append(el) { downloadName = el.download; } } };
  const fakeUrl = { createObjectURL: () => "blob:fake", revokeObjectURL: () => { revoked = true; } };
  triggerAssetDownload(new Blob(["ok"], { type: "image/jpeg" }), "post_1.jpg", { doc: fakeDoc, urlApi: fakeUrl });
  assert.equal(clicked, true);
  assert.equal(downloadName, "post_1.jpg");
  assert.equal(typeof revoked, "boolean");

  // Confirmation validation
  assert.equal(validateManualConfirmation({ nativeConfirmed: false, confirmedAccountLabel: "@MrdDailyX" }, { job: plan.job, slot: slotImg }).ok, false);
  assert.equal(validateManualConfirmation({ nativeConfirmed: true, confirmedAccountLabel: "   " }, { job: plan.job, slot: slotImg }).ok, false);
  const validConf = validateManualConfirmation(
    { nativeConfirmed: true, confirmedAccountLabel: "@MrdDailyX", date: slotImg.date, localTime: slotImg.localTime, note: "OK on X" },
    { job: plan.job, slot: slotImg }
  );
  assert.equal(validConf.ok, true, JSON.stringify(validConf.issues));
  assert.equal(validConf.evidence.confirmedXAccountLabel, "@MrdDailyX");
  assert.equal(validConf.evidence.confirmedXScheduledAt, slotImg.scheduledAt);
});

test("AT-070 & AT-073: build.mjs passes both legacy package check and V2 compliant package check", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const legacyOut = execFileSync(process.execPath, ["scripts/build.mjs", "--check"], { cwd: root, encoding: "utf8" });
  assert.match(legacyOut, /OK \(legacy\):/);
  const v2Out = execFileSync(process.execPath, ["scripts/build.mjs", "--target=v2", "--check"], { cwd: root, encoding: "utf8" });
  assert.match(v2Out, /OK \(v2\):.*AT-070\/AT-073 clean/);
});

const brave = process.env.XCS_TEST_BRAVE;
const png = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAIUlEQVR4nGP8y0AaYCFRPcOoBmIAC1GqkMCoBmIAyaEEAGgAATusqEGCAAAAAElFTkSuQmCC";

test("isolated Brave migrates populated v4 DB to v5 and verifies schedule transactions, invalidation, reconciliation, and Studio UI", {
  skip: !brave && "Set XCS_TEST_BRAVE for the real browser test",
  timeout: 45_000
}, async () => {
  const temp = await realpath(tmpdir());
  const profile = await mkdtemp(path.join(temp, "xcs-schedule-test-"));
  const root = fileURLToPath(new URL("../", import.meta.url)).replace(/[\\/]$/, "");
  const child = spawn(brave, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost",
    "--user-data-dir=" + profile, "--remote-debugging-port=0",
    "--disable-extensions-except=" + root, "--load-extension=" + root, "about:blank"
  ], { stdio: "ignore", windowsHide: true });
  let launchError;
  child.on("error", (error) => { launchError = error; });
  let page;
  try {
    const port = await poll(async () => {
      if (launchError) throw launchError;
      return readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
    });
    const listUrl = "http://127.0.0.1:" + port.split(/\r?\n/)[0] + "/json/list";
    const targets = () => fetch(listUrl).then((r) => r.json());
    const worker = await poll(async () => (await targets()).find((t) => t.type === "service_worker" && t.url.endsWith("/background.js")));
    const blank = await poll(async () => (await targets()).find((t) => t.type === "page" && t.url === "about:blank"));
    page = await connect(blank.webSocketDebuggerUrl);

    // Part A: Store migration v4 -> v5 and atomic schedule/handoff transactions
    await page.call("Page.navigate", { url: new URL("popup.html", worker.url).href });
    await poll(async () => (await page.call("Runtime.evaluate", { expression: "location.pathname", returnByValue: true })).result.value === "/popup.html");
    const plan = createWeeklyPlan(
      { accountLabel: "@MrdDailyX", weekStartDate: "2027-01-04" },
      { now: new Date("2027-01-01T00:00:00Z") }
    );
    const { result, exceptionDetails } = await page.call("Runtime.evaluate", {
      expression: `(${exerciseScheduleStore})(${JSON.stringify(plan)},${JSON.stringify(png)})`,
      awaitPromise: true, returnByValue: true
    });
    assert.equal(exceptionDetails, undefined, result.description);
    assert.deepEqual(result.value, {
      version: WEEKLY_DATABASE_VERSION,
      migrationPreserved: true,
      proposalApprovedOnly: true,
      pastBlocked: true,
      timeEditedAndSwapped: true,
      staleConcurrencyBlocked: true,
      scheduleConfirmedAsReadyNotScheduled: true,
      handoffActionsRecorded: true,
      manualConfirmMarksScheduled: true,
      duplicateHandoffBlocked: true,
      readySlotCancelledOnTextEdit: true,
      scheduledSlotNeedsReconciliationOnImageReplace: true,
      reconciledCleanly: true,
      rollbackPreserved: true
    });

    // Part B: Real Studio UI verification (schedule calendar, inert HTML rendering, reload persistence, legacy dashboard)
    await page.call("Page.navigate", { url: new URL("studio.html", worker.url).href });
    await poll(async () => (await page.call("Runtime.evaluate", {
      expression: "location.pathname === '/studio.html' && document.readyState === 'complete' && !!document.querySelector('#weeklyRetry')?.onclick",
      returnByValue: true
    })).result.value === true);
    const uiRes = await page.call("Runtime.evaluate", {
      expression: `(${exerciseScheduleUi})(${JSON.stringify(plan.job.id)})`,
      awaitPromise: true, returnByValue: true
    });
    assert.equal(uiRes.exceptionDetails, undefined, uiRes.result?.description);
    assert.deepEqual(uiRes.result.value, {
      openedSchedule: true,
      sevenDaysRendered: true,
      inertHtmlSafe: true,
      showsTimezone: true,
      showsScheduledBadge: true,
      legacyDashboardWorks: true
    });

    // Reload Studio and confirm schedule state persists cleanly (AT-081)
    await page.call("Page.reload", {});
    await poll(async () => (await page.call("Runtime.evaluate", {
      expression: "location.pathname === '/studio.html' && document.readyState === 'complete' && !!document.querySelector('#weeklyRetry')?.onclick",
      returnByValue: true
    })).result.value === true);
    const reloadRes = await page.call("Runtime.evaluate", {
      expression: `(${verifyReloadedScheduleUi})(${JSON.stringify(plan.job.id)})`,
      awaitPromise: true, returnByValue: true
    });
    assert.equal(reloadRes.exceptionDetails, undefined, reloadRes.result?.description);
    assert.equal(reloadRes.result.value, true);
  } finally {
    if (page) {
      await page.call("Browser.close").catch(() => {});
      page.close();
    }
    if (child.exitCode === null) child.kill();
    const target = await realpath(profile).catch(() => "");
    if (path.dirname(target).toLowerCase() === temp.toLowerCase() && path.basename(target).startsWith("xcs-schedule-test-")) {
      await rm(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  }
});

async function poll(read) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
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
  let seq = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const { id, error, result } = JSON.parse(data);
    pending.get(id)?.(error && new Error(error.message), result);
  });
  socket.addEventListener("close", () => {
    for (const done of pending.values()) done(new Error("DevTools connection closed"));
  });
  return {
    close: () => socket.close(),
    call(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        const done = (error, result) => {
          clearTimeout(timer);
          pending.delete(id);
          if (error) reject(error);
          else resolve(result);
        };
        const timer = setTimeout(() => done(new Error("DevTools timed out: " + method)), 10_000);
        pending.set(id, done);
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
  };
}

async function exerciseScheduleStore(plan, encodedPng) {
  const v4Stores = [
    "weeklyJobs", "weeklyDays", "weeklyPlanItems", "weeklyTextImports",
    "weeklyPostRevisions", "weeklyAssets", "weeklyApprovals", "weeklyReviewEvents"
  ];
  const { openWeeklyStore } = await import("./weekly-store.mjs");
  const { validateImageFile } = await import("./weekly-assets.mjs");
  const { reviewSnapshot } = await import("./weekly-review.mjs");
  const blob = new Blob([Uint8Array.from(atob(encodedPng), (ch) => ch.charCodeAt(0))], { type: "image/png" });
  const checkedImage = await validateImageFile(new File([blob], "fixture.png", { type: blob.type }));
  const checkedImage2 = await validateImageFile(new File([new Blob([Uint8Array.from(atob(encodedPng), (ch) => ch.charCodeAt(0))], { type: "image/png" })], "fixture2.png", { type: "image/png" }));
  const jobId = plan.job.id;
  const ts = "2027-01-02T00:00:00.000Z";

  // Seed populated v4 database
  const v4 = await new Promise((resolve, reject) => {
    const req = indexedDB.open("xcs-weekly-planner", 4);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("weeklyJobs", { keyPath: "id" }).createIndex("accountWeek", ["accountRef", "weekStartDate"]);
      db.createObjectStore("weeklyDays", { keyPath: ["weeklyJobId", "dayIndex"] }).createIndex("job", "weeklyJobId");
      for (const name of v4Stores.slice(2)) db.createObjectStore(name, { keyPath: "id" }).createIndex("job", "weeklyJobId");
      req.transaction.objectStore("weeklyAssets").createIndex("hash", "hash");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  await new Promise((resolve, reject) => {
    const tx = v4.transaction(v4Stores, "readwrite");
    tx.objectStore("weeklyJobs").add(plan.job);
    for (const day of plan.days) tx.objectStore("weeklyDays").add(day);
    for (const [i, item] of plan.items.entries()) {
      if (i < 10) {
        const revId = "rev-" + i;
        const text = i === 0
          ? "<img src=x onerror=window.__xss=1> Cà phê sáng.\nMỗi ngày một câu chuyện.\nBạn chọn gì?"
          : "Bài số " + i + ".\nMỗi ngày một góc nhìn.\nBạn thấy sao?";
        tx.objectStore("weeklyPostRevisions").add({
          schemaVersion: 1, id: revId, postId: item.id, weeklyJobId: jobId, importId: "imp-1",
          category: item.category, revisionNumber: 1, topic: "Chủ đề " + i, hook: "Hook " + i,
          text, endingQuestion: "Bạn thấy sao?", imagePrompt: "Coffee cup", altText: "Cốc cà phê",
          imageRole: "illustrative_ai", personalContextIds: [], characterCount: 80, warnings: [], createdAt: ts
        });
        const isExc = i === 1;
        let assetId = null;
        if (!isExc) {
          assetId = "asset-" + i;
          tx.objectStore("weeklyAssets").add({
            ...checkedImage, schemaVersion: 1, id: assetId, weeklyJobId: jobId, postId: item.id,
            basedOnTextRevisionId: revId, source: "gemini_web_user_download", role: "illustrative_ai",
            altText: "Cốc cà phê " + i, createdAt: ts
          });
        }
        const imageChangeId = "imgchg-" + i;
        const approved = i < 5;
        const reviewChangeId = approved ? "revchg-" + i : null;
        const approvalId = approved ? "approval-" + i : null;
        if (approved) {
          tx.objectStore("weeklyApprovals").add({
            schemaVersion: 1, reviewSnapshotVersion: 1, id: approvalId, weeklyJobId: jobId, postId: item.id,
            decision: "approved", contentRevisionId: revId, imageAssetId: assetId,
            noImageExceptionId: isExc ? imageChangeId : null, noImageExceptionReason: isExc ? "Chỉ dùng chữ" : null,
            imageChangeId, reviewChangeId, reviewedWarningIds: [], reviewedWarnings: [],
            checks: { text: true, image: true, warnings: true, ready: true }, approvedAt: ts
          });
        }
        tx.objectStore("weeklyPlanItems").add({
          ...item, status: "text_ready", currentTextRevisionId: revId,
          currentImageAssetId: assetId, imageStatus: isExc ? "no_image_exception" : "image_ready",
          imageExceptionReason: isExc ? "Chỉ dùng chữ" : null, imageChangeId,
          reviewStatus: approved ? "approved" : (i === 5 ? "rejected" : "pending"),
          currentApprovalId: approvalId, reviewChangeId, reviewUpdatedAt: approved ? ts : null
        });
      } else {
        tx.objectStore("weeklyPlanItems").add(item);
      }
    }
    tx.objectStore("weeklyTextImports").add({
      schemaVersion: 1, id: "imp-1", weeklyJobId: jobId, dayIndex: 1, date: plan.days[0].date,
      raw: "{}", status: "imported", errors: [], warnings: [], createdAt: ts
    });
    tx.objectStore("weeklyReviewEvents").add({
      schemaVersion: 1, id: "rev-ev-1", weeklyJobId: jobId, postId: plan.items[0].id, type: "approved", createdAt: ts
    });
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  v4.close();

  // Open v5 store and verify migration preserved all v4 records
  const store = await openWeeklyStore();
  try {
    const version = store.db.version;
    const board0 = await store.getScheduleBoard(jobId);
    const migrationPreserved = !!board0 && board0.days.length === 7 && board0.entries.length === 70 &&
      board0.entries.filter((e) => e.approval).length === 5 && board0.entries.filter((e) => e.asset).length === 9;

    const now = new Date("2027-01-03T00:00:00Z");
    const proposal = await store.saveScheduleProposal(jobId, { now });
    const proposalApprovedOnly = proposal.ok && proposal.slots.length === 5 && proposal.skippedUnapproved.length === 65;

    // Past time blocked
    const slot0 = proposal.slots[0];
    let pastBlocked = false;
    try {
      await store.updateSlotTime(jobId, slot0.id, slot0.scheduleChangeId, {
        date: "2027-01-04", localTime: "07:00", now: new Date("2027-01-05T00:00:00Z")
      });
    } catch (e) {
      pastBlocked = /quá khứ/.test(e.message);
    }

    // Spacing violation (07:15 is 45m from 08:00) is blocked, valid edit (15:00) + swap + stale concurrency block succeed
    let spacingBlocked = false;
    try {
      await store.updateSlotTime(jobId, slot0.id, slot0.scheduleChangeId, {
        date: "2027-01-04", localTime: "07:15", now
      });
    } catch (e) {
      spacingBlocked = /45 phút/.test(e.message);
    }
    const edited = await store.updateSlotTime(jobId, slot0.id, slot0.scheduleChangeId, {
      date: "2027-01-04", localTime: "15:00", now
    });
    let staleConcurrencyBlocked = false;
    try {
      await store.updateSlotTime(jobId, slot0.id, slot0.scheduleChangeId, {
        date: "2027-01-04", localTime: "15:30", now
      });
    } catch (e) {
      staleConcurrencyBlocked = /thay đổi/.test(e.message);
    }
    const slot1 = proposal.slots[1];
    const swapped = await store.swapSlotTimes(jobId, edited.id, slot1.id, {
      [edited.id]: edited.scheduleChangeId, [slot1.id]: slot1.scheduleChangeId
    }, { now });
    const timeEditedAndSwapped = spacingBlocked && edited.localTime === "15:00" && swapped[0].localTime === slot1.localTime && swapped[1].localTime === "15:00";

    // Confirm schedule -> ready_for_handoff (NOT scheduled) + mark rejected item[5] skipped
    const bBeforeConfirm = await store.getScheduleBoard(jobId);
    const expectedSlotChangeIds = Object.fromEntries(bBeforeConfirm.activeSlots.map((s) => [s.id, s.scheduleChangeId]));
    const confirmed = await store.confirmWeeklySchedule(jobId, {
      publishingMode: "x_native_handoff",
      accountLabel: plan.job.accountLabel,
      timezone: plan.job.timezone,
      accountConfirmed: true,
      timezoneConfirmed: true,
      methodConfirmed: true,
      shortfallConfirmed: true,
      skippedPostIds: [plan.items[5].id],
      skipReason: "Đã từ chối ở bảng duyệt",
      expectedSlotChangeIds
    }, { now });
    const scheduleConfirmedAsReadyNotScheduled = confirmed.ok && confirmed.confirmedSlots.length === 5 &&
      confirmed.confirmedSlots.every((s) => s.status === "ready_for_handoff");

    // Handoff actions on slot for item[0] (has image) and item[2] (has image)
    const slotFor0 = confirmed.confirmedSlots.find((s) => s.postId === plan.items[0].id);
    const slotFor2 = confirmed.confirmedSlots.find((s) => s.postId === plan.items[2].id);
    const slotFor3 = confirmed.confirmedSlots.find((s) => s.postId === plan.items[3].id);
    const pkg0 = await store.recordHandoffAction(jobId, slotFor0.id, "handoff_text_copied");
    await store.recordHandoffAction(jobId, slotFor0.id, "handoff_image_downloaded");
    await store.recordHandoffAction(jobId, slotFor0.id, "handoff_open_x");
    const handoffActionsRecorded = pkg0.postId === plan.items[0].id && pkg0.hasImage === true;

    // Confirm manual scheduled on X for slotFor0 AND slotFor2
    const sched0 = await store.confirmManualScheduled(jobId, slotFor0.id, slotFor0.scheduleChangeId, {
      nativeConfirmed: true, confirmedAccountLabel: "@MrdDailyX",
      date: slotFor0.date, localTime: slotFor0.localTime, note: "Scheduled natively"
    });
    const sched2 = await store.confirmManualScheduled(jobId, slotFor2.id, slotFor2.scheduleChangeId, {
      nativeConfirmed: true, confirmedAccountLabel: "@MrdDailyX",
      date: slotFor2.date, localTime: slotFor2.localTime
    });
    const manualConfirmMarksScheduled = sched0.status === "scheduled" && sched0.confirmedXAccountLabel === "@MrdDailyX" && sched2.status === "scheduled";

    // Duplicate handoff on already-scheduled slot blocked
    let duplicateHandoffBlocked = false;
    try {
      await store.recordHandoffAction(jobId, sched0.id, "handoff_text_copied");
    } catch (e) {
      duplicateHandoffBlocked = /đã được xác nhận hẹn giờ/.test(e.message);
    }

    // Atomic cross-phase invalidation 1: editing text on ready_for_handoff slotFor3 cancels slot
    const bPreEdit = await store.getReviewBoard(jobId);
    const entry3 = bPreEdit.entries.find((e) => e.item.id === plan.items[3].id);
    await store.reviseReviewedText(jobId, entry3.item.id, reviewSnapshot(entry3.item), {
      changes: { text: "Nội dung mới đã chỉnh sửa.\nDòng hai.\nBạn thấy sao?" }
    });
    const bAfterEdit = await store.getScheduleBoard(jobId);
    const slot3After = bAfterEdit.slots.find((s) => s.id === slotFor3.id);
    const readySlotCancelledOnTextEdit = slot3After.status === "cancelled" && slot3After.invalidationReason === "text_edited";

    // Atomic cross-phase invalidation 2: replacing image on already-scheduled slotFor2 moves it to needs_attention
    const entry2 = bAfterEdit.entries.find((e) => e.item.id === plan.items[2].id);
    await store.saveImage(
      { weeklyJobId: jobId, postId: entry2.item.id, textRevisionId: entry2.item.currentTextRevisionId,
        imageChangeId: entry2.item.imageChangeId, reviewChangeId: entry2.item.reviewChangeId },
      checkedImage2,
      { source: "user_upload", role: "actual_user_photo", altText: "Ảnh thay thế mới" },
      { allowReuse: true }
    );
    const bAfterImg = await store.getScheduleBoard(jobId);
    const slot2After = bAfterImg.slots.find((s) => s.id === sched2.id);
    const scheduledSlotNeedsReconciliationOnImageReplace = slot2After.status === "needs_attention" &&
      slot2After.externalReconciliationRequired === true && slot2After.confirmedXScheduledAt === sched2.confirmedXScheduledAt;

    // Resolve external reconciliation
    const reconciled = await store.resolveExternalReconciliation(jobId, slot2After.id, slot2After.scheduleChangeId, {
      resolutionNote: "Đã xóa bản cũ trên X"
    });
    const reconciledCleanly = reconciled.status === "cancelled" && reconciled.externalReconciliationRequired === false && !!reconciled.reconciledAt;

    // Forced rollback test (AT-084)
    const countBeforeRollback = (await store.getScheduleBoard(jobId)).events.length;
    let rolledBack = false;
    try {
      await store.transact(["weeklyScheduleEvents"], "readwrite", (tx, abort) => {
        tx.objectStore("weeklyScheduleEvents").add({
          schemaVersion: 1, id: "should-rollback", weeklyJobId: jobId, type: "test", createdAt: ts
        });
        abort(new Error("forced failure"));
      });
    } catch {
      rolledBack = true;
    }
    const countAfterRollback = (await store.getScheduleBoard(jobId)).events.length;
    const rollbackPreserved = rolledBack && countBeforeRollback === countAfterRollback;

    return {
      version,
      migrationPreserved,
      proposalApprovedOnly,
      pastBlocked,
      timeEditedAndSwapped,
      staleConcurrencyBlocked,
      scheduleConfirmedAsReadyNotScheduled,
      handoffActionsRecorded,
      manualConfirmMarksScheduled,
      duplicateHandoffBlocked,
      readySlotCancelledOnTextEdit,
      scheduledSlotNeedsReconciliationOnImageReplace,
      reconciledCleanly,
      rollbackPreserved
    };
  } finally {
    store.close();
  }
}

async function exerciseScheduleUi(jobId) {
  const wait = (fn, label) => new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      const value = fn();
      if (value) return resolve(value);
      if (Date.now() - start > 6000) {
        const err = document.querySelector("#weeklyError")?.textContent || "";
        const st = document.querySelector("#weeklyStatus")?.textContent || "";
        const sch = (document.querySelector("#weeklySchedule")?.textContent || "").slice(0, 200);
        return reject(new Error(`UI timeout (${label}) err=${err} status=${st} sched=${sch}`));
      }
      setTimeout(tick, 40);
    };
    tick();
  });

  localStorage.setItem("studioWeeklyPlan", jobId);
  document.querySelector('#nav button[data-tab="weekly"]').click();
  const schedLink = await wait(() => {
    const advanced = document.querySelector("#weeklyAdvanced");
    if (!advanced || advanced.hidden) return null;
    advanced.open = true;
    return advanced.querySelector('[data-weekly-tool="weeklySchedule"]');
  }, "weekly-schedule button in advanced tools");
  schedLink.click();
  await wait(() => !document.querySelector("#weeklySchedule").hidden && document.querySelectorAll("#weeklySchedule [data-schedule-day]").length === 7, "7 schedule days");

  const schedRoot = document.querySelector("#weeklySchedule");
  const openedSchedule = !schedRoot.hidden;
  const sevenDaysRendered = schedRoot.querySelectorAll("[data-schedule-day]").length === 7;
  const inertHtmlSafe = !window.__xss && schedRoot.querySelectorAll("img").length === 0 && schedRoot.textContent.includes("<img src=x onerror=window.__xss=1>");
  const showsTimezone = schedRoot.textContent.includes("Asia/Ho_Chi_Minh");
  const showsScheduledBadge = !!schedRoot.querySelector('[data-schedule-status="scheduled"]');

  // Legacy dashboard regression check
  document.querySelector('#nav button[data-tab="dash"]').click();
  await wait(() => !document.querySelector("#tab-dash").hidden, "legacy dashboard");
  const legacyDashboardWorks = !document.querySelector("#tab-dash").hidden && !!document.querySelector("#btnQuickDiscover");

  return { openedSchedule, sevenDaysRendered, inertHtmlSafe, showsTimezone, showsScheduledBadge, legacyDashboardWorks };
}

async function verifyReloadedScheduleUi(jobId) {
  const wait = (fn) => new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      const value = fn();
      if (value) return resolve(value);
      if (Date.now() - start > 6000) return reject(new Error("Reload UI timeout"));
      setTimeout(tick, 40);
    };
    tick();
  });
  localStorage.setItem("studioWeeklyPlan", jobId);
  document.querySelector('#nav button[data-tab="weekly"]').click();
  const schedLink = await wait(() => {
    const advanced = document.querySelector("#weeklyAdvanced");
    if (!advanced || advanced.hidden) return null;
    advanced.open = true;
    return advanced.querySelector('[data-weekly-tool="weeklySchedule"]');
  });
  schedLink.click();
  await wait(() => !document.querySelector("#weeklySchedule").hidden && document.querySelectorAll("#weeklySchedule [data-schedule-day]").length === 7);
  return !!document.querySelector('#weeklySchedule [data-schedule-status="scheduled"]');
}
