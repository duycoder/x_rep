export const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
export const MIN_DAILY_TARGET = 10;
export const WEEK_LENGTH = 7;
export const CATEGORY_RATIOS = Object.freeze({
  relatable_honest: 50,
  food_everyday_humor: 30,
  mindset_question: 20
});
export const DEFAULT_POSTING_PREFERENCES = Object.freeze({
  activeStart: "07:00",
  activeEnd: "22:00",
  preferred1Start: "07:00",
  preferred1End: "09:00",
  preferred2Start: "11:00",
  preferred2End: "13:00",
  minimumSpacingMinutes: 60
});

const CATEGORIES = Object.keys(CATEGORY_RATIOS);
const DAILY_TOPICS = [
  "Áp lực khi bắt đầu nghiêm túc trên X",
  "Kế hoạch ăn uống bị phá sản",
  "Vùng an toàn khi nói về tiền",
  "Thói quen buổi sáng và cà phê",
  "Cảm giác khi bài đăng ít người thấy",
  "Một bữa cơm nhà đơn giản",
  "So sánh mình với người khác trên mạng"
];
const TOPIC_ANGLES = {
  relatable_honest: ["Áp lực khi phát triển trên X", "Tiền bạc và mối quan hệ", "Đời sống tuổi 20–30"],
  food_everyday_humor: ["Món ăn làm hỏng", "Chuyện hài trong sinh hoạt", "Bữa ăn hoặc đồ uống quen thuộc"],
  mindset_question: ["Bước ra khỏi vùng an toàn", "Kỳ vọng và so sánh", "Góc nhìn về một lựa chọn đời thường"]
};

function invalidField(field, message) {
  return Object.assign(new Error(message), { field });
}

function calendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
    throw invalidField("weekStartDate", "Hãy nhập ngày bắt đầu tuần hợp lệ.");
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw invalidField("weekStartDate", "Hãy nhập ngày bắt đầu tuần hợp lệ.");
  }
  return date;
}

function validateTimeZone(timezone) {
  if (typeof timezone !== "string" || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timezone)) {
    throw invalidField("timezone", "Hãy nhập múi giờ IANA hợp lệ, ví dụ Asia/Ho_Chi_Minh.");
  }
  try {
    return new Intl.DateTimeFormat("en", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  } catch {
    throw invalidField("timezone", "Hãy nhập múi giờ IANA hợp lệ, ví dụ Asia/Ho_Chi_Minh.");
  }
}

function addCalendarDays(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().split("T")[0];
}

export function nextMonday(now = new Date(), timezone = DEFAULT_TIMEZONE) {
  const parts = Object.fromEntries(validateTimeZone(timezone).formatToParts(now).map(({ type, value }) => [type, value]));
  const today = calendarDate(`${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`);
  return addCalendarDays(today, ((8 - today.getUTCDay()) % WEEK_LENGTH) || WEEK_LENGTH);
}

export function allocateQuotas(target) {
  if (!Number.isSafeInteger(target) || target < MIN_DAILY_TARGET || !Number.isSafeInteger(target * WEEK_LENGTH)) {
    throw invalidField("targetPostsPerDay", `Số bài mỗi ngày phải là số nguyên từ ${MIN_DAILY_TARGET} trở lên.`);
  }
  const total = BigInt(target) * BigInt(WEEK_LENGTH);
  const weighted = CATEGORIES.map((category, index) => {
    const weight = total * BigInt(CATEGORY_RATIOS[category]);
    return { index, count: Number(weight / 100n), remainder: Number(weight % 100n) };
  });
  const remaining = Number(total) - weighted.reduce((sum, { count }) => sum + count, 0);
  const order = [...weighted].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  order.slice(0, remaining).forEach((entry) => entry.count++);
  const weekly = Object.fromEntries(weighted.map(({ index, count }) => [CATEGORIES[index], count]));

  const base = weighted.map(({ count }) => Math.floor(count / WEEK_LENGTH));
  const extras = weighted.map(({ count, index }) => count - base[index] * WEEK_LENGTH);
  const extrasPerDay = target - base.reduce((sum, count) => sum + count, 0);
  // Allocate at most one extra per category per day, prioritizing categories
  // that still need the most extras. Every category finishes within one slot per day.
  const daily = Array.from({ length: WEEK_LENGTH }, () => {
    const picks = extras.map((_, index) => index).sort((a, b) => extras[b] - extras[a] || a - b).slice(0, extrasPerDay);
    const counts = [...base];
    for (const index of picks) {
      counts[index]++;
      extras[index]--;
    }
    return Object.fromEntries(counts.map((count, index) => [CATEGORIES[index], count]));
  });
  return { weekly, daily };
}

