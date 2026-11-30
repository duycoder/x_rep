import { currentNoImageException, imageStatus } from "./weekly-assets.mjs";
import { prepareTextImport, TEXT_SCHEMA } from "./weekly-text.mjs";

export const HUMAN_CHECKS = Object.freeze(["text", "image", "warnings", "ready"]);
const PERSONAL = "potential_unsupported_personal_claim";

export function reviewSnapshot(item) {
  return {
    textRevisionId: item.currentTextRevisionId || null,
    imageAssetId: item.currentImageAssetId || null,
    imageChangeId: item.imageChangeId || null,
    reviewChangeId: item.reviewChangeId || null
  };
}

export function matchesReviewSnapshot(item, expected) {
  return !!expected && Object.entries(reviewSnapshot(item)).every(([key, value]) => value === expected[key]);
}

export function reviewWarnings(revision) {
  const warnings = new Map();
  for (const { code, message } of revision?.warnings || []) {
    const id = `${revision.id}:${code}`;
    warnings.set(id, { id, code, message, severity: code === PERSONAL ? "blocking" : "acknowledgement" });
  }
  return [...warnings.values()];
}

export function reviewReadiness({ job, item, revision, asset }) {
  const issues = [];
  let attachment = { imageAssetId: null, noImageExceptionId: null, noImageExceptionReason: null };
  if (!job || !item || item.weeklyJobId !== job.id) issues.push("Không tìm thấy bài thuộc kế hoạch đã chọn.");
  if (!item || !revision || revision.id !== item.currentTextRevisionId || revision.postId !== item.id ||
      revision.weeklyJobId !== item.weeklyJobId || !revision.text?.trim()) {
    issues.push("Thiếu phiên bản văn bản hiện tại.");
  }
  if (item) {
    const exception = currentNoImageException(item);
    if (exception) {
      attachment = { ...attachment, noImageExceptionId: exception.id, noImageExceptionReason: exception.reason };
    } else if (!asset || asset.id !== item.currentImageAssetId || asset.postId !== item.id || asset.weeklyJobId !== item.weeklyJobId) {
      issues.push("Cần ảnh hợp lệ hoặc ngoại lệ không ảnh đã xác nhận.");
    } else {
      attachment.imageAssetId = asset.id;
      if (imageStatus(item, revision, asset) !== "image_ready") issues.push("Ảnh chưa sẵn sàng cho phiên bản văn bản hiện tại.");
      if (!["gemini_web_user_download", "openai_api", "user_upload"].includes(asset.source) ||
          !["illustrative_ai", "actual_user_photo"].includes(asset.role) ||
          (asset.source !== "user_upload" && asset.role !== "illustrative_ai") ||
          !asset.altText?.trim()) issues.push("Cần nguồn, vai trò và alt text hợp lệ cho ảnh.");
    }
  }
  return { issues, warnings: reviewWarnings(revision), attachment };
}

function warningResolution(warnings, decisions = {}) {
  const issues = [];
  const resolved = [];
  for (const warning of warnings) {
    const decision = decisions[warning.id];
    if (warning.code === PERSONAL) {
      const evidence = typeof decision?.evidence === "string" ? decision.evidence.trim() : "";
      if (decision?.state !== "grounded" || !evidence) issues.push(`Cần xác nhận dữ kiện thật · ${warning.message}`);
      else resolved.push({ id: warning.id, code: warning.code, state: "grounded", evidence });
    } else if (decision?.state !== "acknowledged") {
      issues.push(`Cần xác nhận cảnh báo · ${warning.message}`);
    } else resolved.push({ id: warning.id, code: warning.code, state: "acknowledged" });
  }
  return { issues, resolved };
}

export function prepareApproval(entry, request) {
  const { issues, warnings, attachment } = reviewReadiness(entry);
  const { item } = entry;
  if (!item || !matchesReviewSnapshot(item, request.snapshot)) issues.push("Phiên bản hoặc quyết định đã thay đổi. Hãy tải lại và duyệt lại.");
  if (item && ["approved", "rejected", "deferred"].includes(item.reviewStatus)) {
    issues.push("Hãy mở lại bài ở trạng thái chờ duyệt trước khi phê duyệt.");
  }
  if (!HUMAN_CHECKS.every((key) => request.checks?.[key] === true)) issues.push("Cần đủ bốn xác nhận đã xem xét của người dùng.");
  const resolution = warningResolution(warnings, request.decisions);
  return { issues: [...issues, ...resolution.issues], attachment, reviewedWarnings: resolution.resolved };
}

