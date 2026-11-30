import { IMAGE_TYPES } from "./weekly-assets.mjs";
import { assertPostApprovedForCurrentSnapshot } from "./weekly-review.mjs";
import { DEFAULT_PUBLISHING_MODE, slotMatchesApproval, zonedDateTimeToUtc } from "./weekly-schedule.mjs";

export const X_NATIVE_SCHEDULER_URL = "https://x.com/home";

export function safeAssetFilename(postId, mimeType) {
  const base = String(postId || "post").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "post";
  const ext = IMAGE_TYPES[mimeType]?.[0] || "bin";
  return `${base}.${ext}`;
}

export function prepareManualHandoffPackage({ job, entry, slot }) {
  const issues = [];
  if (!job || !entry?.item || !slot) {
    return { ok: false, issues: ["Thiếu kế hoạch, bài viết hoặc khung giờ bàn giao."], pkg: null };
  }
  if (slot.weeklyJobId !== job.id || slot.postId !== entry.item.id) {
    issues.push("Khung giờ không khớp bài viết hoặc kế hoạch đã chọn.");
  }
  if (slot.publishingMode !== DEFAULT_PUBLISHING_MODE) {
    issues.push("Khung giờ không ở chế độ bàn giao thủ công X native scheduler.");
  }
  if (slot.status === "planned") {
    issues.push("Hãy xác nhận lịch tuần trước khi bàn giao sang X.");
  } else if (slot.status === "scheduled") {
    issues.push("Bài này đã được xác nhận hẹn giờ trên X. Không bàn giao trùng lặp.");
  } else if (slot.status === "needs_attention") {
    issues.push("Bài này đã thay đổi sau khi hẹn giờ trên X — hãy đối chiếu trên X trước.");
  } else if (slot.status !== "ready_for_handoff") {
    issues.push("Khung giờ không ở trạng thái sẵn sàng bàn giao.");
  }

  const guard = assertPostApprovedForCurrentSnapshot({ ...entry, weeklyJobId: job.id });
  if (!guard.ok) issues.push(...guard.issues);
  else if (!slotMatchesApproval(slot, entry)) {
    issues.push("Khung giờ đang trỏ tới phiên bản phê duyệt cũ. Hãy cập nhật lịch với bản đã duyệt mới nhất.");
  }

  if (issues.length) return { ok: false, issues, pkg: null };

  const { revision, asset } = entry;
  const hasImage = !!slot.imageAssetId && !!asset;
  return {
    ok: true,
    issues: [],
    pkg: Object.freeze({
      weeklyJobId: job.id,
      slotId: slot.id,
      postId: entry.item.id,
      accountLabel: job.accountLabel,
      timezone: job.timezone,
      date: slot.date,
      localTime: slot.localTime,
      scheduledAt: slot.scheduledAt,
      text: revision.text,
      altText: hasImage ? (asset.altText || "") : "",
      hasImage,
      imageAssetId: hasImage ? asset.id : null,
      imageMimeType: hasImage ? asset.mimeType : null,
      imageRole: hasImage ? asset.role : "no_image_exception",
      imageSource: hasImage ? asset.source : null,
      safeDownloadFilename: hasImage ? safeAssetFilename(entry.item.id, asset.mimeType) : null,
      noImageExceptionId: slot.noImageExceptionId || null,
      noImageExceptionReason: slot.noImageExceptionReason || null,
      xUrl: X_NATIVE_SCHEDULER_URL
    })
  };
}

export function validateManualConfirmation(input, { job, slot }) {
  const issues = [];
  if (!job || !slot) return { ok: false, issues: ["Thiếu thông tin khung giờ cần xác nhận."], evidence: null };
  if (slot.status !== "ready_for_handoff") {
    issues.push("Chỉ có thể xác nhận hẹn giờ trên X cho khung giờ đang ở trạng thái chờ bàn giao.");
  }
  if (input?.nativeConfirmed !== true) {
    issues.push("Hãy tích xác nhận rằng giao diện hẹn giờ gốc của X đã báo thành công.");
  }
  const confirmedXAccountLabel = typeof input?.confirmedAccountLabel === "string" ? input.confirmedAccountLabel.trim() : "";
  if (!confirmedXAccountLabel) {
    issues.push("Hãy nhập hoặc xác nhận tài khoản X đã dùng để hẹn giờ.");
  }
  const confirmedXDate = typeof input?.date === "string" ? input.date.trim() : slot.date;
  const confirmedXLocalTime = typeof input?.localTime === "string" ? input.localTime.trim() : slot.localTime;
  const converted = zonedDateTimeToUtc(confirmedXDate, confirmedXLocalTime, job.timezone);
  if (!converted.ok) {
    issues.push(converted.message);
  }
  const confirmedNote = typeof input?.note === "string" ? input.note.trim().slice(0, 300) : "";

  if (issues.length) return { ok: false, issues, evidence: null };
  return {
    ok: true,
    issues: [],
    evidence: {
      confirmedXAccountLabel,
      confirmedXDate,
      confirmedXLocalTime,
      confirmedXScheduledAt: converted.scheduledAt,
      confirmedXScheduledUtcMs: converted.utcMs,
      confirmedNote: confirmedNote || null
    }
  };
}

export function triggerAssetDownload(blob, filename, { doc = globalThis.document, urlApi = globalThis.URL } = {}) {
  if (!(blob instanceof Blob)) throw new Error("Không tìm thấy dữ liệu ảnh hợp lệ để tải xuống.");
  if (!doc || !urlApi?.createObjectURL) throw new Error("Trình duyệt không hỗ trợ tải tệp trực tiếp.");
  const href = urlApi.createObjectURL(blob);
  const link = doc.createElement("a");
  link.href = href;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  doc.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => urlApi.revokeObjectURL(href), 1500);
  }
}
