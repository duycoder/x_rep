import { prepareTextImport, sameTextContent, selectConfirmedContext } from "./weekly-text.mjs";
import { requireValidatedImage, validateImageAssociation } from "./weekly-assets.mjs";
import { assertPostApprovedForCurrentSnapshot, matchesReviewSnapshot, prepareApproval, prepareReviewRevision } from "./weekly-review.mjs";
import {
  ACTIVE_SLOT_STATUSES, DEFAULT_PUBLISHING_MODE, isPreferredTime, normalizeExternalOccupiedSlots,
  proposeWeeklySchedule, validateScheduleConfirmation, validateScheduleSlots, zonedDateTimeToUtc
} from "./weekly-schedule.mjs";
import { prepareManualHandoffPackage, validateManualConfirmation } from "./x-native-handoff.mjs";

const DATABASE = "xcs-weekly-planner";
const STORES = ["weeklyJobs", "weeklyDays", "weeklyPlanItems"];
export const WEEKLY_DATABASE_VERSION = 5;
const TEXT_STORES = [...STORES, "weeklyTextImports", "weeklyPostRevisions"];
const SCHEDULE_META_STORES = ["weeklyScheduleSlots", "weeklyScheduleEvents"];
const ASSET_STORES = ["weeklyJobs", "weeklyPlanItems", "weeklyPostRevisions", "weeklyAssets", "weeklyReviewEvents", ...SCHEDULE_META_STORES];
const REVIEW_STORES = [...TEXT_STORES, "weeklyAssets", "weeklyApprovals", "weeklyReviewEvents", ...SCHEDULE_META_STORES];
const SCHEDULE_STORES = REVIEW_STORES;

export function openWeeklyStore() {
  return new Promise((resolve, reject) => {
    const factory = globalThis.indexedDB;
    if (!factory) {
      reject(new Error("Trình duyệt không hỗ trợ IndexedDB cho kế hoạch tuần."));
      return;
    }
    const request = factory.open(DATABASE, WEEKLY_DATABASE_VERSION);
    let blocked = false;
    request.onupgradeneeded = ({ oldVersion }) => {
      const db = request.result;
      if (oldVersion < 1) {
        db.createObjectStore("weeklyJobs", { keyPath: "id" }).createIndex("accountWeek", ["accountRef", "weekStartDate"]);
        db.createObjectStore("weeklyDays", { keyPath: ["weeklyJobId", "dayIndex"] }).createIndex("job", "weeklyJobId");
        db.createObjectStore("weeklyPlanItems", { keyPath: "id" }).createIndex("job", "weeklyJobId");
      }
      if (oldVersion < 2) {
        db.createObjectStore("weeklyTextImports", { keyPath: "id" }).createIndex("job", "weeklyJobId");
        db.createObjectStore("weeklyPostRevisions", { keyPath: "id" }).createIndex("job", "weeklyJobId");
      }
      if (oldVersion < 3) {
        const assets = db.createObjectStore("weeklyAssets", { keyPath: "id" });
        assets.createIndex("job", "weeklyJobId");
        assets.createIndex("hash", "hash");
      }
      if (oldVersion < 4) {
        for (const name of ["weeklyApprovals", "weeklyReviewEvents"]) {
          db.createObjectStore(name, { keyPath: "id" }).createIndex("job", "weeklyJobId");
        }
      }
      if (oldVersion < 5) {
        const slots = db.createObjectStore("weeklyScheduleSlots", { keyPath: "id" });
        slots.createIndex("job", "weeklyJobId");
        slots.createIndex("post", "postId");
        db.createObjectStore("weeklyScheduleEvents", { keyPath: "id" }).createIndex("job", "weeklyJobId");
      }
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Hãy đóng các tab Content Studio khác rồi thử lại."));
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(new WeeklyStore(db));
    };
  });
}

class WeeklyStore {
  constructor(db) {
    this.db = db;
  }

  close() {
    this.db.close();
  }