export function assertPostApprovedForCurrentSnapshot({ weeklyJobId, job, item, revision, asset, approval }) {
  const { issues, warnings, attachment } = reviewReadiness({ job, item, revision, asset });
  if (!item || !approval || !item.currentApprovalId || item.currentApprovalId !== approval.id || approval.decision !== "approved" ||
      item.reviewStatus !== "approved" || approval.invalidatedAt || item.weeklyJobId !== weeklyJobId ||
      approval.weeklyJobId !== weeklyJobId || approval.postId !== item.id || approval.contentRevisionId !== revision?.id ||
      approval.imageAssetId !== attachment.imageAssetId || approval.noImageExceptionId !== attachment.noImageExceptionId ||
      approval.noImageExceptionReason !== attachment.noImageExceptionReason ||
      approval.imageChangeId !== (item.imageChangeId || null) || approval.reviewChangeId !== item.reviewChangeId ||
      !HUMAN_CHECKS.every((key) => approval.checks?.[key] === true)) issues.push("Chưa có phê duyệt hợp lệ cho phiên bản hiện tại.");
  if (approval) {
    const decisions = Object.fromEntries((approval.reviewedWarnings || []).map((decision) => [decision.id, decision]));
    issues.push(...warningResolution(warnings, decisions).issues);
    const ids = new Set(approval.reviewedWarningIds || []);
    if (warnings.length !== (approval.reviewedWarnings?.length || 0) ||
        ids.size !== warnings.length || warnings.some(({ id }) => !ids.has(id))) issues.push("Danh sách cảnh báo đã thay đổi.");
  }
  return { ok: !issues.length, issues };
}

export function reviewProgress(entries) {
  const counts = { planned: entries.length, text: 0, image: 0, ready: 0, approved: 0, rejected: 0, deferred: 0, attention: 0 };
  for (const entry of entries) {
    counts.text += Number(!!entry.revision);
    counts.image += Number(imageStatus(entry.item, entry.revision, entry.asset) === "image_ready");
    if (assertPostApprovedForCurrentSnapshot({ ...entry, weeklyJobId: entry.job.id }).ok) counts.approved++;
    else if (entry.item.reviewStatus === "rejected") counts.rejected++;
    else if (entry.item.reviewStatus === "deferred") counts.deferred++;
    else if (entry.item.reviewStatus === "approved") counts.attention++;
    else {
      const checks = reviewReadiness(entry);
      if (checks.issues.length || checks.warnings.some(({ severity }) => severity === "blocking")) counts.attention++;
      else counts.ready++;
    }
  }
  return { ...counts, remaining: counts.planned - counts.approved };
}

export const REVIEW_TEXT_FIELDS = Object.freeze({
  hook: "hook", text: "text", endingQuestion: "ending_question", topic: "topic", imagePrompt: "image_prompt", altText: "alt_text"
});

export function prepareReviewRevision({ job, day, item, current, source, changes, context, otherPosts }) {
  const content = Object.fromEntries(Object.entries(REVIEW_TEXT_FIELDS).map(([field, key]) => [
    key, Object.hasOwn(changes, field) ? changes[field] : source[field]
  ]));
  const raw = JSON.stringify({
    schema_version: TEXT_SCHEMA, weekly_job_id: job.id, day_index: day.dayIndex, date: day.date,
    posts: [{ ...content, post_id: item.id, category: item.category, image_role: source.imageRole,
      personal_context_ids: source.personalContextIds }]
  });
  const result = prepareTextImport(raw, { job, day: { ...day, textContext: { items: context } }, items: [item], otherPosts });
  if (result.errors.length) throw new Error(result.errors.map(({ message }) => message).join(" "));
  const fold = (line) => line.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").trim();
  const oldLines = new Set(current.text.split(/\n/).map(fold));
  const newClaim = result.posts[0].text.split(/\n/).map(fold).some((line) => !oldLines.has(line) &&
    /\b(minh|toi|tui|em)\s+(vua|da|moi|tung|di|an|uong|mua|gap|lam)\b|\b(sang nay|hom qua|tuan truoc|toi qua|thang truoc)\s+(minh|toi|tui|em|vua|da)\b/.test(line));
  if (newClaim && !result.warnings.some(({ code }) => code === PERSONAL)) result.warnings.push({
    code: PERSONAL, postId: item.id, message: "Có trải nghiệm cá nhân mới. Hãy xác nhận dữ kiện thật hỗ trợ câu này."
  });
  return { ...result.posts[0], warnings: result.warnings };
}
