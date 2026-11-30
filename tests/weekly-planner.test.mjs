import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  allocateQuotas, CATEGORY_RATIOS, createWeeklyPlan, DEFAULT_TIMEZONE, nextMonday
} from "../weekly-planner.mjs";
import { openWeeklyStore } from "../weekly-store.mjs";

const weekStartDate = "2026-11-30";
const accountLabel = "@example";
const defaults = { accountLabel, weekStartDate };
const sum = (counts) => Object.values(counts).reduce((total, count) => total + count, 0);
const defaultCounts = { relatable_honest: 5, food_everyday_humor: 3, mindset_question: 2 };
const defaultWeeklyCounts = { relatable_honest: 35, food_everyday_humor: 21, mindset_question: 14 };
const countsFor = (items) => Object.fromEntries(Object.keys(CATEGORY_RATIOS).map((category) => [
  category, items.filter((item) => item.category === category).length
]));

test("AT-001–003: default plan creates 7 days, 70 items, and 5/3/2 per day", () => {
  const { job, days, items } = createWeeklyPlan(defaults);
  assert.equal(job.days, 7);
  assert.equal(job.status, "planning");
  assert.equal(job.targetPostsPerDay, 10);
  assert.deepEqual(job.categoryRatios, { relatable_honest: 50, food_everyday_humor: 30, mindset_question: 20 });
  assert.equal(days.length, 7);
  assert.equal(items.length, 70);
  assert.deepEqual(job.categoryCounts, defaultWeeklyCounts);
  assert.deepEqual(countsFor(items), defaultWeeklyCounts);
  for (const day of days) {
    const daily = items.filter((item) => item.dayIndex === day.dayIndex);
    assert.deepEqual(day.categoryCounts, defaultCounts);
    assert.deepEqual(countsFor(daily), defaultCounts);
    assert.ok(daily.every(({ date, status, weeklyJobId }) => date === day.date && status === "planned" && weeklyJobId === job.id));
    assert.ok(new Set(daily.map(({ topicSuggestion }) => topicSuggestion)).size > 1);
  }
  assert.equal(new Set(days.map(({ topicTheme }) => topicTheme)).size, 7);
});

test("AT-004: undersized, fractional and invalid daily targets are rejected", () => {
  for (const targetPostsPerDay of [-1, 0, 9, 10.5, NaN, Infinity, null, "10", Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => createWeeklyPlan({ ...defaults, targetPostsPerDay }), /số nguyên/);
  }
});

test("AT-005: 11 per day yields 77 items and the required 39/23/15 split", () => {
  const plan = createWeeklyPlan({ ...defaults, targetPostsPerDay: 11 });
  assert.deepEqual(plan.job.categoryCounts, { relatable_honest: 39, food_everyday_humor: 23, mindset_question: 15 });
  assert.deepEqual(countsFor(plan.items), plan.job.categoryCounts);
  for (const day of plan.days) assert.equal(plan.items.filter((item) => item.dayIndex === day.dayIndex).length, 11);
  // At 15/day the 50% and 30% categories tie for the final item.
  assert.deepEqual(allocateQuotas(15).weekly, { relatable_honest: 53, food_everyday_humor: 31, mindset_question: 21 });
});

test("higher targets preserve weekly quotas, exact daily totals and per-category balance", () => {
  for (let target = 10; target <= 250; target++) {
    const quotas = allocateQuotas(target);
    assert.deepEqual(allocateQuotas(target), quotas);
    assert.equal(quotas.daily.length, 7);
    assert.ok(quotas.daily.every((counts) => sum(counts) === target));
    assert.equal(sum(quotas.weekly), target * 7);
    for (const category of Object.keys(quotas.weekly)) {
      const perDay = quotas.daily.map((counts) => counts[category]);
      assert.equal(perDay.reduce((total, count) => total + count), quotas.weekly[category]);
      assert.ok(Math.max(...perDay) - Math.min(...perDay) <= 1);
      assert.ok(Math.abs(quotas.weekly[category] - target * 7 * CATEGORY_RATIOS[category] / 100) < 1);
    }
  }
});

