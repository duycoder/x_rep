import { validateImageFile } from "./weekly-assets.mjs";
import { formatTimeMinutes, normalizeDailySlotTemplate, parseTimeMinutes, zonedDateTimeToUtc } from "./weekly-schedule.mjs";
import { buildDailyPrompt, buildMasterPrompt, prepareTextImport, TEXT_SCHEMA } from "./weekly-text.mjs";
import { getTextBatch } from "./weekly-store.mjs";

const strings = ["post_id", "category", "topic", "hook", "text", "ending_question", "image_prompt", "image_role", "alt_text"];
const postSchema = { type: "object", additionalProperties: false, required: [...strings, "personal_context_ids"],
  properties: { ...Object.fromEntries(strings.map((key) => [key, { type: "string" }])),
    personal_context_ids: { type: "array", items: { type: "string" } } } };
const outputSchema = { type: "object", additionalProperties: false, required: ["posts"], properties: {
  posts: { type: "array", items: postSchema }
} };
const rewriteSchema = { ...outputSchema, properties: { posts: { type: "array", items: {
  ...postSchema, required: [...postSchema.required, "goal"],
  properties: { ...postSchema.properties, goal: { type: "string" } }
} } } };

export function weeklyHours(job, peakSlots) {
  const { activeStart, activeEnd, minimumSpacingMinutes: gap } = job.postingPreferences;
  const count = job.targetPostsPerDay;
  const start = parseTimeMinutes(activeStart);
  const end = parseTimeMinutes(activeEnd);
  if (end - start < (count - 1) * gap) throw new Error("Khung hoạt động quá ngắn cho số bài và khoảng cách đã chọn. Hãy tạo kế hoạch với khung giờ rộng hơn hoặc khoảng cách ngắn hơn.");
  const peak = normalizeDailySlotTemplate(peakSlots).slice(0, count).map(parseTimeMinutes);
  if (peak.length === count && peak.every((time, i) => time >= start && time <= end && (!i || time - peak[i - 1] >= gap))) {
    return peak.map(formatTimeMinutes);
  }
  return Array.from({ length: count }, (_, i) => formatTimeMinutes(start + Math.floor(i * (end - start) / Math.max(1, count - 1))));
}

const responseFor = (batch, posts) => ({ schema_version: TEXT_SCHEMA, weekly_job_id: batch.job.id,
  day_index: batch.day.dayIndex, date: batch.day.date, posts });

function existingPost(item, revision) {
  return { post_id: item.id, category: item.category, topic: revision.topic, hook: revision.hook,
    text: revision.text, ending_question: revision.endingQuestion, personal_context_ids: revision.personalContextIds,
    image_prompt: revision.imagePrompt, image_role: revision.imageRole, alt_text: revision.altText };
}

async function callApi(settings, path, body, signal, request) {
  if (!settings.openaiKey?.trim()) throw new Error("Hãy lưu OpenAI API key trong Cài đặt trước khi thực thi.");
  const response = await request("https://api.openai.com/v1/" + path, {
    method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + settings.openaiKey.trim() },
    body: JSON.stringify(body), signal
  });
  if (!response.ok) {
    const reasons = { 401: "Kiểm tra API key.", 403: "Kiểm tra quyền truy cập API/model.", 429: "Kiểm tra hạn mức hoặc số dư API." };
    throw new Error(`OpenAI trả lỗi ${response.status}. ${reasons[response.status] || "Hãy kiểm tra model đã chọn hoặc thử lại."}`);
  }
  return response.json();
}

async function requestPosts(settings, input, signal, request, schema = outputSchema, instructions = buildMasterPrompt()) {
  const response = await callApi(settings, "responses", {
    model: settings.openaiModel || "gpt-5-mini", store: false, instructions, input,
    text: { format: { type: "json_schema", name: "weekly_posts", strict: true, schema } }
  }, signal, request);
  const output = response.output?.flatMap((message) => message.content || [])
    .filter(({ type }) => type === "output_text").map(({ text }) => text).join("");
  if (!output || (response.status && response.status !== "completed")) throw new Error("OpenAI chưa trả đủ nội dung.");
  let generated;
  try { generated = JSON.parse(output).posts; } catch { throw new Error("OpenAI trả nội dung sai định dạng."); }
  if (!Array.isArray(generated)) throw new Error("OpenAI chưa trả danh sách bài.");
  return generated;
}

