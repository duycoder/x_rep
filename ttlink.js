// Phần dùng chung cho tải video TikTok (popup, ttsave.js, background.js, tests).
// Chỉ tải video mà chính TikTok cho phép tải: tác giả bật "Cho phép tải video" (downloadSetting = 0),
// video công khai, tài khoản không riêng tư. Không vượt quyền xem video riêng tư hay giới hạn khác.
(() => {
  const TT_HOST = /^(www\.|m\.)?tiktok\.com$/i;
  const SHORT_HOST = /^(vm|vt)\.tiktok\.com$/i;

  // Đọc link người dùng dán. Trả { ok:true, kind:"video"|"short", url, id?, user? } hoặc { ok:false, error }.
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
    const host = u.hostname.toLowerCase();
    if (SHORT_HOST.test(host)) {
      if (!/^\/[\w-]{5,}\/?$/.test(u.pathname)) return { ok: false, error: "Link rút gọn TikTok không đúng dạng." };
      return { ok: true, kind: "short", url: `https://${host}${u.pathname}` };
    }
    if (!TT_HOST.test(host)) return { ok: false, error: "Không phải link TikTok." };
    const p = u.pathname;
    if (/^\/t\/[\w-]{5,}\/?$/.test(p)) return { ok: true, kind: "short", url: `https://www.tiktok.com${p}` };
    let m = p.match(/^\/@([\w.-]+)\/video\/(\d{8,25})\/?$/);
    if (m) return { ok: true, kind: "video", user: m[1], id: m[2], url: `https://www.tiktok.com/@${m[1]}/video/${m[2]}` };
    m = p.match(/^\/(?:embed(?:\/v2)?|v)\/(\d{8,25})(?:\.html)?\/?$/);
    if (m) return { ok: true, kind: "video", id: m[1], url: `https://www.tiktok.com/@_/video/${m[1]}` };
    if (/^\/@[\w.-]+\/photo\/\d+/.test(p)) return { ok: false, error: "Đây là bài ảnh, không phải video: chưa hỗ trợ." };
    if (/^\/(@[\w.-]+\/)?live(\/|$)/.test(p)) return { ok: false, error: "Không hỗ trợ tải livestream." };
    if (/^\/@[\w.-]+\/?$/.test(p)) return { ok: false, error: "Đây là link trang cá nhân. Hãy dán link của một video." };
    return { ok: false, error: "Link TikTok này không phải một video (cần dạng tiktok.com/@ten/video/123…)." };
  }

  // Video có được phép tải không. it = { downloadSetting, privateItem, privateAccount, secret, url } do tthook.js gửi.
  function checkItem(it) {
    if (!it) return { ok: false, error: "Chưa có dữ liệu video: cuộn tới video hoặc F5 rồi thử lại." };
    if (it.privateItem === true || it.secret === true) return { ok: false, error: "Video riêng tư: không hỗ trợ tải." };
    if (it.privateAccount === true) return { ok: false, error: "Video của tài khoản riêng tư: không hỗ trợ tải." };
    if (typeof it.downloadSetting !== "number") return { ok: false, error: "TikTok không cho biết video này có được tải không, nên không tải." };
    if (it.downloadSetting !== 0 || it.canDownload === false) return { ok: false, error: "Tác giả đã tắt tải video này." };
    if (!it.url || !cdnOk(it.url)) return { ok: false, error: "TikTok không cung cấp link tải cho video này." };
    return { ok: true };
  }

  // Chỉ nhận link video trên máy chủ của TikTok (tránh tải link lạ do trang chèn vào).
  const CDN = /^([\w-]+\.)+(tiktok\.com|tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|tiktokv\.com|tiktokv\.us|tiktokv\.eu|byteoversea\.com|ibytedtos\.com)$/i;
  function cdnOk(url) {
    try {
      const u = new URL(url);
      return u.protocol === "https:" && CDN.test(u.hostname) && !/^(www|m)\.tiktok\.com$/i.test(u.hostname);
    } catch (_) {
      return false;
    }
  }

  // Lý do chrome.downloads dừng giữa chừng → câu dễ hiểu.
  function describeInterrupt(reason) {
    const r = String(reason || "");
    if (r === "NOT_VIDEO") return "TikTok trả về trang web thay vì video (link hết hạn hoặc bị chặn). F5 trang rồi thử lại.";
    if (r === "USER_CANCELED") return "Đã huỷ tải.";
    if (/^SERVER_(FORBIDDEN|UNAUTHORIZED|CERT_PROBLEM)$/.test(r)) return "TikTok từ chối (link hết hạn hoặc cần đăng nhập). F5 trang rồi thử lại.";
    if (/^SERVER_/.test(r)) return "Máy chủ TikTok lỗi, thử lại sau.";
    if (/^NETWORK_/.test(r)) return "Mất kết nối mạng khi đang tải.";
    if (r === "FILE_NO_SPACE") return "Ổ đĩa đầy.";
    if (/^FILE_/.test(r)) return "Không ghi được file vào thư mục Downloads.";
    return `Tải không thành công (${r || "không rõ lý do"}).`;
  }

  function describeHttp(status) {
    if (status === 401 || status === 403) return describeInterrupt("SERVER_FORBIDDEN");
    if (status === 404 || status === 410) return "Video không còn trên TikTok (đã xoá hoặc link hết hạn). F5 trang rồi thử lại.";
    return `Máy chủ TikTok lỗi (${status}), thử lại sau.`;
  }

  // Kiểu nội dung chấp nhận được cho video (không nhận HTML/JSON/text).
  function videoType(ct) {
    const t = String(ct || "").toLowerCase().split(";")[0].trim();
    return !t || /^video\//.test(t) || t === "application/octet-stream" || t === "binary/octet-stream";
  }

  // File MP4 bắt đầu bằng hộp "ftyp" (byte 4..7).
  function isMp4(bytes) {
    return !!bytes && bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  }

  function safeName(s) {
    return String(s || "").replace(/[^\w.-]/g, "_").slice(0, 80) || "tiktok";
  }

  globalThis.XcsTikTok = { parseLink, checkItem, cdnOk, describeInterrupt, describeHttp, videoType, isMp4, safeName };
})();
