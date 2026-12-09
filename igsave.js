// Nút "⬇ Tải video" ở góc trên phải mỗi video trên Instagram (bảng tin, bài, reel), có thanh % khi đang tải.
// Link MP4 do ighook.js (trong trang) bắt được, theo mã bài; video thuộc bài nào thì tìm link /p/CODE hoặc /reel/CODE gần nhất.
// Dán link ở popup → mở tab bài đó và tự tải mọi video của bài.
(() => {
  const IG = globalThis.XcsInstagram;
  const posts = new Map(); // code -> { code, user, videos:[{ key, url, h, dur }] }
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== window || !m || m.source !== "xcs-ig" || m.type !== "videos" || !Array.isArray(m.items)) return;
    for (const it of m.items) {
      if (!it || typeof it.code !== "string" || !Array.isArray(it.videos) || !it.videos.length) continue;
      const old = posts.get(it.code);
      posts.set(it.code, { ...it, user: it.user || (old && old.user) || "" });
    }
  });
  const ask = () => window.postMessage({ source: "xcs-ig-ask" }, location.origin);
  ask();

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
        timer = setTimeout(() => {
          if (b.classList.contains("panel")) b.remove();
          else {
            reset();
            b.textContent = IDLE;
          }
        }, 6000);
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

  const CODE_IN = /\/(?:p|reels?|tv)\/(?!audio\/)([\w-]{5,40})(?:[/?#]|$)/;
  const codeOf = (href) => (String(href || "").match(CODE_IN) || [])[1] || null;

  // Bài chứa video: tổ tiên gần nhất có link tới bài; không có thì dùng link trang (trang một bài / reel).
  function postOf(v) {
    for (let el = v.parentElement, d = 0; el && d < 30; d++, el = el.parentElement) {
      const codes = [];
      for (const a of el.querySelectorAll('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]')) {
        const c = codeOf(a.getAttribute("href"));
        if (c && !codes.includes(c)) codes.push(c);
      }
      if (codes.length) return { el, code: codes.find((c) => posts.has(c)) || codes[0] };
      if (el.tagName === "ARTICLE") break; // bài trong bảng tin không có link: đừng lấn sang bài khác
    }
    const here = codeOf(location.pathname);
    return here ? { el: document.body, code: here } : null;
  }

  // Bài nhiều video (băng chuyền): khớp link đang phát, rồi độ dài video, rồi thứ tự trong bài.
  function pick(v, p, rec) {
    const list = rec.videos;
    if (list.length === 1) return 0;
    const src = v.currentSrc || v.src || "";
    const path = (u) => u.split("?")[0];
    if (src && !src.startsWith("blob:")) {
      const i = list.findIndex((x) => path(x.url) === path(src));
      if (i >= 0) return i;
    }
    if (Number.isFinite(v.duration) && v.duration > 0) {
      const near = list.map((x, i) => [i, Math.abs((x.dur || 0) - v.duration)]).filter(([, diff]) => diff < 0.6);
      if (near.length === 1) return near[0][0];
    }
    const inPost = [...p.el.querySelectorAll("video")];
    return Math.min(list.length - 1, Math.max(0, inPost.indexOf(v)));
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function recFor(code, ms) {
    for (let t = 0; !posts.has(code) && t < ms; t += 500) {
      if (t % 2000 === 0) ask();
      await wait(500);
    }
    return posts.get(code) || null;
  }
  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

  async function downloadOne(rec, n, view, label = "") {
    const it = rec.videos[n];
    if (!it || !IG.cdnOk(it.url)) return view.error("Instagram không cung cấp link tải cho video này.");
    const name = IG.fileName(rec, n);
    view.progress(`${label}Đang tải 0%`, 0);
    try {
      return await viaPage(it.url, name, view, label);
    } catch (e) {
      if (!(e instanceof TypeError)) return view.error(e.message);
      // TypeError = trình duyệt chặn đọc từ trang (CORS/mạng): nhờ trình quản lý tải của trình duyệt.
    }
    return viaBackground(it.url, name, view, label);
  }

  // Cách chính: tải ngay trong trang, kiểm tra đúng là MP4 rồi mới lưu (không bao giờ lưu trang HTML thành file).
  async function viaPage(url, name, view, label) {
    const r = await fetch(url, { credentials: "omit" });
    if (!r.ok) throw new Error(IG.describeHttp(r.status));
    if (!IG.videoType(r.headers.get("content-type"))) throw new Error(IG.describeInterrupt("NOT_VIDEO"));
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
        view.progress(`${label}Đang tải ${pct}% · ${mb(got)}/${mb(total)}`, pct);
      } else view.progress(`${label}Đang tải… ${mb(got)}`);
    }
    if (!IG.isMp4(chunks[0])) throw new Error(IG.describeInterrupt("NOT_VIDEO"));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(chunks, { type: "video/mp4" }));
    a.download = `instagram_${name}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    view.done(`✓ ${label}Đã tải (${mb(got)}) vào Downloads`);
  }

  // Dự phòng: chrome.downloads ở background; background tự xoá file nếu Instagram trả về trang web.
  async function viaBackground(url, name, view, label) {
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: "ig-download-video", url, name });
    } catch (_) {
      return view.error("Extension vừa cập nhật: F5 trang này.");
    }
    if (!res || !res.ok) return view.error((res && res.error) || "Không tải được.");
    for (let fails = 0; ; ) {
      await wait(400);
      let s;
      try {
        s = await chrome.runtime.sendMessage({ type: "ig-download-status", id: res.id });
      } catch (_) {
        s = null;
      }
      if (!s || s.error === "gone") {
        if (++fails > 5) return view.error("Không theo dõi được lượt tải (xem trong mục Tải xuống của trình duyệt).");
        continue;
      }
      if (s.state === "complete") return view.done(`✓ ${label}Đã tải${s.received ? ` (${mb(s.received)})` : ""} vào Downloads/instagram-video`);
      if (s.state === "interrupted") return view.error(IG.describeInterrupt(s.error));
      if (s.total > 0) {
        const pct = Math.min(99, Math.floor((s.received / s.total) * 100));
        view.progress(`${label}Đang tải ${pct}% · ${mb(s.received)}/${mb(s.total)}`, pct);
      } else view.progress(`${label}Đang tải… ${mb(s.received || 0)}`);
    }
  }

  async function onButton(v, view) {
    if (view.busy()) return;
    const p = postOf(v);
    if (!p) return view.error("Không nhận ra bài Instagram của video này. Mở bài rồi thử lại.");
    view.progress("Đang tìm link video…");
    const rec = await recFor(p.code, 1500);
    if (!rec) return view.error("Chưa có link video: mở bài này (hoặc F5) rồi thử lại.");
    return downloadOne(rec, pick(v, p, rec), view);
  }

  const btns = new Map(); // <video> -> { b, view }
  function findVideos() {
    for (const v of document.querySelectorAll("video")) {
      if (btns.has(v)) continue;
      const b = document.createElement("button");
      b.className = "vd";
      b.textContent = IDLE;
      b.title = "Tải video này về máy (MP4)";
      const view = ui(b);
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onButton(v, view);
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

  // Mở từ popup (dán link): tự tải mọi video của bài này, trạng thái hiện ở bảng nổi giữa trên.
  chrome.runtime
    .sendMessage({ type: "ig-pending" })
    .then(async (r) => {
      if (!r || !r.pending) return;
      const p = document.createElement("div");
      p.className = "vd panel";
      root.appendChild(p);
      const view = ui(p);
      const code = codeOf(location.pathname);
      if (!code) return view.error("Link không mở ra một bài Instagram (cần đăng nhập, hoặc bài đã bị xoá).");
      view.progress("Đang tìm video trong bài…");
      const rec = await recFor(code, 15000);
      if (!rec) return view.error("Bài này không có video, hoặc cần đăng nhập Instagram để xem.");
      for (let n = 0; n < rec.videos.length; n++) {
        const label = rec.videos.length > 1 ? `Video ${n + 1}/${rec.videos.length}: ` : "";
        await downloadOne(rec, n, view, label);
        if (p.classList.contains("err")) return;
      }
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