async function saveDailyPosts(store, batch, generated, signal) {
  const fromApi = new Map(generated.map((row) => [row.post_id, row]));
  const posts = batch.items.map((item) => fromApi.get(item.id) || existingPost(item, batch.current.get(item.id)));
  signal?.throwIfAborted();
  const attempt = await store.importText({ weeklyJobId: batch.job.id, dayIndex: batch.day.dayIndex, raw: JSON.stringify(responseFor(batch, posts)), preview: {
    contextId: batch.day.textContext?.id || null, characterLimit: batch.job.textCharacterLimit ?? null,
    revisionIds: Object.fromEntries(batch.items.map(({ id }) => [id, batch.current.get(id)?.id || null])),
    reviewChangeIds: Object.fromEntries(batch.items.map(({ id, reviewChangeId }) => [id, reviewChangeId || null]))
  } });
  if (attempt.status !== "imported") throw new Error(attempt.errors.map(({ message }) => message).join(" "));
  return attempt.changedPostIds.length;
}

export async function generateWeeklyText({ store, jobId, dayIndex, settings, rewrite, signal, request = fetch }) {
  const batch = getTextBatch(await store.getTextState(jobId), dayIndex);
  if (!batch) throw new Error("Không tìm thấy ngày trong kế hoạch.");
  const target = batch.items.filter(({ id }) => rewrite ? id === rewrite.postId : !batch.current.get(id));
  if (!target.length && !rewrite) return 0;
  const current = rewrite && batch.current.get(rewrite.postId);
  if (rewrite && (!current || !target.length)) throw new Error("Bài này chưa có văn bản để viết lại.");
  if (rewrite && current.id !== rewrite.textRevisionId) throw new Error("Bài đã thay đổi. Hãy mở lại lịch trước khi viết lại.");
  if (batch.items.some(({ id }) => !batch.current.get(id) && !target.some((item) => item.id === id))) {
    throw new Error("Hãy thực thi ngày này để điền các bài còn thiếu trước khi viết lại.");
  }
  const hours = weeklyHours(batch.job, settings.weeklyPeakSlots);
  const times = target.map(({ id, slot }) => ({ post_id: id, local_time: hours[slot - 1] }));
  const avoid = [...batch.otherPosts, ...batch.current.values()].filter((row) => row && row.postId !== rewrite?.postId)
    .map(({ topic, hook }) => ({ topic, hook }));
  const input = [
    buildDailyPrompt({ ...batch, items: target }),
    "Giờ dự kiến của các bài: " + JSON.stringify(times),
    "Các góc/hook đã dùng, tránh lặp: " + JSON.stringify(avoid),
    rewrite && ("Viết lại đúng bài này theo lựa chọn. Lựa chọn emoji của người dùng được ưu tiên hơn mặc định. Giữ nguyên dữ kiện đã xác nhận. " + JSON.stringify({
      purpose: rewrite.purpose, audience: rewrite.audience, emoji: rewrite.emoji, original: current.text
    })),
    'API yêu cầu chỉ trả đối tượng có trường "posts". Trả đúng từng post_id và category đã cho.'
  ].filter(Boolean).join("\n\n");
  const generated = await requestPosts(settings, input, signal, request);
  const check = prepareTextImport(JSON.stringify(responseFor(batch, generated)), { ...batch, items: target });
  if (check.errors.length) throw new Error(check.errors.map(({ message }) => message).join(" "));
  return saveDailyPosts(store, batch, generated, signal);
}

function rewriteBatch(state, snapshot) {
  const batch = getTextBatch(state, snapshot.dayIndex);
  const item = batch?.items.find(({ id }) => id === snapshot.postId);
  const revision = item && batch.current.get(item.id);
  if (!revision || revision.id !== snapshot.textRevisionId || (item.reviewChangeId || null) !== snapshot.reviewChangeId) {
    throw new Error("Bài đã thay đổi. Hãy mở lại lịch trước khi viết lại.");
  }
  if (batch.items.some(({ id }) => !batch.current.get(id))) throw new Error("Hãy thực thi ngày này để điền các bài còn thiếu trước khi viết lại.");
  return { batch, item, revision };
}

