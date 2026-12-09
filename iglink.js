// Phần dùng chung cho tải video Instagram (ighook.js trong trang, igsave.js, popup, background.js, tests).
// Dữ liệu bài Instagram có 2 dạng:
//   mới: { code, pk, user:{username}, video_versions:[{width,height,url}], video_duration, carousel_media:[{...}] }
//   cũ:  { shortcode, id, owner:{username}, is_video, video_url, edge_sidecar_to_children:{edges:[{node}]} }
// Chỉ tải video mà người dùng đang xem được bằng chính phiên đăng nhập của họ (không vượt quyền riêng tư).
(() => {
  const IG_HOST = /^(www\.|m\.)?instagram\.com$/i;
  const CODE = /^[\w-]{5,40}$/;
  const CHILD_KEYS = new Set(["carousel_media", "edge_sidecar_to_children"]);

  // Đọc link người dùng dán. Trả { ok:true, code, url, index? } hoặc { ok:false, error }.
  function parseLink(raw) {
    const text = String(raw || "").trim();
    if (!text) return { ok: false, error: "Chưa dán link." };
    let u;
    try {
      u = new URL(/^[a-z][\w+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    } catch (_) {
      return { ok: false, error: "Link không hợp lệ." };
    }
    if (!/^https?:$/.test(u.protocol)) return { ok: false, error: "Link không hợp lệ." };
    if (!IG_HOST.test(u.hostname)) return { ok: false, error: "Không phải link Instagram." };
    const p = u.pathname;
    const m = p.match(/^\/(?:[\w.]+\/)?(p|reels?|tv)\/([\w-]+)\/?$/);
    if (m && m[2] !== "audio" && CODE.test(m[2])) {
      const kind = m[1] === "p" ? "p" : m[1] === "tv" ? "tv" : "reel";
      const idx = Number(u.searchParams.get("img_index"));
      const out = { ok: true, code: m[2], url: `https://www.instagram.com/${kind}/${m[2]}/` };
      if (Number.isInteger(idx) && idx >= 1) out.index = idx;
      return out;
    }
    if (/^\/stories\//.test(p)) return { ok: false, error: "Chưa hỗ trợ tải story." };
    if (/^\/[\w.]+\/?$/.test(p) && !/^\/(explore|reels|direct|accounts)\/?$/.test(p)) {
      return { ok: false, error: "Đây là link trang cá nhân. Hãy dán link của một bài hoặc reel." };
    }
    return { ok: false, error: "Link Instagram này không phải một bài (cần dạng instagram.com/p/… hoặc /reel/…)." };
  }

  // Chỉ nhận link video trên máy chủ của Instagram/Facebook (tránh tải link lạ do trang chèn vào).
  const CDN = /^([\w-]+\.)+(cdninstagram\.com|fbcdn\.net)$/i;
  function cdnOk(url) {
    try {
      const u = new URL(url);
      return u.protocol === "https:" && CDN.test(u.hostname);
    } catch (_) {
      return false;
    }
  }

  const str = (x) => (typeof x === "string" ? x : "");
  function bestVersion(list) {
    let best = null;
    for (const v of list) {
      if (!v || !str(v.url)) continue;
      const area = (v.width || 0) * (v.height || 0);
      if (!best || area > best.area) best = { url: v.url, h: v.height || 0, area };
    }
    return best;
  }

  // Duyệt JSON, gom video theo mã bài. Trả Map code -> { code, user, videos:[{ key, url, h, dur }] }.
  // Video trong băng chuyền (carousel) giữ mã của bài cha, theo đúng thứ tự trong bài.
  function extract(json, out = new Map()) {
    (function walk(o, ctx, d) {
      if (!o || typeof o !== "object" || d > 150) return;
      if (Array.isArray(o)) {
        for (const x of o) walk(x, ctx, d + 1);
        return;
      }
      const code = str(o.code) || str(o.shortcode);
      if (!ctx.locked && CODE.test(code) && (o.pk || o.id)) {
        const u = (o.user && str(o.user.username)) || (o.owner && str(o.owner.username)) || ctx.user;
        ctx = { code, user: u, locked: false };
      }
      let url = "";
      let h = 0;
      if (Array.isArray(o.video_versions) && o.video_versions.length) {
        const b = bestVersion(o.video_versions);
        if (b) ({ url, h } = b);
      } else if (str(o.video_url) && o.is_video !== false) {
        url = o.video_url;
        h = (o.dimensions && o.dimensions.height) || 0;
      }
      if (url && ctx.code) {
        const rec = out.get(ctx.code) || { code: ctx.code, user: ctx.user || "", videos: [] };
        if (!rec.user && ctx.user) rec.user = ctx.user;
        const key = String(o.pk || o.id || url.split("?")[0]);
        const dur = typeof o.video_duration === "number" ? o.video_duration : 0;
        const old = rec.videos.find((x) => x.key === key);
        if (!old) rec.videos.push({ key, url, h, dur });
        else if (h > old.h) Object.assign(old, { url, h });
        out.set(ctx.code, rec);
      }
      for (const k in o) {
        if (k === "video_versions") continue;
        walk(o[k], CHILD_KEYS.has(k) && ctx.code ? { ...ctx, locked: true } : ctx, d + 1);
      }
    })(json, { code: "", user: "", locked: false }, 0);
    return out;
  }

  // Phản hồi của Instagram: một JSON, hoặc nhiều dòng JSON, có thể có tiền tố "for (;;);".
  function extractText(text, out = new Map()) {
    if (!text || (text.indexOf("video_versions") === -1 && text.indexOf("video_url") === -1)) return out;
    const body = text.replace(/^for \(;;\);/, "");
    try {
      return extract(JSON.parse(body), out);
    } catch (_) {
      // không phải một JSON: thử từng dòng
    }
    for (const line of body.split("\n")) {
      if (line.indexOf("video_versions") === -1 && line.indexOf("video_url") === -1) continue;
      try {
        extract(JSON.parse(line), out);
      } catch (_) {
        // dòng không phải JSON
      }
    }
    return out;
  }

  // Lý do chrome.downloads dừng giữa chừng → câu dễ hiểu.
  function describeInterrupt(reason) {
    const r = String(reason || "");
    if (r === "NOT_VIDEO") return "Instagram trả về trang web thay vì video (link hết hạn). F5 trang rồi thử lại.";
    if (r === "USER_CANCELED") return "Đã huỷ tải.";
    if (/^SERVER_(FORBIDDEN|UNAUTHORIZED|CERT_PROBLEM)$/.test(r)) return "Instagram từ chối (link hết hạn). F5 trang rồi thử lại.";
    if (/^SERVER_/.test(r)) return "Máy chủ Instagram lỗi, thử lại sau.";
    if (/^NETWORK_/.test(r)) return "Mất kết nối mạng khi đang tải.";
    if (r === "FILE_NO_SPACE") return "Ổ đĩa đầy.";
    if (/^FILE_/.test(r)) return "Không ghi được file vào thư mục Downloads.";
    return `Tải không thành công (${r || "không rõ lý do"}).`;
  }

  function describeHttp(status) {
    if (status === 401 || status === 403) return describeInterrupt("SERVER_FORBIDDEN");
    if (status === 404 || status === 410) return "Video không còn trên Instagram (đã xoá hoặc link hết hạn). F5 trang rồi thử lại.";
    return `Máy chủ Instagram lỗi (${status}), thử lại sau.`;
  }

  function videoType(ct) {
    const t = String(ct || "").toLowerCase().split(";")[0].trim();
    return !t || /^video\//.test(t) || t === "application/octet-stream" || t === "binary/octet-stream";
  }

  // File MP4 bắt đầu bằng hộp "ftyp" (byte 4..7).
  function isMp4(bytes) {
    return !!bytes && bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  }

  function safeName(s) {
    return String(s || "").replace(/[^\w.-]/g, "_").slice(0, 80) || "instagram";
  }

  // Tên file: user_CODE.mp4, bài nhiều video thêm _2, _3…
  function fileName(rec, n) {
    return `${safeName(rec.user)}_${safeName(rec.code)}${n > 0 ? `_${n + 1}` : ""}.mp4`;
  }

  globalThis.XcsInstagram = { parseLink, cdnOk, extract, extractText, describeInterrupt, describeHttp, videoType, isMp4, safeName, fileName };
})();