function validatePostingPreferences(input = {}) {
  const preferences = { ...DEFAULT_POSTING_PREFERENCES, ...input };
  const timeFields = ["activeStart", "activeEnd", "preferred1Start", "preferred1End", "preferred2Start", "preferred2End"];
  const invalidTime = timeFields.find((key) => typeof preferences[key] !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(preferences[key]));
  if (invalidTime) {
    throw invalidField(invalidTime, "Hãy nhập giờ theo định dạng HH:mm.");
  }
  const { activeStart, activeEnd, preferred1Start, preferred1End, preferred2Start, preferred2End, minimumSpacingMinutes } = preferences;
  if (activeStart >= activeEnd) {
    throw invalidField("activeEnd", "Giờ kết thúc hoạt động phải sau giờ bắt đầu.");
  }
  if (preferred1Start < activeStart || preferred1Start >= preferred1End || preferred1End > activeEnd) {
    throw invalidField("preferred1Start", "Khung ưu tiên 1 phải có giờ bắt đầu trước giờ kết thúc và nằm trong khung hoạt động.");
  }
  if (preferred2Start < activeStart || preferred2Start >= preferred2End || preferred2End > activeEnd) {
    throw invalidField("preferred2Start", "Khung ưu tiên 2 phải có giờ bắt đầu trước giờ kết thúc và nằm trong khung hoạt động.");
  }
  if (!Number.isSafeInteger(minimumSpacingMinutes) || minimumSpacingMinutes < 1) {
    throw invalidField("minimumSpacingMinutes", "Khoảng cách giữa các bài phải là số phút nguyên dương.");
  }
  return { activeStart, activeEnd, preferred1Start, preferred1End, preferred2Start, preferred2End, minimumSpacingMinutes };
}

export function createWeeklyPlan({
  accountLabel, timezone = DEFAULT_TIMEZONE, weekStartDate,
  targetPostsPerDay = MIN_DAILY_TARGET, postingPreferences
}, { now = new Date(), makeId = () => crypto.randomUUID() } = {}) {
  const label = typeof accountLabel === "string" ? accountLabel.trim() : "";
  const accountRef = label.normalize("NFKC").replace(/^@\s*/, "").replace(/\s+/g, " ").toLowerCase();
  if (!accountRef) throw invalidField("accountLabel", "Hãy nhập nhãn hoặc tên tài khoản X.");
  validateTimeZone(timezone);
  const week = weekStartDate ?? nextMonday(now, timezone);
  const start = calendarDate(week);
  if (start.getUTCDay() !== 1) throw invalidField("weekStartDate", "Tuần phải bắt đầu vào thứ Hai.");
  calendarDate(addCalendarDays(start, WEEK_LENGTH - 1));
  const preferences = validatePostingPreferences(postingPreferences);
  const { weekly, daily } = allocateQuotas(targetPostsPerDay);
  const id = `week_${makeId()}`;
  const createdAt = now.toISOString();
  const job = {
    schemaVersion: 1, id, accountRef, accountLabel: label, weekStartDate: week, timezone, targetPostsPerDay,
    days: WEEK_LENGTH, categoryRatios: { ...CATEGORY_RATIOS }, categoryCounts: weekly,
    postingPreferences: preferences, status: "planning", createdAt, updatedAt: createdAt
  };
  const items = [];
  const days = daily.map((categoryCounts, dayOffset) => {
    const dayIndex = dayOffset + 1;
    const date = addCalendarDays(start, dayOffset);
    let slot = 0;
    for (const [category, count] of Object.entries(categoryCounts)) {
      const angles = TOPIC_ANGLES[category];
      for (let i = 0; i < count; i++) {
        items.push({
          schemaVersion: 1, id: `post_${id.slice(5)}_d${dayIndex}_${++slot}`, weeklyJobId: id, dayIndex, slot, date,
          category, topicSuggestion: angles[(dayOffset + i) % angles.length], status: "planned", createdAt
        });
      }
    }
    return { schemaVersion: 1, weeklyJobId: id, dayIndex, date, categoryCounts, topicTheme: DAILY_TOPICS[dayOffset] };
  });
  return { job, days, items };
}