export async function previewWeeklyRewrite({ store, jobId, snapshot, options, settings, signal, request = fetch }) {
  const { batch, item, revision } = rewriteBatch(await store.getTextState(jobId), snapshot);
  const goals = new Map(options.goals.map((goal) => [goal.id, goal]));
  const variants = goals.size === 1 ? 3 : 1;
  if (!goals.size) throw new Error("Hãy chọn ít nhất một mục tiêu.");
  const input = JSON.stringify({
    post: existingPost(item, revision), confirmed_context: batch.day.textContext?.items || [],
    goals: [...goals.values()], versions_per_goal: variants, audience: options.audience, emoji: options.emoji,
    note: options.note, character_limit: batch.job.textCharacterLimit ?? null
  });
  const instructions = [
    "Viết lại một bài trên X theo ngôn ngữ và cách nói của khán giả được chọn. Giữ nguyên post_id và category.",
    "Tạo đúng versions_per_goal bản khác nhau cho mỗi mục tiêu; goal là ID mục tiêu. Hook rõ, nội dung khoảng 3–6 dòng, câu kết mở bắt buộc cho mindset_question.",
    "Giữ đúng mức emoji. Ưu tiên mục tiêu và ghi chú khi chúng phù hợp với bài gốc. Không bịa trải nghiệm hoặc trích ngữ cảnh dạng boundary.",
    "Chỉ dùng dữ kiện cá nhân đã xác nhận. Nếu thiếu, viết dưới dạng quan sát hay giả định. ending_question phải khớp câu cuối.",
    "Tạo image_prompt bằng tiếng Anh theo nội dung bản mới. image_role là illustrative_ai. alt_text ngắn và cùng ngôn ngữ với bài."
  ].join(" ");
  const generated = await requestPosts(settings, input, signal, request, rewriteSchema, instructions);
  const counts = new Map();
  const seen = new Set();
  const choices = generated.map(({ goal, ...post }) => {
    if (!goals.has(goal)) throw new Error("OpenAI trả bản viết lại sai mục tiêu.");
    const validation = prepareTextImport(JSON.stringify(responseFor(batch, [post])), { ...batch, items: [item] });
    if (validation.errors.length) throw new Error(validation.errors.map(({ message }) => message).join(" "));
    const normalized = post.text.trim().replace(/\s+/g, " ").toLowerCase();
    if (seen.has(normalized)) throw new Error("OpenAI trả các bản viết lại trùng nhau. Hãy thử lại.");
    seen.add(normalized);
    counts.set(goal, (counts.get(goal) || 0) + 1);
    return { post, goalLabel: goals.get(goal).label };
  });
  if ([...goals.keys()].some((goal) => counts.get(goal) !== variants)) throw new Error("OpenAI chưa trả đủ bản viết lại để chọn.");
  return choices;
}

export async function saveWeeklyRewrite({ store, jobId, snapshot, post }) {
  const { batch, item } = rewriteBatch(await store.getTextState(jobId), snapshot);
  const checked = prepareTextImport(JSON.stringify(responseFor(batch, [post])), { ...batch, items: [item] });
  if (checked.errors.length) throw new Error(checked.errors.map(({ message }) => message).join(" "));
  return saveDailyPosts(store, batch, [post]);
}

export async function generateWeeklyImage({ store, jobId, entry, settings, signal, request = fetch }) {
  const { item, revision } = entry;
  if (!revision?.imagePrompt?.trim()) throw new Error("Bài chưa có mô tả ảnh.");
  const result = await callApi(settings, "images/generations", {
    model: "gpt-image-2", prompt: revision.imagePrompt, size: "1024x1024", quality: "low", output_format: "png", n: 1
  }, signal, request);
  const encoded = result.data?.[0]?.b64_json;
  if (!encoded) throw new Error("OpenAI chưa trả ảnh.");
  const file = new File([Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))], `${item.id}.png`, { type: "image/png" });
  const image = await validateImageFile(file);
  signal?.throwIfAborted();
  const saved = await store.saveImage({ weeklyJobId: jobId, postId: item.id, textRevisionId: revision.id,
    imageChangeId: item.imageChangeId || null, reviewChangeId: item.reviewChangeId || null }, image,
  { source: "openai_api", role: "illustrative_ai", altText: revision.altText || "" });
  if (saved.status !== "imported") throw new Error("Ảnh trùng với một bài khác. Hãy tạo lại.");
}

export function calendarTime(job, item, slot, hours = weeklyHours(job)) {
  if (slot?.date && slot.localTime) return { date: slot.date, time: slot.localTime, utcMs: slot.scheduledUtcMs };
  const time = hours[item.slot - 1];
  const zoned = time && zonedDateTimeToUtc(item.date, time, job.timezone);
  return { date: item.date, time, utcMs: zoned?.ok ? zoned.utcMs : null };
}
