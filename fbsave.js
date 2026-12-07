// Content script cho facebook.com
// - Mỗi bài (bảng tin, nhóm, trang) có nút "💾 Lưu bài" nổi ở khoảng trống bên phải bài, gần góc dưới.
// - Nút "✨ Tạo bài viết cho X" ngay trên: AI phân tích bài rồi viết bài mới cho X (cùng giọng, cùng ý, có emoji).
// - Bài của các page bạn chọn (Cài đặt → "Page Facebook để học") được tự lưu khi hiện ra, kể cả trên bảng tin.
// Không tự cuộn, không gửi gì lên Facebook. Chỉ bấm "Xem thêm" của bài để lấy đủ chữ.
// Bài đã lưu nằm ở "Chờ duyệt" trong trang Dữ liệu bài viết (bấm huy hiệu 💾 góc dưới bên trái).
(() => {
  if (window.__xcsFb) return;
  window.__xcsFb = true;

  // "nguoibl", "https://www.facebook.com/nguoibl", "profile.php?id=123" -> "nguoibl" / "id:123"
  const norm = (x) => {
    const s = String(x || "").trim().replace(/^https?:\/\/(www\.|web\.|m\.)?facebook\.com\//i, "");
    const id = (s.match(/profile\.php\?id=(\d+)/i) || [])[1];
    return id ? `id:${id}` : s.replace(/[/?#].*$/, "").toLowerCase();
  };
  let pages = [];
  let enabled = true;
  let autoBottom = true; // tự lưu mọi bài khi bạn cuộn tới đáy bài (đã đọc hết)
  const load = () =>
    chrome.storage.local.get({ fbPages: "nguoibl", fbSave: true, fbAutoBottom: true }, (s) => {
      enabled = !!s.fbSave;
      autoBottom = enabled && !!s.fbAutoBottom;
      pages = String(s.fbPages).split(/[\s,]+/).map(norm).filter(Boolean);
      scan();
    });
  const curPage = () => {
    const seg = (location.pathname.split("/")[1] || "").toLowerCase();
    const key = seg === "profile.php" ? `id:${new URLSearchParams(location.search).get("id") || ""}` : seg;
    return pages.includes(key) ? key : "";
  };

  // Phần chữ của bài (không phải bình luận).
  const MSG_SEL = '[data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"], [data-ad-preview="message"]';
  const MORE_RE = /^(xem thêm|see more)$/i;
  const NOT_PAGE = new Set(["groups", "watch", "stories", "photo", "photo.php", "permalink.php", "story.php", "reel", "events", "hashtag", "people"]);
  const sent = new Set();
  let saved = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- Huy hiệu góc dưới bên trái (bấm để mở trang Dữ liệu bài viết) ----------
  const badge = document.createElement("div");
  badge.setAttribute(
    "style",
    "position:fixed;left:16px;bottom:16px;z-index:2147483647;background:#1d9bf0;color:#fff;padding:6px 12px;border-radius:999px;" +
      "font:13px/1.3 -apple-system,Segoe UI,Roboto,Arial,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.2);display:none;cursor:pointer"
  );
  badge.title = "Bấm để xem dữ liệu bài viết, kiểm tra trùng và đưa vào dữ liệu train";
  badge.addEventListener("click", () => {
    try {
      chrome.runtime.sendMessage({ type: "fb-open-data" });
    } catch (_) {
      // extension vừa tải lại
    }
  });
  document.documentElement.appendChild(badge);
  const showBadge = (total) => {
    badge.textContent = `💾 Đã lưu ${saved} bài mới lần này${total != null ? ` · tổng ${total}` : ""} · 📋 Xem dữ liệu`;
    badge.style.display = "block";
  };

  // ---------- Đọc một bài ----------
  // Chữ nằm trong một bình luận? Lưu ý khung bài có thể bọc chính thẻ article của bài:
  // article đó KHÔNG phải bình luận (lỗi cũ: coi cả bài là bình luận nên báo "không có chữ").
  const CMT_LABEL = /bình luận|comment|trả lời|reply|phản hồi/i;
  const inComment = (el, post) => {
    const art = el.closest('[role="article"]');
    if (!art || art === post || !post.contains(art)) return false;
    if (CMT_LABEL.test(art.getAttribute("aria-label") || "")) return true;
    const outer = art.parentElement && art.parentElement.closest('[role="article"]');
    return !!outer && post.contains(outer); // article lồng trong article khác của bài = bình luận
  };
  // Phần chữ chính của bài. Bài nền màu (chữ to giữa khung) không có thẻ story_message: lấy khối chữ dài nhất ngoài bình luận.
  function textEl(post) {
    const msg = [...post.querySelectorAll(MSG_SEL)].find((el) => !inComment(el, post) && !(el.parentElement && el.parentElement.closest(MSG_SEL)));
    if (msg) return msg;
    let best = null;
    let bestLen = 0;
    post.querySelectorAll('div[dir="auto"], span[dir="auto"]').forEach((el) => {
      if (inComment(el, post) || el.closest('h2, h3, h4, a, [role="button"], [contenteditable="true"], [data-ad-rendering-role="profile_name"]')) return;
      const n = el.innerText.trim().length;
      if (n > bestLen) {
        best = el;
        bestLen = n;
      }
    });
    if (bestLen >= 20) return best;
    // Bài chữ trên nền màu (chữ to giữa khung): chữ không nằm trong thẻ dir="auto" và có khi nằm trong link/nút.
    // Lấy khối chữ dài nhất mà không chứa tên người đăng, nút, bình luận hay ô nhập.
    const BLOCK_OUT = '[data-ad-rendering-role="profile_name"], h2, h3, h4, [role="button"], [role="article"], [contenteditable="true"], [role="textbox"], img';
    post.querySelectorAll("div, span").forEach((el) => {
      if (inComment(el, post) || el.querySelector(BLOCK_OUT) || el.closest('h2, h3, h4, [contenteditable="true"], [data-ad-rendering-role="profile_name"]')) return;
      const t = el.innerText.trim();
      if (!/\s/.test(t) || /^[\d.,\sKkMTr]+$/.test(t)) return; // bỏ số đếm lượt thích...
      if (/^(bình luận dưới tên|viết bình luận|xem thêm bình luận|comment as|write a comment|view more comments)/i.test(t)) return; // chữ của ô bình luận
      if (t.length > bestLen) {
        best = el;
        bestLen = t.length;
      }
    });
    return bestLen >= 20 ? best : null;
  }
  async function readText(post) {
    let el = textEl(post);
    if (!el) return "";
    const more = [...el.querySelectorAll('[role="button"]')].find((b) => MORE_RE.test(b.innerText.trim()));
    if (more) {
      more.click(); // lấy đủ chữ của bài bị cắt
      await sleep(500);
      el = textEl(post) || el;
    }
    // bỏ chữ của nút "Ẩn bớt" / "See less" hiện ra sau khi bấm "Xem thêm"
    return el.innerText.replace(/[ \t]*(ẩn bớt|see less)[ \t]*$/gim, "").replace(/\n{3,}/g, "\n\n").trim();
  }
  // Người / page đăng bài: tên trong link ở đầu bài.
  function authorOf(post) {
    const a = [...post.querySelectorAll('[data-ad-rendering-role="profile_name"] a, h2 a, h3 a, h4 a')].find((x) => !inComment(x, post));
    if (!a) return { slug: "", name: "" };
    const name = a.innerText.trim();
    let slug = "";
    try {
      const u = new URL(a.href, location.origin);
      const seg = (u.pathname.split("/")[1] || "").toLowerCase();
      if (seg === "profile.php") slug = `id:${u.searchParams.get("id") || ""}`;
      else if (seg && !NOT_PAGE.has(seg)) slug = seg;
    } catch (_) {
      // link lạ
    }
    return { slug, name };
  }
  function postLink(post) {
    const a = post.querySelector('a[href*="/posts/"], a[href*="/videos/"], a[href*="story_fbid="], a[href*="/permalink/"]');
    if (!a) return "";
    try {
      const u = new URL(a.href, location.origin);
      const keep = ["story_fbid", "id", "fbid", "v"];
      [...u.searchParams.keys()].forEach((k) => keep.includes(k) || u.searchParams.delete(k));
      return u.href;
    } catch (_) {
      return "";
    }
  }

  // ---------- Lưu ----------
  function save(page, text, url) {
    return new Promise((resolve) => {
      if (!chrome.runtime?.id) return resolve(null);
      try {
        chrome.runtime.sendMessage({ type: "fb-save-post", page, text, url }, (res) => {
          if (chrome.runtime.lastError || !res) return resolve(null);
          if (res.added) saved++;
          showBadge(res.total);
          resolve(res);
        });
      } catch (_) {
        resolve(null);
      }
    });
  }
  async function savePost(post, btn) {
    const text = await readText(post);
    const { slug, name } = authorOf(post);
    if (text.length < 20) {
      if (btn) setDone(btn, "Không đọc được chữ");
      return;
    }
    sent.add(text);
    const res = await save(slug || name || "khác", text, postLink(post));
    if (btn) setDone(btn, !res ? "Lỗi, F5 thử lại" : res.added ? "✓ Đã lưu" : "✓ Đã có");
  }

  // ---------- Tìm các bài trên trang ----------
  // Facebook hay đổi giao diện nên dò theo nhiều dấu hiệu: khung bài trên bảng tin, tên người đăng, phần chữ của bài.
  const SEEDS = ['[aria-posinset]', '[role="article"]', '[data-ad-rendering-role="profile_name"]', MSG_SEL];
  const COMMENT_RE = /bình luận|comment|trả lời|reply|phản hồi/i;
  // Khung chứa từ 2 bài trở lên (2 tên người đăng / 2 dấu bài) thì không phải một bài.
  // Lỗi cũ: lúc mới mở trang chỉ có 1 bài nên khung leo lên tận cả cột bảng tin, các bài tải sau nằm trong đó nên không có nút.
  const MARKS = ['[aria-posinset]', '[data-ad-rendering-role="profile_name"]'];
  function overgrown(el) {
    return MARKS.some((m) => [...el.querySelectorAll(m)].filter((x) => !inComment(x, el)).length > 1);
  }
  function cardOf(seed, sel) {
    let box = seed;
    for (let el = seed.parentElement, i = 0; el && el !== document.body && i < 40; el = el.parentElement, i++) {
      if (el.querySelectorAll(sel).length > 1 || el.getBoundingClientRect().width > 900 || overgrown(el)) break;
      box = el;
    }
    return box;
  }
  // Tin nhắn Messenger (khung chat nổi, trang /messages) cũng là role="article" nhưng nằm trong role="log":
  // không phải bài đăng, không gắn nút, không tự lưu (lỗi cũ: tin nhắn riêng bị lưu thành bài của page).
  const inChat = (el) => !!el.closest('[role="log"]') || /^\/(messages|t)\//.test(location.pathname);
  function findPosts() {
    // Gỡ khung đã đánh dấu nhầm (nay chứa nhiều bài, hoặc là tin nhắn chat) để tìm lại từng bài.
    document.querySelectorAll("[data-xcs-post]").forEach((card) => {
      if (!overgrown(card) && !inChat(card)) return;
      delete card.dataset.xcsPost;
      delete card.dataset.xcsAuto;
      const b = buttons.get(card);
      if (b) b.remove();
      buttons.delete(card);
    });
    for (const sel of SEEDS) {
      document.querySelectorAll(sel).forEach((seed) => {
        if (seed.closest("[data-xcs-post]") || inChat(seed)) return; // đã thuộc một bài / tin nhắn chat
        if (seed.matches('[role="article"]') && COMMENT_RE.test(seed.getAttribute("aria-label") || "")) return; // bình luận
        const card = cardOf(seed, sel);
        if (card.closest("[data-xcs-post]") || card.querySelector("[data-xcs-post]")) return;
        const r = card.getBoundingClientRect();
        if (r.width < 300 || r.height < 80) return;
        card.dataset.xcsPost = "1";
      });
    }
    return [...document.querySelectorAll("[data-xcs-post]")];
  }

  // ---------- Nút "💾 Lưu bài" nổi ở khoảng trống bên phải mỗi bài, gần góc dưới ----------
  const layerHost = document.createElement("div");
  layerHost.style.cssText = "all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483646";
  document.documentElement.appendChild(layerHost);
  const layer = layerHost.attachShadow({ mode: "open" });
  layer.innerHTML = `<style>
    .b { position: fixed; display: none; padding: 6px 12px; border-radius: 999px; border: 1px solid #1d9bf0; background: #fff;
      color: #1d9bf0; font: 600 13px/1.2 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; cursor: pointer; white-space: nowrap;
      box-shadow: 0 2px 8px rgba(0,0,0,.12); }
    .b:hover { background: #e8f5fe; }
    .b.done { border-color: #00875a; color: #00875a; }
    .b.busy { cursor: progress; opacity: .85; }
    .b.busy::before { content: ""; display: inline-block; width: 11px; height: 11px; margin: 0 6px -1px 0; border-radius: 50%;
      border: 2px solid currentColor; border-right-color: transparent; animation: xcsspin .7s linear infinite; }
    @keyframes xcsspin { to { transform: rotate(360deg); } }
    .w { position: fixed; z-index: 1; display: none; flex-direction: column; align-items: stretch; gap: 6px; }
    .w .b { position: static; display: block; text-align: center; }
    .xb { background: #0f1419; border-color: #0f1419; color: #fff; }
    .xb:hover { background: #272c30; }
    .vd { position: fixed; display: none; z-index: 2; padding: 5px 10px; border-radius: 999px; border: 0; background: rgba(0,0,0,.62);
      color: #fff; font: 600 12px/1.2 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; cursor: pointer; white-space: nowrap; }
    .vd:hover { background: rgba(0,0,0,.82); }
    .vd.done { background: #00875a; }

  </style>`;
  const buttons = new Map(); // khung bài -> cụm nút (Tạo bài cho X + Lưu bài)
  function buttonFor(post) {
    const old = buttons.get(post);
    if (old) return old.querySelector(".save");
    const w = document.createElement("div");
    w.className = "w";
    const x = document.createElement("button");
    x.className = "b xb";
    x.title = "Viết bài mới cho X: cùng giọng, cùng hướng ý với bài này, có emoji";
    x.textContent = "✨ Tạo bài viết cho X";
    x.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openFbx(post);
    });
    const b = document.createElement("button");
    b.className = "b save";
    b.title = "Lưu chữ của bài này để model học (vào mục Chờ duyệt)";
    b.textContent = "💾 Lưu bài";
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDone(b, "Đang lưu...");
      savePost(post, b);
    });
    w.append(x, b);
    layer.appendChild(w);
    buttons.set(post, w);
    return b;
  }
  function setDone(b, text) {
    b.textContent = text;
    b.classList.toggle("done", /✓/.test(text));
    b.classList.toggle("busy", /^Đang/.test(text));
  }
  function place() {
    for (const [post, b] of buttons) {
      if (!post.isConnected) {
        b.remove();
        buttons.delete(post);
        continue;
      }
      const r = post.getBoundingClientRect();
      if (r.bottom < 40 || r.top > innerHeight - 40 || r.height < 80) {
        b.style.display = "none";
        continue;
      }
      b.style.display = "flex";
      const w = b.offsetWidth || 160;
      const h = (b.offsetHeight || 70) + 10;
      const roomRight = innerWidth - r.right > w + 16;
      b.style.left = `${roomRight ? r.right + 10 : r.right - w - 10}px`;
      // gần góc dưới của bài; bài cao hơn màn hình thì nút nằm ở đáy màn hình
      b.style.top = `${Math.max(Math.max(8, r.top), Math.min(r.bottom - h, innerHeight - h))}px`;
      // Bảng "Tạo bài viết cho X" đang mở: nút nào rơi vào vùng bảng thì ẩn, không đè lên bảng.
      if (fx.classList.contains("on")) {
        const p = fx.getBoundingClientRect();
        const bl = parseFloat(b.style.left);
        const bt = parseFloat(b.style.top);
        if (bl < p.right + 8 && bl + w > p.left - 8 && bt < p.bottom + 8 && bt + h > p.top - 8) b.style.display = "none";
      }
      // Cuộn tới đáy bài (đáy bài đã vào màn hình) = đã đọc hết: tự lưu.
      if (autoBottom && !post.dataset.xcsAuto && r.bottom <= innerHeight - 8 && r.bottom > 60) autoSave(post, b.querySelector(".save"));
    }
    placeVideos();
  }
  // ---------- Nút "⬇ Tải video" ở góc trên trái mỗi video (bài trên bảng tin, reel, trang video) ----------
  // Link MP4 do fbhook.js (trong trang) bắt được, theo id video; khung phát video có data-video-id.
  const vids = new Map(); // id -> { hd, sd }
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== window || !m || m.source !== "xcs-fb" || m.type !== "videos" || !Array.isArray(m.items)) return;
    for (const v of m.items) if (v && v.id) vids.set(String(v.id), { hd: v.hd || "", sd: v.sd || "" });
  });
  window.postMessage({ source: "xcs-fb-ask" }, location.origin); // xin lại các video đã có trước khi script này chạy
  const vbtns = new Map(); // khung video -> nút
  function findPlayers() {
    for (const el of document.querySelectorAll("[data-video-id]")) {
      if (vbtns.has(el) || inChat(el) || !el.dataset.videoId) continue;
      const b = document.createElement("button");
      b.className = "vd";
      b.textContent = "⬇ Tải video";
      b.title = "Tải video này về máy (MP4, HD nếu có)";
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        downloadVideo(el.dataset.videoId, b);
      });
      layer.appendChild(b);
      vbtns.set(el, b);
    }
  }
  function placeVideos() {
    for (const [el, b] of vbtns) {
      if (!el.isConnected) {
        b.remove();
        vbtns.delete(el);
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 90 || r.bottom < 40 || r.top > innerHeight - 30) {
        b.style.display = "none";
        continue;
      }
      b.style.display = "block";
      // góc trên phải (góc trái có nút tắt tiếng của reel)
      b.style.left = `${Math.max(4, Math.min(innerWidth, r.right) - (b.offsetWidth || 90) - 8)}px`;
      b.style.top = `${Math.max(60, r.top + 8)}px`; // không đè thanh trên cùng của Facebook
    }
  }
  async function downloadVideo(id, b) {
    let v = vids.get(id);
    if (!v) {
      window.postMessage({ source: "xcs-fb-ask" }, location.origin);
      await new Promise((r) => setTimeout(r, 600));
      v = vids.get(id);
    }
    if (!v) {
      b.textContent = "Chưa có link: bấm phát video rồi thử lại";
      setTimeout(() => (b.textContent = "⬇ Tải video"), 4000);
      return;
    }
    const q = v.hd ? "HD" : "SD";
    const name = (curPage() || (location.pathname.match(/^\/([\w.]+)/) || [])[1] || "facebook").replace(/[^\w.-]/g, "_");
    b.textContent = "Đang tải...";
    try {
      const res = await chrome.runtime.sendMessage({ type: "fb-download-video", url: v.hd || v.sd, filename: `facebook-video/${name}_${id}_${q}.mp4` });
      if (res && res.ok) {
        b.textContent = `✓ Đã tải (${q})`;
        b.classList.add("done");
      } else b.textContent = `Lỗi: ${(res && res.error) || "không tải được"}`;
    } catch (_) {
      b.textContent = "Extension vừa cập nhật: F5 trang này";
    }
  }

  let placing = false;
  function schedulePlace() {
    if (placing) return;
    placing = true;
    requestAnimationFrame(() => {
      placing = false;
      place();
    });
  }
  addEventListener("scroll", schedulePlace, { passive: true, capture: true });
  addEventListener("resize", schedulePlace);

  // ---------- Bảng "Tạo bài viết cho X" (fbxpanel.js, dùng chung với trang X) ----------
  const panel = self.XCSFbxPanel.create({ root: layer, layout: () => schedulePlace() });
  const fx = panel.el;
  let openFor = null; // bài đang mở trong bảng

  async function openFbx(post) {
    openFor = post;
    panel.loading("Đang đọc bài...");
    const text = await readText(post);
    if (openFor !== post) return;
    if (text.length < 20) {
      panel.fail("Không đọc được chữ của bài này (bài chỉ có ảnh / video, hoặc chưa tải xong). Cuộn lại một chút rồi bấm lại.");
      return;
    }
    const { slug, name } = authorOf(post);
    const page = slug || name || "";
    const url = postLink(post);
    // Lưu chữ gốc của bài để sau này dạy model (vào Chờ duyệt, trùng thì bỏ qua).
    if (!sent.has(text)) {
      sent.add(text);
      const w = buttons.get(post);
      save(page || "khác", text, url).then((res) => {
        if (res && w) setDone(w.querySelector(".save"), res.added ? "✓ Đã lưu" : "✓ Đã có");
      });
    }
    panel.open({ text, page, url, source: "fb" });
  }

  // Tự lưu một bài (mỗi bài một lần).
  function autoSave(post, btn, page) {
    if (post.dataset.xcsAuto) return;
    post.dataset.xcsAuto = "1";
    setDone(btn, "Đang đọc bài..."); // nút hiện vòng xoay
    readText(post).then((text) => {
      if (text.length < 20) {
        // Chữ có thể chưa tải xong: vẫn xoay, tự thử lại tối đa 3 lần, cách nhau 3 giây.
        const tries = +(post.dataset.xcsTry || 0) + 1;
        post.dataset.xcsTry = tries;
        if (tries < 3 && post.isConnected) {
          setTimeout(() => {
            delete post.dataset.xcsAuto;
            autoSave(post, btn, page);
          }, 3000);
          return;
        }
        return setDone(btn, "💾 Lưu bài"); // thật sự không có chữ (chỉ link/ảnh): trả nút về để bấm tay nếu muốn
      }
      if (sent.has(text)) return setDone(btn, "✓ Đã có");
      sent.add(text);
      const { slug, name } = authorOf(post);
      save(page || slug || name || "khác", text, postLink(post)).then((res) => {
        if (res) return setDone(btn, res.added ? "✓ Đã tự lưu" : "✓ Đã có");
        sent.delete(text);
        delete post.dataset.xcsAuto; // lỗi: lần sau cuộn qua thử lại
        setDone(btn, "Lỗi, bấm để lưu lại");
      });
    });
  }

  function scan() {
    if (!chrome.runtime?.id) return;
    const here = curPage();
    if (here) showBadge();
    findPlayers();
    for (const post of findPosts()) {
      const btn = buttonFor(post);
      // Tự lưu bài của page trong danh sách (trên trang của page hoặc trên bảng tin).
      if (enabled && !post.dataset.xcsAuto) {
        const { slug } = authorOf(post);
        if (here || (slug && pages.includes(slug))) autoSave(post, btn, slug || here);
      }
    }
    place();
  }

  let t = null;
  new MutationObserver(() => {
    clearTimeout(t);
    t = setTimeout(scan, 800);
  }).observe(document.body, { childList: true, subtree: true });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === "local" && (c.fbPages || c.fbSave || c.fbAutoBottom)) load();
  });
  load();
})();