  // Resolve only after commit. Request success alone does not guarantee a save.
  transact(names, mode, run) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(names, mode);
      let readResult;
      let cause;
      tx.oncomplete = () => {
        try { resolve(readResult()); } catch (error) { reject(error); }
      };
      tx.onabort = () => reject(cause || tx.error || new Error("Giao dịch IndexedDB đã bị hủy."));
      const abort = (error) => {
        cause = error;
        tx.abort();
      };
      try {
        readResult = run(tx, abort);
      } catch (error) {
        abort(error);
      }
    });
  }

  listJobs() {
    return this.transact(["weeklyJobs"], "readonly", (tx) => {
      const request = tx.objectStore("weeklyJobs").getAll();
      return () => request.result.sort((a, b) => b.weekStartDate.localeCompare(a.weekStartDate) ||
        b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    });
  }

  getPlan(id) {
    return this.transact(STORES, "readonly", (tx) => {
      const job = tx.objectStore("weeklyJobs").get(id);
      const days = tx.objectStore("weeklyDays").index("job").getAll(id);
      const items = tx.objectStore("weeklyPlanItems").index("job").getAll(id);
      return () => job.result ? {
        job: job.result,
        days: days.result.sort((a, b) => a.dayIndex - b.dayIndex),
        items: items.result.sort((a, b) => a.dayIndex - b.dayIndex || a.slot - b.slot)
      } : null;
    });
  }

  getTextState(id) {
    return this.transact(TEXT_STORES, "readonly", (tx) => {
      const read = readTextState(tx, id);
      const imports = tx.objectStore("weeklyTextImports").index("job").getAll(id);
      return () => ({ ...read.result(), imports: imports.result.sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)) });
    });
  }

  getReviewBoard(id) {
    return this.transact(REVIEW_STORES, "readonly", (tx) => {
      const read = readReviewState(tx, id);
      const events = tx.objectStore("weeklyReviewEvents").index("job").getAll(id);
      return () => {
        const state = read.result();
        if (!state.job) return null;
        const entries = [...state.entries.values()].map(({ job, item, revision, asset, approval }) => ({
          job, item, revision, approval,
          asset: asset && assetMetadata(asset),
          textHistory: newestFirst(state.revisions.filter((row) => row.postId === item.id)),
          imageHistory: newestFirst(state.assets.filter((row) => row.postId === item.id)).map(assetMetadata),
          approvals: newestFirst(state.approvals.filter((row) => row.postId === item.id)),
          events: newestFirst(events.result.filter((row) => row.postId === item.id)),
          context: revision ? confirmedContext(state, revision) : []
        }));
        return { job: state.job, days: state.days, entries };
      };
    });
  }

  checkPostApproval(weeklyJobId, postId) {
    return this.transact(REVIEW_STORES, "readonly", (tx) => {
      const read = readReviewState(tx, weeklyJobId);
      return () => assertPostApprovedForCurrentSnapshot({ ...read.result().entries.get(postId), weeklyJobId });
    });
  }

  approvePosts(weeklyJobId, requests) {
    return this.mutateReview(weeklyJobId, (tx, state) => {
      if (!state.job || !requests.length || new Set(requests.map(({ postId }) => postId)).size !== requests.length) {
        throw new Error("Hãy chọn các bài khác nhau trong một kế hoạch hợp lệ.");
      }
      const selection = requests.map((request) => {
        const entry = state.entries.get(request.postId) || {};
        return { request, entry, result: prepareApproval(entry, request) };
      });
      const blocked = selection.filter(({ result }) => result.issues.length)
        .map(({ request, result }) => ({ postId: request.postId, issues: result.issues }));
      if (blocked.length) return { approved: [], blocked };
      const approved = [];
      for (const { entry: { item, revision }, result } of selection) {
        const approval = {
          schemaVersion: 1, reviewSnapshotVersion: 1, id: `approval_${crypto.randomUUID()}`, weeklyJobId, postId: item.id,
          decision: "approved", contentRevisionId: revision.id, ...result.attachment, imageChangeId: item.imageChangeId || null,
          reviewedWarningIds: result.reviewedWarnings.map(({ id }) => id), reviewedWarnings: result.reviewedWarnings,
          checks: { text: true, image: true, warnings: true, ready: true },
          reviewChangeId: crypto.randomUUID(), approvedAt: new Date().toISOString()
        };
        tx.objectStore("weeklyApprovals").add(approval);
        tx.objectStore("weeklyPlanItems").put({ ...item, reviewStatus: "approved", currentApprovalId: approval.id,
          scheduleDisposition: null, scheduleSkippedAt: null, scheduleSkipReason: null,
          reviewChangeId: approval.reviewChangeId, reviewUpdatedAt: approval.approvedAt });
        recordReviewEvent(tx, item, "approved", { approvalId: approval.id });
        approved.push(approval);
      }
      return { approved, blocked: [] };
    });
  }

  setReviewDecision(weeklyJobId, postId, expected, decision, reason = "") {
    return this.mutateReview(weeklyJobId, (tx, state) => {
      const item = expectReviewEntry(state, postId, expected).item;
      if (!["pending", "rejected", "deferred"].includes(decision) || typeof reason !== "string" ||
          (decision === "pending" && !["rejected", "deferred", "approved"].includes(item.reviewStatus))) {
        throw new Error("Quyết định duyệt không hợp lệ.");
      }
      const value = reason.trim();
      const next = invalidateReview(tx, item, `review_${decision}`);
      tx.objectStore("weeklyPlanItems").put({ ...next, reviewStatus: decision, reviewReason: value || null,
        reviewChangeId: crypto.randomUUID(), reviewUpdatedAt: new Date().toISOString() });
      recordReviewEvent(tx, item, decision === "pending" ? "reopened" : decision, { reason: value || null });
    });
  }

  reviseReviewedText(weeklyJobId, postId, expected, { changes = {}, restoreId } = {}) {
    return this.mutateReview(weeklyJobId, (tx, state) => {
      const { job, item, revision } = expectReviewEntry(state, postId, expected);
      const source = restoreId ? state.revisions.find((row) => row.id === restoreId && row.postId === postId) : revision;
      if (!revision || !source || (restoreId && restoreId === revision.id)) throw new Error("Không tìm thấy bản lịch sử phù hợp.");
      const day = state.days.find(({ dayIndex }) => dayIndex === item.dayIndex);
      const context = confirmedContext(state, source);
      const otherPosts = [...state.entries.values()].filter((entry) => entry.item.id !== postId)
        .map((entry) => entry.revision).filter(Boolean);
      const content = prepareReviewRevision({ job, day, item, current: revision, source,
        changes: restoreId ? {} : changes, context, otherPosts });
      if (!restoreId && sameTextContent(content, revision)) return revision;
      const updated = {
        ...content, schemaVersion: 1, id: crypto.randomUUID(), weeklyJobId, revisionNumber: revision.revisionNumber + 1,
        importId: source.importId, confirmedContext: context, restoredFromRevisionId: restoreId || null, createdAt: new Date().toISOString()
      };
      tx.objectStore("weeklyPostRevisions").add(updated);
      tx.objectStore("weeklyPlanItems").put(withRevisedText(tx, item, updated.id, restoreId ? "text_restored" : "text_edited"));
      recordReviewEvent(tx, item, restoreId ? "text_restored" : "text_edited", { revisionId: updated.id, restoredFromRevisionId: restoreId || null });
      return updated;
    });
  }

  mutateReview(id, action) {
    return this.transact(REVIEW_STORES, "readwrite", (tx, abort) => {
      const read = readReviewState(tx, id);
      let result;
      read.last.onsuccess = () => {
        try { result = action(tx, read.result()); } catch (error) { abort(error); }
      };
      return () => result;
    });
  }

  getScheduleBoard(id) {
    return this.transact(SCHEDULE_STORES, "readonly", (tx) => {
      const read = readScheduleState(tx, id);
      return () => {
        const state = read.result();
        if (!state.job) return null;
        const entries = [...state.entries.values()].map(({ job, item, revision, asset, approval }) => ({
          job, item, revision, approval,
          asset: asset && assetMetadata(asset)
        }));
        const slots = [...state.slots].sort((a, b) => (a.scheduledUtcMs ?? 0) - (b.scheduledUtcMs ?? 0) || a.id.localeCompare(b.id));
        const activeSlots = slots.filter((slot) => ACTIVE_SLOT_STATUSES.includes(slot.status));
        return {
          job: state.job,
          days: state.days,
          entries,
          slots,
          activeSlots,
          events: newestFirst([...state.events]),
          externalOccupiedSlots: state.job.externalOccupiedSlots || []
        };
      };
    });
  }

  saveExternalOccupiedSlots(weeklyJobId, entries) {
    return this.transact(["weeklyJobs", "weeklyScheduleEvents"], "readwrite", (tx, abort) => {
      const jobs = tx.objectStore("weeklyJobs");
      const req = jobs.get(weeklyJobId);
      let normalized = [];
      req.onsuccess = () => {
        try {
          const job = req.result;
          if (!job) throw new Error("Không tìm thấy kế hoạch tuần.");
          normalized = normalizeExternalOccupiedSlots(entries, job.timezone);
          const nowIso = new Date().toISOString();
          jobs.put({ ...job, externalOccupiedSlots: normalized, updatedAt: nowIso });
          recordScheduleEvent(tx, weeklyJobId, null, null, "external_slots_updated", { count: normalized.length });
        } catch (error) {
          abort(error);
        }
      };
      return () => normalized;
    });
  }

  saveScheduleProposal(weeklyJobId, { now = new Date() } = {}) {
    return this.mutateSchedule(weeklyJobId, (tx, state) => {
      if (!state.job) throw new Error("Không tìm thấy kế hoạch tuần.");
      const entries = [...state.entries.values()];
      const proposal = proposeWeeklySchedule({
        job: state.job,
        days: state.days,
        entries,
        existingSlots: state.slots,
        externalOccupiedSlots: state.job.externalOccupiedSlots || [],
        now
      });
      if (!proposal.ok) {
        return { ok: false, slots: [], keptLocked: proposal.keptLocked, skippedUnapproved: proposal.skippedUnapproved, errors: proposal.errors };
      }
      const nowIso = new Date().toISOString();
      const slotStore = tx.objectStore("weeklyScheduleSlots");
      const activeAfter = [];
      for (const existing of state.slots) {
        if (existing.status === "planned" || existing.status === "ready_for_handoff") {
          slotStore.put({
            ...existing,
            status: "cancelled",
            invalidatedAt: nowIso,
            invalidationReason: "replaced_by_new_proposal",
            scheduleChangeId: crypto.randomUUID(),
            updatedAt: nowIso
          });
        } else if (ACTIVE_SLOT_STATUSES.includes(existing.status)) {
          activeAfter.push(existing);
        }
      }
      const created = proposal.proposed.map((plan) => ({
        schemaVersion: 1,
        id: `slot_${crypto.randomUUID()}`,
        ...plan,
        status: "planned",
        scheduleChangeId: crypto.randomUUID(),
        scheduleConfirmedAt: null,
        handoffConfirmedAt: null,
        confirmedXAccountLabel: null,
        confirmedXScheduledAt: null,
        confirmedXScheduledUtcMs: null,
        confirmedXDate: null,
        confirmedXLocalTime: null,
        confirmedNote: null,
        externalReconciliationRequired: false,
        invalidatedAt: null,
        invalidationReason: null,
        createdAt: nowIso,
        updatedAt: nowIso
      }));
      const nextActive = [...activeAfter, ...created];
      const check = validateScheduleSlots({
        job: state.job,
        days: state.days,
        slots: nextActive,
        entriesByPostId: state.entries,
        externalOccupiedSlots: state.job.externalOccupiedSlots || [],
        now
      });
      if (!check.ok) {
        throw new Error(check.errors.map(({ message }) => message).join(" "));
      }
      for (const slot of created) slotStore.add(slot);
      tx.objectStore("weeklyJobs").put({ ...state.job, updatedAt: nowIso });
      recordScheduleEvent(tx, weeklyJobId, null, null, "schedule_proposed", {
        proposedCount: created.length, lockedCount: proposal.keptLocked.length, unapprovedCount: proposal.skippedUnapproved.length
      });
      return { ok: true, slots: created, keptLocked: proposal.keptLocked, skippedUnapproved: proposal.skippedUnapproved, errors: [] };
    });
  }

  updateSlotTime(weeklyJobId, slotId, expectedScheduleChangeId, { date, localTime, now = new Date() }) {
    return this.mutateSchedule(weeklyJobId, (tx, state) => {
      if (!state.job) throw new Error("Không tìm thấy kế hoạch tuần.");
      const slot = state.slots.find(({ id }) => id === slotId);
      if (!slot || slot.weeklyJobId !== weeklyJobId) throw new Error("Không tìm thấy khung giờ đã chọn.");
      if (!["planned", "ready_for_handoff"].includes(slot.status)) {
        throw new Error("Chỉ có thể đổi giờ cho khung giờ chưa xác nhận trên X.");
      }
      if (slot.scheduleChangeId !== expectedScheduleChangeId) {
        throw new Error("Khung giờ đã thay đổi ở thao tác khác. Hãy tải lại lịch.");
      }
      const day = state.days.find((d) => d.date === date);
      if (!day) throw new Error("Ngày đã chọn không nằm trong tuần kế hoạch.");
      const converted = zonedDateTimeToUtc(date, localTime, state.job.timezone);
      if (!converted.ok) throw new Error(converted.message);
      const nowIso = new Date().toISOString();
      const updated = {
        ...slot,
        dayIndex: day.dayIndex,
        date,
        localTime,
        scheduledAt: converted.scheduledAt,
        scheduledUtcMs: converted.utcMs,
        preferredWindow: isPreferredTime(localTime, state.job.postingPreferences),
        status: "planned",
        scheduleConfirmedAt: null,
        scheduleChangeId: crypto.randomUUID(),
        updatedAt: nowIso
      };
      const candidateSlots = state.slots.map((row) => row.id === slotId ? updated : row);
      const check = validateScheduleSlots({
        job: state.job,
        days: state.days,
        slots: candidateSlots,
        entriesByPostId: state.entries,
        externalOccupiedSlots: state.job.externalOccupiedSlots || [],
        now
      });
      if (!check.ok) throw new Error(check.errors.map(({ message }) => message).join(" "));
      tx.objectStore("weeklyScheduleSlots").put(updated);
      recordScheduleEvent(tx, weeklyJobId, slot.postId, slot.id, "slot_time_updated", {
        from: slot.scheduledAt, to: updated.scheduledAt
      });
      return updated;
    });
  }

  swapSlotTimes(weeklyJobId, slotIdA, slotIdB, expectedChangeIds = {}, { now = new Date() } = {}) {
    return this.mutateSchedule(weeklyJobId, (tx, state) => {
      if (!state.job) throw new Error("Không tìm thấy kế hoạch tuần.");
      if (!slotIdA || !slotIdB || slotIdA === slotIdB) throw new Error("Hãy chọn hai khung giờ khác nhau để đổi chỗ.");
      const a = state.slots.find(({ id }) => id === slotIdA);
      const b = state.slots.find(({ id }) => id === slotIdB);
      if (!a || !b || a.weeklyJobId !== weeklyJobId || b.weeklyJobId !== weeklyJobId) {
        throw new Error("Không tìm thấy khung giờ cần đổi chỗ.");
      }
      if (!["planned", "ready_for_handoff"].includes(a.status) || !["planned", "ready_for_handoff"].includes(b.status)) {
        throw new Error("Chỉ có thể đổi chỗ hai khung giờ chưa xác nhận trên X.");
      }
      if (a.scheduleChangeId !== expectedChangeIds[slotIdA] || b.scheduleChangeId !== expectedChangeIds[slotIdB]) {
        throw new Error("Khung giờ đã thay đổi ở thao tác khác. Hãy tải lại lịch.");
      }
      const nowIso = new Date().toISOString();
      const nextA = {
        ...a, dayIndex: b.dayIndex, date: b.date, localTime: b.localTime, scheduledAt: b.scheduledAt,
        scheduledUtcMs: b.scheduledUtcMs, preferredWindow: b.preferredWindow, status: "planned",
        scheduleConfirmedAt: null, scheduleChangeId: crypto.randomUUID(), updatedAt: nowIso
      };
      const nextB = {
        ...b, dayIndex: a.dayIndex, date: a.date, localTime: a.localTime, scheduledAt: a.scheduledAt,
        scheduledUtcMs: a.scheduledUtcMs, preferredWindow: a.preferredWindow, status: "planned",
        scheduleConfirmedAt: null, scheduleChangeId: crypto.randomUUID(), updatedAt: nowIso
      };
      const candidateSlots = state.slots.map((row) => row.id === slotIdA ? nextA : row.id === slotIdB ? nextB : row);
      const check = validateScheduleSlots({
        job: state.job,
        days: state.days,
        slots: candidateSlots,
        entriesByPostId: state.entries,
        externalOccupiedSlots: state.job.externalOccupiedSlots || [],
        now
      });
      if (!check.ok) throw new Error(check.errors.map(({ message }) => message).join(" "));
      const store = tx.objectStore("weeklyScheduleSlots");
      store.put(nextA);
      store.put(nextB);
      recordScheduleEvent(tx, weeklyJobId, a.postId, a.id, "slot_time_updated", { swappedWith: b.id, to: nextA.scheduledAt });
      recordScheduleEvent(tx, weeklyJobId, b.postId, b.id, "slot_time_updated", { swappedWith: a.id, to: nextB.scheduledAt });
      return [nextA, nextB];
    });
  }

  confirmWeeklySchedule(weeklyJobId, confirmation, { now = new Date() } = {}) {
    return this.mutateSchedule(weeklyJobId, (tx, state) => {
      if (!state.job) throw new Error("Không tìm thấy kế hoạch tuần.");
      const expected = confirmation?.expectedSlotChangeIds;
      if (expected && typeof expected === "object") {
        const activeSchedulable = state.slots.filter((s) => ["planned", "ready_for_handoff"].includes(s.status));
        const expectedIds = Object.keys(expected);
        if (expectedIds.length !== activeSchedulable.length ||
            activeSchedulable.some((slot) => expected[slot.id] !== slot.scheduleChangeId)) {
          return { ok: false, issues: ["Lịch hoặc phiên bản bài đã thay đổi từ lúc mở xác nhận. Hãy tải lại lịch."], confirmedSlots: [] };
        }
      }
      const entries = [...state.entries.values()];
      const check = validateScheduleConfirmation({
        job: state.job,
        days: state.days,
        entries,
        slots: state.slots,
        confirmation,
        externalOccupiedSlots: state.job.externalOccupiedSlots || [],
        now
      });
      if (!check.ok) return { ok: false, issues: check.issues, confirmedSlots: [] };

      const nowIso = new Date().toISOString();
      const slotStore = tx.objectStore("weeklyScheduleSlots");
      const itemStore = tx.objectStore("weeklyPlanItems");
      const confirmedSlots = [];
      for (const slot of check.schedulableSlots) {
        const updated = {
          ...slot,
          status: "ready_for_handoff",
          publishingMode: DEFAULT_PUBLISHING_MODE,
          scheduleConfirmedAt: nowIso,
          scheduleChangeId: crypto.randomUUID(),
          updatedAt: nowIso
        };
        slotStore.put(updated);
        confirmedSlots.push(updated);
      }
      const skipReason = typeof confirmation.skipReason === "string" ? confirmation.skipReason.trim().slice(0, 300) : "";
      for (const postId of check.skippedPostIds) {
        const entry = state.entries.get(postId);
        if (entry?.item && entry.item.scheduleDisposition !== "skipped") {
          itemStore.put({
            ...entry.item,
            scheduleDisposition: "skipped",
            scheduleSkippedAt: nowIso,
            scheduleSkipReason: skipReason || null
          });
          recordScheduleEvent(tx, weeklyJobId, postId, null, "post_skipped", { reason: skipReason || null });
        }
      }
      const summary = {
        confirmedAt: nowIso,
        accountLabel: state.job.accountLabel,
        timezone: state.job.timezone,
        publishingMode: DEFAULT_PUBLISHING_MODE,
        confirmedCount: confirmedSlots.length,
        skippedCount: check.skippedPostIds.length
      };
      tx.objectStore("weeklyJobs").put({
        ...state.job,
        scheduleConfirmedAt: nowIso,
        scheduleConfirmationSummary: summary,
        updatedAt: nowIso
      });
      recordScheduleEvent(tx, weeklyJobId, null, null, "schedule_confirmed", summary);
      return { ok: true, issues: [], confirmedSlots };
    });
  }

  setPostScheduleSkip(weeklyJobId, postId, expectedReviewChangeId, skipped, reason = "") {
    return this.mutateSchedule(weeklyJobId, (tx, state) => {
      if (!state.job) throw new Error("Không tìm thấy kế hoạch tuần.");
      const entry = state.entries.get(postId);
      if (!entry?.item) throw new Error("Không tìm thấy bài trong kế hoạch.");
      if ((entry.item.reviewChangeId || null) !== (expectedReviewChangeId || null)) {
        throw new Error("Trạng thái bài đã thay đổi. Hãy tải lại lịch.");
      }
      const activeSlot = state.slots.find((s) => s.postId === postId && ACTIVE_SLOT_STATUSES.includes(s.status));
      if (skipped && activeSlot) {
        throw new Error("Không thể đánh dấu bỏ qua bài đang có khung giờ hoạt động.");
      }
      const nowIso = new Date().toISOString();
      const text = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
      const updated = {
        ...entry.item,
        scheduleDisposition: skipped ? "skipped" : null,
        scheduleSkippedAt: skipped ? nowIso : null,
        scheduleSkipReason: skipped ? (text || null) : null
      };
      tx.objectStore("weeklyPlanItems").put(updated);
      recordScheduleEvent(tx, weeklyJobId, postId, null, skipped ? "post_skipped" : "post_unskipped", { reason: text || null });
      return updated;
    });
  }

  prepareHandoffForSlot(weeklyJobId, slotId) {
    return this.transact(SCHEDULE_STORES, "readonly", (tx) => {
      const read = readScheduleState(tx, weeklyJobId);
      return () => {
        const state = read.result();
        const slot = state.slots.find(({ id }) => id === slotId);
        const entry = slot ? state.entries.get(slot.postId) : null;
        return prepareManualHandoffPackage({ job: state.job, entry, slot });
      };
    });
  }

  recordHandoffAction(weeklyJobId, slotId, actionType) {
    const allowed = ["handoff_text_copied", "handoff_image_downloaded", "handoff_open_x"];
    if (!allowed.includes(actionType)) return Promise.reject(new Error("Thao tác bàn giao không hợp lệ."));
    return this.mutateSchedule(weeklyJobId, (tx, state) => {
      const slot = state.slots.find(({ id }) => id === slotId);
      const entry = slot ? state.entries.get(slot.postId) : null;
      const prepared = prepareManualHandoffPackage({ job: state.job, entry, slot });
      if (!prepared.ok) throw new Error(prepared.issues.join(" "));
      if (actionType === "handoff_image_downloaded" && !prepared.pkg.hasImage) {
        throw new Error("Bài này không có ảnh đính kèm để tải xuống.");
      }
      recordScheduleEvent(tx, weeklyJobId, slot.postId, slot.id, actionType, {
        approvalId: slot.approvalId, contentRevisionId: slot.contentRevisionId, imageAssetId: slot.imageAssetId
      });
      return prepared.pkg;
    });
  }

  confirmManualScheduled(weeklyJobId, slotId, expectedScheduleChangeId, confirmationInput) {
    return this.mutateSchedule(weeklyJobId, (tx, state) => {
      const slot = state.slots.find(({ id }) => id === slotId);
      if (!slot || slot.weeklyJobId !== weeklyJobId) throw new Error("Không tìm thấy khung giờ cần xác nhận.");
      if (slot.scheduleChangeId !== expectedScheduleChangeId) {
        throw new Error("Khung giờ đã thay đổi. Hãy tải lại hàng chờ bàn giao trước khi xác nhận.");
      }
      const entry = state.entries.get(slot.postId);
      const prepared = prepareManualHandoffPackage({ job: state.job, entry, slot });
      if (!prepared.ok) throw new Error(prepared.issues.join(" "));
      const validated = validateManualConfirmation(confirmationInput, { job: state.job, slot });
      if (!validated.ok) throw new Error(validated.issues.join(" "));
      const nowIso = new Date().toISOString();
      const updated = {
        ...slot,
        status: "scheduled",
        handoffConfirmedAt: nowIso,
        ...validated.evidence,
        scheduleChangeId: crypto.randomUUID(),
        updatedAt: nowIso
      };
      tx.objectStore("weeklyScheduleSlots").put(updated);
      recordScheduleEvent(tx, weeklyJobId, slot.postId, slot.id, "handoff_scheduled_confirmed", {
        approvalId: slot.approvalId,
        contentRevisionId: slot.contentRevisionId,
        imageAssetId: slot.imageAssetId,
        confirmedXAccountLabel: updated.confirmedXAccountLabel,
        confirmedXScheduledAt: updated.confirmedXScheduledAt
      });
      return updated;
    });
  }

  resolveExternalReconciliation(weeklyJobId, slotId, expectedScheduleChangeId, { resolutionNote = "" } = {}) {
    return this.mutateSchedule(weeklyJobId, (tx, state) => {
      const slot = state.slots.find(({ id }) => id === slotId);
      if (!slot || slot.weeklyJobId !== weeklyJobId) throw new Error("Không tìm thấy khung giờ cần đối chiếu.");
      if (slot.status !== "needs_attention" || !slot.externalReconciliationRequired) {
        throw new Error("Khung giờ này không ở trạng thái cần đối chiếu trên X.");
      }
      if (slot.scheduleChangeId !== expectedScheduleChangeId) {
        throw new Error("Khung giờ đã thay đổi. Hãy tải lại lịch.");
      }
      const nowIso = new Date().toISOString();
      const note = typeof resolutionNote === "string" ? resolutionNote.trim().slice(0, 300) : "";
      const updated = {
        ...slot,
        status: "cancelled",
        externalReconciliationRequired: false,
        reconciledAt: nowIso,
        reconciliationNote: note || null,
        scheduleChangeId: crypto.randomUUID(),
        updatedAt: nowIso
      };
      tx.objectStore("weeklyScheduleSlots").put(updated);
      recordScheduleEvent(tx, weeklyJobId, slot.postId, slot.id, "slot_reconciled", {
        previousApprovalId: slot.approvalId,
        confirmedXScheduledAt: slot.confirmedXScheduledAt || slot.scheduledAt,
        reconciliationNote: updated.reconciliationNote
      });
      return updated;
    });
  }

  mutateSchedule(id, action) {
    return this.transact(SCHEDULE_STORES, "readwrite", (tx, abort) => {
      const read = readScheduleState(tx, id);
      let result;
      read.last.onsuccess = () => {
        try { result = action(tx, read.result()); } catch (error) { abort(error); }
      };
      return () => result;
    });
  }

  getImageQueue(id) {
    return this.transact([...STORES, "weeklyPostRevisions", "weeklyAssets"], "readonly", (tx) => {
      const read = readTextState(tx, id);
      const assets = tx.objectStore("weeklyAssets").index("job").getAll(id);
      return () => {
        const { job, days, items, revisions } = read.result();
        if (!job) return null;
        const revisionById = new Map(revisions.map((revision) => [revision.id, revision]));
        const byPost = new Map();
        for (const { blob, ...metadata } of assets.result) {
          if (!byPost.has(metadata.postId)) byPost.set(metadata.postId, []);
          byPost.get(metadata.postId).push(metadata);
        }
        const posts = [];
        for (const item of items) {
          const revision = revisionById.get(item.currentTextRevisionId);
          if (!revision) continue;
          const history = (byPost.get(item.id) || []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          posts.push({ item, revision, asset: history.find(({ id }) => id === item.currentImageAssetId), history });
        }
        return { job, days, plannedCount: items.length, posts };
      };
    });
  }

  getImageAsset(weeklyJobId, postId, assetId) {
    return this.transact(["weeklyAssets"], "readonly", (tx) => {
      const request = tx.objectStore("weeklyAssets").get(assetId);
      return () => {
        const asset = request.result;
        if (!asset || asset.weeklyJobId !== weeklyJobId || asset.postId !== postId) throw new Error("Không tìm thấy ảnh của bài đã chọn.");
        return asset;
      };
    });
  }

  saveImage(target, image, metadata, { allowReuse = false } = {}) {
    requireValidatedImage(image);
    const { source, role, altText } = metadata;
    if (!["gemini_web_user_download", "openai_api", "user_upload"].includes(source) ||
        !["illustrative_ai", "actual_user_photo"].includes(role) ||
        (source !== "user_upload" && role !== "illustrative_ai") || typeof altText !== "string") {
      throw new Error("Hãy xác nhận nguồn, vai trò và mô tả ảnh hợp lệ.");
    }
    return this.changeImage(target, (tx, item, revision, finish, abort) => {
      validateImageAssociation(item, target.weeklyJobId, revision, { promptRequired: true });
      const assets = tx.objectStore("weeklyAssets");
      const match = assets.index("hash").openCursor(image.hash);
      match.onsuccess = () => {
        try {
          const cursor = match.result;
          if (cursor?.value.postId === item.id) {
            cursor.continue();
            return;
          }
          const reused = cursor?.value;
          if (reused && !allowReuse) {
            finish({ status: "duplicate", postId: reused.postId });
            return;
          }
          const asset = {
            ...image, schemaVersion: 1, id: `asset_${crypto.randomUUID()}`, weeklyJobId: item.weeklyJobId, postId: item.id,
            basedOnTextRevisionId: revision.id, replacesAssetId: item.currentImageAssetId || null,
            reusedFromAssetId: reused?.id || null, source, role, altText: altText.trim(), createdAt: new Date().toISOString()
          };
          assets.add(asset);
          setImagePointer(tx, item, asset);
          finish({ status: "imported", assetId: asset.id });
        } catch (error) {
          abort(error);
        }
      };
    });
  }

  editImageAltText(target, altText) {
    if (typeof altText !== "string") throw new Error("Mô tả ảnh không hợp lệ.");
    return this.changeImage(target, (tx, item, _revision, finish, abort) => {
      if (item.imageStatus === "no_image_exception" || !item.currentImageAssetId) throw new Error("Bài chưa có ảnh đang sử dụng.");
      this.withPostAsset(tx, item, item.currentImageAssetId, abort, (asset) => {
        const value = altText.trim();
        if (value === asset.altText) return finish(asset.id);
        const updated = { ...asset, id: `asset_${crypto.randomUUID()}`, replacesAssetId: asset.id,
          altText: value, change: "alt_text", createdAt: new Date().toISOString() };
        tx.objectStore("weeklyAssets").add(updated);
        setImagePointer(tx, item, updated);
        finish(updated.id);
      });
    });
  }

  restoreImage(target, assetId) {
    return this.changeImage(target, (tx, item, _revision, finish, abort) => {
      this.withPostAsset(tx, item, assetId, abort, (asset) => {
        setImagePointer(tx, item, asset);
        finish(asset.id);
      });
    });
  }

  setImageException(target, reason) {
    if (reason !== null && typeof reason !== "string") throw new Error("Lý do ngoại lệ không hợp lệ.");
    return this.changeImage(target, (tx, item) => {
      tx.objectStore("weeklyPlanItems").put({
        ...invalidateReview(tx, item, "image_exception_changed"),
        imageStatus: reason !== null ? "no_image_exception" : item.currentImageAssetId ? "image_ready" : "image_needed",
        imageExceptionReason: reason?.trim() || null, imageChangeId: crypto.randomUUID()
      });
    });
  }

  recordImageError({ weeklyJobId, postId }, message) {
    return this.transact(["weeklyPlanItems"], "readwrite", (tx) => {
      const store = tx.objectStore("weeklyPlanItems");
      const request = store.get(postId);
      request.onsuccess = () => {
        const item = request.result;
        if (item?.weeklyJobId === weeklyJobId && item.currentTextRevisionId) {
          store.put({ ...item, imageImportErrorCount: (item.imageImportErrorCount || 0) + 1, lastImageImportError: message });
        }
      };
      return () => undefined;
    });
  }

  changeImage(target, action) {
    const { weeklyJobId, postId, textRevisionId, imageChangeId, reviewChangeId = null } = target;
    return this.transact(ASSET_STORES, "readwrite", (tx, abort) => {
      const job = tx.objectStore("weeklyJobs").get(weeklyJobId);
      const request = tx.objectStore("weeklyPlanItems").get(postId);
      let result;
      request.onsuccess = () => {
        try {
          const item = request.result;
          if (!job.result || !item || item.weeklyJobId !== weeklyJobId) throw new Error("ID bài không thuộc kế hoạch đã chọn.");
          if (!item.currentTextRevisionId) throw new Error("Bài chưa có phiên bản văn bản hợp lệ.");
          if (item.currentTextRevisionId !== textRevisionId || (item.imageChangeId || null) !== imageChangeId ||
              (item.reviewChangeId || null) !== reviewChangeId) {
            throw new Error("Văn bản, ảnh hoặc quyết định duyệt đã thay đổi. Hãy tải lại hàng chờ trước khi tiếp tục.");
          }
          const current = tx.objectStore("weeklyPostRevisions").get(textRevisionId);
          current.onsuccess = () => {
            try {
              validateImageAssociation(item, weeklyJobId, current.result);
              action(tx, item, current.result, (value) => { result = value; }, abort);
            } catch (error) {
              abort(error);
            }
          };
        } catch (error) {
          abort(error);
        }
      };
      return () => result;
    });
  }

  withPostAsset(tx, item, assetId, abort, action) {
    const request = tx.objectStore("weeklyAssets").get(assetId);
    request.onsuccess = () => {
      try {
        const asset = request.result;
        if (!asset || asset.weeklyJobId !== item.weeklyJobId || asset.postId !== item.id) throw new Error("Ảnh không thuộc bài đã chọn.");
        action(asset);
      } catch (error) {
        abort(error);
      }
    };
  }

  setTextCharacterLimit(id, limit) {
    if (limit !== null && (!Number.isSafeInteger(limit) || limit < 1)) {
      return Promise.reject(new Error("Giới hạn ký tự phải là số nguyên dương hoặc để trống."));
    }
    return this.updateTextSetting("weeklyJobs", id, { textCharacterLimit: limit });
  }

  setTextContext(id, dayIndex, entries) {
    const items = selectConfirmedContext(entries);
    return this.updateTextSetting("weeklyDays", [id, dayIndex], { textContext: { id: crypto.randomUUID(), items } });
  }

  updateTextSetting(name, key, patch) {
    return this.transact([name], "readwrite", (tx, abort) => {
      const store = tx.objectStore(name);
      const request = store.get(key);
      request.onsuccess = () => {
        if (!request.result) abort(new Error("Không tìm thấy kế hoạch hoặc ngày đã chọn."));
        else store.put({ ...request.result, ...patch });
      };
      return () => undefined;
    });
  }

  importText({ weeklyJobId, dayIndex, raw, preview, rejectOnly = false }) {
    return this.transact([...TEXT_STORES, "weeklyReviewEvents", ...SCHEDULE_META_STORES], "readwrite", (tx, abort) => {
      const read = readTextState(tx, weeklyJobId);
      let attempt;
      read.last.onsuccess = () => {
        try {
          const state = read.result();
          const batch = getTextBatch(state, dayIndex);
          if (!batch) throw new Error("Không tìm thấy ngày để nhập.");
          const validation = prepareTextImport(raw, batch);
          const changed = validation.posts.filter((post) => !sameTextContent(post, batch.current.get(post.postId)));
          const planItems = new Map(batch.items.map((item) => [item.id, item]));
          if (!validation.errors.length && (rejectOnly || !preview ||
              preview.contextId !== (batch.day.textContext?.id || null) ||
              preview.characterLimit !== (batch.job.textCharacterLimit ?? null) ||
              changed.some(({ postId }) => (batch.current.get(postId)?.id || null) !== (preview.revisionIds[postId] || null) ||
                (planItems.get(postId)?.reviewChangeId || null) !== (preview.reviewChangeIds?.[postId] || null)))) {
            validation.errors.push({
              code: "stale_preview",
              message: "Kế hoạch, thiết lập hoặc bản nháp đã thay đổi từ lúc kiểm tra. Hãy kiểm tra lại trước khi nhập."
            });
          }

          const valid = !validation.errors.length;
          const createdAt = new Date().toISOString();
          const id = crypto.randomUUID();
          attempt = {
            schemaVersion: 1, id, weeklyJobId, dayIndex, date: batch.day.date, raw, createdAt,
            status: valid ? "imported" : "rejected",
            errors: validation.errors, warnings: validation.warnings, receivedCount: validation.receivedCount,
            importedPostIds: valid ? validation.posts.map(({ postId }) => postId) : [],
            changedPostIds: valid ? changed.map(({ postId }) => postId) : [],
            replay: valid && !changed.length, contextId: batch.day.textContext?.id || null,
            confirmedContext: batch.day.textContext?.items || [], characterLimit: batch.job.textCharacterLimit ?? null
          };
          tx.objectStore("weeklyTextImports").add(attempt);
          if (!valid) return;
          for (const post of changed) {
            const revision = {
              ...post, schemaVersion: 1, id: crypto.randomUUID(), weeklyJobId, importId: id,
              revisionNumber: (batch.current.get(post.postId)?.revisionNumber || 0) + 1, createdAt,
              warnings: validation.warnings.filter(({ postId }) => postId === post.postId)
            };
            tx.objectStore("weeklyPostRevisions").add(revision);
            tx.objectStore("weeklyPlanItems").put(withRevisedText(tx, planItems.get(post.postId), revision.id, "text_imported"));
          }
        } catch (error) {
          abort(error);
        }
      };
      return () => attempt;
    });
  }

  createPlan(plan, { duplicateJobId } = {}) {
    const { job, days, items } = plan;
    return this.transact(STORES, "readwrite", (tx, abort) => {
      const jobs = tx.objectStore("weeklyJobs");
      const dayStore = tx.objectStore("weeklyDays");
      const itemStore = tx.objectStore("weeklyPlanItems");
      const matches = jobs.index("accountWeek").getAll([job.accountRef, job.weekStartDate]);
      let result;
      matches.onsuccess = () => {
        const existing = matches.result;
        const confirmed = existing.some(({ id }) => id === duplicateJobId);
        if (existing.length && !confirmed) {
          const latest = existing.reduce((a, b) => a.createdAt >= b.createdAt ? a : b);
          result = { status: "duplicate", jobId: latest.id };
          return;
        }
        try {
          jobs.add(job);
          for (const day of days) dayStore.add(day);
          for (const item of items) itemStore.add(item);
          result = { status: "created", jobId: job.id };
        } catch (error) {
          abort(error);
        }
      };
      return () => result;
    });
  }
}