test("dates require Monday and continue across year and DST boundaries", () => {
  for (const invalid of ["2026-12-01", "2026-02-30", "2026-2-2", ""]) {
    assert.throws(() => createWeeklyPlan({ ...defaults, weekStartDate: invalid }), /thứ Hai|hợp lệ/);
  }
  const yearBoundary = createWeeklyPlan({ ...defaults, weekStartDate: "2026-12-28" });
  assert.deepEqual(yearBoundary.days.map(({ date }) => date), [
    "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"
  ]);
  const dstWeek = createWeeklyPlan({ ...defaults, weekStartDate: "2026-03-02", timezone: "America/New_York" });
  assert.deepEqual(dstWeek.days.map(({ date }) => date), Array.from({ length: 7 }, (_, n) => `2026-03-0${n + 2}`));
});

test("the default is the next Monday in Vietnam regardless of host timezone", () => {
  assert.equal(DEFAULT_TIMEZONE, "Asia/Ho_Chi_Minh");
  const sunday = new Date("2026-11-29T16:59:59Z");
  const monday = new Date("2026-11-29T17:00:00Z");
  assert.equal(nextMonday(sunday), "2026-11-30");
  assert.equal(nextMonday(monday), "2026-12-07");
  assert.equal(nextMonday(monday, "America/Los_Angeles"), "2026-11-30");
  assert.equal(createWeeklyPlan({ accountLabel }, { now: sunday }).job.weekStartDate, weekStartDate);
  assert.throws(() => createWeeklyPlan({ ...defaults, timezone: "+07:00" }), /IANA/);
  assert.throws(() => createWeeklyPlan({ ...defaults, timezone: "Asia/Invalid" }), /IANA/);
  const moduleUrl = new URL("../weekly-planner.mjs", import.meta.url).href;
  const program = `import {nextMonday} from ${JSON.stringify(moduleUrl)}; console.log(nextMonday(new Date("2026-11-29T17:00:00Z")));`;
  for (const TZ of ["Pacific/Honolulu", "Pacific/Auckland"]) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", program], {
      env: { ...process.env, TZ }, encoding: "utf8"
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "2026-12-07");
  }
});

test("approved preferences are carried by the job and validated", () => {
  const { job } = createWeeklyPlan(defaults);
  assert.deepEqual(job.postingPreferences, {
    activeStart: "07:00", activeEnd: "22:00",
    preferred1Start: "07:00", preferred1End: "09:00",
    preferred2Start: "11:00", preferred2End: "13:00",
    minimumSpacingMinutes: 60
  });
  assert.equal(job.timezone, "Asia/Ho_Chi_Minh");
  for (const postingPreferences of [{ activeStart: "08:00" }, { preferred1End: "07:00" }, { activeEnd: "22:61" }, { minimumSpacingMinutes: 0 }]) {
    assert.throws(() => createWeeklyPlan({ ...defaults, postingPreferences }));
  }
  const custom = createWeeklyPlan({ ...defaults, postingPreferences: { minimumSpacingMinutes: 45 } });
  assert.equal(custom.job.postingPreferences.minimumSpacingMinutes, 45);
});

test("plan items have stable serializable IDs and separate jobs have disjoint IDs", () => {
  const plan = createWeeklyPlan({ ...defaults, accountLabel: " @Example " });
  const ids = plan.items.map(({ id }) => id);
  assert.equal(new Set(ids).size, 70);
  const reopened = JSON.parse(JSON.stringify(plan));
  assert.deepEqual(reopened.items.map(({ id }) => id), ids);
  const separate = createWeeklyPlan(defaults);
  assert.notEqual(plan.job.id, separate.job.id);
  assert.ok(separate.items.every(({ id }) => !ids.includes(id)));
  assert.equal(plan.job.accountRef, separate.job.accountRef);
  assert.throws(() => createWeeklyPlan({ ...defaults, accountLabel: "@" }), /tài khoản/);
});

test("the store reports an unavailable IndexedDB under Node", { skip: !!globalThis.indexedDB }, async () => {
  await assert.rejects(openWeeklyStore(), /IndexedDB/);
});
