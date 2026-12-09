// Chạy trong trang Instagram (world MAIN, lúc trang vừa bắt đầu tải), sau iglink.js.
// Video của mỗi bài có sẵn trong dữ liệu trang (<script type="application/json">) và trong phản hồi
// /graphql, /api/v1/ khi cuộn. Bắt link MP4 (có tiếng) theo mã bài rồi báo cho igsave.js.
(() => {
  const IG = globalThis.XcsInstagram;
  if (!IG) return;
  const seen = new Map(); // code -> chữ ký đã báo
  function report(out) {
    const items = [];
    for (const [code, rec] of out) {
      const sig = rec.user + "|" + rec.videos.map((x) => x.url).join("|");
      if (seen.get(code) === sig) continue;
      seen.set(code, sig);
      items.push(rec);
    }
    if (items.length) window.postMessage({ source: "xcs-ig", type: "videos", items }, location.origin);
  }
  const scanText = (text) => {
    try {
      report(IG.extractText(text));
    } catch (_) {
      // bỏ qua
    }
  };
  function scanInline(all) {
    for (const s of document.querySelectorAll('script[type="application/json"]')) {
      if (s.__xcsSeen && all !== true) continue;
      s.__xcsSeen = true;
      scanText(s.textContent);
    }
  }
  document.addEventListener("DOMContentLoaded", scanInline);
  addEventListener("load", scanInline);
  addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.source !== "xcs-ig-ask") return;
    seen.clear();
    scanInline(true);
  });

  const API = /\/(api\/)?graphql(\/|\?|$)|\/api\/v1\//;
  const abs = (u) => {
    try {
      return new URL(String(u), location.href).href;
    } catch (_) {
      return "";
    }
  };
  const ours = (u) => {
    const a = abs(u);
    return !!a && /^https:\/\/([\w-]+\.)*instagram\.com\//.test(a) && API.test(a);
  };
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__xcsIgUrl = url;
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__xcsIgUrl && ours(this.__xcsIgUrl)) {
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
      const url = typeof input === "string" ? input : input && (input.url || String(input));
      if (url && ours(url)) p.then((r) => (r.ok ? r.clone().text() : "")).then(scanText).catch(() => {});
    } catch (_) {
      // bỏ qua
    }
    return p;
  };
})();