function setImagePointer(tx, item, asset) {
  tx.objectStore("weeklyPlanItems").put({
    ...invalidateReview(tx, item, "image_changed"), currentImageAssetId: asset.id, imageExceptionReason: null, imageChangeId: crypto.randomUUID(),
    imageStatus: asset.basedOnTextRevisionId === item.currentTextRevisionId ? "image_ready" : "stale_image"
  });
}

function recordReviewEvent(tx, item, type, details = {}) {
  tx.objectStore("weeklyReviewEvents").add({ schemaVersion: 1, id: crypto.randomUUID(), weeklyJobId: item.weeklyJobId,
    postId: item.id, type, createdAt: new Date().toISOString(), ...details });
}

function recordScheduleEvent(tx, weeklyJobId, postId, slotId, type, details = {}) {
  if (!tx.objectStoreNames.contains("weeklyScheduleEvents")) return;
  tx.objectStore("weeklyScheduleEvents").add({
    schemaVersion: 1, id: crypto.randomUUID(), weeklyJobId, postId, slotId, type,
    createdAt: new Date().toISOString(), ...details
  });
}

function invalidateScheduleSlotsForPost(tx, item, reason) {
  if (!tx.objectStoreNames.contains("weeklyScheduleSlots")) return;
  const slotStore = tx.objectStore("weeklyScheduleSlots");
  const request = slotStore.index("post").getAll(item.id);
  request.onsuccess = () => {
    const nowIso = new Date().toISOString();
    for (const slot of request.result || []) {
      if (slot.weeklyJobId !== item.weeklyJobId) continue;
      if (slot.status === "planned" || slot.status === "ready_for_handoff") {
        slotStore.put({
          ...slot,
          status: "cancelled",
          invalidatedAt: nowIso,
          invalidationReason: reason,
          scheduleChangeId: crypto.randomUUID(),
          updatedAt: nowIso
        });
        recordScheduleEvent(tx, item.weeklyJobId, item.id, slot.id, "slot_invalidated", {
          reason, previousStatus: slot.status, approvalId: slot.approvalId
        });
      } else if (slot.status === "scheduled") {
        slotStore.put({
          ...slot,
          status: "needs_attention",
          externalReconciliationRequired: true,
          invalidatedAt: nowIso,
          invalidationReason: reason,
          scheduleChangeId: crypto.randomUUID(),
          updatedAt: nowIso
        });
        recordScheduleEvent(tx, item.weeklyJobId, item.id, slot.id, "slot_reconciliation_required", {
          reason, previousStatus: "scheduled", approvalId: slot.approvalId,
          confirmedXScheduledAt: slot.confirmedXScheduledAt || slot.scheduledAt
        });
      }
    }
  };
}

