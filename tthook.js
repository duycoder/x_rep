// Chạy trong trang TikTok (world MAIN, lúc trang vừa bắt đầu tải).
// Mỗi video TikTok trong dữ liệu trang có dạng
//   { id, privateItem, secret, video: { downloadAddr, playAddr }, author: { uniqueId, downloadSetting, privateAccount } }
// Có trong thẻ <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"> và trong phản hồi /api/... khi cuộn.
// Bắt link cùng các cờ quyền tải rồi báo cho ttsave.js (ttsave.js mới quyết định có cho tải không).
(() => {
  const seen = new Map(); // id -> chữ ký đã báo
  const str = (x) => (typeof x === "string" ? x : "");
  function walk(o, out, d) {
    if (!o || typeof o !== "object" || d > 120) return;
    if (Array.isArray(o)) {
      for (const x of o) walk(x, out, d + 1);
      return;
    }
    const v = o.video;
    if (typeof o.id === "string" && /^\d{8,25}$/.test(o.id) && v && typeof v === "object" && ("playAddr" in v || "downloadAddr" in v)) {
      const a = o.author && typeof o.author === "object" ? o.author : null;
      out.set(o.id, {
        id: o.id,
        user: a ? str(a.uniqueId) : str(o.author),
        // downloadAddr là bản TikTok dành cho "Lưu video"; không có thì dùng bản đang phát.
        url: str(v.downloadAddr) || str(v.playAddr),
        downloadSetting: a && typeof a.downloadSetting === "number" ? a.downloadSetting : undefined,
        privateAccount: a ? a.privateAccount === true : undefined,
        privateItem: o.privateItem === true,
        secret: o.secret === true,
        canDownload: o.itemControl && typeof o.itemControl.can_download === "boolean" ? o.itemControl.can_download : undefined
      });
    }
    for (const k in o) if (k !== "video") walk(o[k], out, d + 1);
  }
  function report(out) {
    const items = [];
    for (const [id, it] of out) {
      const sig = JSON.stringify(it);
      if (seen.get(id) === sig) continue;
      seen.set(id, sig);
      items.push(it);
    }
    if (items.length) window.postMessage({ source: "xcs-tt", type: "videos", items }, location.origin);
  }
  function scanText(text) {
    if (!text || (text.indexOf("playAddr") === -1 && text.indexOf("downloadAddr") === -1)) return;
    const out = new Map();
    try {
      walk(JSON.parse(text), out, 0);
    } catch (_) {
      return; // không phải JSON
    }
    report(out);
  }
  function scanInline(all) {
    for (const s of document.querySelectorAll("script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#SIGI_STATE, script[type='application/json']")) {
      if (s.__xcsSeen && all !== true) continue;
      s.__xcsSeen = true;
      scanText(s.textContent);
    }
  }
  document.addEventListener("DOMContentLoaded", scanInline);
  addEventListener("load", scanInline);
  addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.source !== "xcs-tt-ask") return;
    seen.clear();
    scanInline(true);
  });

  const API = /^https:\/\/([\w-]+\.)*tiktok\.com\/api\//;
  const abs = (u) => {
    try {
      return new URL(String(u), location.href).href;
    } catch (_) {
      return "";
    }
  };
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__xcsTtUrl = url;
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__xcsTtUrl && API.test(abs(this.__xcsTtUrl))) {
      this.addEventListener("load", () => {
        try {
          if (this.responseType === "" || this.responseType === "text") scanText(this.responseText);
          else if (this.responseType === "json" && this.response) scanText(JSON.stringify(this.response));
        } catch (_) {
          // bỏ qua
        }
      });
    }
    return origSend.apply(this, arguments);
  };
  const origFetch = window.fetch;
  window.fetch = function (input) {
    const p = origFetch.apply(this, arguments);
    try {
      const url = abs(typeof input === "string" ? input : input && (input.url || String(input)));
      if (url && API.test(url)) p.then((r) => (r.ok ? r.clone().text() : "")).then(scanText).catch(() => {});
    } catch (_) {
      // bỏ qua
    }
    return p;
  };
})();
