import { currentNoImageException } from "./weekly-assets.mjs";
import { assertPostApprovedForCurrentSnapshot } from "./weekly-review.mjs";

export const PUBLISHING_MODES = Object.freeze(["x_native_handoff"]);
export const DEFAULT_PUBLISHING_MODE = "x_native_handoff";
export const SLOT_STATUSES = Object.freeze(["planned", "ready_for_handoff", "scheduled", "needs_attention", "cancelled"]);
export const ACTIVE_SLOT_STATUSES = Object.freeze(["planned", "ready_for_handoff", "scheduled", "needs_attention"]);
export const DEFAULT_PEAK_DAILY_SLOTS = Object.freeze([
  "08:00", "09:00", "10:00", "11:00",
  "14:00", "15:00", "16:00",
  "20:00", "21:00", "22:00"
]);
const EXTRA_FALLBACK_HOURS = Object.freeze([
  "07:00", "19:00", "17:00", "18:00", "13:00", "12:00", "23:00", "06:00"
]);

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const CATEGORY_ORDER = ["relatable_honest", "food_everyday_humor", "mindset_question"];
const formatterCache = new Map();

function zoneFormatter(timezone) {
  if (typeof timezone !== "string" || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timezone)) {
    throw new Error("Múi giờ IANA không hợp lệ.");
  }
  let fmt = formatterCache.get(timezone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
      });
    } catch {
      throw new Error("Múi giờ IANA không hợp lệ.");
    }
    formatterCache.set(timezone, fmt);
  }
  return fmt;
}

export function parseTimeMinutes(value) {
  const match = typeof value === "string" ? value.match(TIME_RE) : null;
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatTimeMinutes(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function parseCalendarDate(value) {
  const match = typeof value === "string" ? value.match(DATE_RE) : null;
  if (!match || value.startsWith("0000")) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== value) return null;
  return { year, month, day };
}

function partsInZone(utcMs, fmt) {
  const parts = Object.fromEntries(fmt.formatToParts(new Date(utcMs)).map(({ type, value }) => [type, value]));
  const hour = Number(parts.hour) % 24;
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour, minute: Number(parts.minute), second: Number(parts.second)
  };
}

function offsetMsAt(utcMs, fmt) {
  const p = partsInZone(utcMs, fmt);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - utcMs;
}