function invalidateReview(tx, item, reason) {
  invalidateScheduleSlotsForPost(tx, item, reason);
  if (!item.currentApprovalId) return item;
  recordReviewEvent(tx, item, "approval_invalidated", { approvalId: item.currentApprovalId, reason });
  return { ...item, currentApprovalId: null, reviewStatus: "pending", reviewChangeId: crypto.randomUUID(), reviewUpdatedAt: new Date().toISOString() };
}

function withRevisedText(tx, item, id, reason) {
  const next = invalidateReview(tx, item, reason);
  return { ...next, currentTextRevisionId: id, status: "text_ready",
    imageExceptionReason: null, imageStatus: item.currentImageAssetId ? "stale_image" : "image_needed" };
}

function readReviewState(tx, id) {
  const text = readTextState(tx, id);
  const assets = tx.objectStore("weeklyAssets").index("job").getAll(id);
  const imports = tx.objectStore("weeklyTextImports").index("job").getAll(id);
  const approvals = tx.objectStore("weeklyApprovals").index("job").getAll(id);
  return { last: approvals, result: () => {
    const { job, days, items, revisions } = text.result();
    const byRevision = new Map(revisions.map((row) => [row.id, row]));
    const byAsset = new Map(assets.result.map((row) => [row.id, row]));
    const byApproval = new Map(approvals.result.map((row) => [row.id, row]));
    const entries = new Map(items.map((item) => [item.id, { job, item, revision: byRevision.get(item.currentTextRevisionId),
      asset: byAsset.get(item.currentImageAssetId), approval: byApproval.get(item.currentApprovalId) }]));
    return { job, days, entries, revisions, assets: assets.result, imports: imports.result, approvals: approvals.result };
  } };
}

