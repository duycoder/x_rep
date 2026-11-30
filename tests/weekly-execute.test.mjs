import assert from "node:assert/strict";
import test from "node:test";
import { calendarTime, generateWeeklyText, previewWeeklyRewrite, saveWeeklyRewrite, weeklyHours } from "../weekly-execute.mjs";
import { createWeeklyPlan } from "../weekly-planner.mjs";
import { parseTimeMinutes } from "../weekly-schedule.mjs";

const config = { openaiKey: "fixture-key", openaiModel: "fixture-model" };
const plan = (targetPostsPerDay = 10) => createWeeklyPlan({ accountLabel: "@test", weekStartDate: "2026-11-30", targetPostsPerDay });

test("weekly calendar uses configured hours when possible and enforces daily spacing", () => {
  const { job, items } = plan();
  const times = weeklyHours(job);
  assert.deepEqual(times, ["08:00", "09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "20:00", "21:00", "22:00"]);
  const custom = ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];
  assert.deepEqual(weeklyHours(job, custom), custom);
  const longer = weeklyHours(plan(11).job).map(parseTimeMinutes);
  assert.equal(longer.length, 11);
  assert.ok(longer.slice(1).every((value, i) => value - longer[i] >= 60));
  assert.throws(() => weeklyHours(plan(20).job), /quá ngắn/);
  assert.equal(calendarTime(job, items[0]).time, "08:00");
  assert.equal(calendarTime(job, items[0], { date: "2026-12-01", localTime: "17:00", scheduledUtcMs: 123 }).utcMs, 123);
});

function fixture() {
  const state = { ...plan(), revisions: [] };
  const requests = [];
  const writes = [];
  const store = {
    async getTextState() { return structuredClone(state); },
    async importText(input) {
      writes.push(input);
      const { posts } = JSON.parse(input.raw);
      const changedPostIds = [];
      for (const row of posts) {
        const item = state.items.find(({ id }) => id === row.post_id);
        const existing = state.revisions.find(({ id }) => id === item.currentTextRevisionId);
        if (existing?.text === row.text) continue;
        const id = crypto.randomUUID();
        item.currentTextRevisionId = id;
        changedPostIds.push(item.id);
        state.revisions.push({ id, postId: item.id, category: item.category, topic: row.topic, hook: row.hook, text: row.text,
          endingQuestion: row.ending_question, personalContextIds: row.personal_context_ids,
          imagePrompt: row.image_prompt, imageRole: row.image_role, altText: row.alt_text });
      }
      return { status: "imported", changedPostIds };
    }
  };
  const request = async (url, { body }) => {
    const input = JSON.parse(body);
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(input.store, false);
    const pack = JSON.parse(input.input.slice(input.input.indexOf("\n{") + 1, input.input.indexOf("\n\nGiờ dự kiến")));
    requests.push({ input, pack });
    const posts = pack.plan_items.map(({ post_id, category, topic_suggestion }, i) => ({
      post_id, category, topic: topic_suggestion, hook: "Mở bài",
      text: `Góc nhìn ${pack.day_index}/${i}\n${input.input.includes("Viết lại đúng bài này") ? "Một bản mới." : "Một ý tưởng đời thường."}\nBạn thấy thế nào?`,
      ending_question: "Bạn thấy thế nào?", personal_context_ids: [],
      image_prompt: "Detailed photo of a cup and table in natural window light", image_role: "illustrative_ai", alt_text: "Một chiếc cốc"
    }));
    return { ok: true, json: async () => ({ status: "completed", output: [{ content: [{ type: "output_text", text: JSON.stringify({ posts }) }] }] }) };
  };
  return { state, store, request, requests, writes };
}

test("execution produces a complete week and resumes without overwriting saved drafts", async () => {
  const { state, store, requests, writes, request } = fixture();
  const args = { store, jobId: state.job.id, settings: config, request };
  for (const { dayIndex } of state.days) assert.equal(await generateWeeklyText({ ...args, dayIndex }), 10);
  assert.equal(state.revisions.length, 70);
  const totals = state.revisions.reduce((counts, { category }) => ((counts[category] = (counts[category] || 0) + 1), counts), {});
  assert.deepEqual(totals, { relatable_honest: 35, food_everyday_humor: 21, mindset_question: 14 });
  assert.equal(await generateWeeklyText({ ...args, dayIndex: 1 }), 0);
  assert.equal(requests.length, 7);
  assert.equal(writes.length, 7);
  assert.match(requests[0].input.input, /"local_time":"08:00"/);
});

test("rewriting passes purpose, audience and emoji and updates only the selected post", async () => {
  const { state, store, request, requests, writes } = fixture();
  const args = { store, jobId: state.job.id, dayIndex: 1, settings: config, request };
  await generateWeeklyText(args);
  const [first, second] = state.items;
  const otherRevision = second.currentTextRevisionId;
  const rewrite = { postId: first.id, textRevisionId: first.currentTextRevisionId,
    purpose: "Gợi thảo luận", audience: "Người mới", emoji: "Không dùng" };
  assert.equal(await generateWeeklyText({ ...args, rewrite }), 1);
  assert.notEqual(first.currentTextRevisionId, rewrite.textRevisionId);
  assert.equal(second.currentTextRevisionId, otherRevision);
  assert.deepEqual(requests.at(-1).pack.plan_items.map(({ post_id }) => post_id), [first.id]);
  assert.match(requests.at(-1).input.input, /Gợi thảo luận.*Người mới.*Không dùng/);
  await assert.rejects(generateWeeklyText({ ...args, rewrite }), /Bài đã thay đổi/);
  assert.equal(writes.length, 2);
});

test("API errors leave the day untouched", async () => {
  const { state, store, writes } = fixture();
  await assert.rejects(generateWeeklyText({ store, jobId: state.job.id, dayIndex: 1, settings: config,
    request: async () => ({ ok: false, status: 429 }) }), /429/);
  assert.deepEqual(writes, []);
});

test("Facebook-style rewrite offers variants before saving the selected version", async () => {
  const { state, store, request, writes } = fixture();
  await generateWeeklyText({ store, jobId: state.job.id, dayIndex: 1, settings: config, request });
  const [item, nextItem] = state.items;
  const snapshot = { postId: item.id, dayIndex: 1, textRevisionId: item.currentTextRevisionId, reviewChangeId: null };
  const untouched = nextItem.currentTextRevisionId;
  const audiences = { id: "uk", label: "Anh / Úc", lang: "tiếng Anh kiểu Anh" };
  const options = { goals: [{ id: "talk", label: "Bắt đầu cuộc trò chuyện", guidance: "Câu hỏi mở" }],
    audience: audiences, note: "Người mới chơi X", emoji: "Không dùng" };
  const previewArgs = { store, jobId: state.job.id, snapshot, options, settings: config };
  const requestVariants = async (_url, { body }) => {
    const input = JSON.parse(JSON.parse(body).input);
    assert.deepEqual(input.audience, audiences);
    assert.equal(input.note, options.note);
    assert.equal(input.emoji, options.emoji);
    const posts = input.goals.flatMap(({ id }) => Array.from({ length: input.versions_per_goal }, (_, index) => ({
      ...input.post, goal: id, text: `Variant ${id} ${index}\nA clear angle.\nWhat would you do?`,
      ending_question: "What would you do?"
    })));
    return { ok: true, json: async () => ({ status: "completed", output: [{ content: [{ type: "output_text", text: JSON.stringify({ posts }) }] }] }) };
  };
  const single = await previewWeeklyRewrite({ ...previewArgs, request: requestVariants });
  assert.equal(single.length, 3);
  const many = await previewWeeklyRewrite({ ...previewArgs, options: { ...options, goals: [
    ...options.goals, { id: "think", label: "Khiến người ta suy nghĩ", guidance: "Góc nhìn mới" }
  ] }, request: requestVariants });
  assert.equal(many.length, 2);
  assert.equal(writes.length, 1);
  assert.equal(await saveWeeklyRewrite({ ...previewArgs, post: single[1].post }), 1);
  assert.match(state.revisions.at(-1).text, /Variant talk 1/);
  assert.equal(nextItem.currentTextRevisionId, untouched);
  await assert.rejects(saveWeeklyRewrite({ ...previewArgs, post: single[0].post }), /đã thay đổi/);
});