function formatOffset(offsetMs) {
  const sign = offsetMs >= 0 ? "+" : "-";
  const totalMinutes = Math.round(Math.abs(offsetMs) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Converts a local wall-clock date + HH:mm in an IANA timezone to exact UTC epoch ms
 * and an ISO-8601 timestamp with offset. Explicitly detects DST spring-forward gaps
 * and deterministically selects the first occurrence on fall-back overlaps.
 */
export function zonedDateTimeToUtc(dateStr, timeStr, timezone) {
  const cal = parseCalendarDate(dateStr);
  if (!cal) return { ok: false, code: "invalid_date", message: `Ngày không hợp lệ: ${dateStr}` };
  const totalMin = parseTimeMinutes(timeStr);
  if (totalMin === null) return { ok: false, code: "invalid_time", message: `Giờ không hợp lệ (cần HH:mm): ${timeStr}` };
  let fmt;
  try {
    fmt = zoneFormatter(timezone);
  } catch (error) {
    return { ok: false, code: "invalid_timezone", message: error.message };
  }
  const hour = Math.floor(totalMin / 60);
  const minute = totalMin % 60;
  const wallUtcGuess = Date.UTC(cal.year, cal.month - 1, cal.day, hour, minute, 0, 0);
  const probeDeltas = [-24 * 3600e3, -2 * 3600e3, 0, 2 * 3600e3, 24 * 3600e3];
  const probeOffsets = new Set(probeDeltas.map((delta) => offsetMsAt(wallUtcGuess + delta, fmt)));
  const matches = [];
  for (const offsetMs of probeOffsets) {
    const candidate = wallUtcGuess - offsetMs;
    const p = partsInZone(candidate, fmt);
    if (p.year === cal.year && p.month === cal.month && p.day === cal.day && p.hour === hour && p.minute === minute) {
      if (!matches.some((entry) => entry.utcMs === candidate)) matches.push({ utcMs: candidate, offsetMs });
    }
  }
  matches.sort((a, b) => a.utcMs - b.utcMs);
  if (!matches.length) {
    return {
      ok: false,
      code: "nonexistent_dst_time",
      message: `Giờ ${timeStr} ngày ${dateStr} không tồn tại do chuyển đổi giờ mùa hè (DST) ở múi giờ ${timezone}.`
    };
  }
  const chosen = matches[0];
  const offset = formatOffset(chosen.offsetMs);
  return {
    ok: true,
    utcMs: chosen.utcMs,
    offsetMs: chosen.offsetMs,
    offset,
    ambiguousDst: matches.length > 1,
    scheduledAt: `${dateStr}T${timeStr}:00${offset}`
  };
}

export function isPreferredTime(localTime, preferences) {
  const m = parseTimeMinutes(localTime);
  if (m === null || !preferences) return 0;
  const p1s = parseTimeMinutes(preferences.preferred1Start);
  const p1e = parseTimeMinutes(preferences.preferred1End);
  const p2s = parseTimeMinutes(preferences.preferred2Start);
  const p2e = parseTimeMinutes(preferences.preferred2End);
  if (p1s !== null && p1e !== null && m >= p1s && m <= p1e) return 1;
  if (p2s !== null && p2e !== null && m >= p2s && m <= p2e) return 2;
  return 0;
}

export function normalizeExternalOccupiedSlots(entries = [], timezone) {
  if (!Array.isArray(entries)) throw new Error("Danh sách giờ bận trên X không hợp lệ.");
  const seen = new Set();
  const normalized = [];
  for (const entry of entries) {
    const date = typeof entry?.date === "string" ? entry.date.trim() : "";
    const localTime = typeof entry?.localTime === "string" ? entry.localTime.trim() : "";
    const note = typeof entry?.note === "string" ? entry.note.trim().slice(0, 200) : "";
    const converted = zonedDateTimeToUtc(date, localTime, timezone);
    if (!converted.ok) throw new Error(converted.message);
    if (seen.has(converted.utcMs)) continue;
    seen.add(converted.utcMs);
    normalized.push({
      id: typeof entry?.id === "string" && entry.id.trim() ? entry.id.trim() : `ext_${date}_${localTime}`,
      date, localTime, timezone, scheduledAt: converted.scheduledAt, scheduledUtcMs: converted.utcMs,
      note: note || null
    });
  }
  return normalized.sort((a, b) => a.scheduledUtcMs - b.scheduledUtcMs);
}

export function approvalSnapshotForSlot(entry) {
  const { job, item, revision, asset, approval } = entry || {};
  const exception = currentNoImageException(item);
  return {
    accountRef: job.accountRef,
    accountLabel: job.accountLabel,
    approvalId: approval.id,
    contentRevisionId: revision.id,
    imageAssetId: exception ? null : asset.id,
    noImageExceptionId: exception ? exception.id : null,
    noImageExceptionReason: exception ? exception.reason : null,
    imageChangeId: item.imageChangeId || null,
    reviewChangeId: item.reviewChangeId
  };
}

export function slotMatchesApproval(slot, entry) {
  if (!slot || !entry?.approval || !entry?.item || !entry?.revision) return false;
  const check = assertPostApprovedForCurrentSnapshot({ ...entry, weeklyJobId: slot.weeklyJobId });
  if (!check.ok) return false;
  const snap = approvalSnapshotForSlot(entry);
  return slot.accountRef === snap.accountRef &&
    slot.approvalId === snap.approvalId &&
    slot.contentRevisionId === snap.contentRevisionId &&
    slot.imageAssetId === snap.imageAssetId &&
    slot.noImageExceptionId === snap.noImageExceptionId &&
    slot.noImageExceptionReason === snap.noImageExceptionReason &&
    slot.imageChangeId === snap.imageChangeId &&
    slot.reviewChangeId === snap.reviewChangeId;
}

function maxFitCount(candidates, spacingMs) {
  let count = 0;
  let last = -Infinity;
  for (const c of candidates) {
    if (c.utcMs - last >= spacingMs) {
      count++;
      last = c.utcMs;
    }
  }
  return count;
}

function filterCompatible(candidates, chosenUtcList, spacingMs) {
  return candidates.filter((c) => chosenUtcList.every((t) => Math.abs(c.utcMs - t) >= spacingMs));
}

function pickSpreadFromRemaining(remaining, count, spacingMs) {
  if (count <= 0) return [];
  if (remaining.length < count) return null;
  const cleanFiveMin = remaining.filter((c) => c.minute % 5 === 0);
  const pool = maxFitCount(cleanFiveMin, spacingMs) >= count ? cleanFiveMin : remaining;
  const maxSpan = pool.at(-1).utcMs - pool[0].utcMs;
  const minGap = spacingMs;
  const maxGap = count > 1 ? Math.max(minGap, Math.floor(maxSpan / (count - 1))) : minGap;

  // Binary search the largest inter-slot gap (in whole minutes) that still fits `count` slots.
  let lo = Math.ceil(minGap / 60_000);
  let hi = Math.floor(maxGap / 60_000);
  let bestGapMin = lo;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (maxFitCount(pool, mid * 60_000) >= count) {
      bestGapMin = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // Prefer a clean 15-minute or 5-minute step if it still fits and is within 15 minutes of optimum.
  let targetGapMin = bestGapMin;
  const floor15 = Math.floor(bestGapMin / 15) * 15;
  const floor5 = Math.floor(bestGapMin / 5) * 5;
  if (floor15 * 60_000 >= minGap && bestGapMin - floor15 <= 15 && maxFitCount(pool, floor15 * 60_000) >= count) {
    targetGapMin = floor15;
  } else if (floor5 * 60_000 >= minGap && bestGapMin - floor5 <= 5 && maxFitCount(pool, floor5 * 60_000) >= count) {
    targetGapMin = floor5;
  }

  const picked = [];
  let last = -Infinity;
  const gapMs = targetGapMin * 60_000;
  for (const c of pool) {
    if (c.utcMs - last >= gapMs) {
      picked.push(c);
      last = c.utcMs;
      if (picked.length === count) break;
    }
  }
  if (picked.length < count) {
    // Fallback to exact minimum spacing on full remaining pool.
    picked.length = 0;
    last = -Infinity;
    for (const c of remaining) {
      if (c.utcMs - last >= spacingMs) {
        picked.push(c);
        last = c.utcMs;
        if (picked.length === count) break;
      }
    }
  }
  return picked.length === count ? picked : null;
}

function buildDayCandidates(date, job, occupiedUtcList, nowMs) {
  const p = job.postingPreferences;
  const activeStart = parseTimeMinutes(p.activeStart);
  const activeEnd = parseTimeMinutes(p.activeEnd);
  const spacingMs = p.minimumSpacingMinutes * 60_000;
  if (activeStart === null || activeEnd === null || activeStart >= activeEnd) {
    throw new Error("Khung giờ hoạt động trong kế hoạch không hợp lệ.");
  }
  const candidates = [];
  const seenUtc = new Set();
  for (let m = activeStart; m <= activeEnd; m++) {
    const localTime = formatTimeMinutes(m);
    const converted = zonedDateTimeToUtc(date, localTime, job.timezone);
    if (!converted.ok) continue;
    if (converted.utcMs <= nowMs) continue;
    if (seenUtc.has(converted.utcMs)) continue;
    if (occupiedUtcList.some((t) => Math.abs(converted.utcMs - t) < spacingMs)) continue;
    seenUtc.add(converted.utcMs);
    candidates.push({
      date, localTime, minute: m, utcMs: converted.utcMs, scheduledAt: converted.scheduledAt,
      preferredWindow: isPreferredTime(localTime, p)
    });
  }
  return candidates;
}

function orderEntriesForDay(entries) {
  const buckets = new Map(CATEGORY_ORDER.map((category) => [category, []]));
  for (const entry of [...entries].sort((a, b) => a.item.slot - b.item.slot)) {
    const list = buckets.get(entry.item.category) || [];
    list.push(entry);
    buckets.set(entry.item.category, list);
  }
  const ordered = [];
  let remaining = entries.length;
  while (remaining > 0) {
    const keys = [...buckets.keys()].filter((k) => buckets.get(k).length > 0)
      .sort((a, b) => buckets.get(b).length - buckets.get(a).length || CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b));
    for (const key of keys) {
      ordered.push(buckets.get(key).shift());
      remaining--;
    }
  }
  return ordered;
}

function toEpochMs(now) {
  if (typeof now === "number") {
    if (!Number.isFinite(now)) throw new Error("Mốc thời gian hiện tại không hợp lệ.");
    return now;
  }
  const ms = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(ms)) throw new Error("Mốc thời gian hiện tại không hợp lệ.");
  return ms;
}

export function validateDayCapacity({ date, job, requiredCount, occupiedUtcList = [], now = new Date() }) {
  const nowMs = toEpochMs(now);
  const spacingMs = job.postingPreferences.minimumSpacingMinutes * 60_000;
  const candidates = buildDayCandidates(date, job, occupiedUtcList, nowMs);
  const availableCapacity = maxFitCount(candidates, spacingMs);
  return {
    ok: availableCapacity >= requiredCount,
    date,
    requiredCount,
    availableCapacity,
    candidates
  };
}

/**
 * Deterministically proposes a 7-day schedule for currently approved posts.
 * Respects preferred windows (07:00–09:00 and 11:00–13:00), active hours,
 * minimum spacing, no past times, DST safety, external occupied slots,
 * and already-confirmed X schedules.
 */
export function proposeWeeklySchedule({
  job, days, entries, existingSlots = [], externalOccupiedSlots = [], now = new Date()
}) {
  if (!job) throw new Error("Thiếu thông tin kế hoạch tuần.");
  const nowMs = toEpochMs(now);
  const spacingMs = job.postingPreferences.minimumSpacingMinutes * 60_000;
  const external = normalizeExternalOccupiedSlots(externalOccupiedSlots, job.timezone);

  const lockedByPost = new Map();
  const occupiedUtcList = external.map((slot) => slot.scheduledUtcMs);
  for (const slot of existingSlots) {
    if (slot.status === "scheduled" || slot.status === "needs_attention") {
      lockedByPost.set(slot.postId, slot);
      const effectiveUtc = slot.status === "scheduled" && Number.isFinite(slot.confirmedXScheduledUtcMs)
        ? slot.confirmedXScheduledUtcMs : slot.scheduledUtcMs;
      if (Number.isFinite(effectiveUtc)) occupiedUtcList.push(effectiveUtc);
    }
  }

  const errors = [];
  const proposed = [];
  const skippedUnapproved = [];
  const keptLocked = [];

  for (const day of days) {
    const dayEntries = entries.filter(({ item }) => item.dayIndex === day.dayIndex);
    const eligible = [];
    for (const entry of dayEntries) {
      const locked = lockedByPost.get(entry.item.id);
      if (locked) {
        keptLocked.push(locked);
        continue;
      }
      const guard = assertPostApprovedForCurrentSnapshot({ ...entry, weeklyJobId: job.id });
      if (!guard.ok) {
        skippedUnapproved.push({ postId: entry.item.id, dayIndex: day.dayIndex, issues: guard.issues });
        continue;
      }
      eligible.push(entry);
    }
    if (!eligible.length) continue;

    const capacity = validateDayCapacity({
      date: day.date, job, requiredCount: eligible.length, occupiedUtcList, now: nowMs
    });
    if (!capacity.ok) {
      errors.push({
        code: "insufficient_day_capacity",
        dayIndex: day.dayIndex,
        date: day.date,
        required: eligible.length,
        availableCapacity: capacity.availableCapacity,
        message: `Ngày ${day.date} chỉ còn chỗ cho tối đa ${capacity.availableCapacity}/${eligible.length} bài với giãn cách ${job.postingPreferences.minimumSpacingMinutes} phút trong khung ${job.postingPreferences.activeStart}–${job.postingPreferences.activeEnd}.`
      });
      continue;
    }

    const chosen = [];
    const chosenUtc = [];
    // Phase A: Fill Preferred Window 1, then Preferred Window 2, only picking slots
    // that preserve enough capacity for the remaining posts of the day.
    for (const tier of [1, 2]) {
      const tierCandidates = capacity.candidates.filter((c) => c.preferredWindow === tier);
      const preferredPool = tierCandidates.filter((c) => c.minute % 5 === 0);
      const source = preferredPool.length ? preferredPool : tierCandidates;
      for (const candidate of source) {
        if (chosen.length >= eligible.length) break;
        if (chosenUtc.some((t) => Math.abs(candidate.utcMs - t) < spacingMs)) continue;
        const nextChosenUtc = [...chosenUtc, candidate.utcMs];
        const leftNeeded = eligible.length - nextChosenUtc.length;
        const leftCandidates = filterCompatible(capacity.candidates, nextChosenUtc, spacingMs);
        if (maxFitCount(leftCandidates, spacingMs) >= leftNeeded) {
          chosen.push(candidate);
          chosenUtc.push(candidate.utcMs);
        }
      }
    }

    // Phase B: Spread remaining posts evenly across the remaining active window.
    const leftCount = eligible.length - chosen.length;
    if (leftCount > 0) {
      const remainingCandidates = filterCompatible(capacity.candidates, chosenUtc, spacingMs);
      const spread = pickSpreadFromRemaining(remainingCandidates, leftCount, spacingMs);
      if (!spread) {
        errors.push({
          code: "insufficient_day_capacity",
          dayIndex: day.dayIndex,
          date: day.date,
          required: eligible.length,
          availableCapacity: capacity.availableCapacity,
          message: `Không tìm được đủ ${eligible.length} khung giờ hợp lệ cho ngày ${day.date}.`
        });
        continue;
      }
      for (const c of spread) {
        chosen.push(c);
        chosenUtc.push(c.utcMs);
      }
    }

    chosen.sort((a, b) => a.utcMs - b.utcMs);
    const orderedEntries = orderEntriesForDay(eligible);
    for (let i = 0; i < orderedEntries.length; i++) {
      const entry = orderedEntries[i];
      const slotTime = chosen[i];
      occupiedUtcList.push(slotTime.utcMs);
      proposed.push({
        weeklyJobId: job.id,
        postId: entry.item.id,
        dayIndex: day.dayIndex,
        date: slotTime.date,
        localTime: slotTime.localTime,
        timezone: job.timezone,
        scheduledAt: slotTime.scheduledAt,
        scheduledUtcMs: slotTime.utcMs,
        preferredWindow: slotTime.preferredWindow,
        publishingMode: DEFAULT_PUBLISHING_MODE,
        ...approvalSnapshotForSlot(entry)
      });
    }
  }

  return {
    ok: errors.length === 0,
    proposed,
    keptLocked,
    skippedUnapproved,
    errors
  };
}

/**
 * Validates a set of schedule slots against approval guards, timezone/DST rules,
 * past-time prohibition, active window bounds, minimum spacing, and external slots.
 */
export function validateScheduleSlots({
  job, days, slots, entriesByPostId, externalOccupiedSlots = [], now = new Date()
}) {
  const errors = [];
  const slotErrors = new Map();
  const addError = (slotId, error) => {
    errors.push(slotId ? { ...error, slotId } : error);
    if (slotId) {
      const list = slotErrors.get(slotId) || [];
      list.push(error);
      slotErrors.set(slotId, list);
    }
  };
  if (!job) {
    addError(null, { code: "missing_job", message: "Thiếu kế hoạch tuần." });
    return { ok: false, errors, slotErrors };
  }

  const nowMs = toEpochMs(now);
  const spacingMs = job.postingPreferences.minimumSpacingMinutes * 60_000;
  const activeStart = parseTimeMinutes(job.postingPreferences.activeStart);
  const activeEnd = parseTimeMinutes(job.postingPreferences.activeEnd);
  const dayByDate = new Map(days.map((d) => [d.date, d]));
  let external = [];
  try {
    external = normalizeExternalOccupiedSlots(externalOccupiedSlots, job.timezone);
  } catch (error) {
    addError(null, { code: "invalid_external_slot", message: error.message });
  }

  const activeSlots = slots.filter((slot) => ACTIVE_SLOT_STATUSES.includes(slot.status));
  const seenPosts = new Map();
  const timeline = [];

  for (const slot of activeSlots) {
    const slotKey = slot.id || slot.postId;
    if (slot.weeklyJobId !== job.id) {
      addError(slotKey, { code: "wrong_job", postId: slot.postId, message: "Khung giờ không thuộc kế hoạch đã chọn." });
      continue;
    }
    if (seenPosts.has(slot.postId)) {
      addError(slotKey, { code: "duplicate_post_slot", postId: slot.postId, message: `Bài ${slot.postId} có nhiều hơn một khung giờ đang hoạt động.` });
    } else {
      seenPosts.set(slot.postId, slot);
    }

    if (slot.status === "needs_attention") {
      addError(slotKey, {
        code: "external_reconciliation_required",
        postId: slot.postId,
        message: `Bài ${slot.postId} đã sửa sau khi xác nhận hẹn giờ trên X — cần đối chiếu trên X trước.`
      });
      if (Number.isFinite(slot.scheduledUtcMs)) timeline.push({ slot, slotKey, utcMs: slot.scheduledUtcMs });
      continue;
    }

    const entry = entriesByPostId.get(slot.postId);
    if (!entry) {
      addError(slotKey, { code: "unknown_post", postId: slot.postId, message: `Không tìm thấy bài ${slot.postId} trong kế hoạch.` });
      continue;
    }
    if (!slotMatchesApproval(slot, entry)) {
      addError(slotKey, {
        code: "unapproved_or_stale_post",
        postId: slot.postId,
        message: `Bài ${slot.postId} chưa có phê duyệt hợp lệ cho phiên bản văn bản/ảnh hiện tại.`
      });
    }

    if (slot.timezone !== job.timezone) {
      addError(slotKey, { code: "timezone_mismatch", postId: slot.postId, message: `Múi giờ slot (${slot.timezone}) không khớp kế hoạch (${job.timezone}).` });
    }
    if (!dayByDate.has(slot.date)) {
      addError(slotKey, { code: "date_outside_week", postId: slot.postId, message: `Ngày ${slot.date} không nằm trong tuần kế hoạch.` });
    }
    const converted = zonedDateTimeToUtc(slot.date, slot.localTime, job.timezone);
    if (!converted.ok) {
      addError(slotKey, { code: converted.code, postId: slot.postId, message: converted.message });
      continue;
    }
    const localMin = parseTimeMinutes(slot.localTime);
    if (localMin < activeStart || localMin > activeEnd) {
      addError(slotKey, {
        code: "outside_active_window",
        postId: slot.postId,
        message: `Giờ ${slot.localTime} nằm ngoài khung hoạt động ${job.postingPreferences.activeStart}–${job.postingPreferences.activeEnd}.`
      });
    }
    if (slot.status !== "scheduled" && converted.utcMs <= nowMs) {
      addError(slotKey, {
        code: "slot_in_past",
        postId: slot.postId,
        message: `Khung giờ ${slot.date} ${slot.localTime} (${job.timezone}) nằm trong quá khứ.`
      });
    }
    if (slot.scheduledUtcMs !== undefined && slot.scheduledUtcMs !== converted.utcMs) {
      addError(slotKey, { code: "timestamp_mismatch", postId: slot.postId, message: "Mốc thời gian UTC không khớp ngày giờ địa phương." });
    }
    const effectiveUtc = slot.status === "scheduled" && Number.isFinite(slot.confirmedXScheduledUtcMs)
      ? slot.confirmedXScheduledUtcMs : converted.utcMs;
    timeline.push({ slot, slotKey, utcMs: effectiveUtc });
  }

  timeline.sort((a, b) => a.utcMs - b.utcMs);
  for (let i = 1; i < timeline.length; i++) {
    const prev = timeline[i - 1];
    const curr = timeline[i];
    const diff = curr.utcMs - prev.utcMs;
    if (diff === 0) {
      addError(curr.slotKey, {
        code: "slot_collision",
        postId: curr.slot.postId,
        message: `Trùng giờ đăng (${curr.slot.date} ${curr.slot.localTime}) với bài ${prev.slot.postId}.`
      });
    } else if (diff < spacingMs) {
      const gapMin = Math.floor(diff / 60_000);
      addError(curr.slotKey, {
        code: "spacing_violation",
        postId: curr.slot.postId,
        message: `Khoảng cách với bài ${prev.slot.postId} chỉ là ${gapMin} phút (tối thiểu ${job.postingPreferences.minimumSpacingMinutes} phút).`
      });
    }
  }

  for (const { slot, slotKey, utcMs } of timeline) {
    if (slot.status === "scheduled") continue;
    for (const ext of external) {
      const diff = Math.abs(utcMs - ext.scheduledUtcMs);
      if (diff === 0) {
        addError(slotKey, {
          code: "external_slot_collision",
          postId: slot.postId,
          message: `Trùng giờ với bài đã hẹn sẵn trên X (${ext.date} ${ext.localTime}${ext.note ? ` · ${ext.note}` : ""}).`
        });
      } else if (diff < spacingMs) {
        addError(slotKey, {
          code: "external_spacing_violation",
          postId: slot.postId,
          message: `Quá gần giờ bận trên X (${ext.date} ${ext.localTime}), chưa đủ giãn cách ${job.postingPreferences.minimumSpacingMinutes} phút.`
        });
      }
    }
  }

  return { ok: errors.length === 0, errors, slotErrors };
}

export function validateScheduleConfirmation({
  job, days, entries, slots, confirmation, externalOccupiedSlots = [], now = new Date()
}) {
  const issues = [];
  if (!job) return { ok: false, issues: ["Thiếu kế hoạch tuần."], validation: null, schedulableSlots: [], skippedPostIds: [] };
  if (!confirmation || typeof confirmation !== "object") {
    return { ok: false, issues: ["Thiếu xác nhận lịch tường minh."], validation: null, schedulableSlots: [], skippedPostIds: [] };
  }
  if (confirmation.publishingMode !== DEFAULT_PUBLISHING_MODE) {
    issues.push("Chỉ hỗ trợ phương thức bàn giao thủ công X native scheduler (x_native_handoff) ở bản MVP này.");
  }
  if (!confirmation.accountConfirmed || confirmation.accountLabel !== job.accountLabel) {
    issues.push("Hãy xác nhận đúng tài khoản X mục tiêu.");
  }
  if (!confirmation.timezoneConfirmed || confirmation.timezone !== job.timezone) {
    issues.push("Hãy xác nhận đúng múi giờ IANA của lịch đăng.");
  }
  if (!confirmation.methodConfirmed) {
    issues.push("Hãy xác nhận phương thức bàn giao thủ công sang X native scheduler.");
  }

  const entriesByPostId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const schedulableSlots = slots.filter((slot) => ["planned", "ready_for_handoff"].includes(slot.status));
  const needsAttention = slots.filter((slot) => slot.status === "needs_attention");
  if (!schedulableSlots.length) {
    issues.push("Chưa có khung giờ hợp lệ nào cho các bài đã duyệt để xác nhận.");
  }
  if (needsAttention.length) {
    issues.push(`Có ${needsAttention.length} bài cần đối chiếu lại trên X trước khi xác nhận lịch mới.`);
  }

  const activeByPost = new Map(slots.filter((s) => ACTIVE_SLOT_STATUSES.includes(s.status)).map((s) => [s.postId, s]));
  const unscheduledEntries = entries.filter(({ item }) => !activeByPost.has(item.id));
  const requestedSkip = Array.isArray(confirmation.skippedPostIds) ? [...new Set(confirmation.skippedPostIds)] : [];
  for (const postId of requestedSkip) {
    if (!entriesByPostId.has(postId)) issues.push(`ID bài bỏ qua không thuộc kế hoạch: ${postId}`);
    else if (activeByPost.has(postId)) issues.push(`Không thể đánh dấu bỏ qua bài đang có khung giờ: ${postId}`);
  }

  const summary = scheduleSummary({ job, days, entries, slots });
  const hasShortfallOrUnscheduled = summary.totals.shortfall > 0 || unscheduledEntries.length > 0;
  if (hasShortfallOrUnscheduled && !confirmation.shortfallConfirmed) {
    issues.push("Hãy xác nhận rõ các bài chưa lập lịch / thiếu chỉ tiêu ngày trước khi xác nhận lịch.");
  }

  const validation = validateScheduleSlots({ job, days, slots, entriesByPostId, externalOccupiedSlots, now });
  if (!validation.ok) {
    issues.push(...validation.errors.map(({ message }) => message));
  }

  return {
    ok: issues.length === 0,
    issues,
    validation,
    schedulableSlots,
    skippedPostIds: requestedSkip
  };
}

/**
 * Computes truthful per-day and weekly counts separating planned, approved,
 * ready_for_handoff (local confirmed schedule), scheduled (user-confirmed on X),
 * needs_attention (edited after X confirmation), rejected, deferred, skipped, and shortfall.
 */
export function scheduleSummary({ job, days, entries, slots }) {
  const activeByPost = new Map();
  for (const slot of slots) {
    if (ACTIVE_SLOT_STATUSES.includes(slot.status)) activeByPost.set(slot.postId, slot);
  }
  const makeBucket = () => ({
    planned: 0, approved: 0, plannedSlots: 0, readyForHandoff: 0, scheduled: 0,
    needsAttention: 0, rejected: 0, deferred: 0, skipped: 0, shortfall: 0, target: 0
  });
  const totals = makeBucket();
  const byDay = [];

  for (const day of days) {
    const bucket = makeBucket();
    const dayEntries = entries.filter(({ item }) => item.dayIndex === day.dayIndex);
    bucket.planned = dayEntries.length;
    bucket.target = job.targetPostsPerDay;
    for (const entry of dayEntries) {
      const { item } = entry;
      const isApproved = assertPostApprovedForCurrentSnapshot({ ...entry, weeklyJobId: job.id }).ok;
      const slot = activeByPost.get(item.id);
      if (isApproved) bucket.approved++;
      if (item.reviewStatus === "rejected") bucket.rejected++;
      if (item.reviewStatus === "deferred") bucket.deferred++;
      if (item.scheduleDisposition === "skipped") bucket.skipped++;
      if (slot) {
        if (slot.status === "planned") bucket.plannedSlots++;
        else if (slot.status === "ready_for_handoff") bucket.readyForHandoff++;
        else if (slot.status === "scheduled") bucket.scheduled++;
        else if (slot.status === "needs_attention") bucket.needsAttention++;
      }
    }
    const covered = bucket.scheduled + bucket.readyForHandoff + bucket.plannedSlots;
    bucket.shortfall = Math.max(0, bucket.target - Math.max(bucket.approved, covered));
    for (const key of Object.keys(totals)) totals[key] += bucket[key];
    byDay.push({ dayIndex: day.dayIndex, date: day.date, ...bucket });
  }

  const accounted = totals.scheduled + totals.skipped;
  let weekStatus = "review";
  if (totals.needsAttention > 0) {
    weekStatus = totals.scheduled > 0 ? "partially_scheduled" : "needs_attention";
  } else if (totals.scheduled > 0 && totals.readyForHandoff === 0 && totals.plannedSlots === 0 && accounted >= totals.planned) {
    weekStatus = "completed";
  } else if (totals.scheduled > 0 && totals.readyForHandoff === 0 && totals.plannedSlots === 0) {
    weekStatus = totals.scheduled >= totals.planned ? "scheduled" : "partially_scheduled";
  } else if (totals.scheduled > 0 || totals.readyForHandoff > 0 || totals.plannedSlots > 0) {
    weekStatus = "scheduling";
  } else if (totals.approved > 0) {
    weekStatus = "approved";
  }

  return { totals, byDay, weekStatus };
}

export function formatInTimezone(utcMs, timezone) {
  if (!Number.isFinite(utcMs)) return null;
  const fmt = zoneFormatter(timezone);
  const p = partsInZone(utcMs, fmt);
  return {
    date: `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`,
    localTime: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`
  };
}

export function pickNextAvailableSlot({ date, job, occupiedUtcList = [], now = new Date(), maxDays = 14 }) {
  if (!job) throw new Error("Thiếu thông tin kế hoạch tuần.");
  const nowMs = toEpochMs(now);
  const cal = parseCalendarDate(date);
  if (!cal) throw new Error(`Ngày không hợp lệ: ${date}`);
  const baseDate = new Date(Date.UTC(cal.year, cal.month - 1, cal.day));
  for (let offset = 0; offset < maxDays; offset++) {
    const probe = new Date(baseDate);
    probe.setUTCDate(probe.getUTCDate() + offset);
    const dateStr = probe.toISOString().slice(0, 10);
    const cap = validateDayCapacity({ date: dateStr, job, requiredCount: 1, occupiedUtcList, now: nowMs });
    if (cap.ok && cap.candidates.length) {
      const preferred = cap.candidates.find((c) => c.preferredWindow === 1 && c.minute % 15 === 0)
        || cap.candidates.find((c) => c.preferredWindow === 2 && c.minute % 15 === 0)
        || cap.candidates.find((c) => c.minute % 15 === 0)
        || cap.candidates[0];
      return { date: preferred.date, localTime: preferred.localTime, utcMs: preferred.utcMs, scheduledAt: preferred.scheduledAt };
    }
  }
  return { date, localTime: job.postingPreferences?.preferred1Start || "07:00", utcMs: null, scheduledAt: null };
}

function normalizeTimeToken(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const shortHour = s.match(/^(\d{1,2})(?:h|:?00)?$/i);
  if (shortHour) {
    const h = Number(shortHour[1]);
    if (h >= 0 && h <= 23) return `${String(h).padStart(2, "0")}:00`;
    return null;
  }
  const hm = s.match(/^(\d{1,2})[:h](\d{2})$/i);
  if (hm) {
    const h = Number(hm[1]);
    const m = Number(hm[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }
  }
  return null;
}

export function normalizeDailySlotTemplate(input, { strict = false } = {}) {
  const rawList = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(/[\s,;]+/).filter(Boolean)
      : [];
  if (!rawList.length) {
    if (strict) throw new Error("Hãy nhập ít nhất 1 khung giờ hợp lệ (ví dụ: 08:00, 09:00, 14:00, 20:00).");
    return [...DEFAULT_PEAK_DAILY_SLOTS];
  }
  const out = new Set();
  for (const token of rawList) {
    const normalized = normalizeTimeToken(token);
    if (!normalized) {
      if (strict) throw new Error(`Khung giờ không hợp lệ: "${token}" (hãy nhập dạng 08:00 hoặc 8, 14, 20).`);
      continue;
    }
    out.add(normalized);
  }
  if (!out.size) {
    if (strict) throw new Error("Không có khung giờ hợp lệ nào.");
    return [...DEFAULT_PEAK_DAILY_SLOTS];
  }
  return [...out].sort((a, b) => parseTimeMinutes(a) - parseTimeMinutes(b));
}

export function fixedTimeForPostSlot(slotNumber, dailyTemplate = DEFAULT_PEAK_DAILY_SLOTS, job = null) {
  const base = normalizeDailySlotTemplate(dailyTemplate);
  const idx = Math.max(1, Math.trunc(Number(slotNumber) || 1)) - 1;
  if (idx < base.length) return base[idx];
  const activeStart = parseTimeMinutes(job?.postingPreferences?.activeStart || "07:00") ?? 420;
  const activeEnd = parseTimeMinutes(job?.postingPreferences?.activeEnd || "22:00") ?? 1320;
  const extended = [...base];
  for (const h of EXTRA_FALLBACK_HOURS) {
    const m = parseTimeMinutes(h);
    if (m !== null && m >= activeStart && m <= activeEnd && !extended.includes(h)) extended.push(h);
  }
  if (idx < extended.length) return extended[idx];
  return extended[idx % extended.length];
}

export function assignFixedSlotForPost({
  item, job, dailyTemplate = DEFAULT_PEAK_DAILY_SLOTS, occupiedUtcList = [], now = new Date(), maxDays = 14
}) {
  if (!job || !item?.date) throw new Error("Thiếu thông tin bài hoặc kế hoạch tuần.");
  const nowMs = toEpochMs(now);
  const spacingMs = (job.postingPreferences?.minimumSpacingMinutes || 60) * 60_000;
  const template = normalizeDailySlotTemplate(dailyTemplate);
  const slotNum = Math.max(1, Math.trunc(Number(item.slot) || 1));
  const assignedTime = fixedTimeForPostSlot(slotNum, template, job);
  const isFree = (utcMs) => Number.isFinite(utcMs) && utcMs > nowMs && occupiedUtcList.every((t) => Math.abs(utcMs - t) >= spacingMs);

  const primary = zonedDateTimeToUtc(item.date, assignedTime, job.timezone);
  if (primary.ok && isFree(primary.utcMs)) {
    return {
      date: item.date,
      localTime: assignedTime,
      utcMs: primary.utcMs,
      scheduledAt: primary.scheduledAt,
      assignedTime,
      shifted: false,
      shiftReason: null
    };
  }

  const primaryPast = primary.ok && primary.utcMs <= nowMs;
  const assignedMin = parseTimeMinutes(assignedTime) ?? 480;
  const otherTemplateUtc = template
    .filter((t) => t !== assignedTime)
    .map((t) => zonedDateTimeToUtc(item.date, t, job.timezone))
    .filter((c) => c.ok)
    .map((c) => c.utcMs);

  // 1. Prefer a free hour on the same day that neither collides with occupiedUtcList nor steals another post's fixed peak slot.
  const activeStart = parseTimeMinutes(job.postingPreferences?.activeStart || "07:00") ?? 420;
  const activeEnd = parseTimeMinutes(job.postingPreferences?.activeEnd || "22:00") ?? 1320;
  const reserveCandidates = [];
  for (let m = activeStart; m <= activeEnd; m += 30) {
    const localTime = formatTimeMinutes(m);
    if (template.includes(localTime)) continue;
    const conv = zonedDateTimeToUtc(item.date, localTime, job.timezone);
    if (!conv.ok || !isFree(conv.utcMs)) continue;
    if (otherTemplateUtc.some((t) => Math.abs(conv.utcMs - t) < spacingMs)) continue;
    reserveCandidates.push({ date: item.date, localTime, utcMs: conv.utcMs, scheduledAt: conv.scheduledAt, dist: Math.abs(m - assignedMin), wholeHour: m % 60 === 0 });
  }
  reserveCandidates.sort((a, b) => Number(b.wholeHour) - Number(a.wholeHour) || a.dist - b.dist || a.utcMs - b.utcMs);
  if (reserveCandidates.length) {
    const pick = reserveCandidates[0];
    return {
      date: pick.date,
      localTime: pick.localTime,
      utcMs: pick.utcMs,
      scheduledAt: pick.scheduledAt,
      assignedTime,
      shifted: true,
      shiftReason: primaryPast
        ? `Khung cố định ${assignedTime} đã qua giờ → tự chọn ${pick.localTime} để không đụng khung bài khác.`
        : `Khung cố định ${assignedTime} đã có lịch bận trên X → tự chuyển sang ${pick.localTime} để không đụng khung bài khác.`
    };
  }

  // 2. Try other unused peak slots in the template on the same day (rotating from slotNum so multiple shifted posts spread out).
  for (let step = 1; step < template.length; step++) {
    const altTime = template[(slotNum - 1 + step) % template.length];
    const conv = zonedDateTimeToUtc(item.date, altTime, job.timezone);
    if (conv.ok && isFree(conv.utcMs)) {
      return {
        date: item.date,
        localTime: altTime,
        utcMs: conv.utcMs,
        scheduledAt: conv.scheduledAt,
        assignedTime,
        shifted: true,
        shiftReason: primaryPast
          ? `Khung cố định ${assignedTime} đã qua giờ → tự chuyển sang khung giờ vàng còn trống ${altTime}.`
          : `Khung cố định ${assignedTime} đã có lịch bận trên X → tự chuyển sang khung giờ vàng còn trống ${altTime}.`
      };
    }
  }

  // 3. Fallback to any free slot across upcoming days.
  const fallback = pickNextAvailableSlot({ date: item.date, job, occupiedUtcList, now: nowMs, maxDays });
  return {
    date: fallback.date,
    localTime: fallback.localTime,
    utcMs: fallback.utcMs,
    scheduledAt: fallback.scheduledAt,
    assignedTime,
    shifted: true,
    shiftReason: primaryPast
      ? `Khung cố định ${assignedTime} đã qua giờ và ngày ${item.date} đã kín → tự chuyển sang ${fallback.localTime} ngày ${fallback.date}.`
      : `Khung cố định ${assignedTime} và ngày ${item.date} đã kín lịch → tự chuyển sang ${fallback.localTime} ngày ${fallback.date}.`
  };
}