function readScheduleState(tx, id) {
  const review = readReviewState(tx, id);
  const slots = tx.objectStore("weeklyScheduleSlots").index("job").getAll(id);
  const events = tx.objectStore("weeklyScheduleEvents").index("job").getAll(id);
  return { last: events, result: () => ({
    ...review.result(),
    slots: slots.result || [],
    events: events.result || []
  }) };
}

const newestFirst = (rows) => rows.sort((a, b) => (b.createdAt || b.approvedAt || "").localeCompare(a.createdAt || a.approvedAt || ""));
const assetMetadata = ({ blob, ...metadata }) => metadata;
const confirmedContext = (state, revision) => revision.confirmedContext ||
  state.imports.find(({ id }) => id === revision.importId)?.confirmedContext || [];

function expectReviewEntry(state, id, snapshot) {
  const entry = state.entries.get(id);
  if (!state.job || !entry || !matchesReviewSnapshot(entry.item, snapshot)) {
    throw new Error("Bài hoặc phiên bản đã thay đổi. Hãy tải lại bảng duyệt.");
  }
  return entry;
}

function readTextState(tx, id) {
  const job = tx.objectStore("weeklyJobs").get(id);
  const days = tx.objectStore("weeklyDays").index("job").getAll(id);
  const items = tx.objectStore("weeklyPlanItems").index("job").getAll(id);
  const revisions = tx.objectStore("weeklyPostRevisions").index("job").getAll(id);
  return { last: revisions, result: () => ({
    job: job.result, days: days.result.sort((a, b) => a.dayIndex - b.dayIndex),
    items: items.result.sort((a, b) => a.dayIndex - b.dayIndex || a.slot - b.slot), revisions: revisions.result
  }) };
}

export function getTextBatch(state, dayIndex) {
  const day = state.days.find((item) => item.dayIndex === dayIndex);
  if (!state.job || !day) return null;
  const revisions = new Map(state.revisions.map((revision) => [revision.id, revision]));
  const items = state.items.filter((item) => item.dayIndex === dayIndex);
  const current = new Map(items.map((item) => [item.id, revisions.get(item.currentTextRevisionId)]));
  const otherPosts = state.items.filter((item) => item.dayIndex !== dayIndex)
    .map((item) => revisions.get(item.currentTextRevisionId)).filter(Boolean);
  return { job: state.job, day, items, current, otherPosts };
}
