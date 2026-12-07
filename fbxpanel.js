// Bảng "✨ Tạo bài viết cho X" dùng chung: trên Facebook (fbsave.js) và trên X (content.js, nút "✨ Viết lại" + dán bài).
// Bước 1: chọn mục tiêu → Bước 2: AI phân tích bài và viết (background.js "fbx-make") → Bước 3: chọn / sửa / viết lại / chép / đăng lên X.
// Cần fbxguide.js (self.XCSFbxOptions) nạp trước.
(() => {
  if (self.XCSFbxPanel) return;
  const CSS = `
    /* ---------- Bảng "Tạo bài viết cho X" ---------- */
    .fx { --bg: #fff; --fg: #0f1419; --mut: #536471; --line: #e3e7ea; --soft: #f5f8fa; --acc: #1d9bf0; --ok: #00875a; --bad: #d4183d;
      position: fixed; top: 64px; right: 16px; width: 410px; max-width: calc(100vw - 32px); max-height: calc(100vh - 84px);
      z-index: 5; display: flex; flex-direction: column; background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-radius: 16px;
      box-shadow: 0 12px 40px rgba(0,0,0,.25); font: 14px/1.45 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; overflow: hidden; }
    @media (prefers-color-scheme: dark) {
      .fx { --bg: #1c1e21; --fg: #e7e9ea; --mut: #8b98a5; --line: #33363a; --soft: #24272b; }
    }
    .fx * { box-sizing: border-box; }
    .fx .hd { display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-bottom: 1px solid var(--line); }
    .fx .hd b { flex: 1; font-size: 15px; }
    .fx .bd { padding: 14px; overflow: auto; display: flex; flex-direction: column; gap: 12px; }
    .fx .ft { padding: 10px 14px; border-top: 1px solid var(--line); display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .fx .ft:empty { display: none; }
    .fx button { font: inherit; cursor: pointer; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--fg);
      padding: 6px 12px; font-weight: 600; font-size: 13px; }
    .fx button:hover:not(:disabled) { background: var(--soft); }
    .fx button:disabled { opacity: .5; cursor: default; }
    .fx button.pri { background: var(--acc); border-color: var(--acc); color: #fff; }
    .fx button.pri:hover:not(:disabled) { filter: brightness(1.08); background: var(--acc); }
    .fx button.dark { background: var(--fg); border-color: var(--fg); color: var(--bg); }
    .fx button.dark:hover:not(:disabled) { background: var(--fg); color: var(--bg); opacity: .82; }
    .fx button.ic { border: 0; padding: 4px 8px; font-size: 16px; }
    .fx .grow { flex: 1; }
    .fx .lbl { font-size: 12px; font-weight: 700; color: var(--mut); text-transform: uppercase; letter-spacing: .03em; }
    .fx .src { background: var(--soft); border-radius: 12px; padding: 10px 12px; white-space: pre-wrap; font-size: 13px; color: var(--mut);
      max-height: 7.5em; overflow: hidden; position: relative; cursor: pointer; }
    .fx .src.open { max-height: none; cursor: default; }
    .fx .src:not(.open)::after { content: "Xem hết ▾"; position: absolute; right: 8px; bottom: 6px; background: var(--soft);
      color: var(--acc); font-weight: 600; padding-left: 8px; }
    .fx .goals { display: flex; flex-direction: column; gap: 6px; }
    .fx .goal { display: flex; align-items: flex-start; gap: 10px; text-align: left; border-radius: 12px; padding: 9px 12px; font-weight: 500; }
    .fx .goal .e { font-size: 18px; line-height: 1.2; }
    .fx .goal small { display: block; color: var(--mut); font-weight: 400; font-size: 12px; margin-top: 1px; }
    .fx .goal.on { border-color: var(--acc); background: color-mix(in srgb, var(--acc) 10%, var(--bg)); }
    .fx .goal.on .t::after { content: " ✓"; color: var(--acc); }
    .fx input.hint { width: 100%; border: 1px solid var(--line); background: var(--bg); color: var(--fg); border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 13px; }
    .fx .auds { display: flex; flex-wrap: wrap; gap: 6px; }
    .fx .aud { border-radius: 999px; padding: 5px 11px; font-weight: 500; font-size: 13px; }
    .fx .aud.on { border-color: var(--acc); background: color-mix(in srgb, var(--acc) 10%, var(--bg)); color: var(--acc); }
    .fx .note { font-size: 12px; color: var(--mut); }
    .fx .err { color: var(--bad); background: color-mix(in srgb, var(--bad) 8%, var(--bg)); border-radius: 10px; padding: 10px 12px; font-size: 13px; }
    /* đang xử lý */
    .fx .proc { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 18px 0 8px; }
    .fx .ring { width: 44px; height: 44px; border-radius: 50%; border: 4px solid var(--line); border-top-color: var(--acc); animation: xcsspin .9s linear infinite; }
    .fx .steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; align-self: stretch; }
    .fx .steps li { display: flex; gap: 10px; align-items: center; color: var(--mut); }
    .fx .steps li::before { content: "○"; width: 18px; text-align: center; }
    .fx .steps li.done { color: var(--fg); }
    .fx .steps li.done::before { content: "✓"; color: var(--ok); font-weight: 700; }
    .fx .steps li.now { color: var(--fg); font-weight: 600; }
    .fx .steps li.now::before { content: ""; width: 12px; height: 12px; margin: 0 3px; border-radius: 50%; border: 2px solid var(--acc);
      border-right-color: transparent; animation: xcsspin .7s linear infinite; }
    .fx .prog { font-size: 12px; color: var(--mut); text-align: center; min-height: 1.4em; }
    /* kết quả */
    .fx .ana { display: grid; grid-template-columns: auto 1fr; gap: 4px 8px; background: var(--soft); border-radius: 12px; padding: 10px 12px; font-size: 13px; }
    .fx .ana span:nth-child(odd) { color: var(--mut); white-space: nowrap; }
    .fx .card { border: 1px solid var(--line); border-radius: 14px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
    .fx .card.busy { opacity: .55; pointer-events: none; }
    .fx .tag { font-size: 12px; font-weight: 700; color: var(--acc); }
    .fx textarea { width: 100%; border: 0; resize: none; background: transparent; color: var(--fg); font: 15px/1.5 -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
      padding: 0; outline: none; overflow: hidden; }
    .fx .meta { display: flex; gap: 8px; align-items: center; font-size: 12px; color: var(--mut); }
    .fx .meta .cnt.over { color: var(--bad); font-weight: 700; }
    .fx .why { font-size: 12px; color: var(--mut); font-style: italic; }
    .fx .warn { font-size: 12px; color: #b26b00; }
    .fx .img { font-size: 12px; color: var(--mut); }
    .fx .tips { font-size: 12px; color: #b26b00; }
    .fx .tips:empty { display: none; }
    .fx .acts { display: flex; gap: 6px; flex-wrap: wrap; }
    .fx .acts button { padding: 5px 10px; font-size: 12px; }
    .fx .ok { color: var(--ok); }
    .fx textarea.paste { border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; min-height: 120px; max-height: 40vh;
      overflow: auto; resize: vertical; font-size: 14px; }
    @keyframes xcsspin { to { transform: rotate(360deg); } }
    /* Hiện / ẩn mượt (mờ dần + phóng nhẹ), không bật tắt cụt */
    .fx { visibility: hidden; opacity: 0; scale: .97; translate: 0 6px; pointer-events: none; transform-origin: top right;
      transition: opacity .16s ease-in, scale .16s ease-in, translate .16s ease-in, visibility 0s linear .16s; }
    .fx.on { visibility: visible; opacity: 1; scale: 1; translate: 0 0; pointer-events: auto;
      transition: opacity .22s cubic-bezier(.2,.8,.2,1), scale .32s cubic-bezier(.22,1.2,.36,1), translate .32s cubic-bezier(.22,1.2,.36,1), visibility 0s; }
    @media (prefers-reduced-motion: reduce) { .fx, .fx.on { transition: none; } }
  `;

  // root: shadow root để gắn bảng vào. layout(): gọi khi bảng mở / đóng (để trang xếp lại các nút của nó).
  function create({ root, layout = () => {} }) {
    const st = document.createElement("style");
    st.textContent = CSS;
    root.appendChild(st);
    // ---------- Bảng "Tạo bài viết cho X" ----------
    // Bước 1: chọn mục tiêu → Bước 2: AI phân tích bài và viết (màn hình đang xử lý) → Bước 3: chọn / sửa / viết lại / chép / đăng lên X.
    const { goals: GOALS, audiences: AUDS } = self.XCSFbxOptions;
    const GOAL = Object.fromEntries(GOALS.map((g) => [g[0], g]));
    // Khán giả nhắm tới: Việt Nam viết tiếng Việt; các khu vực khác viết tiếng Anh theo văn hoá nơi đó.
    const AUD = Object.fromEntries(AUDS.map((a) => [a[0], a]));
    const audNote = (k) => (k === "vn" ? "Viết tiếng Việt." : "Viết tiếng Anh theo cách nói và văn hoá nơi đó, không dịch từng chữ.");
    const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const xLen = (t) => [...String(t)].reduce((n, c) => n + (/\p{Extended_Pictographic}/u.test(c) ? 2 : 1), 0);

    const fx = document.createElement("div");
    fx.className = "fx";
    fx.innerHTML = `<div class="hd"><b>✨ Tạo bài viết cho X</b><button class="ic" data-a="discard" title="Bỏ hết, đóng bảng">✕</button></div>
      <div class="bd"></div><div class="ft"></div>`;
    root.appendChild(fx);
    const fxBody = fx.querySelector(".bd");
    const fxFoot = fx.querySelector(".ft");
    const S = { text: "", page: "", url: "", source: "fb", paste: false, goals: ["think"], audience: "vn", hint: "", reqId: 0, res: null, timer: null, busy: false };
    try {
      chrome.storage.local.get({ fbxGoals: ["think"], fbxAudience: "vn" }, (s) => {
        if (Array.isArray(s.fbxGoals) && s.fbxGoals.length) S.goals = s.fbxGoals.filter((g) => GOAL[g]);
        if (AUD[s.fbxAudience]) S.audience = s.fbxAudience;
      });
    } catch (_) {
      // extension vừa tải lại
    }

    // Mở bảng với bài gốc đã có chữ (page = tên page / @tài khoản, url = link bài; source: fb | x | paste).
    // onUse(text): có thì nút "𝕏 Đăng lên X" thành "↩ Điền vào ô soạn" (đang ở ô soạn bài trên X), trả về true nếu điền được.
    function open({ text = "", page = "", url = "", source = "fb", onUse = null } = {}) {
      S.onUse = onUse;
      stopWork();
      S.res = null;
      S.text = String(text || "").trim();
      S.page = page || "";
      S.url = url || "";
      S.source = source;
      S.paste = source === "paste";
      fx.classList.add("on");
      layout();
      viewSetup();
    }
    // Đang đọc bài (Facebook cần bấm "Xem thêm" trước khi có đủ chữ).
    function loading(msg) {
      stopWork();
      S.res = null;
      S.text = "";
      fx.classList.add("on");
      layout();
      fxBody.innerHTML = `<div class="proc"><div class="ring"></div><div class="prog">${esc(msg || "Đang đọc bài...")}</div></div>`;
      fxFoot.innerHTML = "";
    }
    function fail(msg) {
      fx.classList.add("on");
      fxBody.innerHTML = `<div class="err">${esc(msg)}</div>`;
      fxFoot.innerHTML = `<button data-a="discard">Đóng</button>`;
    }

    function viewSetup() {
      S.res = null;
      fxBody.innerHTML = `
        <div><div class="lbl">Bài gốc${S.page ? ` · ${esc(S.page)}` : ""}</div></div>
        ${S.paste
          ? `<textarea class="paste" placeholder="Dán bài muốn viết lại vào đây (bài của bạn hoặc bài hay bạn thấy)...">${esc(S.text)}</textarea>`
          : `<div class="src" data-a="expand">${esc(S.text)}</div>`}
        <div class="lbl">Bạn muốn bài trên X làm được gì?</div>
        <div class="goals">${GOALS.map(([k, e, t, d]) => `<button class="goal${S.goals.includes(k) ? " on" : ""}" data-goal="${k}">
          <span class="e">${e}</span><span><span class="t">${t}</span><small>${d}</small></span></button>`).join("")}</div>
        <div class="note">Chọn 1 mục tiêu: 3 bài để chọn. Chọn nhiều: mỗi mục tiêu 1–2 bài.</div>
        <div class="lbl">Viết cho khán giả ở đâu?</div>
        <div class="auds">${AUDS.map(([k, e, t]) => `<button class="aud${S.audience === k ? " on" : ""}" data-aud="${k}">${e} ${t}</button>`).join("")}</div>
        <div class="note aud-note">${audNote(S.audience)}</div>
        <input class="hint" placeholder="Ghi chú thêm (không bắt buộc), vd: viết cho người trẻ mới đi làm" value="${esc(S.hint)}">`;
      fxFoot.innerHTML = `<button class="pri" data-a="go"${canGo() ? "" : " disabled"}>⚡ Phân tích & viết</button><span class="grow"></span><button data-a="discard">Bỏ</button>`;
      if (S.paste && !S.text) setTimeout(() => fxBody.querySelector("textarea.paste")?.focus(), 50);
    }
    const canGo = () => S.goals.length > 0 && S.text.trim().length >= 10;

    function viewProcessing(label) {
      const t0 = Date.now();
      fxBody.innerHTML = `<div class="proc"><div class="ring"></div>
        <ul class="steps"><li class="done">Đọc bài gốc (${S.text.length} ký tự)</li><li class="now">Phân tích ý chính, giọng văn, người đọc</li>
        <li>${esc(label)}</li><li>Kiểm tra độ dài, emoji, không chép bài gốc</li></ul>
        <div class="prog">Đang bắt đầu...</div></div>`;
      fxFoot.innerHTML = `<span class="note grow" data-el="clock">0 giây</span><button data-a="cancel">Huỷ</button>`;
      const li = fxBody.querySelectorAll(".steps li");
      clearInterval(S.timer);
      S.timer = setInterval(() => {
        const s = Math.round((Date.now() - t0) / 1000);
        const c = fxFoot.querySelector('[data-el="clock"]');
        if (c) c.textContent = `${s} giây`;
        // Một lần gọi AI làm cả phân tích lẫn viết: chuyển bước theo thời gian cho dễ theo dõi.
        if (s === 4 && li[1]) {
          li[1].className = "done";
          li[2].className = "now";
        }
      }, 1000);
    }

    function setProgress(text) {
      const p = fxBody.querySelector(".prog");
      if (p) p.textContent = text;
    }

    function stopWork() {
      clearInterval(S.timer);
      S.reqId++;
      S.busy = false;
      try {
        chrome.runtime.sendMessage({ type: "fbx-cancel" });
      } catch (_) {
        // extension vừa tải lại
      }
    }

    function ask(extra) {
      const reqId = ++S.reqId;
      return new Promise((resolve) => {
        if (!chrome.runtime?.id) return resolve({ error: "Extension vừa được tải lại. Bấm F5 trang này." });
        try {
          chrome.runtime.sendMessage(
            { type: "fbx-make", reqId, text: S.text, page: S.page, source: S.source, goals: S.goals, audience: S.audience, hint: S.hint, ...extra },
            (res) => {
              if (reqId !== S.reqId) return resolve(null); // đã huỷ / đã bấm lại
              resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : res || { error: "Không có phản hồi" });
            }
          );
        } catch (e) {
          resolve({ error: e.message });
        }
      });
    }

    async function generate() {
      if (!canGo()) return;
      S.busy = true;
      viewProcessing(S.goals.length === 1 ? `Viết 3 bài "${GOAL[S.goals[0]][2]}"` : `Viết bài cho ${S.goals.length} mục tiêu`);
      const res = await ask({});
      if (!res) return;
      clearInterval(S.timer);
      S.busy = false;
      if (res.cancelled) return viewSetup();
      if (res.error) return viewError(res.error);
      const li = fxBody.querySelectorAll(".steps li");
      li.forEach((x) => (x.className = "done"));
      setProgress("Xong");
      S.res = res;
      setTimeout(() => S.res === res && viewResults(), 350);
    }

    function viewError(err) {
      fxBody.innerHTML = `<div class="err">${esc(err)}</div>`;
      fxFoot.innerHTML = `<button class="pri" data-a="go">Thử lại</button><button data-a="setup">Đổi mục tiêu</button><span class="grow"></span><button data-a="discard">Bỏ</button>`;
    }

    function cardHtml(p, i) {
      const g = GOAL[p.goal] || GOALS[2];
      return `<div class="card" data-i="${i}">
        <div class="tag">${g[1]} ${esc(g[2])}</div>
        <textarea rows="3" data-i="${i}">${esc(p.text)}</textarea>
        ${p.copied ? `<div class="warn">⚠ Hơi giống câu chữ bài gốc: sửa thêm hoặc bấm Viết lại</div>` : ""}
        ${p.why ? `<div class="why">${esc(p.why)}</div>` : ""}
        ${p.image ? `<div class="img">🖼 Ảnh nên dùng: ${esc(p.image)}</div>` : ""}
        <div class="tips"></div>
        <div class="meta"><span class="cnt"></span><span class="grow"></span><span class="ok" data-el="done"></span></div>
        <div class="acts"><button data-a="copy" data-i="${i}">📋 Chép</button><button class="dark" data-a="post" data-i="${i}">${S.onUse ? "↩ Điền vào ô soạn" : "𝕏 Đăng lên X"}</button>
          <button data-a="sched" data-i="${i}" title="Mở X, điền bài và tự chọn giờ hẹn kế tiếp">⏰ Hẹn giờ</button>
          <button data-a="redo" data-i="${i}">🔄 Viết lại</button></div></div>`;
    }

    function viewResults() {
      const { analysis: a = {}, posts, provider, model } = S.res;
      const row = (k, v) => (v ? `<span>${k}</span><span>${esc(v)}</span>` : "");
      fxBody.innerHTML = `
        <div class="ana">${row("💡 Ý chính", a.main_idea)}${row("🎭 Giọng", a.tone)}${row("👥 Viết cho", a.audience)}${row("✨ Điểm hay", a.hook)}</div>
        <div class="lbl">${posts.length} bài cho X · sửa trực tiếp trong khung</div>
        ${posts.map(cardHtml).join("")}
        <div class="note">Viết bởi ${esc(provider)}${model ? ` · ${esc(model)}` : ""}</div>`;
      fxBody.querySelectorAll("textarea").forEach(fit);
      fxFoot.innerHTML = `<button data-a="all">🔁 Viết lại tất cả</button><button data-a="setup">🎯 Đổi mục tiêu</button><span class="grow"></span><span class="sched-n"></span><label title="Mỗi bài hẹn giờ cách mọi bài đã hẹn ít nhất bao nhiêu phút">⏰ cách <input type="number" class="gap" min="5" max="1440" step="5" value="60" style="width:56px"> phút</label><button data-a="discard">🗑 Bỏ hết</button>`;
      try {
        chrome.storage.local.get({ schedGapMin: 60, schedList: [] }, ({ schedGapMin, schedList }) => {
          const g = fxFoot.querySelector("input.gap");
          if (g) g.value = schedGapMin;
          const list = schedList.filter((x) => x.at > Date.now());
          const n = fxFoot.querySelector(".sched-n");
          if (n && list.length) {
            n.textContent = `📅 ${list.length} bài đã hẹn`;
            n.title = list
              .map((x) => `${new Date(x.at).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}  ${x.text.slice(0, 60)}`)
              .join("\n");
          }
        });
      } catch (_) {
        // extension vừa tải lại
      }
    }

    // Ô chữ tự cao theo nội dung + đếm ký tự theo cách X tính (280).
    function fit(ta) {
      ta.style.height = "auto";
      ta.style.height = `${ta.scrollHeight}px`;
      const card = ta.closest(".card");
      const n = xLen(ta.value.trim());
      const c = card.querySelector(".cnt");
      c.textContent = `${n}/280${n > 280 ? " · quá dài" : ""}`;
      c.classList.toggle("over", n > 280);
      card.querySelector('[data-a="post"]').disabled = n > 280 || !ta.value.trim();
      card.querySelector('[data-a="sched"]').disabled = n > 280 || !ta.value.trim();
      card.querySelector(".tips").textContent = tipsOf(ta.value);
    }

    // Soát nhanh theo công thức bài chạy tốt: mở đầu mạnh, kết bằng câu hỏi, gọn trên điện thoại.
    function tipsOf(t) {
      const lines = String(t).split(/\n/).map((x) => x.trim()).filter(Boolean);
      if (!lines.length) return "";
      const out = [];
      if (!/[?？]/.test(lines[lines.length - 1])) out.push("chưa kết bằng câu hỏi (câu hỏi cuối giúp có nhiều trả lời hơn)");
      if (/^(hôm nay (mình|tôi|tui) muốn chia sẻ|bạn có biết|cuộc sống là)/i.test(lines[0])) out.push("câu mở đầu yếu, nên đổi");
      if (xLen(lines[0]) > 140) out.push("dòng đầu hơi dài, nên tách cho dễ đọc");
      if ((t.match(/#\p{L}/gu) || []).length) out.push("nên bỏ hashtag");
      if ((t.match(/\p{Extended_Pictographic}/gu) || []).length > 3) out.push("hơi nhiều emoji");
      return out.length ? `💡 ${out.join(" · ")}` : "";
    }

    function textOf(i) {
      const ta = fxBody.querySelector(`textarea[data-i="${i}"]`);
      return ta ? ta.value.trim() : "";
    }

    function pick(i, action) {
      const p = S.res.posts[i];
      try {
        chrome.runtime.sendMessage({ type: "fbx-pick", action, page: S.page, url: S.url, source: S.text, goal: p.goal, audience: S.audience, suggested: p.text, text: textOf(i) });
      } catch (_) {
        // extension vừa tải lại: bỏ qua phần ghi lại
      }
    }

    async function copyText(t) {
      try {
        await navigator.clipboard.writeText(t);
        return true;
      } catch (_) {
        const ta = document.createElement("textarea");
        ta.value = t;
        ta.style.cssText = "position:fixed;left:-9999px";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      }
    }

    function flash(i, msg) {
      const d = fxBody.querySelector(`.card[data-i="${i}"] [data-el="done"]`);
      if (!d) return;
      d.textContent = msg;
      setTimeout(() => d.textContent === msg && (d.textContent = ""), 2500);
    }

    async function redo(i) {
      if (S.busy) return;
      const card = fxBody.querySelector(`.card[data-i="${i}"]`);
      const goal = S.res.posts[i].goal;
      S.busy = true;
      card.classList.add("busy");
      card.querySelector('[data-a="redo"]').textContent = "Đang viết lại...";
      const res = await ask({ only: goal, goals: [goal], avoid: S.res.posts.map((p, k) => textOf(k) || p.text) });
      if (!res) return;
      S.busy = false;
      if (res.error || res.cancelled || !res.posts?.length) {
        card.classList.remove("busy");
        card.querySelector('[data-a="redo"]').textContent = "🔄 Viết lại";
        flash(i, res.error ? "Lỗi, thử lại" : "");
        return;
      }
      S.res.posts[i] = { ...res.posts[0], goal };
      const tmp = document.createElement("div");
      tmp.innerHTML = cardHtml(S.res.posts[i], i);
      card.replaceWith(tmp.firstElementChild);
      fit(fxBody.querySelector(`textarea[data-i="${i}"]`));
    }

    function close() {
      stopWork();
      S.res = null;
      fx.classList.remove("on");
      layout();
      fxBody.innerHTML = "";
      fxFoot.innerHTML = "";
    }

    // Gõ trong bảng không được kích hoạt phím tắt của trang (Facebook: j, k, l; X: j, k, l, r, n...).
    ["keydown", "keyup", "keypress"].forEach((t) =>
      fx.addEventListener(t, (e) => {
        if (e.key === "Escape" && t === "keydown" && !S.busy) close();
        e.stopPropagation();
      })
    );
    fx.addEventListener("input", (e) => {
      if (e.target.matches("textarea.paste")) {
        S.text = e.target.value;
        const go = fxFoot.querySelector('[data-a="go"]');
        if (go) go.disabled = !canGo();
      } else if (e.target.matches("textarea")) fit(e.target);
      if (e.target.matches("input.hint")) S.hint = e.target.value;
      if (e.target.matches("input.gap")) {
        const v = Math.round(Number(e.target.value));
        if (v >= 5 && v <= 1440)
          try {
            chrome.storage.local.set({ schedGapMin: v });
          } catch (_) {
            // extension vừa tải lại
          }
      }
    });
    fx.addEventListener("click", async (e) => {
      const au = e.target.closest("[data-aud]");
      if (au && AUD[au.dataset.aud]) {
        S.audience = au.dataset.aud;
        fx.querySelectorAll("[data-aud]").forEach((x) => x.classList.toggle("on", x === au));
        const note = fx.querySelector(".aud-note");
        if (note) note.textContent = audNote(S.audience);
        try {
          chrome.storage.local.set({ fbxAudience: S.audience });
        } catch (_) {
          // extension vừa tải lại
        }
        return;
      }
      const g = e.target.closest("[data-goal]");
      if (g) {
        const k = g.dataset.goal;
        S.goals = S.goals.includes(k) ? S.goals.filter((x) => x !== k) : [...S.goals, k];
        g.classList.toggle("on", S.goals.includes(k));
        fxFoot.querySelector('[data-a="go"]').disabled = !canGo();
        try {
          chrome.storage.local.set({ fbxGoals: S.goals });
        } catch (_) {
          // extension vừa tải lại
        }
        return;
      }
      const b = e.target.closest("[data-a]");
      if (!b) return;
      const i = Number(b.dataset.i);
      switch (b.dataset.a) {
        case "expand":
          b.classList.add("open");
          break;
        case "go":
        case "all":
          generate();
          break;
        case "setup":
          stopWork();
          viewSetup();
          break;
        case "cancel":
          stopWork();
          viewSetup();
          break;
        case "discard":
          close();
          break;
        case "copy": {
          const t = textOf(i);
          if (t && (await copyText(t))) {
            flash(i, "✓ Đã chép");
            pick(i, "copy");
          }
          break;
        }
        case "post": {
          const t = textOf(i);
          if (!t) break;
          if (S.onUse) {
            const ok = await S.onUse(t);
            flash(i, ok ? "✓ Đã điền, đọc lại rồi bấm Post" : "Không điền được, bấm 📋 Chép rồi Ctrl+V");
            if (ok) pick(i, "post");
            break;
          }
          window.open(`https://x.com/intent/post?text=${encodeURIComponent(t)}`, "_blank", "noopener");
          flash(i, "✓ Đã mở X, bấm Đăng ở đó");
          pick(i, "post");
          break;
        }
        case "sched": {
          // Ghi bài chờ hẹn giờ; trang X (content.js) sẽ mở bảng Schedule và tự chọn giờ kế tiếp.
          const t = textOf(i);
          if (!t) break;
          try {
            await chrome.storage.local.set({ schedPending: { text: t, ts: Date.now() } });
          } catch (_) {
            flash(i, "Extension vừa cập nhật: F5 trang này");
            break;
          }
          // Mở trang chủ X (không dùng /intent/post: trang đó tải lại khung soạn sau khi Confirm nên mất giờ hẹn).
          window.open("https://x.com/home", "_blank", "noopener");
          flash(i, "✓ Đã mở X, đang chọn giờ hẹn");
          pick(i, "post");
          break;
        }
        case "redo":
          redo(i);
          break;
      }
    });
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" && fx.classList.contains("on") && !S.busy) close();
    });
    chrome.runtime.onMessage.addListener((m) => {
      if (m && m.type === "fbx-progress" && m.reqId === S.reqId) setProgress(m.text);
    });
    return { el: fx, open, loading, fail, close, isOpen: () => fx.classList.contains("on"), isBusy: () => S.busy };
  }

  self.XCSFbxPanel = { create };
})();
