// Nút "⬇ Tải video" ở góc trên phải mỗi video trên TikTok, có thanh % khi đang tải.
// Link + cờ quyền tải do tthook.js (trong trang) bắt được, theo id video. Chỉ tải khi XcsTikTok.checkItem cho phép
// (tác giả bật cho tải, video/tài khoản không riêng tư). Dán link ở popup → mở tab này và tự tải.
(() => {
  const TT = globalThis.XcsTikTok;
  const vids = new Map(); // id -> item
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== window || !m || m.source !== "xcs-tt" || m.type !== "videos" || !Array.isArray(m.items)) return;
    for (const it of m.items) if (it && typeof it.id === "string") vids.set(it.id, it);
  });
  window.postMessage({ source: "xcs-tt-ask" }, location.origin);

  const host = document.createElement("div");
  host.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483000";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    .vd { position: fixed; display: none; padding: 5px 10px; border-radius: 999px; border: 0; background: rgba(0,0,0,.62);
      color: #fff; font: 600 12px/1.3 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; cursor: pointer; white-space: nowrap; }
    .vd:hover { background-color: rgba(0,0,0,.82); }
    .vd.busy { cursor: default; background-image: linear-gradient(90deg, rgba(29,155,240,.9) var(--p, 0%), transparent var(--p, 0%)); }
    .vd.done { background: #00875a; }
    .vd.err { background: #c62828; white-space: normal; max-width: 240px; border-radius: 10px; text-align: left; }
    .panel { display: block; left: 50%; top: 16px; transform: translateX(-50%); padding: 8px 14px; font-size: 13px; max-width: 360px; }
  </style>`;
  document.documentElement.appendChild(host);

  const IDLE = "⬇ Tải video";
  // Giao diện trạng thái của một nút (hoặc bảng nổi khi tải từ popup).
  function ui(b) {
    let timer = 0;
    const reset = () => {
      b.classList.remove("busy", "done", "err");
      b.style.removeProperty("--p");
    };
    return {
      busy: () => b.classList.contains("busy"),
      progress(text, pct) {
        clearTimeout(timer);
        reset();
        b.classList.add("busy");
        if (pct != null) b.style.setProperty("--p", `${pct}%`);
        b.textContent = text;
      },
      done(text) {
        reset();
        b.classList.add("done");
        b.textContent = text;
        if (b.classList.contains("panel")) timer = setTimeout(() => b.remove(), 6000);
      },
      error(text) {
        reset();
        b.classList.add("err");
        b.textContent = `⚠ ${text}`;
        timer = setTimeout(() => {
          reset();
          if (b.classList.contains("panel")) b.remove();
          else b.textContent = IDLE;
        }, 7000);
      }
    };
  }

  const fromPath = (s) => (String(s || "").match(/\/video\/(\d{8,25})(?:[/?#]|$)/) || [])[1] || null;
  // Id của video đang xét: khung xgplayer "xgwrapper-0-<id>", thẻ <a> bao quanh, rồi tới link trang.
  function idOf(v) {
    for (let el = v, d = 0; el && d < 20; d++, el = el.parentElement) {
      const m = (el.id || "").match(/^xgwrapper-\d+-(\d{8,25})$/);
      if (m) return m[1];
    }
    const a = v.closest('a[href*="/video/"]');
    if (a) return fromPath(a.getAttribute("href"));
    const here = fromPath(location.pathname);
    if (here) return here;
    // Bảng tin: tổ tiên gần nhất có đúng một id video đã biết.
    for (let el = v.parentElement, d = 0; el && d < 15; d++, el = el.parentElement) {
      const ids = new Set();
      for (const l of el.querySelectorAll('a[href*="/video/"]')) {
        const id = fromPath(l.getAttribute("href"));
        if (id && vids.has(id)) ids.add(id);
      }
      if (ids.size === 1) return [...ids][0];
      if (ids.size > 1) return null;
    }
    return null;
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function itemFor(id, ms) {
    for (let t = 0; !vids.has(id) && t < ms; t += 500) {
      if (t % 2000 === 0) window.postMessage({ source: "xcs-tt-ask" }, location.origin);
      await wait(500);
    }
    return vids.get(id) || null;
  }
  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

  async function download(id, view, waitMs = 1500) {
    if (view.busy()) return;
    if (!id) return view.error("Không nhận ra video TikTok này. Mở trang của video rồi thử lại.");
    view.progress("Đang kiểm tra quyền tải…");
    const it = await itemFor(id, waitMs);
    const chk = TT.checkItem(it);
    if (!chk.ok) return view.error(chk.error);
    view.progress("Đang tải 0%", 0);
    try {
      return await viaPage(it, view);
    } catch (e) {
      if (!(e instanceof TypeError)) return view.error(e.message); // TikTok trả lỗi rõ ràng: báo luôn
      // TypeError = trình duyệt chặn đọc từ trang (CORS/mạng): nhờ trình quản lý tải của trình duyệt.
    }
    return viaBackground(it, view);
  }

  // Cách chính: tải ngay trong trang TikTok (cùng cookie + Referer như trình phát của TikTok),
  // kiểm tra đúng là MP4 rồi mới lưu. Không bao giờ lưu trang HTML thành file.
  async function viaPage(it, view) {
    const r = await fetch(it.url, { credentials: "include" });
    if (!r.ok) throw new Error(TT.describeHttp(r.status));
    if (!TT.videoType(r.headers.get("content-type"))) throw new Error(TT.describeInterrupt("NOT_VIDEO"));
    const total = Number(r.headers.get("content-length")) || 0;
    const chunks = [];
    let got = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total > 0) {
        const pct = Math.min(99, Math.floor((got / total) * 100));
        view.progress(`Đang tải ${pct}% · ${mb(got)}/${mb(total)}`, pct);
      } else view.progress(`Đang tải… ${mb(got)}`);
    }
    if (!TT.isMp4(chunks[0])) throw new Error(TT.describeInterrupt("NOT_VIDEO"));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(chunks, { type: "video/mp4" }));
    a.download = `tiktok_${TT.safeName(it.user)}_${TT.safeName(it.id)}.mp4`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    view.done(`✓ Đã tải (${mb(got)}) vào Downloads`);
  }

  // Dự phòng: chrome.downloads ở background; background tự xoá file nếu TikTok trả về trang web.
  async function viaBackground(it, view) {
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: "tt-download-video", item: it });
    } catch (_) {
      return view.error("Extension vừa cập nhật: F5 trang này.");
    }
    if (!res || !res.ok) return view.error((res && res.error) || "Không tải được.");
    view.progress("Đang tải 0%", 0);
    for (let fails = 0; ; ) {
      await wait(400);
      let s;
      try {
        s = await chrome.runtime.sendMessage({ type: "tt-download-status", id: res.id });
      } catch (_) {
        s = null;
      }
      if (!s || s.error === "gone") {
        if (++fails > 5) return view.error("Không theo dõi được lượt tải (xem trong mục Tải xuống của trình duyệt).");
        continue;
      }
      if (s.state === "complete") return view.done(`✓ Đã tải${s.received ? ` (${mb(s.received)})` : ""} vào Downloads/tiktok-video`);
      if (s.state === "interrupted") return view.error(TT.describeInterrupt(s.error));
      if (s.total > 0) {
        const pct = Math.min(99, Math.floor((s.received / s.total) * 100));
        view.progress(`Đang tải ${pct}% · ${mb(s.received)}/${mb(s.total)}`, pct);
      } else view.progress(`Đang tải… ${mb(s.received || 0)}`);
    }
  }

  const btns = new Map(); // <video> -> { b, view }
  function findVideos() {
    for (const v of document.querySelectorAll("video")) {
      if (btns.has(v)) continue;
      const b = document.createElement("button");
      b.className = "vd";
      b.textContent = IDLE;
      b.title = "Tải video này về máy (MP4), chỉ khi tác giả cho phép tải";
      const view = ui(b);
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        download(idOf(v), view);
      });
      root.appendChild(b);
      btns.set(v, { b, view });
    }
  }
  function place() {
    for (const [v, { b }] of btns) {
      if (!v.isConnected) {
        b.remove();
        btns.delete(v);
        continue;
      }
      const r = v.getBoundingClientRect();
      if (r.width < 120 || r.height < 90 || r.bottom < 40 || r.top > innerHeight - 30) {
        b.style.display = "none";
        continue;
      }
      b.style.display = "block";
      b.style.left = `${Math.max(4, Math.min(innerWidth, r.right) - (b.offsetWidth || 90) - 8)}px`;
      b.style.top = `${Math.max(8, r.top + 8)}px`;
    }
  }

  // Mở từ popup (dán link): tự tải video của trang này, trạng thái hiện ở bảng nổi giữa trên.
  chrome.runtime
    .sendMessage({ type: "tt-pending" })
    .then((r) => {
      if (!r || !r.pending) return;
      const p = document.createElement("div");
      p.className = "vd panel";
      root.appendChild(p);
      const view = ui(p);
      if (/\/photo\/\d+/.test(location.pathname)) return view.error("Link này là bài ảnh, không phải video: chưa hỗ trợ.");
      const id = fromPath(location.pathname);
      if (!id) return view.error("Link không mở ra một video TikTok (có thể video đã bị xoá hoặc link sai).");
      download(id, view, 15000);
    })
    .catch(() => {});

  let queued = false;
  const tick = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!chrome.runtime?.id) return; // extension đã tải lại: để trang cũ yên
      findVideos();
      place();
    });
  };
  new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true });
  addEventListener("scroll", tick, { passive: true, capture: true });
  addEventListener("resize", tick);
  setInterval(tick, 1000);
  tick();
})();
