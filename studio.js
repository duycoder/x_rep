// Trang Content Studio (spec v2.1): Tổng quan · Khám phá · Ý tưởng · Bài viết · Kiến thức cá nhân · Định hướng · Nguồn · AI & chi phí · Cài đặt.
// Dữ liệu Studio cũ được ghi qua studio-core.js. Kế hoạch tuần dùng kho IndexedDB riêng.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const send = (m) =>
  new Promise((res) => chrome.runtime.sendMessage(m, (r) => res(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : r || { ok: false, error: "Không có phản hồi" })));
const fmtTime = (ts) => {
  if (!ts) return "";
  const d = new Date(ts);
  const same = d.toDateString() === new Date().toDateString();
  const hm = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return same ? hm : `${hm} ${d.getDate()}/${d.getMonth() + 1}`;
};
const ago = (ts) => {
  if (!ts) return "chưa lấy";
  const m = Math.round((Date.now() - ts) / 60e3);
  return m < 1 ? "vừa xong" : m < 60 ? `${m} phút trước` : m < 1440 ? `${Math.round(m / 60)} giờ trước` : `${Math.round(m / 1440)} ngày trước`;
};
function toast(t) {
  const el = $("#toast");
  el.textContent = t;
  el.style.display = "block";
  clearTimeout(el._t);
  el._t = setTimeout(() => (el.style.display = "none"), 3600);
}
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "–");
const usd = (n) => (n ? `$${n < 0.01 ? n.toFixed(4) : n.toFixed(3)}` : "$0");
const clone = (x) => JSON.parse(JSON.stringify(x));

const STATUS_VI = {
  New: "Mới", Saved: "Đã lưu", Dismissed: "Bỏ qua", Explored: "Đã nghĩ ý tưởng", Drafted: "Đã viết nháp",
  PendingReview: "Chờ duyệt", Approved: "Đã duyệt", Rejected: "Bỏ", Filled: "Đã điền vào X", Published: "Đã đăng",
  Running: "Đang chạy", Succeeded: "Xong", Failed: "Lỗi", Skipped: "Bỏ qua", Cancelled: "Đã huỷ",
  active: "Đang dùng", paused: "Tạm dừng", archived: "Lưu trữ", suggested: "AI gợi ý"
};
const ORIGIN_VI = { user: "Bạn nhập", imported: "Bạn nhập từ file", derived: "Rút từ bài đã duyệt", inferred: "Suy đoán", external: "Nguồn ngoài" };
const TRUSTED = ["user", "imported", "derived"];
const TASK_VI = { discover: "Tìm cơ hội", ideate: "Nghĩ ý tưởng", write: "Viết nháp", critique: "Phê bình", rewrite: "Viết lại", test: "Thử AI" };
const PROVIDERS = { groq: "Groq", gemini: "Gemini", openai: "ChatGPT", claude: "Claude", ollama: "Ollama (trên máy)" };
const badge = (s, label) => `<span class="badge ${esc(s)}">${esc(label || STATUS_VI[s] || s)}</span>`;
const ring = (n, title = "") => {
  const v = Number(n) || 0;
  const c = v >= 75 ? "var(--ok)" : v >= 50 ? "var(--accent)" : "#f5a623";
  return `<div class="score" style="--s:${v};--c:${c}" title="${esc(title)}"><span>${v}</span></div>`;
};
const dirChips = (names) => (names || []).map((n) => `<span class="ref">🧭 ${esc(n)}</span>`).join("");
const evChips = (ev) =>
  (ev || []).map((e) => `<span class="ref" title="${esc(e.reliability || "")}">${esc(e.ref || "")} ${e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener">${esc(e.title)}</a>` : esc(e.title)} · ${esc(e.source || "")}</span>`).join("");

// ---------- Trạng thái ----------
let M = {}; // thông tin tĩnh từ nền: adapters, platforms, dims, formats...
const S = { profile: {}, config: {}, sources: {}, directions: [], knowledge: [], snaps: {}, sessions: [], opps: [], ideas: [], posts: [], jobs: [], feedback: [], usage: [] };
const KEYS = {
  studioProfile: "profile", studioConfig: "config", studioSources: "sources", studioDirections: "directions", studioKnowledge: "knowledge",
  studioSnapshots: "snaps", studioSessions: "sessions", studioOpportunities: "opps", studioIdeas: "ideas", studioPosts: "posts",
  studioJobs: "jobs", studioFeedback: "feedback", studioUsage: "usage"
};
const MERGED = new Set(["profile", "config", "sources", "directions"]); // cần gộp giá trị mặc định ở nền
let AIS = {}; // khoá / model / cooldown của các nhà cung cấp
let tab = "dash";
const UI = { sessionId: null, ideaStatus: "New", ideaDir: "", ideaCross: false, ideaSort: "score", ideaOpp: null, draftFor: null, postStatus: "PendingReview", postQ: "", postDir: "", postPlatform: "", postSaved: false, postIdea: null, knCat: "" };

async function refreshState() {
  const st = await send({ type: "studio-state" });
  if (!st.ok) return toast(`Lỗi: ${st.error}`);
  for (const k of ["profile", "config", "sources", "directions"]) S[k] = st[k];
  M = st;
}
async function loadAiInfo() {
  AIS = await chrome.storage.local.get({ provider: "gemini", groqKey: "", geminiKey: "", apiKey: "", openaiKey: "", openaiModel: "gpt-5-mini", groqModel: "", geminiModel: "", ollamaModel: "", model: "", ollamaModelList: [], cooldowns: {} });
  const has = Object.keys(PROVIDERS).filter((id) => providerReady(id));
  $("#aiInfo").textContent = has.length ? `AI: ${has.map((id) => PROVIDERS[id].split(" ")[0]).join(" → ")}` : "AI: chưa cấu hình";
}
const providerReady = (id) => (id === "groq" ? !!AIS.groqKey : id === "openai" ? !!AIS.openaiKey : id === "gemini" ? !!AIS.geminiKey : id === "claude" ? !!AIS.apiKey : (AIS.ollamaModelList || []).length > 0 || AIS.provider === "ollama");
const providerModel = (id) => ({ groq: AIS.groqModel, openai: AIS.openaiModel, gemini: AIS.geminiModel, claude: AIS.model, ollama: AIS.ollamaModel })[id] || "";

async function load() {
  await refreshState();
  const r = await chrome.storage.local.get(Object.keys(KEYS).filter((k) => !MERGED.has(KEYS[k])));
  for (const [k, v] of Object.entries(KEYS)) if (!MERGED.has(v)) S[v] = r[k] ?? (v === "snaps" ? {} : []);
  await loadAiInfo();
}

// Nền lưu gì thì vẽ lại. Đang gõ thì chờ gõ xong mới vẽ lại.
let editing = false;
let dirty = false;
document.addEventListener("focusin", (e) => (editing = !!e.target.closest("input, textarea, select")));
document.addEventListener("focusout", () => {
  editing = false;
  if (dirty) {
    dirty = false;
    setTimeout(() => !editing && render(), 0);
  }
});
let mergeT = null;
// Những phần dữ liệu đã đổi kể từ lần vẽ trước: mỗi tab chỉ vẽ lại khi phần của nó đổi (không làm mất chữ đang gõ dở).
const changedKeys = new Set();
const touched = (...ks) => ks.some((k) => changedKeys.has(k));
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local") return;
  let hit = false;
  let needMerge = false;
  for (const [k, v] of Object.entries(KEYS)) {
    if (!(k in ch)) continue;
    hit = true;
    changedKeys.add(v);
    if (MERGED.has(v)) needMerge = true;
    else S[v] = ch[k].newValue ?? (v === "snaps" ? {} : []);
  }
  if (Object.keys(ch).some((k) => k.startsWith("studioImg:"))) (hit = true), changedKeys.add("img");
  if (["groqKey", "geminiKey", "apiKey", "openaiKey", "cooldowns", "ollamaModelList", "provider"].some((k) => k in ch)) loadAiInfo();
  if (!hit) return;
  const go = () => {
    renderJobBanner();
    if (editing) dirty = true;
    else render();
  };
  if (needMerge) {
    clearTimeout(mergeT);
    mergeT = setTimeout(() => refreshState().then(go), 50);
  } else go();
});

// ---------- Điều hướng ----------
$("#nav").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) showTab(b.dataset.tab);
});
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-goto-tab]");
  if (!g) return;
  e.preventDefault();
  if (g.dataset.idea) UI.postIdea = g.dataset.idea;
  if (g.dataset.opp) UI.ideaOpp = g.dataset.opp;
  if (g.dataset.session) UI.sessionId = g.dataset.session;
  if (g.dataset.status) {
    if (g.dataset.gotoTab === "ideas") UI.ideaStatus = g.dataset.status;
    if (g.dataset.gotoTab === "posts") UI.postStatus = g.dataset.status;
  }
  showTab(g.dataset.gotoTab);
});
function showTab(t) {
  tab = t;
  $$("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
  $$("main > section").forEach((s) => (s.hidden = s.id !== `tab-${t}`));
  render(true);
  if (t === "weekly") openWeeklyPlanner();
  window.scrollTo({ top: 0 });
  try { localStorage.setItem("studioTab", t); } catch (_) {}
}

function render(force) {
  const setN = (id, n) => {
    $(id).hidden = !n;
    $(id).textContent = n;
  };
  setN("#nOpps", S.opps.filter((o) => o.status === "New").length);
  setN("#nIdeas", S.ideas.filter((i) => i.status === "New").length);
  setN("#nPosts", S.posts.filter((p) => p.status === "PendingReview").length);
  setN("#nDirs", S.directions.filter((d) => d.status === "suggested").length);
  const r = { dash: renderDash, discover: renderDiscover, ideas: renderIdeas, posts: renderPosts, knowledge: renderKnowledge, directions: renderDirections, sources: renderSources, ai: renderAi, settings: renderSettings }[tab];
  if (r) r(force || changedKeys.size === 0);
  changedKeys.clear();
  renderJobBanner();
}

// ---------- Kế hoạch tuần ----------
let weeklyOpening;
let refreshWeeklyText;
const weeklyCategoryLabels = {
  relatable_honest: "Relatable + Honest",
  food_everyday_humor: "Food / Everyday Life + Humor",
  mindset_question: "Mindset + Strong Question"
};
const weeklyDate = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: "UTC" });
const weeklyDay = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });
const formatWeeklyDate = (value, formatter = weeklyDate) => formatter.format(new Date(`${value}T00:00:00Z`));

function showWeeklyError(error, focus) {
  const dialog = $("#weeklyErrorDialog");
  $("#weeklyError").textContent = error.message || String(error);
  dialog.onclose = () => {
    if (!focus || tab !== "weekly") return;
    const details = focus.closest("details");
    if (details) details.open = true;
    focus.focus();
  };
  if (!dialog.open) dialog.showModal();
}

function openWeeklyPlanner() {
  if (!weeklyOpening) {
    $("#weeklyRetry").hidden = true;
    weeklyOpening = initWeeklyPlanner().catch((error) => {
      weeklyOpening = null;
      $("#weeklyStatus").textContent = "";
      $("#weeklyRetry").hidden = false;
      showWeeklyError(new Error(`Không mở được kho kế hoạch tuần. ${error.message}`), $("#weeklyRetry"));
    });
  } else weeklyOpening.then(() => refreshWeeklyText?.());
}
$("#weeklyRetry").onclick = openWeeklyPlanner;

async function initWeeklyPlanner() {
  const [{ createWeeklyPlan, nextMonday, DEFAULT_TIMEZONE, MIN_DAILY_TARGET, CATEGORY_RATIOS, DEFAULT_POSTING_PREFERENCES },
    { openWeeklyStore, getTextBatch }, text, assets, review, schedule, handoff, execute] = await Promise.all([
    import("./weekly-planner.mjs"), import("./weekly-store.mjs"), import("./weekly-text.mjs"),
    import("./weekly-assets.mjs"), import("./weekly-review.mjs"), import("./weekly-schedule.mjs"), import("./x-native-handoff.mjs"),
    import("./weekly-execute.mjs")
  ]);
  const store = await openWeeklyStore();
  let showReview;
  let showSchedule;
  const refreshReview = (id) => { if (!$("#weeklyReview").hidden) showReview(id); };
  const refreshSchedule = (id) => { if (!$("#weeklySchedule").hidden) showSchedule(id); };
  const showImages = setupWeeklyImages(store, assets, schedule, review, (id) => {
    refreshReview(id);
    refreshSchedule(id);
    refreshCalendar(id);
    return showText(id);
  });
  const refreshImages = (id) => { if (!$("#weeklyImages").hidden) showImages(id); };
  const showText = setupWeeklyText(store, getTextBatch, text, (id) => {
    refreshImages(id);
    refreshReview(id);
    refreshSchedule(id);
    refreshCalendar(id);
  });
  showReview = setupWeeklyReview(store, assets, review, showImages, (id) => {
    refreshImages(id);
    refreshSchedule(id);
    refreshCalendar(id);
    return showText(id);
  }, (id) => showSchedule(id));
  showSchedule = setupWeeklySchedule(store, assets, schedule, handoff, (id) => showReview(id));
  const refreshLegacy = (id) => {
    if (!$("#weeklyAdvanced").open) return;
    if (!$("#weeklyText").hidden) showText(id);
    refreshImages(id);
    refreshReview(id);
    refreshSchedule(id);
  };
  const showCalendar = setupWeeklyCalendar(store, execute, handoff, refreshLegacy);
  const refreshCalendar = (id) => { if (id === activeId) showCalendar(id); };
  const form = $("#weeklyForm");
  const fields = $("#weeklyFields");
  const select = $("#weeklySelect");
  const status = $("#weeklyStatus");
  const duplicateBox = $("#weeklyDuplicate");
  const reopen = $("#weeklyReopen");
  const separate = $("#weeklySeparate");
  const inputs = form.elements;
  let pending;
  let busy = false;
  let activeId;
  refreshWeeklyText = () => {
    if (activeId) {
      refreshLegacy(activeId);
      return showCalendar(activeId);
    }
  };
  $("#weeklyAdvancedNav").replaceChildren(...[
    ["Nhập văn bản thủ công", showText, "#weeklyText"], ["Nhập ảnh thủ công", showImages, "#weeklyImages"],
    ["Bảng duyệt", showReview, "#weeklyReview"], ["Lịch X đã xác nhận", showSchedule, "#weeklySchedule"]
  ].map(([label, show, id]) => {
    const button = textButton(label, async () => {
      if (!activeId) return;
      await show(activeId);
      $(id).scrollIntoView();
    });
    button.dataset.weeklyTool = id.slice(1);
    return button;
  }));

  const clearDuplicate = () => {
    pending = null;
    duplicateBox.hidden = true;
  };
  const loadPlan = async (id) => {
    const plan = await store.getPlan(id);
    if (!plan) throw new Error("Không tìm thấy kế hoạch đã lưu.");
    activeId = id;
    select.value = id;
    try { localStorage.setItem("studioWeeklyPlan", id); } catch (_) {}
    $("#weeklyAdvanced").hidden = false;
    refreshLegacy(id);
    await showCalendar(id);
  };
  const refreshList = async () => {
    const jobs = await store.listJobs();
    select.replaceChildren(...jobs.map((job) => new Option(
      `${job.accountLabel} · ${formatWeeklyDate(job.weekStartDate)} · ${job.targetPostsPerDay} mục/ngày · ${fmtTime(job.createdAt)} · ${job.id.slice(-8)}`, job.id
    )));
    $("#weeklySaved").hidden = !jobs.length;
    return jobs;
  };
  const run = async (action) => {
    if (busy) return;
    busy = true;
    fields.disabled = select.disabled = reopen.disabled = separate.disabled = true;
    try {
      await action();
    } catch (error) {
      if (activeId) select.value = activeId;
      showWeeklyError(error, inputs.namedItem(error.field));
    } finally {
      fields.disabled = select.disabled = reopen.disabled = separate.disabled = false;
      busy = false;
    }
  };
  const savePlan = async (plan, duplicateJobId) => {
    let result;
    try {
      result = await store.createPlan(plan, { duplicateJobId });
    } catch (error) {
      throw new Error(`Không lưu được kế hoạch tuần. ${error.message}`);
    }
    clearDuplicate();
    try {
      await refreshList();
      await loadPlan(result.jobId);
    } catch (error) {
      if (result.status === "created") {
        status.textContent = "Kế hoạch đã lưu. Tải lại trang để mở kế hoạch.";
      }
      throw error;
    }
    if (result.status === "duplicate") {
      pending = { plan, jobId: result.jobId };
      duplicateBox.hidden = false;
      status.textContent = "Đang xem kế hoạch đã lưu. Chưa tạo kế hoạch mới.";
    } else {
      status.textContent = "Đã lưu kế hoạch tuần.";
    }
  };

  try {
    const jobs = await refreshList();
    if (jobs.length) {
      let remembered;
      try { remembered = localStorage.getItem("studioWeeklyPlan"); } catch (_) {}
      await loadPlan(jobs.find(({ id }) => id === remembered)?.id || jobs[0].id);
    }
    status.textContent = jobs.length ? "Đang xem kế hoạch đã lưu." : "Chưa có kế hoạch tuần. Điền thông tin để tạo kế hoạch đầu tiên.";
  } catch (error) {
    store.close();
    throw error;
  }

  inputs.weekStartDate.value = nextMonday();
  inputs.targetPostsPerDay.value = String(MIN_DAILY_TARGET);
  inputs.timezone.value = DEFAULT_TIMEZONE;
  for (const [key, value] of Object.entries(DEFAULT_POSTING_PREFERENCES)) inputs[key].value = String(value);
  $("#weeklyRatios").textContent = Object.entries(CATEGORY_RATIOS).map(([key, ratio]) => `${weeklyCategoryLabels[key]} ${ratio}%`).join(" · ");
  form.hidden = false;
  let autoStart = true;
  form.oninput = (event) => {
    clearDuplicate();
    if (event.target === inputs.weekStartDate) autoStart = false;
  };
  inputs.timezone.onchange = () => {
    if (!autoStart) return;
    try {
      inputs.weekStartDate.value = nextMonday(new Date(), inputs.timezone.value.trim());
    } catch {
      // Keep the selected date while the timezone is incomplete. Submit validates it.
    }
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    return run(async () => {
      clearDuplicate();
      const plan = createWeeklyPlan({
        accountLabel: inputs.accountLabel.value,
        weekStartDate: inputs.weekStartDate.value,
        timezone: inputs.timezone.value.trim(),
        targetPostsPerDay: inputs.targetPostsPerDay.valueAsNumber,
        postingPreferences: Object.fromEntries(Object.keys(DEFAULT_POSTING_PREFERENCES).map((key) => [
          key, key === "minimumSpacingMinutes" ? inputs[key].valueAsNumber : inputs[key].value
        ]))
      });
      await savePlan(plan);
    });
  };
  reopen.onclick = () => run(async () => {
    await loadPlan(pending.jobId);
    clearDuplicate();
    status.textContent = "Đang xem kế hoạch đã lưu.";
  });
  separate.onclick = () => run(() => savePlan(pending.plan, pending.jobId));
  select.onchange = () => run(async () => {
    clearDuplicate();
    await loadPlan(select.value);
    status.textContent = "Đang xem kế hoạch đã lưu.";
  });
}

// ---------- Tạo nội dung tuần ----------
function textNode(tag, content, className) {
  const node = document.createElement(tag);
  if (content != null) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function textButton(label, action, className = "b s") {
  const button = textNode("button", label, className);
  button.type = "button";
  button.onclick = action;
  return button;
}

function textMessages(entries) {
  const list = textNode("ul");
  for (const { row, postId, message } of entries) {
    list.append(textNode("li", [row && `Bài ${row}`, postId, message].filter(Boolean).join(" · ")));
  }
  return list;
}

function renderTextPost(post, warnings) {
  const card = textNode("div", null, "card");
  card.append(textNode("h3", weeklyCategoryLabels[post.category]),
    textNode("code", post.postId),
    textNode("p", [post.revisionNumber && `Phiên bản ${post.revisionNumber} đã nhập`, `Ước tính ${post.characterCount} ký tự`].filter(Boolean).join(" · "), "note"),
    textNode("p", `Hook · ${post.hook}`));
  const body = textNode("p", post.text);
  body.style.whiteSpace = "pre-wrap";
  card.append(body, textNode("p", `Câu hỏi cuối · ${post.endingQuestion || "Chưa có"}`),
    textNode("p", `Mô tả tạo ảnh · ${post.imagePrompt || "Chưa có"}`));
  if (warnings.length) card.append(textMessages(warnings));
  return card;
}

function setupWeeklyCalendar(store, execute, handoff, refreshLegacy) {
  const root = $("#weeklyPlan");
  const messages = new Map();
  const previews = new Set();
  let activeJob;
  let activeDay = 1;
  let createImages = false;
  let operation;
  let paint = 0;
  let rewritePreferences;
  const settings = () => chrome.storage.local.get({ openaiKey: "", openaiModel: "gpt-5-mini", weeklyPeakSlots: null });

  function report(id, value, error = false) {
    messages.set(id, { value, error });
    if (activeJob !== id) return;
    const status = $("#weeklyRunStatus");
    if (status) {
      status.textContent = value;
      status.className = error ? "err" : "note";
    }
  }

  async function show(id) {
    const token = ++paint;
    if (activeJob !== id) activeDay = 1;
    activeJob = id;
    try {
      const [board, { weeklyPeakSlots }] = await Promise.all([
        store.getScheduleBoard(id), chrome.storage.local.get({ weeklyPeakSlots: null })
      ]);
      if (paint === token && board) render({ ...board, weeklyPeakSlots });
    } catch (error) {
      if (paint === token) root.replaceChildren(textNode("p", error.message, "err"), textButton("Thử lại", () => show(id)));
    }
  }

  async function run(id, action, onError) {
    if (operation) return;
    const controller = new AbortController();
    operation = controller;
    report(id, "Đang bắt đầu…");
    await show(id);
    try {
      const doWork = async () => {
        const config = await settings();
        if (!config.openaiKey?.trim()) throw new Error("Chưa có OpenAI API key. Hãy thêm key trong Cài đặt.");
        await action(config, controller.signal);
      };
      if (navigator.locks) {
        await navigator.locks.request(`weekly-openai-${id}`, { ifAvailable: true }, async (lock) => {
          if (!lock) throw new Error("Kế hoạch này đang chạy trong một tab Studio khác.");
          await doWork();
        });
      } else await doWork();
    } catch (error) {
      report(id, controller.signal.aborted ? "Đã dừng. Bấm Thực thi để tiếp tục từ phần còn thiếu."
        : `${error.message} Phần đã lưu vẫn có trong lịch.`, !controller.signal.aborted);
      if (onError) onError(error);
      else if (!controller.signal.aborted && activeJob === id && tab === "weekly") showWeeklyError(error);
    } finally {
      operation = null;
      if (activeJob === id) {
        await show(id);
        refreshLegacy(id);
      } else if (activeJob) await show(activeJob);
    }
  }

  async function executeWeek(board, includeImages, config, signal) {
    const jobId = board.job.id;
    for (const day of board.days) {
      signal.throwIfAborted();
      report(jobId, `Đang tạo bài · ngày ${day.dayIndex}/${board.days.length}…`);
      await execute.generateWeeklyText({ store, jobId, dayIndex: day.dayIndex, settings: config, signal });
      if (activeJob === jobId) await show(jobId);
    }
    if (includeImages) {
      const state = await store.getScheduleBoard(jobId);
      const remaining = state.entries.filter(({ item, revision, asset }) => revision?.imagePrompt?.trim() &&
        item.imageStatus !== "no_image_exception" && asset?.basedOnTextRevisionId !== revision.id &&
        !state.activeSlots.some((slot) => slot.postId === item.id && slot.status === "scheduled"));
      for (const [index, entry] of remaining.entries()) {
        signal.throwIfAborted();
        report(jobId, `Đang tạo ảnh · ${index + 1}/${remaining.length}…`);
        await execute.generateWeeklyImage({ store, jobId, entry, settings: config, signal });
        if (activeJob === jobId && entry.item.dayIndex === activeDay) await show(jobId);
      }
    }
    report(jobId, "Đã lưu kết quả vào lịch tuần.");
  }

  function render(board) {
    for (const url of previews) URL.revokeObjectURL(url);
    previews.clear();
    const { job, days, entries, activeSlots } = board;
    let hours = [];
    let capacityError;
    try { hours = execute.weeklyHours(job, board.weeklyPeakSlots); } catch (error) { capacityError = error.message; }
    const slots = new Map(activeSlots.map((slot) => [slot.postId, slot]));
    const ready = entries.filter(({ revision }) => revision).length;
    const imageReady = entries.filter(({ item, revision, asset }) => asset && revision &&
      item.imageStatus !== "no_image_exception" && asset.basedOnTextRevisionId === revision.id).length;
    const card = textNode("div", null, "card");
    const actions = textNode("div", null, "row");
    const option = textNode("input");
    option.type = "checkbox";
    option.checked = createImages;
    option.onchange = () => { createImages = option.checked; };
    const label = textNode("label", null, "chk");
    label.append(option, document.createTextNode("Tạo luôn ảnh"));
    const start = textButton("Thực thi", () => run(job.id, (config, signal) => executeWeek(board, option.checked, config, signal)), "b p");
    start.disabled = !!operation || !!capacityError;
    option.disabled = !!operation;
    actions.append(start, label, textButton("Tải lại lịch", () => show(job.id)));
    if (operation) actions.append(textButton("Dừng", () => operation?.abort()));
    const message = messages.get(job.id);
    const status = textNode("p", message?.value || "Giờ trong lịch là giờ dự kiến. Studio lưu từng ngày để anh có thể chạy tiếp phần còn thiếu.", message?.error ? "err" : "note");
    status.id = "weeklyRunStatus";
    status.setAttribute("role", "status");
    card.append(textNode("h3", `${job.accountLabel} · ${formatWeeklyDate(job.weekStartDate)} – ${formatWeeklyDate(days.at(-1).date)}`),
      textNode("p", `${ready}/${entries.length} bài · ${imageReady} ảnh sẵn sàng · ${job.timezone}`), actions, status);
    if (capacityError) card.append(textNode("p", capacityError, "err"));
    if (!providerReady("openai")) card.append(textButton("Cài đặt OpenAI API", () => chrome.runtime.openOptionsPage()));
    const navigation = textNode("div", null, "row");
    for (const day of days) {
      const button = textButton(formatWeeklyDate(day.date, weeklyDay), () => { activeDay = day.dayIndex; render(board); },
        day.dayIndex === activeDay ? "b s p" : "b s");
      button.setAttribute("aria-pressed", String(day.dayIndex === activeDay));
      navigation.append(button);
    }
    card.append(navigation);
    const day = days.find(({ dayIndex }) => dayIndex === activeDay) || days[0];
    const dayCard = textNode("div", null, "card");
    dayCard.append(textNode("h3", formatWeeklyDate(day.date, weeklyDay)), textNode("p", day.topicTheme, "note"));
    const rows = entries.filter(({ item }) => item.dayIndex === day.dayIndex)
      .map((entry) => ({ entry, slot: slots.get(entry.item.id), time: execute.calendarTime(job, entry.item, slots.get(entry.item.id), hours) }))
      .sort((a, b) => a.time.date.localeCompare(b.time.date) || (a.time.time || "").localeCompare(b.time.time || ""));
    for (const row of rows) dayCard.append(renderPost(job, row));
    root.replaceChildren(card, dayCard);
  }

  function renderPost(job, { entry, slot, time }) {
    const { item, revision, asset, approval } = entry;
    const imageReady = asset && revision && item.imageStatus !== "no_image_exception" && asset.basedOnTextRevisionId === revision.id;
    const row = textNode("article", null, "card");
    row.dataset.weeklyCalendarPost = item.id;
    row.append(textNode("h3", `${time.time || "Chưa có giờ"} · ${weeklyCategoryLabels[item.category]}`));
    if (time.date !== item.date) row.append(textNode("p", formatWeeklyDate(time.date, weeklyDay), "note"));
    if (!revision) {
      row.append(textNode("p", `Chờ tạo bài · ${item.topicSuggestion}`, "note"));
      return row;
    }
    const body = textNode("p", revision.text);
    body.style.whiteSpace = "pre-wrap";
    row.append(body);
    if (imageReady) {
      const image = textNode("img");
      image.loading = "lazy";
      image.alt = asset.altText || "";
      image.style.cssText = "display:block;max-width:min(100%,240px);max-height:180px;object-fit:contain;border-radius:8px;margin-bottom:8px";
      const zoom = textButton("", () => previewImage(job, entry), "weekly-image-preview");
      zoom.setAttribute("aria-label", "Xem ảnh lớn");
      zoom.append(image);
      row.append(zoom);
      store.getImageAsset(job.id, item.id, asset.id).then(({ blob }) => {
        if (!row.isConnected) return;
        const url = URL.createObjectURL(blob);
        previews.add(url);
        image.src = url;
      }).catch(() => { if (row.isConnected) zoom.replaceWith(textNode("p", "Không mở được ảnh đã lưu.", "err")); });
    }
    const buttons = textNode("div", null, "row");
    const rewrite = textButton("Viết lại", () => rewriteDialog(job, entry));
    const makeImage = textButton(asset ? "Tạo lại ảnh" : "Tạo ảnh", () => run(job.id, async (config, signal) => {
      report(job.id, "Đang tạo ảnh…");
      await execute.generateWeeklyImage({ store, jobId: job.id, entry, settings: config, signal });
      report(job.id, "Đã lưu ảnh.");
    }));
    rewrite.disabled = makeImage.disabled = !!operation || slot?.status === "scheduled";
    makeImage.disabled ||= !revision.imagePrompt?.trim();
    const prepare = textButton("Chuẩn bị hẹn giờ", () => handoffDialog(job, entry, time, imageReady));
    prepare.disabled = !time.time || slot?.status === "scheduled" || !!operation;
    const unresolved = revision.warnings?.some(({ code }) => code === "potential_unsupported_personal_claim") &&
      !approval?.reviewedWarnings?.some(({ code, state }) => code === "potential_unsupported_personal_claim" && state === "grounded");
    if (unresolved) {
      prepare.disabled = true;
      row.append(textNode("p", "Bài có trải nghiệm cần xác nhận. Hãy viết lại hoặc xác nhận trong Bảng duyệt.", "warnbox"));
    }
    buttons.append(rewrite, makeImage, prepare);
    if (asset) buttons.append(textButton("Xem ảnh lớn", () => previewImage(job, entry)),
      textButton("Sao chép ảnh", () => copyImage(job, entry)));
    if (revision.imagePrompt?.trim()) buttons.append(textButton("Sao chép prompt ảnh", () => copyImagePrompt(revision.imagePrompt)));
    if (slot?.status === "scheduled") row.append(textNode("p", "Đã xác nhận hẹn trên X", "note"));
    else if (asset && !imageReady && item.imageStatus !== "no_image_exception") row.append(textNode("p", "Ảnh cũ cần tạo lại.", "note"));
    if (!revision.imagePrompt?.trim()) row.append(textNode("p", "Chưa có mô tả ảnh. Có thể viết lại bài để tạo mô tả.", "note"));
    row.append(buttons);
    return row;
  }

  function dialog(title) {
    const box = textNode("dialog", null, "card");
    box.style.cssText = "max-width:min(620px,92vw);max-height:90vh;overflow:auto";
    box.append(textNode("h3", title), textButton("Đóng", () => box.close()));
    box.addEventListener("close", () => box.remove(), { once: true });
    document.body.append(box);
    return box;
  }

  async function copyImagePrompt(prompt) {
    try {
      await navigator.clipboard.writeText(prompt);
      toast("Đã sao chép prompt ảnh.");
    } catch {
      const box = dialog("Prompt tạo ảnh");
      const field = textNode("textarea");
      field.readOnly = true;
      field.rows = 7;
      field.value = prompt;
      box.append(field);
      box.showModal();
      field.select();
    }
  }

  async function clipboardPng(job, { item, asset }) {
    const { blob } = await store.getImageAsset(job.id, item.id, asset.id);
    if (blob.type === "image/png") return blob;
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      return await new Promise((resolve, reject) => canvas.toBlob(
        (result) => result ? resolve(result) : reject(new Error("Không chuyển được ảnh sang PNG.")), "image/png"));
    } finally {
      bitmap.close();
    }
  }

  async function copyImage(job, entry) {
    try {
      if (!navigator.clipboard?.write || !globalThis.ClipboardItem) throw new Error("Clipboard không khả dụng.");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": clipboardPng(job, entry) })]);
      toast("Đã sao chép ảnh. Anh có thể dán ảnh vào ô soạn.");
    } catch {
      toast("Trình duyệt chưa cho sao chép ảnh. Có thể dùng nút Tải ảnh trong cửa sổ xem ảnh lớn.");
    }
  }

  async function previewImage(job, entry) {
    const { item, asset, revision } = entry;
    const box = dialog("Xem ảnh lớn");
    box.style.width = "min(1000px,94vw)";
    box.style.maxWidth = "94vw";
    const notice = textNode("p", "Đang tải ảnh…", "note");
    box.append(notice);
    box.showModal();
    let url;
    box.addEventListener("close", () => { if (url) URL.revokeObjectURL(url); }, { once: true });
    try {
      const { blob } = await store.getImageAsset(job.id, item.id, asset.id);
      if (!box.open) return;
      url = URL.createObjectURL(blob);
      const image = textNode("img");
      image.alt = asset.altText || "Ảnh bài viết";
      image.style.cssText = "display:block;width:auto;max-width:100%;max-height:72vh;margin:12px auto;object-fit:contain";
      image.src = url;
      notice.replaceWith(image);
      box.append(textButton("Sao chép ảnh", () => copyImage(job, entry)), textButton("Tải ảnh", () =>
        handoff.triggerAssetDownload(blob, handoff.safeAssetFilename(item.id, asset.mimeType))));
      if (revision.imagePrompt?.trim()) box.append(textButton("Sao chép prompt ảnh", () => copyImagePrompt(revision.imagePrompt)));
      if (asset.basedOnTextRevisionId !== revision.id) box.append(textNode("p", "Ảnh thuộc bản văn bản trước.", "note"));
    } catch {
      notice.textContent = "Không mở được ảnh đã lưu.";
    }
  }

  async function rewriteDialog(job, { item, revision }) {
    const { goals, audiences } = self.XCSFbxOptions;
    const defaults = rewritePreferences || await chrome.storage.local.get({ fbxGoals: ["think"], fbxAudience: "vn", emoji: "Tiết chế" })
      .catch(() => ({ fbxGoals: ["think"], fbxAudience: "vn", emoji: "Tiết chế" }));
    const selection = new Set(Array.isArray(defaults.fbxGoals) ? defaults.fbxGoals.filter((id) => goals.some(([key]) => key === id)) : []);
    if (!selection.size) selection.add("think");
    let audience = audiences.some(([id]) => id === defaults.fbxAudience) ? defaults.fbxAudience : "vn";
    const box = dialog("Viết lại bài");
    const close = box.querySelector("button");
    const fields = textNode("fieldset");
    fields.style.cssText = "border:0;padding:0;margin:0;min-width:0";
    const status = textNode("p", "", "note");
    status.setAttribute("role", "status");
    status.tabIndex = -1;
    const progress = textNode("progress");
    progress.setAttribute("aria-label", "Đang tạo các bản viết lại");
    progress.hidden = true;
    const error = textNode("p", "", "err");
    error.setAttribute("role", "alert");
    const results = textNode("div");
    results.hidden = true;
    box.addEventListener("cancel", (event) => {
      if (close.disabled) event.preventDefault();
    });
    const targets = textNode("div", null, "weekly-rewrite-goals");
    const audienceRow = textNode("div", null, "row");
    const language = textNode("p", null, "note");
    const count = textNode("p", null, "note");
    const emoji = textNode("select");
    emoji.append(...["Tiết chế", "Không dùng", "Một emoji phù hợp", "Vài emoji phù hợp"].map((value) => new Option(value)));
    emoji.value = defaults.emoji || "Tiết chế";
    const emojiLabel = textNode("label", "Emoji", "f");
    emojiLabel.append(emoji);
    const note = textNode("input");
    note.placeholder = "Ghi chú thêm (tùy chọn)";
    note.setAttribute("aria-label", "Ghi chú thêm");
    const mark = (button, selected) => {
      button.setAttribute("aria-pressed", String(selected));
      button.classList.toggle("on", selected);
    };
    for (const [id, icon, label, detail] of goals) {
      const button = textButton("", () => {
        if (!selection.delete(id)) selection.add(id);
        refresh();
      }, "b weekly-rewrite-goal");
      button.dataset.goal = id;
      button.append(textNode("strong", `${icon} ${label}`), textNode("span", detail, "note"));
      targets.append(button);
    }
    for (const [id, icon, label] of audiences) {
      const button = textButton(`${icon} ${label}`, () => { audience = id; refresh(); }, "b s weekly-rewrite-audience");
      button.dataset.audience = id;
      audienceRow.append(button);
    }
    const start = textButton("Tạo bản viết lại", async () => {
      if (operation || !selection.size) return;
      rewritePreferences = { fbxGoals: [...selection], fbxAudience: audience, emoji: emoji.value };
      const [id, , label, lang, guidance] = audiences.find(([key]) => key === audience);
      const options = { goals: goals.filter(([key]) => selection.has(key)).map(([id, , label, guidance]) => ({ id, label, guidance })),
        audience: { id, label, lang, guidance }, emoji: emoji.value, note: note.value.trim() };
      const snapshot = { postId: item.id, dayIndex: item.dayIndex, textRevisionId: revision.id, reviewChangeId: item.reviewChangeId || null };
      let choices;
      let failure;
      status.textContent = "AI đang tạo các bản viết lại…";
      status.focus();
      progress.hidden = false;
      error.textContent = "";
      close.disabled = fields.disabled = true;
      await run(job.id, async (settings, signal) => {
        report(job.id, "Đang tạo các bản viết lại…");
        choices = await execute.previewWeeklyRewrite({ store, jobId: job.id, snapshot, options, settings, signal });
        report(job.id, "Đã tạo các bản để chọn.");
      }, (cause) => { failure = cause; });
      progress.hidden = true;
      close.disabled = fields.disabled = false;
      if (!choices) {
        status.textContent = "";
        error.textContent = failure?.message || "Chưa tạo được bản viết lại. Anh có thể thử lại.";
        start.focus();
        return;
      }
      fields.hidden = true;
      results.hidden = false;
      status.textContent = `${choices.length} bản viết lại đã sẵn sàng.`;
      status.focus();
      showRewriteChoices(box, results, status, error, job, snapshot, choices);
    }, "b p");
    function refresh() {
      for (const button of targets.children) mark(button, selection.has(button.dataset.goal));
      for (const button of audienceRow.children) mark(button, button.dataset.audience === audience);
      language.textContent = `Viết ${audiences.find(([id]) => id === audience)[3]}.`;
      count.textContent = selection.size === 1 ? "3 bản để chọn." : `${selection.size} mục tiêu · mỗi mục tiêu một bản.`;
      start.disabled = !selection.size;
    }
    refresh();
    fields.append(textNode("h3", "Bạn muốn bài trên X làm được gì?"), targets, count,
      textNode("h3", "Viết cho khán giả ở đâu?"), audienceRow, language, emojiLabel, note, start);
    box.append(status, progress, error, fields, results);
    if (activeJob === job.id && tab === "weekly") box.showModal();
    else box.remove();
  }

  function showRewriteChoices(box, results, status, error, job, snapshot, choices) {
    const ready = status.textContent;
    for (const { post, goalLabel } of choices) {
      const card = textNode("div", null, "card");
      const text = textNode("p", post.text);
      text.style.whiteSpace = "pre-wrap";
      const select = textButton("Dùng bản này", async () => {
        const buttons = Array.from(box.querySelectorAll("button:not(:disabled)"));
        buttons.forEach((button) => { button.disabled = true; });
        status.textContent = "Đang lưu bản đã chọn…";
        error.textContent = "";
        try {
          await execute.saveWeeklyRewrite({ store, jobId: job.id, snapshot, post });
          box.close();
          report(job.id, "Đã lưu bản viết lại.");
          if (activeJob === job.id) await show(job.id);
          refreshLegacy(job.id);
        } catch (cause) {
          error.textContent = cause.message;
          status.textContent = ready;
          buttons.forEach((button) => { button.disabled = false; });
          select.focus();
        }
      }, "b p s");
      card.append(textNode("h3", goalLabel), text, select);
      results.append(card);
    }
  }

  function handoffDialog(job, { item, revision, asset }, time, imageReady) {
    const box = dialog("Chuẩn bị hẹn giờ trên X");
    const content = textNode("textarea");
    content.rows = 7;
    content.value = revision.text;
    content.readOnly = true;
    content.setAttribute("aria-label", "Văn bản để dán trên X");
    box.append(textNode("p", `${time.time} · ${formatWeeklyDate(time.date, weeklyDay)} · ${job.timezone}`),
      textNode("p", "Tiện ích sẽ điền chữ và mở hộp Schedule. Anh có thể chỉnh giờ, bấm Confirm, rồi dán ảnh vào bài trước khi bấm Schedule.", "note"), content);
    if (!Number.isFinite(time.utcMs) || time.utcMs <= Date.now() + 60e3) {
      box.append(textNode("p", "Giờ trong kế hoạch không còn khả dụng. X sẽ mở với giờ trống tiếp theo để anh kiểm tra.", "warnbox"));
    }
    const info = textNode("p", "", "note");
    info.setAttribute("role", "status");
    const manual = textButton("Sao chép chữ và mở X thủ công", async () => {
      try {
        await navigator.clipboard.writeText(revision.text);
        info.textContent = "Đã sao chép chữ.";
      } catch {
        content.focus();
        content.select();
        info.textContent = "Chữ đã được chọn trong ô. Anh có thể quay lại sao chép để dán trên X.";
      }
      await chrome.tabs.create({ url: handoff.X_NATIVE_SCHEDULER_URL }).catch((error) => { info.textContent = error.message; });
    });
    manual.hidden = true;
    const openScheduler = textButton("Mở hộp Schedule trên X", async () => {
      openScheduler.disabled = true;
      info.textContent = "Đang mở hộp Schedule trên X…";
      try {
        const result = await send({
          type: "studio-schedule-x",
          text: revision.text,
          at: time.utcMs,
          postId: item.id,
          date: time.date,
          localTime: time.time,
          timezone: job.timezone
        });
        if (!result.ok) throw new Error(result.error);
        info.textContent = "Đã mở tab X. Hãy kiểm tra bài và giờ hẹn trong hộp Schedule.";
      } catch (error) {
        info.textContent = error.message;
        manual.hidden = false;
        openScheduler.disabled = false;
      }
    }, "b p");
    box.append(openScheduler, manual);
    if (imageReady) box.append(textButton("Tải ảnh", async () => {
      try {
        const { blob } = await store.getImageAsset(job.id, item.id, asset.id);
        handoff.triggerAssetDownload(blob, handoff.safeAssetFilename(item.id, asset.mimeType));
      } catch (error) { info.textContent = error.message; }
    }));
    box.append(info);
    box.showModal();
  }

  return show;
}

function setupWeeklyText(store, getBatch, text, refreshImages) {
  const root = $("#weeklyText");
  const buffers = new Map();
  const opened = new Set();
  let selectedJob;

  async function show(id) {
    selectedJob = id;
    root.hidden = false;
    try {
      const state = await store.getTextState(id);
      if (selectedJob === id) render(state);
    } catch (error) {
      if (selectedJob === id) {
        root.replaceChildren(textNode("p", `Không tải được nội dung tuần. ${error.message}`, "err"),
          textButton("Thử lại", () => show(id)));
      }
    }
  }

  function render(state) {
    const { job, days, items, imports } = state;
    const imported = items.filter(({ currentTextRevisionId }) => currentTextRevisionId).length;
    const rejected = imports.filter(({ status }) => status === "rejected").length;
    const batches = days.map(({ dayIndex }) => {
      const attempts = imports.filter((attempt) => attempt.dayIndex === dayIndex);
      return { batch: getBatch(state, dayIndex), attempts, accepted: attempts.find(({ status }) => status === "imported") };
    });
    const warnings = batches.reduce((count, { accepted }) => count + (accepted?.warnings.length || 0), 0);
    const header = textNode("div", null, "card");
    header.append(textNode("h3", `${job.accountLabel} · ${formatWeeklyDate(job.weekStartDate)}–${formatWeeklyDate(days.at(-1).date)}`),
      textNode("p", `${items.length} mục đã lên kế hoạch · ${imported} đã nhập · ${items.length - imported} còn lại · ${warnings} cảnh báo · ${rejected} lần nhập bị từ chối`),
      textNode("p", "Mỗi \"Prompt ngày\" đã kèm sẵn đầy đủ hướng dẫn viết + định dạng JSON — dán thẳng vào khung chat ChatGPT mới là dùng được ngay (hoặc dùng \"Hướng dẫn chung\" nếu muốn dán vào ChatGPT Project).", "note"));
    const fallback = textNode("textarea");
    fallback.readOnly = true;
    fallback.rows = 8;
    fallback.hidden = true;
    fallback.setAttribute("aria-label", "Prompt để sao chép thủ công");
    const copy = async (prompt) => {
      try {
        await navigator.clipboard.writeText(prompt);
        fallback.hidden = true;
        fallback.value = "";
        toast("Đã sao chép prompt.");
      } catch {
        fallback.value = prompt;
        fallback.hidden = false;
        fallback.focus();
        fallback.select();
        toast("Hãy sao chép prompt trong ô đang chọn.");
      }
    };
    const limit = textNode("input");
    limit.type = "number";
    limit.min = "1";
    limit.step = "1";
    limit.value = job.textCharacterLimit ?? "";
    const label = textNode("label", "Giới hạn ký tự tự nhập (tùy chọn)", "f");
    label.append(limit);
    const saveLimit = textButton("Lưu giới hạn", async () => {
      saveLimit.disabled = true;
      try {
        await store.setTextCharacterLimit(job.id, limit.value === "" && !limit.validity.badInput ? null : limit.valueAsNumber);
        if (selectedJob === job.id) await show(job.id);
      } catch (error) {
        settingError.textContent = error.message;
      } finally {
        saveLimit.disabled = false;
      }
    });
    const settingError = textNode("p", null, "err");
    settingError.setAttribute("role", "alert");
    header.append(textButton("Sao chép hướng dẫn chung", () => copy(text.buildMasterPrompt())),
      label, saveLimit, settingError,
      textNode("p", job.textCharacterLimit
        ? `Giới hạn tự nhập: ${job.textCharacterLimit}. Số ký tự có trọng số chỉ là ước tính.`
        : "Chưa cấu hình giới hạn tài khoản. Số ký tự có trọng số chỉ là ước tính.", "note"), fallback);
    root.replaceChildren(textNode("h2", "Tạo nội dung với ChatGPT"), header);
    for (const entry of batches) root.append(renderDay(state, entry, copy));
  }

  function renderDay(state, { batch, attempts, accepted }, copy) {
    const { job, day, items, current } = batch;
    const key = `${job.id}/${day.dayIndex}`;
    const count = [...current.values()].filter(Boolean).length;
    const card = textNode("div", null, "card");
    card.append(textNode("h3", formatWeeklyDate(day.date, weeklyDay)),
      textNode("p", `${day.topicTheme} · Đã nhập ${count}/${items.length} · ${count === items.length ? "Đã nhập đủ" : "Chờ nhập"}`),
      textNode("p", Object.entries(day.categoryCounts).map(([category, n]) => `${weeklyCategoryLabels[category]}: ${n}`).join(" · "), "note"));
    const actions = textNode("div", null, "row");
    const copyPrompt = textButton("Sao chép prompt ngày", () => copy(text.buildDailyPrompt(batch)));
    const open = textButton("Mở ChatGPT", () => chrome.tabs.create({ url: "https://chatgpt.com/" }).catch((error) => toast(error.message)));
    const showImport = textButton("Nhập phản hồi", () => {
      panel.hidden = !panel.hidden;
      if (panel.hidden) opened.delete(key);
      else {
        opened.add(key);
        raw.focus();
      }
    });
    actions.append(copyPrompt, open, showImport);
    card.append(actions, textContextSettings(batch, () => show(job.id)));

    const panel = textNode("div");
    panel.hidden = !opened.has(key);
    const raw = textNode("textarea");
    raw.rows = 12;
    raw.spellcheck = false;
    raw.setAttribute("aria-label", `JSON phản hồi cho ngày ${day.date}`);
    raw.placeholder = "Dán JSON phản hồi của ChatGPT";
    raw.value = buffers.get(key) ?? (attempts[0]?.status === "rejected" ? attempts[0].raw : "");
    const feedback = textNode("p", null, "note");
    feedback.setAttribute("role", "status");
    const preview = textNode("div");
    let reviewed;
    let busy = false;
    const invalidate = () => {
      reviewed = null;
      confirm.hidden = true;
      preview.replaceChildren();
      feedback.textContent = "";
    };
    const display = (result) => {
      preview.replaceChildren(textNode("p", `Cần ${items.length} bài · Nhận ${result.receivedCount} · ${result.errors.length} lỗi · ${result.warnings.length} cảnh báo`));
      if (result.errors.length) preview.append(textMessages(result.errors));
      if (result.posts?.length) {
        for (const post of result.posts) preview.append(renderTextPost(post, result.warnings.filter(({ postId }) => postId === post.postId)));
      } else if (result.warnings.length) preview.append(textMessages(result.warnings));
    };
    const run = async (action) => {
      if (busy) return;
      busy = true;
      raw.readOnly = validate.disabled = confirm.disabled = true;
      try {
        await action();
      } catch (error) {
        feedback.textContent = `Không lưu hoặc kiểm tra được. ${error.message}`;
      } finally {
        busy = false;
        raw.readOnly = validate.disabled = confirm.disabled = false;
      }
    };
    const validate = textButton("Kiểm tra JSON", () => run(async () => {
      invalidate();
      const currentBatch = getBatch(await store.getTextState(job.id), day.dayIndex);
      const value = raw.value;
      const result = text.prepareTextImport(value, currentBatch);
      display(result);
      if (result.errors.length) {
        await store.importText({ weeklyJobId: job.id, dayIndex: day.dayIndex, raw: value, rejectOnly: true });
        if (selectedJob === job.id) await show(job.id);
        return;
      }
      reviewed = {
        raw: value, contextId: currentBatch.day.textContext?.id || null,
        characterLimit: currentBatch.job.textCharacterLimit ?? null,
        revisionIds: Object.fromEntries([...currentBatch.current].map(([id, revision]) => [id, revision?.id || null])),
        reviewChangeIds: Object.fromEntries(currentBatch.items.map((item) => [item.id, item.reviewChangeId || null]))
      };
      confirm.hidden = false;
      feedback.textContent = "Hãy xem trước nội dung và cảnh báo rồi xác nhận nhập.";
    }));
    const confirm = textButton("Nhập toàn bộ ngày", () => run(async () => {
      if (!reviewed || reviewed.raw !== raw.value) return;
      const attempt = await store.importText({ weeklyJobId: job.id, dayIndex: day.dayIndex, raw: raw.value, preview: reviewed });
      if (attempt.status === "imported") buffers.set(key, "");
      if (attempt.status === "imported" && selectedJob === job.id) refreshImages(job.id);
      if (selectedJob === job.id) await show(job.id);
      if (attempt.status === "imported") toast(attempt.replay ? "Nội dung giống bản đã lưu." : "Đã nhập bản nháp của ngày.");
    }), "b p s");
    confirm.hidden = true;
    raw.oninput = () => {
      buffers.set(key, raw.value);
      invalidate();
    };
    panel.append(raw, validate, confirm, feedback, preview);
    if (attempts[0]?.status === "rejected" && raw.value === attempts[0].raw) {
      feedback.textContent = "Đã lưu phản hồi bị từ chối. Sửa JSON rồi kiểm tra lại.";
      display(attempts[0]);
    }
    if (attempts.length) {
      const history = textNode("details");
      history.append(textNode("summary", `Lịch sử nhập (${attempts.length})`));
      for (const attempt of attempts) {
        const label = attempt.status === "rejected" ? "Bị từ chối" : attempt.replay ? "Nhập lại giống bản đã lưu" : `Đã lưu ${attempt.changedPostIds.length} phiên bản`;
        history.append(textButton(`${fmtTime(attempt.createdAt)} · ${label}`, () => {
          raw.value = attempt.raw;
          buffers.set(key, attempt.raw);
          invalidate();
          display(attempt);
          feedback.textContent = "Đang xem phản hồi đã lưu. Hãy kiểm tra lại trước khi nhập.";
          raw.focus();
        }));
      }
      panel.append(history);
    }
    card.append(panel);
    if (count) {
      const saved = textNode("details");
      saved.append(textNode("summary", `Bản nháp đã nhập (${count})`));
      for (const post of current.values()) {
        if (!post) continue;
        const previewCard = renderTextPost(post, accepted?.warnings.filter(({ postId }) => postId === post.postId) ?? post.warnings);
        const older = state.revisions.filter((item) => item.postId === post.postId && item.id !== post.id)
          .sort((a, b) => b.revisionNumber - a.revisionNumber);
        if (older.length) {
          const history = textNode("details");
          history.append(textNode("summary", `Phiên bản trước (${older.length})`));
          for (const revision of older) history.append(renderTextPost(revision, revision.warnings));
          previewCard.append(history);
        }
        saved.append(previewCard);
      }
      card.append(saved);
    }
    return card;
  }

  function textContextSettings(batch, refresh) {
    const { job, day } = batch;
    const details = textNode("details");
    const configured = day.textContext?.items || [];
    details.append(textNode("summary", `Ngữ cảnh đã xác nhận (${configured.length})`),
      textNode("p", "Chỉ chọn thông tin đúng, liên quan và phù hợp để gửi sang ChatGPT. Các mục Kiến thức cá nhân đều cần xác nhận riêng cho ngày này.", "note"));
    const link = textNode("button", "Mở Kiến thức cá nhân", "b s");
    link.type = "button";
    link.dataset.gotoTab = "knowledge";
    details.append(link);
    const entries = new Map(configured.map(({ id, text, type }) => [id, { id, text, type }]));
    for (const { id, text, category, active } of S.knowledge) {
      if (active !== false && id && text && ["experiences", "opinions", "interests", "writing", "content", "avoid"].includes(category)) {
        entries.set(id, { id, text, type: category === "avoid" ? "boundary" : "context" });
      }
    }
    const rows = [...entries.values()].map((entry) => {
      const input = textNode("input");
      input.type = "checkbox";
      input.checked = configured.some(({ id, text, type }) => id === entry.id && text === entry.text && type === entry.type);
      const label = textNode("label", null, "chk");
      label.append(input, document.createTextNode(entry.text));
      details.append(label, textNode("br"));
      return { input, entry };
    });
    if (!rows.length) {
      details.append(textNode("p", "Chưa có mục nào trong Kiến thức cá nhân. Mục này là tùy chọn (dùng để gửi thêm dữ kiện thật cho ChatGPT trước khi tạo bài, không phải nút lưu JSON phản hồi bên dưới).", "note"));
      return details;
    }
    const confirmed = textNode("input");
    confirmed.type = "checkbox";
    const confirmation = textNode("label", null, "chk");
    confirmation.append(confirmed, document.createTextNode("Tôi xác nhận các mục đã chọn và đồng ý đưa vào prompt ngày này."));
    const error = textNode("p", null, "err");
    error.setAttribute("role", "alert");
    const save = textButton("Lưu lựa chọn ngữ cảnh", async () => {
      const selected = rows.filter(({ input }) => input.checked);
      if (selected.length && !confirmed.checked) {
        error.textContent = "Hãy xác nhận các mục đã chọn trước khi lưu.";
        return;
      }
      save.disabled = true;
      try {
        await store.setTextContext(job.id, day.dayIndex, selected.map(({ entry }) => ({
          ...entry, selected: true, confirmed: confirmed.checked
        })));
        toast(selected.length ? `Đã lưu ${selected.length} ngữ cảnh cho ngày này.` : "Đã xóa lựa chọn ngữ cảnh của ngày này.");
        if (selectedJob === job.id) await refresh();
      } catch (cause) {
        error.textContent = cause.message;
      } finally {
        save.disabled = false;
      }
    });
    details.append(confirmation, save, error);
    return details;
  }

  return show;
}

async function blobToXDataUrl(blob, assets) {
  if (!blob) return "";
  const ready = blob.size > assets.IMAGE_COMPRESS_TARGET_BYTES ? await assets.compressImageBlob(blob) : blob;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Không đọc được dữ liệu ảnh."));
    reader.readAsDataURL(ready);
  });
}

async function readQuickScheduleMap() {
  try {
    const { weeklyQuickSched = {} } = await chrome.storage.local.get({ weeklyQuickSched: {} });
    const now = Date.now();
    return Object.fromEntries(
      Object.entries(weeklyQuickSched || {}).filter(([, rec]) => rec && Number.isFinite(Number(rec.at)) && Number(rec.at) > now)
    );
  } catch {
    return {};
  }
}

async function clearQuickScheduleReservation(postId) {
  const map = await readQuickScheduleMap();
  if (!(postId in map)) return;
  delete map[postId];
  await chrome.storage.local.set({ weeklyQuickSched: map });
}

async function readPeakDailySlots(schedule) {
  try {
    const { weeklyPeakSlots = null } = await chrome.storage.local.get({ weeklyPeakSlots: null });
    return schedule.normalizeDailySlotTemplate(weeklyPeakSlots);
  } catch {
    return [...schedule.DEFAULT_PEAK_DAILY_SLOTS];
  }
}

async function savePeakDailySlots(slots) {
  await chrome.storage.local.set({ weeklyPeakSlots: slots });
}

async function pickQuickScheduleSlot(job, item, store, schedule, peakSlotsOverride = null) {
  const now = Date.now();
  const [board, stored, quickMap, peakSlots] = await Promise.all([
    store.getScheduleBoard(job.id).catch(() => null),
    chrome.storage.local.get({ schedList: [] }).catch(() => ({ schedList: [] })),
    readQuickScheduleMap(),
    peakSlotsOverride ? Promise.resolve(peakSlotsOverride) : readPeakDailySlots(schedule)
  ]);
  const schedList = stored?.schedList || [];
  const previousQuick = quickMap[item.id] || null;
  const spacingMinutes = job.postingPreferences?.minimumSpacingMinutes || 60;
  const spacingMs = spacingMinutes * 60_000;
  const assignedTime = schedule.fixedTimeForPostSlot(item.slot || 1, peakSlots, job);

  const occupiedSet = new Set();
  for (const s of board?.activeSlots || []) {
    if (s.postId === item.id) continue;
    const t = Number(s.confirmedXScheduledUtcMs || s.scheduledUtcMs);
    if (Number.isFinite(t) && t > now) occupiedSet.add(t);
  }
  for (const s of board?.externalOccupiedSlots || []) {
    const t = Number(s.scheduledUtcMs);
    if (Number.isFinite(t) && t > now) occupiedSet.add(t);
  }
  for (const s of schedList) {
    const t = Number(s?.at);
    if (Number.isFinite(t) && t > now) occupiedSet.add(t);
  }
  for (const [pid, rec] of Object.entries(quickMap)) {
    if (pid === item.id) continue;
    const t = Number(rec?.at);
    if (Number.isFinite(t) && t > now) occupiedSet.add(t);
  }
  const occupiedUtcList = [...occupiedSet].sort((a, b) => a - b);

  const existing = board?.activeSlots?.find((s) => s.postId === item.id);
  if (existing && existing.scheduledUtcMs > now + 60e3) {
    return { date: existing.date, localTime: existing.localTime, assignedTime, shifted: false, shiftReason: null, occupiedUtcList, previousQuick, spacingMinutes };
  }
  if (previousQuick && previousQuick.at > now + 60e3 && previousQuick.date && previousQuick.localTime) {
    const conflicts = occupiedUtcList.some((t) => Math.abs(previousQuick.at - t) < spacingMs);
    if (!conflicts) {
      return { date: previousQuick.date, localTime: previousQuick.localTime, assignedTime, shifted: false, shiftReason: null, occupiedUtcList, previousQuick, spacingMinutes };
    }
  }
  const picked = schedule.assignFixedSlotForPost({
    item,
    job,
    dailyTemplate: peakSlots,
    occupiedUtcList,
    now: new Date(now + 120e3)
  });
  return {
    date: picked.date,
    localTime: picked.localTime,
    assignedTime: picked.assignedTime,
    shifted: picked.shifted,
    shiftReason: picked.shiftReason,
    occupiedUtcList,
    previousQuick,
    spacingMinutes
  };
}

const WEEKLY_FBX_GOALS = [
  ["impress", "🔥", "Thêm nhiều lượt hiển thị", "Mở đầu thật mạnh, câu ngắn đọc lướt 2 giây hiểu ngay"],
  ["talk", "💬", "Bắt đầu cuộc trò chuyện", "Tình huống đời thường cụ thể + câu hỏi mở dễ trả lời"],
  ["think", "🤔", "Khiến người ta suy nghĩ", "Sự thật giản dị mà sâu + câu hỏi tự soi lại mình"],
  ["share", "🔁", "Khiến người ta đăng lại", "Có câu đáng trích dẫn nói thay lòng số đông"],
  ["stop", "⚡", "Không thể bỏ qua", "Câu đầu bất ngờ, tương phản mạnh"]
];
const WEEKLY_FBX_AUDIENCES = [
  ["vn", "🏠 Việt Nam"],
  ["global", "🌏 Quốc tế (EN)"],
  ["us", "🗽 Mỹ (EN)"],
  ["uk", "💂 Anh / Úc (EN)"],
  ["in", "🪷 Ấn Độ (EN)"],
  ["sea", "🌴 Đông Nam Á (EN)"]
];

async function openFbxRewriteDialog({ job, item, revision, store, review, onApplied }) {
  const saved = await chrome.storage.local.get({ fbxGoals: ["think"], fbxAudience: "vn" }).catch(() => ({ fbxGoals: ["think"], fbxAudience: "vn" }));
  const validGoals = new Set(WEEKLY_FBX_GOALS.map(([k]) => k));
  const selectedGoals = new Set((Array.isArray(saved.fbxGoals) ? saved.fbxGoals : ["think"]).filter((g) => validGoals.has(g)));
  if (!selectedGoals.size) selectedGoals.add("think");
  let audience = WEEKLY_FBX_AUDIENCES.some(([k]) => k === saved.fbxAudience) ? saved.fbxAudience : "vn";

  const box = textNode("dialog", null, "card");
  box.style.cssText = "max-width:min(740px,92vw);max-height:90vh;overflow:auto";
  const top = textNode("div", null, "row");
  top.append(textNode("h3", "🔄 Viết lại theo mục tiêu (AI — giống nút Facebook)"), textNode("span", "", "sp"), textButton("Đóng", () => box.close()));
  const orig = textNode("p", revision.text);
  orig.style.cssText = "white-space:pre-wrap;border-left:3px solid var(--line);padding-left:10px;margin:8px 0";
  box.append(top, textNode("code", item.id), orig);

  box.append(textNode("label", "Chọn mục tiêu cho bài trên X (chọn 1 mục tiêu ra 3 phương án; nhiều mục tiêu ra 1–2 phương án/mục tiêu)", "f"));
  const goalRow = textNode("div", null, "chips");
  for (const [key, emoji, title, desc] of WEEKLY_FBX_GOALS) {
    const chip = textNode("label", null, "chip");
    chip.title = desc;
    const inp = textNode("input");
    inp.type = "checkbox";
    inp.checked = selectedGoals.has(key);
    inp.onchange = () => {
      if (inp.checked) selectedGoals.add(key);
      else selectedGoals.delete(key);
      goBtn.disabled = selectedGoals.size === 0 || busy;
      chrome.storage.local.set({ fbxGoals: [...selectedGoals] }).catch(() => {});
    };
    chip.append(inp, document.createTextNode(`${emoji} ${title}`));
    goalRow.append(chip);
  }
  box.append(goalRow);

  const audLbl = textNode("label", "Khán giả & ngôn ngữ", "f");
  const audSel = textNode("select");
  for (const [key, label] of WEEKLY_FBX_AUDIENCES) audSel.append(new Option(label, key));
  audSel.value = audience;
  audSel.onchange = () => {
    audience = audSel.value;
    chrome.storage.local.set({ fbxAudience: audience }).catch(() => {});
  };
  audLbl.append(audSel);

  const hintLbl = textNode("label", "Ghi chú thêm cho AI (tùy chọn)", "f");
  const hintIn = textNode("input");
  hintIn.placeholder = "Ví dụ: thêm 1-2 emoji tự nhiên, giọng hài hước gần gũi hơn";
  hintLbl.append(hintIn);

  const statusLine = textNode("p", "", "note");
  statusLine.setAttribute("role", "status");
  const errLine = textNode("p", "", "err");
  errLine.setAttribute("role", "alert");
  const resultsBox = textNode("div");

  let busy = false;
  let reqId = 0;
  let currentPosts = [];
  const onProgress = (m) => {
    if (m && m.type === "fbx-progress" && m.reqId === reqId) statusLine.textContent = m.text;
  };
  chrome.runtime.onMessage.addListener(onProgress);
  box.addEventListener("close", () => {
    chrome.runtime.onMessage.removeListener(onProgress);
    if (busy) chrome.runtime.sendMessage({ type: "fbx-cancel" }).catch(() => {});
    box.remove();
  }, { once: true });

  const actionRow = textNode("div", null, "row");
  const cancelBtn = textButton("Huỷ gọi AI", () => {
    chrome.runtime.sendMessage({ type: "fbx-cancel" }).catch(() => {});
  }, "b s bad");
  cancelBtn.hidden = true;

  const setBusy = (value) => {
    busy = value;
    goBtn.disabled = value || selectedGoals.size === 0;
    cancelBtn.hidden = !value;
  };

  function renderResults(res) {
    resultsBox.replaceChildren();
    if (res.provider) {
      resultsBox.append(textNode("p", `AI đã viết: ${res.provider}${res.model ? ` (${res.model})` : ""} · Dùng phong cách @MrdDailyX từ Cài đặt`, "note"));
    }
    const goalMeta = Object.fromEntries(WEEKLY_FBX_GOALS.map(([k, e, t]) => [k, `${e} ${t}`]));
    currentPosts.forEach((post, index) => {
      const card = textNode("div", null, "card");
      card.append(textNode("p", `${goalMeta[post.goal] || post.goal} · ${post.len || post.text.length} ký tự`, "note"));
      const ta = textNode("textarea");
      ta.rows = 5;
      ta.value = post.text;
      ta.oninput = () => { post.text = ta.value; };
      card.append(ta);
      if (post.why) card.append(textNode("p", `Lý do: ${post.why}`, "note"));
      if (post.image) card.append(textNode("p", `Gợi ý ảnh nhanh: ${post.image}`, "note"));
      if (post.copied) card.append(textNode("p", "⚠ Hơi giống câu chữ bài cũ: nên sửa thêm hoặc bấm Viết lại.", "warnbox"));
      const geminiBox = textNode("div");
      const renderGeminiPrompt = () => {
        geminiBox.replaceChildren();
        if (!post.geminiPrompt) return;
        const wrap = textNode("div", null, "card");
        wrap.append(textNode("p", `Prompt ảnh Gemini${post.geminiProvider ? ` · ${post.geminiProvider}${post.geminiModel ? ` (${post.geminiModel})` : ""}` : ""}`, "note"));
        const pTa = textNode("textarea");
        pTa.rows = 3;
        pTa.value = post.geminiPrompt;
        pTa.setAttribute("aria-label", "Prompt ảnh Gemini (tiếng Anh)");
        pTa.oninput = () => { post.geminiPrompt = pTa.value; };
        const aIn = textNode("input");
        aIn.value = post.geminiAlt || "";
        aIn.placeholder = "Alt text tiếng Việt";
        aIn.setAttribute("aria-label", "Alt text tiếng Việt");
        aIn.oninput = () => { post.geminiAlt = aIn.value; };
        const pRow = textNode("div", null, "row");
        pRow.append(
          textButton("📋 Sao chép prompt ảnh", async () => {
            await navigator.clipboard.writeText(pTa.value).catch(() => {});
            toast("Đã sao chép prompt ảnh Gemini.");
          }),
          textButton("Mở Gemini", () => chrome.tabs.create({ url: "https://gemini.google.com/" }).catch((c) => toast(c.message)))
        );
        wrap.append(pTa, aIn, pRow);
        geminiBox.append(wrap);
      };
      renderGeminiPrompt();

      const btns = textNode("div", null, "row");
      const applyBtn = textButton("✓ Áp dụng bản này vào bài", async () => {
        const text = ta.value.trim();
        if (!text) return (errLine.textContent = "Nội dung không được để trống.");
        applyBtn.disabled = true;
        errLine.textContent = "";
        try {
          const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          const hook = lines[0] || text;
          const last = lines.at(-1) || "";
          const endingQuestion = /[?？]$/.test(last) ? last : "";
          const changes = { text, hook, endingQuestion };
          if (post.geminiPrompt?.trim()) changes.imagePrompt = post.geminiPrompt.trim();
          if (post.geminiAlt?.trim()) changes.altText = post.geminiAlt.trim();
          const snapshot = review.reviewSnapshot(item);
          await store.reviseReviewedText(job.id, item.id, snapshot, { changes });
          box.close();
          toast(changes.imagePrompt ? "Đã áp dụng văn bản + prompt ảnh Gemini mới vào bài." : "Đã áp dụng bản viết lại thành phiên bản văn bản mới.");
          await onApplied?.();
        } catch (cause) {
          errLine.textContent = cause.message || String(cause);
        } finally {
          applyBtn.disabled = false;
        }
      }, "b s p");
      const geminiBtn = textButton("🎨 Tạo prompt ảnh Gemini", async () => {
        const text = ta.value.trim();
        if (!text) return (errLine.textContent = "Nội dung đang trống.");
        geminiBtn.disabled = true;
        const oldLabel = geminiBtn.textContent;
        geminiBtn.textContent = "Đang tạo prompt ảnh...";
        errLine.textContent = "";
        try {
          const r = await send({
            type: "studio-gemini-prompt",
            text,
            topic: revision.topic || "",
            category: item.category || "",
            imageHint: post.image || ""
          });
          if (!r?.ok || !r.imagePrompt) throw new Error(r?.error || "Không tạo được prompt ảnh Gemini.");
          post.geminiPrompt = r.imagePrompt;
          post.geminiAlt = r.altText || post.image || revision.altText || "";
          post.geminiProvider = r.provider || "";
          post.geminiModel = r.model || "";
          renderGeminiPrompt();
          toast(`Đã tạo prompt ảnh Gemini (${r.provider || "AI"}).`);
        } catch (cause) {
          errLine.textContent = cause.message || String(cause);
        } finally {
          geminiBtn.disabled = false;
          geminiBtn.textContent = oldLabel;
        }
      });
      const redoBtn = textButton("🔄 Viết lại phương án này", () => runMake({ only: post.goal, replaceIndex: index, avoid: currentPosts.map((p) => p.text) }));
      const copyBtn = textButton("📋 Sao chép", async () => {
        await navigator.clipboard.writeText(ta.value).catch(() => {});
        toast("Đã sao chép bản viết lại.");
      });
      btns.append(applyBtn, geminiBtn, redoBtn, copyBtn);
      card.append(btns, geminiBox);
      resultsBox.append(card);
    });
  }

  async function runMake({ only, replaceIndex, avoid } = {}) {
    if (busy) return;
    setBusy(true);
    errLine.textContent = "";
    statusLine.textContent = "Đang gọi AI phân tích và viết lại...";
    reqId = Date.now() + Math.floor(Math.random() * 1000);
    try {
      const res = await send({
        type: "fbx-make",
        reqId,
        text: revision.text,
        page: job.accountLabel,
        goals: only ? [only] : [...selectedGoals],
        audience,
        hint: hintIn.value.trim(),
        ...(only ? { only } : {}),
        ...(avoid?.length ? { avoid } : {})
      });
      if (res?.cancelled) {
        statusLine.textContent = "Đã huỷ.";
        return;
      }
      if (!res || res.error || !res.posts?.length) {
        throw new Error(res?.error || "AI không trả về phương án viết lại.");
      }
      statusLine.textContent = `Xong (${res.posts.length} phương án).`;
      if (replaceIndex != null && res.posts[0]) {
        currentPosts[replaceIndex] = res.posts[0];
      } else {
        currentPosts = res.posts;
      }
      renderResults(res);
    } catch (cause) {
      errLine.textContent = cause.message || String(cause);
      statusLine.textContent = "";
    } finally {
      setBusy(false);
    }
  }

  const goBtn = textButton("⚡ Phân tích & viết lại", () => runMake(), "b p");
  actionRow.append(goBtn, cancelBtn);
  box.append(audLbl, hintLbl, actionRow, statusLine, errLine, resultsBox);
  document.body.append(box);
  box.showModal();
}

// ---------- Hàng chờ ảnh Gemini ----------
function setupWeeklyImages(store, assets, schedule, review, refreshReview) {
  const root = $("#weeklyImages");
  const statusLabels = {
    image_needed: "Cần ảnh", image_ready: "Ảnh đã sẵn sàng", missing_prompt: "Thiếu prompt ảnh",
    stale_image: "Ảnh cần cập nhật (stale_image)", no_image_exception: "Ngoại lệ không ảnh"
  };
  const sources = { gemini_web_user_download: "Tải từ Gemini Web", openai_api: "Tạo qua OpenAI", user_upload: "Tệp của bạn" };
  const roles = { illustrative_ai: "Ảnh minh họa AI", actual_user_photo: "Ảnh thật của bạn" };
  const describe = (p) => `${p.ready} sẵn sàng · ${p.remaining} còn cần ảnh · ${p.stale} ảnh cần cập nhật · ${p.exceptions} ngoại lệ · ${p.errors} lỗi nhập · ${p.warnings} cảnh báo`;
  const describeAsset = (a) => `${sources[a.source]} · ${roles[a.role]} · ${a.mimeType} · ${a.width} × ${a.height} px · ${new Intl.NumberFormat("vi-VN").format(a.sizeBytes)} byte`;
  let jobId;
  let filter = "all";
  let request = 0;

  async function show(id) {
    const token = ++request;
    if (jobId !== id) filter = "all";
    jobId = id;
    root.hidden = false;
    try {
      const [state, quickSched, peakSlots] = await Promise.all([
        store.getImageQueue(id),
        readQuickScheduleMap(),
        readPeakDailySlots(schedule)
      ]);
      if (!state) throw new Error("Không tìm thấy kế hoạch tuần.");
      if (token === request) render(state, quickSched, peakSlots);
    } catch (error) {
      if (token === request) root.replaceChildren(textNode("p", error.message, "err"), textButton("Thử lại", () => show(id)));
    }
  }

  function render(state, quickSched = {}, peakSlots = [...schedule.DEFAULT_PEAK_DAILY_SLOTS]) {
    const { job, days, posts, plannedCount } = state;
    const totals = assets.imageProgress(posts);
    const header = textNode("div", null, "card");
    header.append(textNode("h3", `${job.accountLabel} · ${formatWeeklyDate(job.weekStartDate)}–${formatWeeklyDate(days.at(-1).date)}`),
      textNode("code", job.id),
      textNode("p", `${plannedCount} đã lên kế hoạch · ${totals.textReady} có văn bản · ${totals.imported} ảnh đã nhập · ${describe(totals)}`),
      textNode("p", "Sao chép prompt, tự tạo và tải ảnh từ Gemini, rồi chọn đúng bài để nhập tệp. Ảnh JPEG/PNG/WebP nặng hơn 8 MiB (tối đa 32 MiB) sẽ tự động nén sang JPEG nét (< 4,5 MiB) để vừa giới hạn của X.", "note"));
    const select = textNode("select");
    select.setAttribute("aria-label", "Ngày trong hàng chờ ảnh");
    select.append(new Option("Cả tuần", "all"), ...days.map((day) => new Option(formatWeeklyDate(day.date, weeklyDay), day.dayIndex)));
    select.value = filter;
    select.onchange = () => {
      filter = select.value;
      render(state, quickSched, peakSlots);
    };
    const controls = textNode("div", null, "row");
    controls.append(select, textButton("Tải lại hàng chờ", () => show(job.id)));
    if (M.can_legacy_schedule_x !== false) {
      controls.append(textButton("📅 Xem lịch đã hẹn trên X (đồng bộ)", () => chrome.tabs.create({ url: "https://x.com/compose/post/unsent/scheduled" }).catch((cause) => toast(cause.message))));
    }
    header.append(controls);
    if (M.can_legacy_schedule_x !== false) {
      const peakBox = textNode("div", null, "row");
      peakBox.style.marginTop = "8px";
      const peakLbl = textNode("label", "Khung giờ vàng cố định theo thứ tự bài (#1–#10):", "note");
      const peakIn = textNode("input");
      peakIn.type = "text";
      peakIn.value = peakSlots.join(", ");
      peakIn.style.minWidth = "320px";
      peakIn.style.flex = "1";
      peakIn.setAttribute("aria-label", "Khung giờ vàng cố định mỗi ngày");
      const peakErr = textNode("p", "", "err");
      const savePeakBtn = textButton("Lưu khung giờ", async () => {
        peakErr.textContent = "";
        try {
          const parsed = schedule.normalizeDailySlotTemplate(peakIn.value, { strict: true });
          await savePeakDailySlots(parsed);
          toast(`Đã lưu ${parsed.length} khung giờ vàng: ${parsed.join(", ")}`);
          render(state, quickSched, parsed);
        } catch (cause) {
          peakErr.textContent = cause.message || String(cause);
        }
      });
      const resetPeakBtn = textButton("Mặc định", async () => {
        peakErr.textContent = "";
        const def = [...schedule.DEFAULT_PEAK_DAILY_SLOTS];
        await savePeakDailySlots(def);
        toast("Đã đặt lại khung giờ vàng mặc định (08–11h, 14–16h, 20–22h).");
        render(state, quickSched, def);
      });
      peakBox.append(peakLbl, peakIn, savePeakBtn, resetPeakBtn);
      header.append(peakBox, peakErr);
    }
    root.replaceChildren(textNode("h2", "Hàng chờ ảnh Gemini"), header);
    const groups = new Map(days.map(({ dayIndex }) => [dayIndex, []]));
    for (const post of posts) groups.get(post.item.dayIndex).push(post);
    for (const day of days) {
      const entries = groups.get(day.dayIndex);
      const stats = assets.imageProgress(entries);
      const group = textNode("div", null, "card");
      group.append(textNode("h3", formatWeeklyDate(day.date, weeklyDay)),
        textNode("p", Object.entries(day.categoryCounts).map(([category, count]) => `${weeklyCategoryLabels[category]}: ${count}`).join(" · "), "note"),
        textNode("p", `${Object.values(day.categoryCounts).reduce((sum, count) => sum + count, 0)} mục · ${stats.textReady} có văn bản · ${stats.imported} ảnh đã nhập · ${describe(stats)}`));
      if (filter === "all" || Number(filter) === day.dayIndex) {
        if (!entries.length) group.append(textNode("p", "Chưa có bản nháp văn bản cho ngày này.", "note"));
        for (const post of entries) group.append(renderPost(job, post, quickSched, peakSlots));
      }
      root.append(group);
    }
  }

  function renderPost(job, { item, revision, asset, history }, quickSched = {}, peakSlots = [...schedule.DEFAULT_PEAK_DAILY_SLOTS]) {
    const target = { weeklyJobId: item.weeklyJobId, postId: item.id, textRevisionId: revision.id,
      imageChangeId: item.imageChangeId || null, reviewChangeId: item.reviewChangeId || null };
    const status = assets.imageStatus(item, revision, asset);
    const fixedTime = schedule.fixedTimeForPostSlot(item.slot || 1, peakSlots, job);
    const card = textNode("div", null, "card");
    card.dataset.imagePostId = item.id;
    card.append(textNode("h3", `Bài #${item.slot || 1} · ${weeklyCategoryLabels[item.category]} · ${statusLabels[status]}`),
      textNode("code", item.id),
      textNode("p", `Văn bản · Phiên bản ${revision.revisionNumber} · 🕐 Khung giờ cố định: ${formatWeeklyDate(item.date)} lúc ${fixedTime} (${job.timezone})`, "note"));
    const body = textNode("p", revision.text);
    const prompt = textNode("p", revision.imagePrompt || "Phiên bản này chưa có prompt ảnh.", revision.imagePrompt?.trim() ? "" : "warnbox");
    body.style.whiteSpace = prompt.style.whiteSpace = "pre-wrap";
    const fallback = textNode("textarea");
    fallback.readOnly = true;
    fallback.hidden = true;
    fallback.setAttribute("aria-label", "Prompt ảnh để sao chép thủ công");
    const actions = textNode("div", null, "row");
    const copy = textButton("Sao chép prompt ảnh", async () => {
      try {
        await navigator.clipboard.writeText(revision.imagePrompt);
        fallback.hidden = true;
        toast("Đã sao chép prompt ảnh.");
      } catch {
        fallback.value = revision.imagePrompt;
        fallback.hidden = false;
        fallback.focus();
        fallback.select();
      }
    });
    const input = textNode("input");
    input.type = "file";
    input.accept = Object.keys(assets.IMAGE_TYPES).join(",");
    input.hidden = true;
    const importButton = textButton(asset ? "Thay ảnh" : "Nhập ảnh", () => input.click());
    copy.disabled = importButton.disabled = !revision.imagePrompt?.trim();
    const error = textNode("p", item.lastImageImportError ? `Lỗi nhập gần nhất · ${item.lastImageImportError}` : "", "err");
    error.setAttribute("role", "alert");
    input.onchange = async () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      importButton.disabled = true;
      try {
        const prepared = await assets.prepareImageFile(file);
        if (card.isConnected && jobId === target.weeklyJobId) confirmImage(target, revision, item.category, prepared.image, prepared);
      } catch (cause) {
        await showImportError(target, cause, error);
      } finally {
        importButton.disabled = false;
      }
    };
    const regenPromptBtn = textButton("🎨 Tạo prompt ảnh (ChatGPT)", async () => {
      regenPromptBtn.disabled = true;
      const oldLabel = regenPromptBtn.textContent;
      regenPromptBtn.textContent = "Đang tạo prompt ảnh...";
      error.textContent = "";
      try {
        const r = await send({
          type: "studio-gemini-prompt",
          text: revision.text,
          topic: revision.topic || "",
          category: item.category || ""
        });
        if (!r?.ok || !r.imagePrompt) throw new Error(r?.error || "Không tạo được prompt ảnh Gemini.");
        const changes = { imagePrompt: r.imagePrompt };
        if (r.altText) changes.altText = r.altText;
        await store.reviseReviewedText(job.id, item.id, review.reviewSnapshot(item), { changes });
        toast(`Đã cập nhật prompt ảnh Gemini (${r.provider || "AI"}).`);
        await refreshReview(job.id);
        if (jobId === job.id) await show(job.id);
      } catch (cause) {
        error.textContent = cause.message || String(cause);
      } finally {
        regenPromptBtn.disabled = false;
        regenPromptBtn.textContent = oldLabel;
      }
    });
    actions.append(copy, regenPromptBtn, textButton("Mở Gemini", () => chrome.tabs.create({ url: "https://gemini.google.com/" }).catch((cause) => toast(cause.message))), importButton);
    card.append(body, textNode("h3", "Prompt ảnh"), prompt, actions, fallback, input, error);
    if (asset) {
      card.append(textNode("p", `${describeAsset(asset)} · Alt text: ${asset.altText || "Chưa có"}`, "note"));
      if (asset.reusedFromAssetId) card.append(textNode("p", "Đã xác nhận dùng lại ảnh từ bài khác.", "warnbox"));
      actions.append(textButton("Xem ảnh", () => previewImage(target, asset, error)));
      if (status !== "no_image_exception") actions.append(textButton("Sửa alt text", () => editDecision("Sửa alt text", "Alt text", asset.altText, target,
        (value) => store.editImageAltText(target, value))));
    } else if (revision.altText) card.append(textNode("p", `Alt text gợi ý · ${revision.altText}`, "note"));
    if (status === "no_image_exception") {
      card.append(textNode("p", `Đã chọn không dùng ảnh${item.imageExceptionReason ? ` · ${item.imageExceptionReason}` : ""}`, "warnbox"));
      actions.append(textButton("Bỏ ngoại lệ", () => editDecision("Bỏ ngoại lệ không ảnh", null, "", target, () => store.setImageException(target, null))));
    } else {
      actions.append(textButton("Đánh dấu không ảnh", () => editDecision("Ghi nhận ngoại lệ không ảnh", "Lý do (tùy chọn)", "", target,
        (value) => store.setImageException(target, value))));
    }
    actions.append(textButton("🔄 Viết lại theo mục tiêu", () => openFbxRewriteDialog({
      job, item, revision, store, review,
      onApplied: async () => {
        await refreshReview(job.id);
        if (jobId === job.id) await show(job.id);
      }
    })));
    const quickRec = quickSched[item.id] || null;
    if (M.can_legacy_schedule_x !== false) {
      actions.append(textButton(quickRec ? "⏰ Đổi / hẹn lại trên X" : `⏰ Hẹn giờ ${fixedTime} trên X`, () => openQuickScheduleDialog(job, item, revision, asset, peakSlots), "b s ok"));
      if (quickRec) {
        const whenFmt = schedule.formatInTimezone(Number(quickRec.at), job.timezone);
        const labelDate = whenFmt ? formatWeeklyDate(whenFmt.date) : (quickRec.date ? formatWeeklyDate(quickRec.date) : "");
        const labelTime = whenFmt ? whenFmt.localTime : (quickRec.localTime || "");
        const badgeRow = textNode("div", null, "row");
        badgeRow.append(
          textNode("p", `⏰ Đã gửi hẹn giờ X: ${labelDate} lúc ${labelTime} (${job.timezone}) — khung giờ này đã được giữ chỗ để bài khác không bị gợi ý trùng.`, "note"),
          textButton("Bỏ giữ chỗ", async () => {
            await clearQuickScheduleReservation(item.id);
            toast("Đã bỏ đánh dấu giữ chỗ cho bài này.");
            if (jobId === job.id) await show(job.id);
          })
        );
        card.append(badgeRow);
      }
    }
    if (history.length) {
      const log = textNode("details");
      log.append(textNode("summary", `Lịch sử ảnh (${history.length})`));
      for (const entry of history) {
        const row = textNode("div", null, "card");
        row.append(textNode("p", `${entry.id === asset?.id ? "Ảnh đang chọn" : "Ảnh trước"} · ${fmtTime(entry.createdAt)} · ${describeAsset(entry)}`),
          textNode("code", entry.id),
          textNode("p", `Alt text: ${entry.altText || "Chưa có"}${entry.replacesAssetId ? ` · Thay cho ${entry.replacesAssetId}` : ""}`, "note"),
          textButton("Xem bản này", () => previewImage(target, entry, error)));
        if (entry.id !== asset?.id) row.append(textButton("Dùng lại bản này", () => editDecision("Dùng lại ảnh trong lịch sử", null, "", target,
          () => store.restoreImage(target, entry.id))));
        log.append(row);
      }
      card.append(log);
    }
    return card;
  }

  function dialog(title, target, image) {
    const box = textNode("dialog", null, "card");
    box.style.maxWidth = "min(620px, 90vw)";
    box.style.maxHeight = "90vh";
    box.style.overflow = "auto";
    box.append(textNode("h3", title), textNode("code", target.postId));
    let url;
    if (image) {
      url = URL.createObjectURL(image.blob);
      const preview = textNode("img");
      preview.alt = image.altText || "Ảnh xem trước";
      preview.src = url;
      preview.style.cssText = "display:block;max-width:100%;max-height:42vh;margin:12px auto;object-fit:contain";
      box.append(preview);
    }
    box.addEventListener("close", () => {
      if (url) URL.revokeObjectURL(url);
      box.remove();
    }, { once: true });
    document.body.append(box);
    return box;
  }

  async function previewImage(target, asset, error) {
    try {
      const full = await store.getImageAsset(target.weeklyJobId, target.postId, asset.id);
      if (jobId !== target.weeklyJobId) return;
      const box = dialog("Xem ảnh đã lưu", target, full);
      box.append(textNode("p", describeAsset(full)), textNode("p", `Alt text: ${full.altText || "Chưa có"}`),
        textButton("Đóng", () => box.close()));
      box.showModal();
    } catch (cause) {
      error.textContent = cause.message;
    }
  }

  function confirmImage(target, revision, category, image, prepared = {}) {
    const box = dialog("Xác nhận ảnh cho bài đã chọn", target, image);
    if (prepared.compressed) {
      const fromMb = (prepared.originalSizeBytes / (1024 * 1024)).toFixed(2);
      const toMb = (image.sizeBytes / (1024 * 1024)).toFixed(2);
      box.append(textNode("p", `Ảnh gốc (${fromMb} MiB) vượt 8 MiB và đã tự động nén sang JPEG nét (${toMb} MiB) để vừa giới hạn lưu trữ & tải lên X.`, "note"));
    }
    const source = textNode("select");
    source.setAttribute("aria-label", "Nguồn ảnh");
    source.append(...Object.entries(sources).filter(([id]) => id !== "openai_api").map(([id, value]) => new Option(value, id)));
    const role = textNode("select");
    role.setAttribute("aria-label", "Vai trò ảnh");
    role.append(...Object.entries(roles).map(([id, value]) => new Option(value, id)));
    const updateRole = () => {
      role.options[1].disabled = source.value === "gemini_web_user_download";
      if (role.options[1].disabled) role.value = "illustrative_ai";
    };
    source.onchange = updateRole;
    updateRole();
    const alt = textNode("textarea");
    alt.setAttribute("aria-label", "Alt text");
    alt.value = revision.altText || "";
    const error = textNode("p", "", "err");
    error.setAttribute("role", "alert");
    const reuse = textNode("div", "", "warnbox");
    let duplicate = false;
    const confirm = textButton("Xác nhận nhập ảnh", async () => {
      confirm.disabled = true;
      try {
        const result = await store.saveImage(target, image, { source: source.value, role: role.value, altText: alt.value }, { allowReuse: duplicate });
        if (result.status === "duplicate") {
          duplicate = true;
          reuse.textContent = `Tệp trùng ảnh từng dùng cho ${result.postId}. Chỉ tiếp tục nếu bạn muốn dùng lại ảnh này.`;
          confirm.textContent = "Xác nhận dùng lại ảnh";
          return;
        }
        box.close();
        toast("Đã lưu ảnh vào bài đã chọn.");
        refreshReview(target.weeklyJobId);
        if (jobId === target.weeklyJobId) await show(jobId);
      } catch (cause) {
        await showImportError(target, cause, error);
      } finally {
        confirm.disabled = false;
      }
    }, "b p");
    box.append(textNode("p", `${weeklyCategoryLabels[category]} · ${revision.text.slice(0, 220)}`),
      textNode("p", `${image.fileName} · ${image.mimeType} · ${image.sizeBytes} byte · ${image.width} × ${image.height} px`),
      source, role, textNode("p", "Ảnh minh họa AI không phải bằng chứng cho một sự kiện thật.", "note"),
      alt, error, reuse, confirm, textButton("Hủy", () => box.close()));
    box.showModal();
  }

  async function showImportError(target, cause, node) {
    node.textContent = cause.message;
    try {
      await store.recordImageError(target, cause.message);
      if (jobId === target.weeklyJobId) await show(jobId);
    } catch {
      node.textContent += " Không lưu được thông tin lỗi.";
    }
  }

  function editDecision(title, field, value, target, save) {
    const box = dialog(title, target);
    const input = textNode("textarea");
    if (field) {
      input.setAttribute("aria-label", field);
      input.placeholder = field;
      input.value = value;
      box.append(input);
    }
    const error = textNode("p", "", "err");
    error.setAttribute("role", "alert");
    const confirm = textButton("Xác nhận", async () => {
      confirm.disabled = true;
      try {
        await save(input.value);
        box.close();
        refreshReview(target.weeklyJobId);
        if (jobId === target.weeklyJobId) await show(jobId);
      } catch (cause) {
        error.textContent = cause.message;
      } finally {
        confirm.disabled = false;
      }
    }, "b p");
    box.append(error, confirm, textButton("Hủy", () => box.close()));
    box.showModal();
  }

  async function openQuickScheduleDialog(job, item, revision, asset, peakSlots = null) {
    const suggested = await pickQuickScheduleSlot(job, item, store, schedule, peakSlots);
    const box = dialog(`Hẹn giờ bài #${item.slot || 1} trên X`, { postId: item.id });
    const preview = textNode("p", revision.text);
    preview.style.whiteSpace = "pre-wrap";
    box.append(
      preview,
      textNode("p", `Bài #${item.slot || 1} · Khung giờ cố định: ${formatWeeklyDate(item.date)} lúc ${suggested.assignedTime} (${job.timezone}).`, "note"),
      textNode("p", asset && item.imageStatus !== "no_image_exception"
        ? `Ảnh đính kèm: ${asset.id} (${asset.mimeType}) — sẽ tự động đính vào khung soạn bài X.`
        : "Chưa có ảnh đính kèm — chỉ điền văn bản (bạn có thể đính ảnh tay hoặc nhập ảnh trước).", "note"),
      textNode("p", "Tiện ích sẽ mở x.com/home, tự điền bài + ảnh + ngày giờ bên dưới rồi dừng lại để bạn tự kiểm tra và bấm Confirm → Schedule.", "note")
    );
    if (suggested.shifted && suggested.shiftReason) {
      box.append(textNode("p", suggested.shiftReason, "warnbox"));
    }
    if (suggested.previousQuick) {
      const prevFmt = schedule.formatInTimezone(Number(suggested.previousQuick.at), job.timezone);
      const prevWhen = prevFmt ? `${prevFmt.localTime} ngày ${formatWeeklyDate(prevFmt.date)}` : `${suggested.previousQuick.localTime} ${suggested.previousQuick.date}`;
      box.append(textNode("p", `Lưu ý: Bài này từng bấm gửi hẹn giờ X lúc ${prevWhen}. Nếu bạn đã bấm Schedule trên X rồi thì bấm Hủy để tránh đăng trùng bài.`, "warnbox"));
    }
    const dateLbl = textNode("label", "Ngày hẹn giờ", "f");
    const dateIn = textNode("input");
    dateIn.type = "date";
    dateIn.value = suggested.date;
    dateLbl.append(dateIn);

    const timeLbl = textNode("label", `Giờ hẹn giờ (${job.timezone})`, "f");
    const timeIn = textNode("input");
    timeIn.type = "time";
    timeIn.value = suggested.localTime;
    timeLbl.append(timeIn);

    const occupiedNote = textNode("p", "", "note");
    const clashWarn = textNode("p", "", "warnbox");
    clashWarn.hidden = true;
    const spacingMs = suggested.spacingMinutes * 60_000;
    const updateSlotHints = () => {
      const dayTimes = suggested.occupiedUtcList
        .map((t) => schedule.formatInTimezone(t, job.timezone))
        .filter((p) => p && p.date === dateIn.value)
        .map((p) => p.localTime);
      const uniqueDayTimes = [...new Set(dayTimes)].sort();
      occupiedNote.textContent = uniqueDayTimes.length
        ? `Khung giờ đã có trên X / đã giữ chỗ ngày ${formatWeeklyDate(dateIn.value)}: ${uniqueDayTimes.join(", ")} (giãn cách tối thiểu ${suggested.spacingMinutes} phút).`
        : `Chưa ghi nhận khung giờ bận nào cho ngày ${formatWeeklyDate(dateIn.value)} (giãn cách tối thiểu ${suggested.spacingMinutes} phút).`;

      const converted = schedule.zonedDateTimeToUtc(dateIn.value, timeIn.value, job.timezone);
      if (converted.ok) {
        const clash = suggested.occupiedUtcList.find((t) => Math.abs(converted.utcMs - t) < spacingMs);
        if (clash != null) {
          const cf = schedule.formatInTimezone(clash, job.timezone);
          const diffMin = Math.round(Math.abs(converted.utcMs - clash) / 60_000);
          clashWarn.textContent = `Cảnh báo trùng lịch: giờ ${timeIn.value} quá gần bài đã hẹn lúc ${cf ? `${cf.localTime} (${formatWeeklyDate(cf.date)})` : ""} (chỉ cách ${diffMin} phút, nhỏ hơn mức giãn cách ${suggested.spacingMinutes} phút).`;
          clashWarn.hidden = false;
          return;
        }
      }
      clashWarn.hidden = true;
      clashWarn.textContent = "";
    };
    dateIn.onchange = updateSlotHints;
    timeIn.onchange = updateSlotHints;
    timeIn.oninput = updateSlotHints;
    updateSlotHints();

    const err = textNode("p", "", "err");
    err.setAttribute("role", "alert");
    const go = textButton("⏰ Mở X & điền sẵn lịch", async () => {
      go.disabled = true;
      err.textContent = "";
      try {
        const converted = schedule.zonedDateTimeToUtc(dateIn.value, timeIn.value, job.timezone);
        if (!converted.ok) throw new Error(converted.message);
        if (converted.utcMs <= Date.now() + 60e3) throw new Error("Hãy chọn thời điểm hẹn giờ ở tương lai (ít nhất sau hiện tại 2 phút).");
        let imgDataUrl = "";
        if (asset && item.imageStatus !== "no_image_exception") {
          const full = await store.getImageAsset(job.id, item.id, asset.id);
          imgDataUrl = await blobToXDataUrl(full.blob, assets);
        }
        const res = await send({
          type: "studio-schedule-x",
          text: revision.text,
          imgDataUrl,
          at: converted.utcMs,
          postId: item.id,
          date: dateIn.value,
          localTime: timeIn.value,
          timezone: job.timezone
        });
        if (!res?.ok) throw new Error(res?.error || "Không mở được X để hẹn giờ.");
        box.close();
        toast(`Đã mở X và giữ chỗ ${timeIn.value} ngày ${formatWeeklyDate(dateIn.value)}. Sang tab X kiểm tra rồi bấm Confirm → Schedule nhé!`);
        if (jobId === job.id) show(job.id);
      } catch (cause) {
        err.textContent = cause.message || String(cause);
      } finally {
        go.disabled = false;
      }
    }, "b p");
    box.append(dateLbl, timeLbl, occupiedNote, clashWarn, err, go, textButton("Hủy", () => box.close()));
    box.showModal();
  }

  return show;
}

// ---------- Bảng duyệt tuần ----------
function setupWeeklyReview(store, assets, review, openImages, refreshContent, openSchedule) {
  const root = $("#weeklyReview");
  const selection = new Map();
  const urls = new Set();
  const checks = {
    text: "Tôi đã đọc toàn bộ văn bản.",
    image: "Tôi đã xem ảnh hoặc xem xét ngoại lệ không ảnh.",
    warnings: "Tôi đã kiểm tra tất cả cảnh báo.",
    ready: "Tôi xác nhận đúng phiên bản này sẵn sàng cho bước tiếp theo."
  };
  const reviewLabels = { approved: "Đã duyệt", rejected: "Đã từ chối", deferred: "Để sau", pending: "Chờ duyệt" };
  const imageLabels = { image_needed: "Cần ảnh", missing_prompt: "Thiếu prompt ảnh", image_ready: "Ảnh sẵn sàng",
    stale_image: "Ảnh cần cập nhật (stale_image)", no_image_exception: "Ngoại lệ không ảnh" };
  let jobId;
  let dayFilter = "all";
  let filter = "all";
  let loadToken = 0;

  const menu = (label, values, value, onChange) => {
    const select = textNode("select");
    select.setAttribute("aria-label", label);
    for (const [key, name] of values) select.append(new Option(name, key));
    select.value = value;
    select.onchange = () => onChange(select.value);
    return select;
  };
  const approved = (entry) => review.assertPostApprovedForCurrentSnapshot({ ...entry, weeklyJobId: entry.job.id }).ok;
  const describe = (c) => `${c.planned} kế hoạch · ${c.text} văn bản · ${c.image} ảnh sẵn sàng · ${c.ready} sẵn sàng xem xét · ${c.approved} đã duyệt · ${c.rejected} từ chối · ${c.deferred} để sau · ${c.attention} cần xử lý · ${c.remaining} chưa duyệt`;
  const closePreview = (url) => {
    if (url && urls.delete(url)) URL.revokeObjectURL(url);
  };
  function imagePreview(entry, image, container, loaded) {
    let url;
    let token = 0;
    return async (show) => {
      const id = ++token;
      closePreview(url);
      url = null;
      container.replaceChildren();
      loaded?.(false);
      if (!show) return;
      try {
        const asset = await store.getImageAsset(entry.job.id, entry.item.id, image.id);
        if (token !== id || !container.isConnected) return;
        url = URL.createObjectURL(asset.blob);
        urls.add(url);
        const element = textNode("img");
        element.alt = asset.altText || "Ảnh xem xét";
        element.style.cssText = "display:block;width:auto;max-width:100%;max-height:48vh;object-fit:contain";
        element.onload = () => { if (token === id) loaded?.(true); };
        element.onerror = () => {
          if (token !== id) return;
          loaded?.(false);
          container.replaceChildren(textNode("p", "Không mở được ảnh đã lưu.", "err"));
          closePreview(url);
          url = null;
        };
        element.src = url;
        container.append(element);
      } catch (error) {
        if (token === id) container.append(textNode("p", error.message, "err"));
      }
    };
  }

  async function show(id) {
    const token = ++loadToken;
    if (jobId !== id) {
      selection.clear();
      dayFilter = filter = "all";
    }
    jobId = id;
    root.hidden = false;
    try {
      const state = await store.getReviewBoard(id);
      if (!state) throw new Error("Không tìm thấy kế hoạch đã lưu.");
      if (token === loadToken) render(state);
    } catch (error) {
      if (token !== loadToken) return;
      for (const url of urls) closePreview(url);
      root.replaceChildren(textNode("p", error.message, "err"), textButton("Thử lại", () => show(id)));
    }
  }

  function render(state) {
    for (const url of urls) closePreview(url);
    const { job, entries, days } = state;
    const header = textNode("div", null, "card");
    header.append(textNode("h3", `${job.accountLabel} · ${formatWeeklyDate(job.weekStartDate)}–${formatWeeklyDate(days.at(-1).date)}`),
      textNode("code", job.id), textNode("p", describe(review.reviewProgress(entries))),
      textNode("p", `${job.timezone} · Khung ưu tiên ${job.postingPreferences.preferred1Start}–${job.postingPreferences.preferred1End} và ${job.postingPreferences.preferred2Start}–${job.postingPreferences.preferred2End}`, "note"));
    const batch = textButton("Duyệt bài đã chọn", () => showConfirmation(job, [...selection.values()]), "b p");
    const updateSelection = () => {
      batch.disabled = selection.size === 0;
      batch.textContent = `Duyệt bài đã chọn (${selection.size})`;
    };
    updateSelection();
    header.append(menu("Ngày trong bảng duyệt", [["all", "Cả tuần"], ...days.map((day) => [day.dayIndex, formatWeeklyDate(day.date, weeklyDay)])],
      dayFilter, (value) => { dayFilter = value; render(state); }),
      menu("Trạng thái duyệt", [["all", "Tất cả bài"], ["pending", "Cần duyệt"], ["approved", "Đã duyệt"], ["rejected", "Từ chối"],
        ["deferred", "Để sau"], ["warnings", "Cảnh báo"], ["missing", "Thiếu ảnh"], ["stale", "Ảnh cũ"]],
      filter, (value) => { filter = value; render(state); }), batch, textButton("Tải lại bảng duyệt", () => show(job.id)),
      textButton("Mở lịch đăng & bàn giao X", async () => {
        await openSchedule(job.id);
        $("#weeklySchedule").scrollIntoView();
      }));
    root.replaceChildren(textNode("h2", "Bảng duyệt"), header);
    for (const day of days) {
      const daily = entries.filter(({ item }) => item.dayIndex === day.dayIndex);
      const counts = review.reviewProgress(daily);
      const group = textNode("div", null, "card");
      group.append(textNode("h3", formatWeeklyDate(day.date, weeklyDay)),
        textNode("p", Object.entries(day.categoryCounts).map(([category, total]) => `${weeklyCategoryLabels[category]}: ${total}`).join(" · "), "note"),
        textNode("p", describe(counts)), textNode("p", `Thiếu ${counts.remaining} lượt duyệt so với kế hoạch ngày.`, "note"));
      if (dayFilter === "all" || Number(dayFilter) === day.dayIndex) {
        const visible = daily.filter(matchesFilter);
        if (!visible.length) group.append(textNode("p", "Không có bài phù hợp bộ lọc.", "note"));
        for (const entry of visible) group.append(renderCard(entry, updateSelection));
      }
      root.append(group);
    }
  }

  function matchesFilter(entry) {
    const { item, revision, asset } = entry;
    if (filter === "all") return true;
    if (filter === "approved") return approved(entry);
    if (filter === "warnings") return review.reviewWarnings(revision).length > 0;
    const image = assets.imageStatus(item, revision, asset);
    if (filter === "missing") return ["image_needed", "missing_prompt"].includes(image);
    if (filter === "stale") return image === "stale_image";
    return filter === "pending" ? !approved(entry) && !["rejected", "deferred"].includes(item.reviewStatus) : item.reviewStatus === filter;
  }

  function renderCard(entry, updateSelection) {
    const { job, item, revision, asset, context, textHistory, imageHistory, approvals, events } = entry;
    const readiness = review.reviewReadiness(entry);
    const status = approved(entry) ? "approved" : ["rejected", "deferred"].includes(item.reviewStatus) ? item.reviewStatus : "pending";
    const canReopen = ["approved", "rejected", "deferred"].includes(item.reviewStatus);
    const snapshot = review.reviewSnapshot(item);
    const card = textNode("details", null, "card");
    card.dataset.reviewPostId = item.id;
    const image = assets.imageStatus(item, revision, asset);
    const pendingLabel = !revision ? "Đã lên kế hoạch" : canReopen || readiness.issues.length || readiness.warnings.some(({ severity }) => severity === "blocking")
      ? "Cần xử lý" : "Sẵn sàng xem xét";
    card.append(textNode("summary", `${weeklyCategoryLabels[item.category]} · ${status === "pending" ? pendingLabel : reviewLabels[status]} · ${item.id}`),
      textNode("p", `${formatWeeklyDate(item.date, weeklyDay)} · ${reviewLabels[status]}${item.reviewReason ? ` · ${item.reviewReason}` : ""}`));
    const pair = textNode("div", null, "two");
    if (revision) {
      const text = renderTextPost(revision, []);
      text.append(textNode("p", `Chủ đề · ${revision.topic}`), textNode("code", `Phiên bản ${revision.revisionNumber} · ${revision.id}`),
        textNode("p", `Ngữ cảnh đã dùng · ${(revision.personalContextIds || []).map((id) => {
          const note = context.find((row) => row.id === id)?.text;
          return note ? `${id}: ${note}` : id;
        }).join(" · ") || "Không có"}`, "note"));
      pair.append(text);
    } else pair.append(textNode("p", "Chưa nhập văn bản."));
    const imageBox = textNode("div", null, "card");
    imageBox.append(textNode("h3", imageLabels[image]));
    const picture = textNode("div");
    let previewLoaded = false;
    const showAsset = asset && imagePreview(entry, asset, picture, (value) => { previewLoaded = value; });
    if (asset) {
      imageBox.append(picture, textNode("code", asset.id), textNode("p", `Nguồn ${asset.source} · Vai trò ${asset.role} · Alt text: ${asset.altText || "Chưa có"}`),
        textNode("p", `Ảnh dựa trên phiên bản ${asset.basedOnTextRevisionId}`, "note"));
      card.addEventListener("toggle", () => showAsset(card.open));
    }
    if (readiness.attachment.noImageExceptionId) {
      imageBox.append(textNode("p", `Ngoại lệ ${readiness.attachment.noImageExceptionId} · ${readiness.attachment.noImageExceptionReason || "Không ghi lý do"}`));
    }
    imageBox.append(textButton("Mở hàng chờ ảnh Gemini", async () => {
      await openImages(job.id);
      $("#weeklyImages").scrollIntoView();
    }));
    pair.append(imageBox);
    card.append(pair);
    if (readiness.issues.length) card.append(textMessages(readiness.issues.map((message) => ({ message }))));
    const warningFields = new Map();
    for (const warning of readiness.warnings) {
      const row = textNode("div", null, warning.severity === "blocking" ? "err" : "warnbox");
      row.append(textNode("p", `${warning.code} · ${warning.message}`));
      if (!canReopen) {
        const grounded = warning.severity === "blocking";
        const input = checkbox(grounded ? "Tôi xác nhận câu này dựa trên dữ kiện thật." : "Tôi đã xem cảnh báo này.");
        const evidence = grounded ? textNode("textarea") : null;
        row.append(input.label);
        if (evidence) {
          evidence.setAttribute("aria-label", "Dữ kiện thật làm căn cứ");
          evidence.placeholder = "Ghi dữ kiện thật hoặc trích ngữ cảnh đã xác nhận.";
          row.append(evidence);
        }
        warningFields.set(warning.id, { input: input.input, grounded, evidence });
      }
      card.append(row);
    }
    const error = textNode("p", "", "err");
    error.setAttribute("role", "alert");
    if (!canReopen && revision) {
      const group = textNode("fieldset");
      group.append(textNode("legend", "Xác nhận xem xét"));
      const fields = review.HUMAN_CHECKS.map((key) => {
        const control = checkbox(checks[key]);
        group.append(control.label, textNode("br"));
        return [key, control.input];
      });
      const collect = () => {
        const decisions = Object.fromEntries([...warningFields].filter(([, field]) => field.input.checked)
          .map(([id, field]) => [id, field.grounded ? { state: "grounded", evidence: field.evidence.value } : { state: "acknowledged" }]));
        const request = { postId: item.id, snapshot, checks: Object.fromEntries(fields.map(([key, input]) => [
          key, input.checked && (key !== "image" || previewLoaded || !!readiness.attachment.noImageExceptionId)
        ])), decisions };
        const result = review.prepareApproval(entry, request);
        error.textContent = result.issues.join(" ");
        return result.issues.length ? null : request;
      };
      const pick = textButton(selection.has(item.id) ? "Bỏ chọn bài" : "Chọn bài đã xem", () => {
        if (selection.has(item.id)) {
          selection.delete(item.id);
          pick.textContent = "Chọn bài đã xem";
        } else {
          const request = collect();
          if (!request) return;
          selection.set(item.id, request);
          pick.textContent = "Bỏ chọn bài";
        }
        updateSelection();
      });
      card.addEventListener("input", () => {
        if (selection.delete(item.id)) {
          pick.textContent = "Chọn bài đã xem";
          updateSelection();
        }
      });
      group.append(textButton("Duyệt bài này", () => {
        const request = collect();
        if (request) showConfirmation(job, [request]);
      }), pick);
      card.append(group);
    }
    const actions = textNode("div", null, "row");
    if (revision) {
      actions.append(
        textButton("Sửa văn bản", () => editText(entry, snapshot)),
        textButton("🔄 Viết lại theo mục tiêu", () => openFbxRewriteDialog({
          job, item, revision, store, review,
          onApplied: async () => {
            selection.delete(item.id);
            await Promise.all([show(job.id), refreshContent(job.id)]);
          }
        }))
      );
    }
    if (status === "pending" || status === "approved") {
      actions.append(textButton("Từ chối", () => decision(entry, snapshot, "rejected", "Từ chối bài", true)),
        textButton("Để sau", () => decision(entry, snapshot, "deferred", "Để bài lại sau")));
    }
    if (canReopen) actions.append(textButton("Mở lại để xem xét", () => decision(entry, snapshot, "pending", "Mở lại để xem xét")));
    card.append(actions, error);
    if (textHistory.length || imageHistory.length || approvals.length || events.length) {
      const log = textNode("details");
      log.append(textNode("summary", "Lịch sử văn bản, ảnh và quyết định"));
      for (const previous of textHistory) {
        const node = textNode("details");
        node.append(textNode("summary", `Văn bản ${previous.revisionNumber} · ${previous.id}`), renderTextPost(previous, previous.warnings || []));
        if (previous.id !== revision?.id) node.append(textButton("Khôi phục bản văn bản này", () => editText(entry, snapshot, previous)));
        log.append(node);
      }
      for (const previous of imageHistory) {
        log.append(textButton(`Xem ảnh ${previous.id} · ${previous.source}`, () => {
          const box = modal("Ảnh lịch sử", item.id);
          const body = textNode("div");
          const load = imagePreview(entry, previous, body);
          box.append(body, textNode("p", `${previous.role} · ${previous.altText || "Chưa có alt text"} · ${fmtTime(previous.createdAt)}`));
          box.addEventListener("close", () => load(false), { once: true });
          box.showModal();
          load(true);
        }));
        if (previous.id !== asset?.id && revision) log.append(textButton(`Khôi phục ảnh ${previous.id}`, () => {
          const box = modal("Dùng lại ảnh trong lịch sử", item.id);
          box.append(textNode("p", `${previous.id} · Văn bản gốc ${previous.basedOnTextRevisionId}`));
          submit(box, "Xác nhận dùng lại ảnh", async () => {
            await store.restoreImage({ ...snapshot, weeklyJobId: job.id, postId: item.id }, previous.id);
            selection.delete(item.id);
            box.close();
            await Promise.all([show(job.id), refreshContent(job.id)]);
          });
          box.showModal();
        }));
      }
      for (const record of approvals) {
        const detail = textNode("details");
        detail.append(textNode("summary", `${record.id === item.currentApprovalId && approved(entry) ? "Phê duyệt hiện tại" : "Phê duyệt trước"} · ${fmtTime(record.approvedAt)}`),
          textNode("p", `${record.id} · Văn bản ${record.contentRevisionId} · ${record.imageAssetId || `Ngoại lệ ${record.noImageExceptionId}`}`),
          textNode("p", record.reviewedWarnings.map((warning) => `${warning.code} · ${warning.state}${warning.evidence ? ` · ${warning.evidence}` : ""}`).join("\n"), "note"));
        if (record.noImageExceptionId) detail.append(textNode("p", `Lý do ngoại lệ · ${record.noImageExceptionReason || "Không ghi lý do"}`, "note"));
        log.append(detail);
      }
      const eventLabels = { approved: "Duyệt bài", approval_invalidated: "Phê duyệt hết hiệu lực", rejected: "Từ chối",
        deferred: "Để sau", reopened: "Mở lại", text_edited: "Sửa văn bản", text_restored: "Khôi phục văn bản" };
      for (const event of events) log.append(textNode("p", `${eventLabels[event.type] || event.type} · ${fmtTime(event.createdAt)}${event.reason ? ` · ${event.reason}` : ""}`, "note"));
      card.append(log);
    }
    return card;
  }

  function checkbox(title) {
    const input = textNode("input");
    input.type = "checkbox";
    const label = textNode("label", null, "chk");
    label.append(input, document.createTextNode(title));
    return { label, input };
  }

  function modal(title, id) {
    const box = textNode("dialog", null, "card");
    box.style.cssText = "max-width:min(700px,92vw);max-height:90vh;overflow:auto";
    box.append(textNode("h3", title));
    if (id) box.append(textNode("code", id));
    box.append(textButton("Đóng", () => box.close()));
    box.addEventListener("close", () => box.remove(), { once: true });
    document.body.append(box);
    return box;
  }

  function submit(box, label, action) {
    const error = textNode("p", "", "err");
    error.setAttribute("role", "alert");
    const button = textButton(label, async () => {
      button.disabled = true;
      try { await action(error); } catch (cause) { error.textContent = cause.message; }
      finally { button.disabled = false; }
    }, "b p");
    box.append(button, error);
  }

  async function showConfirmation(job, requests) {
    if (!requests.length) return;
    const state = await store.getReviewBoard(job.id).catch((error) => (toast(error.message), null));
    if (!state || jobId !== job.id) return;
    const entries = new Map(state.entries.map((entry) => [entry.item.id, entry]));
    const selected = requests.map((request) => ({ request, entry: entries.get(request.postId),
      result: review.prepareApproval(entries.get(request.postId) || {}, request) }));
    const blocked = selected.filter(({ result }) => result.issues.length);
    const box = modal("Xác nhận phê duyệt");
    const counts = new Map();
    for (const { entry } of selected) if (entry) counts.set(entry.item.category, (counts.get(entry.item.category) || 0) + 1);
    box.append(textNode("p", `${selected.length} bài đã chọn · ${selected.reduce((sum, x) => sum + x.result.reviewedWarnings.length, 0)} cảnh báo đã xử lý · ${blocked.reduce((sum, x) => sum + x.result.issues.length, 0)} vấn đề chặn · ${blocked.length ? 0 : selected.length} sẽ được duyệt`),
      textNode("p", [...counts].map(([key, count]) => `${weeklyCategoryLabels[key]}: ${count}`).join(" · ")));
    for (const { request, entry, result } of selected) {
      box.append(textNode("p", `${request.postId} · ${request.snapshot.textRevisionId} · ${result.attachment.imageAssetId || result.attachment.noImageExceptionId || "Chưa có ảnh"}`));
      if (result.issues.length) box.append(textMessages(result.issues.map((message) => ({ message }))));
      if (selected.length === 1 && entry?.revision) {
        box.append(renderTextPost(entry.revision, result.reviewedWarnings.map((warning) => ({
          message: `${warning.code} · ${warning.state}${warning.evidence ? ` · ${warning.evidence}` : ""}`
        }))));
        if (result.attachment.noImageExceptionId) box.append(textNode("p", `Lý do ngoại lệ · ${result.attachment.noImageExceptionReason || "Không ghi lý do"}`));
        if (entry.asset && result.attachment.imageAssetId) {
          const body = textNode("div");
          const load = imagePreview(entry, entry.asset, body);
          box.append(body, textNode("p", `Alt text: ${entry.asset.altText}`));
          box.addEventListener("close", () => load(false), { once: true });
          load(true);
        }
      }
    }
    function removeBlocked(rows) {
      box.append(textButton("Bỏ các bài bị chặn khỏi lựa chọn", async () => {
        for (const row of rows) selection.delete(row.postId);
        box.close();
        await show(job.id);
      }));
    }
    if (blocked.length) removeBlocked(blocked.map(({ request }) => request));
    else submit(box, "Xác nhận phê duyệt", async (error) => {
      const result = await store.approvePosts(job.id, requests);
      if (result.blocked.length) {
        error.replaceChildren(textMessages(result.blocked.flatMap(({ postId, issues }) => issues.map((message) => ({ postId, message })))));
        removeBlocked(result.blocked);
        return;
      }
      for (const row of result.approved) selection.delete(row.postId);
      box.close();
      await Promise.all([show(job.id), refreshContent(job.id)]);
    });
    box.showModal();
  }

  function editText(entry, snapshot, restored) {
    const box = modal(restored ? "Khôi phục thành phiên bản mới" : "Sửa văn bản", entry.item.id);
    const values = {};
    if (restored) box.append(renderTextPost(restored, restored.warnings || []));
    else for (const [key, title] of Object.entries({
      topic: "Chủ đề", hook: "Hook", text: "Toàn bộ văn bản", endingQuestion: "Câu hỏi cuối", imagePrompt: "Prompt ảnh", altText: "Alt text gợi ý"
    })) {
      const label = textNode("label", title, "f");
      const field = textNode("textarea");
      field.value = entry.revision[key] || "";
      field.rows = key === "text" ? 6 : 2;
      label.append(field);
      box.append(label);
      values[key] = field;
    }
    submit(box, "Lưu phiên bản", async () => {
      await store.reviseReviewedText(entry.job.id, entry.item.id, snapshot, {
        changes: Object.fromEntries(Object.entries(values).map(([key, field]) => [key, field.value])), restoreId: restored?.id
      });
      selection.delete(entry.item.id);
      box.close();
      await Promise.all([show(entry.job.id), refreshContent(entry.job.id)]);
    });
    box.showModal();
  }

  function decision(entry, snapshot, value, title, allowReason) {
    const box = modal(title, entry.item.id);
    const reason = textNode("textarea");
    if (allowReason) {
      reason.placeholder = "Lý do (tùy chọn)";
      reason.setAttribute("aria-label", reason.placeholder);
      box.append(reason);
    }
    submit(box, "Xác nhận quyết định", async () => {
      await store.setReviewDecision(entry.job.id, entry.item.id, snapshot, value, reason.value);
      selection.delete(entry.item.id);
      box.close();
      await Promise.all([show(entry.job.id), refreshContent(entry.job.id)]);
    });
    box.showModal();
  }

  return show;
}

// ---------- Lịch đăng & bàn giao X thủ công ----------
function setupWeeklySchedule(store, assets, schedule, handoff, openReview) {
  const root = $("#weeklySchedule");
  const slotLabels = {
    planned: "Đề xuất lịch",
    ready_for_handoff: "Chờ bàn giao X",
    scheduled: "Đã hẹn giờ trên X",
    needs_attention: "Cần đối chiếu trên X",
    cancelled: "Đã hủy"
  };
  const weekStatusLabels = {
    review: "Đang duyệt",
    approved: "Sẵn sàng lập lịch",
    scheduling: "Đang lập lịch / chờ bàn giao X",
    partially_scheduled: "Đã hẹn một phần",
    scheduled: "Đã hẹn đủ trên X",
    needs_attention: "Cần đối chiếu trên X",
    completed: "Hoàn tất"
  };
  const eventLabels = {
    schedule_proposed: "Tạo đề xuất lịch",
    slot_time_updated: "Đổi giờ đăng",
    schedule_confirmed: "Xác nhận lịch cục bộ",
    handoff_text_copied: "Sao chép văn bản bàn giao",
    handoff_image_downloaded: "Tải ảnh bàn giao",
    handoff_open_x: "Mở X thủ công",
    handoff_scheduled_confirmed: "Xác nhận đã hẹn giờ trên X",
    slot_invalidated: "Hủy khung giờ do bài thay đổi",
    slot_reconciliation_required: "Cần đối chiếu trên X do bài sửa sau khi hẹn",
    slot_reconciled: "Đã đối chiếu/hủy bản cũ trên X",
    post_skipped: "Đánh dấu bỏ qua (skipped)",
    post_unskipped: "Gỡ đánh dấu bỏ qua",
    external_slots_updated: "Cập nhật giờ bận trên X"
  };
  let jobId;
  let dayFilter = "all";
  let statusFilter = "all";
  let loadToken = 0;

  function checkbox(title) {
    const input = textNode("input");
    input.type = "checkbox";
    const label = textNode("label", null, "chk");
    label.append(input, document.createTextNode(title));
    return { label, input };
  }

  function modal(title, id) {
    const box = textNode("dialog", null, "card");
    box.style.cssText = "max-width:min(720px,92vw);max-height:90vh;overflow:auto";
    box.append(textNode("h3", title));
    if (id) box.append(textNode("code", id));
    box.append(textButton("Đóng", () => box.close()));
    box.addEventListener("close", () => box.remove(), { once: true });
    document.body.append(box);
    return box;
  }

  function submit(box, label, action) {
    const error = textNode("p", "", "err");
    error.setAttribute("role", "alert");
    const button = textButton(label, async () => {
      button.disabled = true;
      error.textContent = "";
      try { await action(error); } catch (cause) { error.textContent = cause.message || String(cause); }
      finally { button.disabled = false; }
    }, "b p");
    box.append(button, error);
  }

  function menu(label, values, value, onChange) {
    const select = textNode("select");
    select.setAttribute("aria-label", label);
    for (const [key, name] of values) select.append(new Option(name, key));
    select.value = value;
    select.onchange = () => onChange(select.value);
    return select;
  }

  async function show(id) {
    const token = ++loadToken;
    if (jobId !== id) {
      dayFilter = "all";
      statusFilter = "all";
    }
    jobId = id;
    root.hidden = false;
    try {
      const state = await store.getScheduleBoard(id);
      if (!state) throw new Error("Không tìm thấy kế hoạch đã lưu.");
      if (token === loadToken) render(state);
    } catch (error) {
      if (token !== loadToken) return;
      root.replaceChildren(textNode("p", error.message, "err"), textButton("Thử lại", () => show(id)));
    }
  }

  function describeCounts(c) {
    return `${c.planned} kế hoạch · ${c.approved} đã duyệt · ${c.plannedSlots} đề xuất lịch · ${c.readyForHandoff} chờ bàn giao X · ${c.scheduled} đã hẹn trên X · ${c.needsAttention} cần đối chiếu · ${c.skipped} bỏ qua · thiếu ${c.shortfall}`;
  }

  function render(state) {
    const { job, days, entries, activeSlots, slots, events, externalOccupiedSlots } = state;
    const entriesByPostId = new Map(entries.map((entry) => [entry.item.id, entry]));
    const summary = schedule.scheduleSummary({ job, days, entries, slots });
    const validation = schedule.validateScheduleSlots({ job, days, slots, entriesByPostId, externalOccupiedSlots });
    const activeByPost = new Map(activeSlots.map((slot) => [slot.postId, slot]));
    const schedulableSlots = activeSlots.filter((slot) => ["planned", "ready_for_handoff"].includes(slot.status));
    const needsAttentionSlots = activeSlots.filter((slot) => slot.status === "needs_attention");
    const statusBox = textNode("p", "", "err");
    statusBox.setAttribute("role", "alert");
    statusBox.hidden = true;
    const showActionError = (msg) => {
      statusBox.textContent = msg || "";
      statusBox.hidden = !msg;
    };

    const header = textNode("div", null, "card");
    header.append(
      textNode("h3", `${job.accountLabel} · ${formatWeeklyDate(job.weekStartDate)}–${formatWeeklyDate(days.at(-1).date)}`),
      textNode("code", job.id),
      textNode("p", `Trạng thái tuần: ${weekStatusLabels[summary.weekStatus] || summary.weekStatus} · ${describeCounts(summary.totals)}`),
      textNode("p", `Múi giờ: ${job.timezone} · Khung hoạt động: ${job.postingPreferences.activeStart}–${job.postingPreferences.activeEnd} · Ưu tiên: ${job.postingPreferences.preferred1Start}–${job.postingPreferences.preferred1End} và ${job.postingPreferences.preferred2Start}–${job.postingPreferences.preferred2End} · Giãn cách tối thiểu ${job.postingPreferences.minimumSpacingMinutes} phút`, "note"),
      textNode("p", "Phương thức xuất bản: Bàn giao thủ công sang X native scheduler (x_native_handoff). X API tự động chưa cấu hình. Extension không tự click hay điền form trên x.com.", "note"),
      textNode("p", "Nhãn tài khoản X do người dùng tự nhập và chưa xác minh với X.", "note")
    );
    if (job.scheduleConfirmationSummary) {
      const s = job.scheduleConfirmationSummary;
      header.append(textNode("p", `Lần xác nhận lịch gần nhất: ${fmtTime(s.confirmedAt)} · ${s.confirmedCount} bài đưa vào hàng chờ bàn giao · ${s.skippedCount} bài bỏ qua tường minh · ${s.timezone}`, "note"));
    }

    const toolbar = textNode("div", null, "row");
    const btnPropose = textButton("Tạo đề xuất lịch 7 ngày", async () => {
      btnPropose.disabled = true;
      showActionError("");
      try {
        const result = await store.saveScheduleProposal(job.id);
        if (!result.ok) {
          showActionError(result.errors.map(({ message }) => message).join(" "));
        } else if (!result.slots.length) {
          toast(result.keptLocked.length ? "Các bài đã duyệt hiện đều đã có lịch cố định trên X." : "Chưa có bài nào đã được phê duyệt để lập lịch.");
        } else {
          toast(`Đã tạo đề xuất lịch cho ${result.slots.length} bài đã duyệt.`);
        }
        await show(job.id);
      } catch (error) {
        showActionError(error.message);
      } finally {
        btnPropose.disabled = false;
      }
    }, "b p");
    const btnConfirm = textButton("Xác nhận lịch tuần để bàn giao X", () => openConfirmDialog(state, summary, schedulableSlots), "b ok");
    btnConfirm.disabled = !schedulableSlots.length;
    toolbar.append(
      btnPropose,
      btnConfirm,
      menu("Ngày trong lịch đăng", [["all", "Cả tuần"], ...days.map((d) => [String(d.dayIndex), formatWeeklyDate(d.date, weeklyDay)])],
        dayFilter, (value) => { dayFilter = value; render(state); }),
      menu("Lọc trạng thái lịch", [
        ["all", "Tất cả"], ["planned", "Đề xuất lịch"], ["ready_for_handoff", "Chờ bàn giao X"],
        ["scheduled", "Đã hẹn trên X"], ["needs_attention", "Cần đối chiếu"], ["unscheduled", "Chưa lập lịch"]
      ], statusFilter, (value) => { statusFilter = value; render(state); }),
      textButton("Mở bảng duyệt", async () => {
        await openReview(job.id);
        $("#weeklyReview").scrollIntoView();
      }),
      textButton("Tải lại lịch", () => show(job.id))
    );
    header.append(toolbar, statusBox);

    if (!validation.ok) {
      const warn = textNode("div", null, "err");
      warn.append(textNode("p", "Lịch hiện có lỗi cần sửa trước khi xác nhận:"),
        textMessages(validation.errors.map(({ postId, message }) => ({ postId, message }))));
      header.append(warn);
    }

    const nodes = [textNode("h2", "Lịch đăng 7 ngày & bàn giao thủ công X"), header];

    // Cảnh báo các bài đã sửa sau khi xác nhận hẹn giờ trên X
    if (needsAttentionSlots.length) {
      const box = textNode("div", null, "card");
      box.append(textNode("h3", `Cần đối chiếu trên X (${needsAttentionSlots.length} bài)`),
        textNode("p", "Các bài dưới đây đã bị sửa văn bản/ảnh hoặc đổi quyết định duyệt SAU KHI bạn xác nhận hẹn giờ trên X. Bản cũ vẫn có thể đang nằm trong lịch X — hãy chỉnh sửa hoặc hủy bản cũ trên X rồi bấm xác nhận đối chiếu.", "err"));
      for (const slot of needsAttentionSlots) {
        const row = textNode("div", null, "card");
        row.dataset.reconcileSlotId = slot.id;
        row.append(
          textNode("code", `${slot.postId} · slot ${slot.id}`),
          textNode("p", `Bản đã hẹn trên X: tài khoản ${slot.confirmedXAccountLabel || job.accountLabel} · giờ ${slot.confirmedXScheduledAt || slot.scheduledAt} · phê duyệt cũ ${slot.approvalId} · văn bản cũ ${slot.contentRevisionId}`),
          textNode("p", `Lý do hết hiệu lực: ${slot.invalidationReason || "Nội dung đã thay đổi"}`, "note"),
          textButton("Đánh dấu đã đối chiếu / hủy bản cũ trên X", () => openReconcileDialog(job, slot), "b ok")
        );
        box.append(row);
      }
      nodes.push(box);
    }

    // Giờ bận bên ngoài trên X (do user khai báo để tránh đụng lịch)
    const extBox = textNode("details", null, "card");
    extBox.append(textNode("summary", `Giờ đã hẹn sẵn ngoài tiện ích trên X (${externalOccupiedSlots.length}) — để tránh đụng lịch`));
    const extForm = textNode("div", null, "row");
    const extDate = textNode("input");
    extDate.type = "date";
    extDate.className = "inl";
    extDate.value = days[0].date;
    extDate.min = days[0].date;
    extDate.max = days.at(-1).date;
    extDate.setAttribute("aria-label", "Ngày giờ bận trên X");
    const extTime = textNode("input");
    extTime.type = "time";
    extTime.className = "inl";
    extTime.value = "08:30";
    extTime.setAttribute("aria-label", "Giờ bận trên X");
    const extNote = textNode("input");
    extNote.className = "inl";
    extNote.placeholder = "Ghi chú (tùy chọn)";
    extNote.setAttribute("aria-label", "Ghi chú giờ bận trên X");
    const extErr = textNode("p", "", "err");
    extForm.append(extDate, extTime, extNote, textButton("Thêm giờ bận X", async () => {
      extErr.textContent = "";
      try {
        await store.saveExternalOccupiedSlots(job.id, [
          ...externalOccupiedSlots,
          { id: `ext_${crypto.randomUUID().slice(0, 8)}`, date: extDate.value, localTime: extTime.value, note: extNote.value }
        ]);
        await show(job.id);
      } catch (error) {
        extErr.textContent = error.message;
      }
    }));
    extBox.append(extForm, extErr);
    if (externalOccupiedSlots.length) {
      const list = textNode("div");
      for (const ext of externalOccupiedSlots) {
        const line = textNode("div", null, "row");
        line.append(
          textNode("span", `${ext.date} ${ext.localTime} (${ext.scheduledAt})${ext.note ? ` · ${ext.note}` : ""}`, "note"),
          textButton("Xóa", async () => {
            await store.saveExternalOccupiedSlots(job.id, externalOccupiedSlots.filter((x) => x.id !== ext.id));
            await show(job.id);
          }, "b s bad")
        );
        list.append(line);
      }
      extBox.append(list);
    }
    nodes.push(extBox);

    // Lịch 7 ngày
    const allowedDates = days.map((d) => d.date);
    for (const day of days) {
      if (dayFilter !== "all" && Number(dayFilter) !== day.dayIndex) continue;
      const daySummary = summary.byDay.find((d) => d.dayIndex === day.dayIndex);
      const daySlots = activeSlots.filter((slot) => slot.dayIndex === day.dayIndex);
      const editableSlots = daySlots.filter((slot) => ["planned", "ready_for_handoff"].includes(slot.status));
      const dayEntries = entries.filter(({ item }) => item.dayIndex === day.dayIndex);
      const unscheduledEntries = dayEntries.filter(({ item }) => !activeByPost.has(item.id));

      const card = textNode("div", null, "card");
      card.dataset.scheduleDay = String(day.dayIndex);
      card.append(
        textNode("h3", `${formatWeeklyDate(day.date, weeklyDay)} · mục tiêu ${daySummary.target} bài`),
        textNode("p", describeCounts(daySummary), "note")
      );
      if (daySummary.shortfall > 0) {
        card.append(textNode("p", `Ngày này còn thiếu ${daySummary.shortfall} bài so với mục tiêu ${daySummary.target} bài/ngày.`, "warnbox"));
      }

      const visibleSlots = statusFilter === "unscheduled" ? []
        : daySlots.filter((slot) => statusFilter === "all" || slot.status === statusFilter);
      for (const slot of visibleSlots) {
        const entry = entriesByPostId.get(slot.postId);
        const editIdx = editableSlots.findIndex((s) => s.id === slot.id);
        card.append(renderSlotCard({
          job, slot, entry, allowedDates,
          slotErrors: validation.slotErrors.get(slot.id) || [],
          prevEditable: editIdx > 0 ? editableSlots[editIdx - 1] : null,
          nextEditable: editIdx >= 0 && editIdx < editableSlots.length - 1 ? editableSlots[editIdx + 1] : null,
          slotEvents: events.filter((e) => e.slotId === slot.id || e.postId === slot.postId)
        }));
      }

      if (statusFilter === "all" || statusFilter === "unscheduled") {
        if (unscheduledEntries.length) {
          const unsched = textNode("details");
          unsched.append(textNode("summary", `Bài chưa lập lịch trong ngày (${unscheduledEntries.length})`));
          for (const entry of unscheduledEntries) {
            const { item, revision } = entry;
            const row = textNode("div", null, "row");
            const skipped = item.scheduleDisposition === "skipped";
            row.append(
              textNode("code", item.id),
              textNode("span", `${weeklyCategoryLabels[item.category]} · Duyệt: ${item.reviewStatus || "pending"}${skipped ? " · ĐÃ BỎ QUA (skipped)" : ""}`, "note"),
              revision ? textNode("span", revision.text.slice(0, 70), "note") : textNode("span", "Chưa có văn bản", "note"),
              textButton(skipped ? "Gỡ bỏ qua" : "Đánh dấu bỏ qua (skipped)", async () => {
                try {
                  await store.setPostScheduleSkip(job.id, item.id, item.reviewChangeId || null, !skipped);
                  await show(job.id);
                } catch (error) {
                  showActionError(error.message);
                }
              }),
              textButton("Xem ở bảng duyệt", async () => {
                await openReview(job.id);
                $("#weeklyReview").scrollIntoView();
              })
            );
            unsched.append(row);
          }
          card.append(unsched);
        }
      }

      if (!visibleSlots.length && (statusFilter !== "all" && statusFilter !== "unscheduled")) {
        card.append(textNode("p", "Không có khung giờ phù hợp bộ lọc trong ngày này.", "note"));
      }
      nodes.push(card);
    }

    if (events.length) {
      const log = textNode("details", null, "card");
      log.append(textNode("summary", `Nhật ký lập lịch & bàn giao tuần (${events.length})`));
      for (const ev of events.slice(0, 60)) {
        log.append(textNode("p", `${fmtTime(ev.createdAt)} · ${eventLabels[ev.type] || ev.type}${ev.postId ? ` · ${ev.postId}` : ""}${ev.confirmedXScheduledAt ? ` · ${ev.confirmedXScheduledAt}` : ""}${ev.reason ? ` · ${ev.reason}` : ""}`, "note"));
      }
      nodes.push(log);
    }

    root.replaceChildren(...nodes);
  }

  function renderSlotCard({ job, slot, entry, allowedDates, slotErrors, prevEditable, nextEditable, slotEvents }) {
    const card = textNode("div", null, "card");
    card.dataset.scheduleSlotId = slot.id;
    card.dataset.schedulePostId = slot.postId;
    card.dataset.scheduleStatus = slot.status;

    const top = textNode("div", null, "row");
    const prefTag = slot.preferredWindow === 1 ? "Ưu tiên 1" : slot.preferredWindow === 2 ? "Ưu tiên 2" : "Ngoài khung ưu tiên";
    const badgeClass = slot.status === "scheduled" ? "badge Published"
      : slot.status === "ready_for_handoff" ? "badge Approved"
      : slot.status === "needs_attention" ? "badge Rejected"
      : "badge PendingReview";
    top.append(
      textNode("span", slotLabels[slot.status] || slot.status, badgeClass),
      textNode("b", `${slot.date} ${slot.localTime}`),
      textNode("span", `${slot.scheduledAt} · ${prefTag}`, "note"),
      textNode("span", entry ? weeklyCategoryLabels[entry.item.category] : "", "ref"),
      textNode("code", slot.postId)
    );
    card.append(top);

    if (entry?.revision) {
      const preview = textNode("p", entry.revision.text);
      preview.style.whiteSpace = "pre-wrap";
      card.append(preview);
    }
    const assetNote = slot.imageAssetId && entry?.asset
      ? `Ảnh: ${slot.imageAssetId} (${entry.asset.role} · ${entry.asset.mimeType}) · Alt text: ${entry.asset.altText || "Trống"}`
      : slot.noImageExceptionId
        ? `Ngoại lệ không ảnh: ${slot.noImageExceptionReason || "Không ghi lý do"}`
        : "Thiếu ảnh/ngoại lệ";
    card.append(textNode("p", assetNote, "note"));

    if (slotErrors.length) {
      card.append(textMessages(slotErrors.map(({ message }) => ({ message }))));
    }

    const rowErr = textNode("p", "", "err");
    rowErr.setAttribute("role", "alert");

    // Sửa giờ trực tiếp & đổi chỗ (chỉ cho slot chưa xác nhận trên X)
    if (["planned", "ready_for_handoff"].includes(slot.status)) {
      const editRow = textNode("div", null, "row");
      const dateSelect = textNode("select");
      dateSelect.className = "inl";
      dateSelect.setAttribute("aria-label", `Ngày đăng ${slot.postId}`);
      for (const d of allowedDates) dateSelect.append(new Option(formatWeeklyDate(d, weeklyDay), d));
      dateSelect.value = slot.date;
      const timeInput = textNode("input");
      timeInput.type = "time";
      timeInput.className = "inl";
      timeInput.value = slot.localTime;
      timeInput.setAttribute("aria-label", `Giờ đăng ${slot.postId}`);
      editRow.append(dateSelect, timeInput, textButton("Lưu giờ", async () => {
        rowErr.textContent = "";
        try {
          await store.updateSlotTime(job.id, slot.id, slot.scheduleChangeId, { date: dateSelect.value, localTime: timeInput.value });
          toast("Đã cập nhật giờ đăng.");
          await show(job.id);
        } catch (error) {
          rowErr.textContent = error.message;
        }
      }));
      if (prevEditable) {
        editRow.append(textButton("↑ Lên", async () => {
          rowErr.textContent = "";
          try {
            await store.swapSlotTimes(job.id, prevEditable.id, slot.id, {
              [prevEditable.id]: prevEditable.scheduleChangeId, [slot.id]: slot.scheduleChangeId
            });
            await show(job.id);
          } catch (error) {
            rowErr.textContent = error.message;
          }
        }));
      }
      if (nextEditable) {
        editRow.append(textButton("↓ Xuống", async () => {
          rowErr.textContent = "";
          try {
            await store.swapSlotTimes(job.id, slot.id, nextEditable.id, {
              [slot.id]: slot.scheduleChangeId, [nextEditable.id]: nextEditable.scheduleChangeId
            });
            await show(job.id);
          } catch (error) {
            rowErr.textContent = error.message;
          }
        }));
      }
      card.append(editRow);
    }

    // Hàng chờ bàn giao thủ công sang X (chỉ cho bài đã xác nhận lịch cục bộ: ready_for_handoff)
    if (slot.status === "ready_for_handoff") {
      const handoffRow = textNode("div", null, "row");
      handoffRow.append(
        textButton("1. Sao chép văn bản", async () => {
          rowErr.textContent = "";
          try {
            const pkg = await store.recordHandoffAction(job.id, slot.id, "handoff_text_copied");
            await navigator.clipboard.writeText(pkg.text);
            toast("Đã sao chép văn bản đã duyệt.");
          } catch (error) {
            rowErr.textContent = error.message;
          }
        })
      );
      if (slot.imageAssetId && entry?.asset) {
        handoffRow.append(
          textButton("2. Tải ảnh", async () => {
            rowErr.textContent = "";
            try {
              const pkg = await store.recordHandoffAction(job.id, slot.id, "handoff_image_downloaded");
              const fullAsset = await store.getImageAsset(job.id, slot.postId, pkg.imageAssetId);
              handoff.triggerAssetDownload(fullAsset.blob, pkg.safeDownloadFilename);
              toast(`Đã tải ảnh ${pkg.safeDownloadFilename}`);
            } catch (error) {
              rowErr.textContent = error.message;
            }
          }),
          textButton("Sao chép Alt Text", async () => {
            rowErr.textContent = "";
            try {
              const check = await store.prepareHandoffForSlot(job.id, slot.id);
              if (!check.ok) throw new Error(check.issues.join(" "));
              await navigator.clipboard.writeText(check.pkg.altText || "");
              toast("Đã sao chép Alt Text.");
            } catch (error) {
              rowErr.textContent = error.message;
            }
          })
        );
      }
      handoffRow.append(
        textButton("3. Mở X", async () => {
          rowErr.textContent = "";
          try {
            const pkg = await store.recordHandoffAction(job.id, slot.id, "handoff_open_x");
            window.open(pkg.xUrl, "_blank", "noopener,noreferrer");
            toast("Đã mở X trong tab mới. Hãy tự hẹn giờ trong X native scheduler rồi quay lại xác nhận.");
          } catch (error) {
            rowErr.textContent = error.message;
          }
        })
      );
      if (M.can_legacy_schedule_x !== false) {
        handoffRow.append(
          textButton("⚡ Mở X & điền sẵn lịch", async () => {
            rowErr.textContent = "";
            try {
              const pkg = await store.recordHandoffAction(job.id, slot.id, "handoff_open_x");
              let imgDataUrl = "";
              if (pkg.hasImage && pkg.imageAssetId) {
                const fullAsset = await store.getImageAsset(job.id, slot.postId, pkg.imageAssetId);
                imgDataUrl = await blobToXDataUrl(fullAsset.blob, assets);
              }
              const res = await send({
                type: "studio-schedule-x",
                text: pkg.text,
                imgDataUrl,
                at: slot.scheduledUtcMs,
                postId: slot.postId,
                date: slot.date,
                localTime: slot.localTime,
                timezone: slot.timezone
              });
              if (!res?.ok) throw new Error(res?.error || "Không mở được X để điền lịch.");
              toast("Đã mở X và đang điền bài + ảnh + đúng giờ đã xếp. Sang tab X kiểm tra, bấm Confirm → Schedule rồi quay lại bấm bước 4.");
            } catch (error) {
              rowErr.textContent = error.message;
            }
          }, "b s p")
        );
      }
      handoffRow.append(
        textButton("4. Xác nhận đã hẹn giờ trên X", () => openManualConfirmDialog(job, slot), "b ok")
      );
      card.append(handoffRow);
    }

    if (slot.status === "scheduled") {
      card.append(textNode("p", `Đã xác nhận trên X: tài khoản ${slot.confirmedXAccountLabel} · giờ ${slot.confirmedXScheduledAt} · lúc ${fmtTime(slot.handoffConfirmedAt)}${slot.confirmedNote ? ` · Ghi chú: ${slot.confirmedNote}` : ""}`, "note"));
    }

    card.append(rowErr);

    if (slotEvents.length) {
      const log = textNode("details");
      log.append(textNode("summary", `Lịch sử khung giờ (${slotEvents.length})`));
      for (const ev of slotEvents.slice(0, 15)) {
        log.append(textNode("p", `${fmtTime(ev.createdAt)} · ${eventLabels[ev.type] || ev.type}${ev.to ? ` · ${ev.to}` : ""}${ev.reason ? ` · ${ev.reason}` : ""}`, "note"));
      }
      card.append(log);
    }
    return card;
  }

  function openConfirmDialog(state, summary, schedulableSlots) {
    const { job, days, entries, activeSlots } = state;
    const activeByPost = new Map(activeSlots.map((slot) => [slot.postId, slot]));
    const unscheduledEntries = entries.filter(({ item }) => !activeByPost.has(item.id));
    const expectedSlotChangeIds = Object.fromEntries(schedulableSlots.map((s) => [s.id, s.scheduleChangeId]));

    const box = modal("Xác nhận lịch đăng tuần để bàn giao X", job.id);
    box.append(
      textNode("p", `Tài khoản X mục tiêu: ${job.accountLabel} (nhãn do người dùng nhập)`),
      textNode("p", `Khoảng ngày: ${formatWeeklyDate(job.weekStartDate)} – ${formatWeeklyDate(days.at(-1).date)} · Múi giờ: ${job.timezone}`),
      textNode("p", `Số bài đã duyệt đưa vào hàng chờ bàn giao: ${schedulableSlots.length} · Đã hẹn trên X trước đó: ${summary.totals.scheduled} · Bài chưa lập lịch: ${unscheduledEntries.length}`),
      textNode("p", "Phương thức: Bàn giao thủ công sang X native scheduler (x_native_handoff). Xác nhận này chuyển bài sang trạng thái Chờ bàn giao X, KHÔNG đánh dấu là Đã hẹn trên X cho tới khi bạn xác nhận từng bài sau khi hẹn xong trên X.", "note")
    );
    const dayList = textNode("ul");
    for (const d of summary.byDay) {
      dayList.append(textNode("li", `${formatWeeklyDate(d.date, weeklyDay)}: ${d.plannedSlots + d.readyForHandoff + d.scheduled}/${d.target} bài${d.shortfall ? ` (thiếu ${d.shortfall})` : ""}`));
    }
    box.append(dayList);

    const skipInputs = new Map();
    const skipReason = textNode("textarea");
    if (unscheduledEntries.length) {
      const skipBox = textNode("details");
      skipBox.append(textNode("summary", `Đánh dấu bỏ qua tường minh (skipped) cho bài chưa lập lịch (${unscheduledEntries.length})`));
      for (const { item } of unscheduledEntries) {
        const chk = checkbox(`${item.id} · ${weeklyCategoryLabels[item.category]} (${item.reviewStatus || "pending"})`);
        chk.input.checked = item.scheduleDisposition === "skipped";
        skipBox.append(chk.label, textNode("br"));
        skipInputs.set(item.id, chk.input);
      }
      skipReason.placeholder = "Lý do bỏ qua (tùy chọn)";
      skipBox.append(skipReason);
      box.append(skipBox);
    }

    const chkAccount = checkbox(`Tôi xác nhận tài khoản X mục tiêu là "${job.accountLabel}".`);
    const chkTimezone = checkbox(`Tôi xác nhận múi giờ lịch là "${job.timezone}".`);
    const chkMethod = checkbox("Tôi hiểu đây là bàn giao thủ công sang X native scheduler (không tự động đăng).");
    const needsShortfall = summary.totals.shortfall > 0 || unscheduledEntries.length > 0;
    const chkShortfall = needsShortfall
      ? checkbox(`Tôi xác nhận biết rõ còn ${unscheduledEntries.length} bài chưa lập lịch / thiếu ${summary.totals.shortfall} bài so với mục tiêu tuần.`)
      : null;

    box.append(chkAccount.label, textNode("br"), chkTimezone.label, textNode("br"), chkMethod.label, textNode("br"));
    if (chkShortfall) box.append(chkShortfall.label, textNode("br"));

    submit(box, "Xác nhận lịch tuần", async (error) => {
      const skippedPostIds = [...skipInputs.entries()].filter(([, input]) => input.checked).map(([postId]) => postId);
      const result = await store.confirmWeeklySchedule(job.id, {
        publishingMode: schedule.DEFAULT_PUBLISHING_MODE,
        accountLabel: job.accountLabel,
        timezone: job.timezone,
        accountConfirmed: chkAccount.input.checked,
        timezoneConfirmed: chkTimezone.input.checked,
        methodConfirmed: chkMethod.input.checked,
        shortfallConfirmed: chkShortfall ? chkShortfall.input.checked : true,
        skippedPostIds,
        skipReason: skipReason.value,
        expectedSlotChangeIds
      });
      if (!result.ok) {
        error.replaceChildren(textMessages(result.issues.map((message) => ({ message }))));
        return;
      }
      box.close();
      toast(`Đã xác nhận lịch cục bộ cho ${result.confirmedSlots.length} bài — sẵn sàng bàn giao thủ công sang X.`);
      await show(job.id);
    });
    box.showModal();
  }

  function openManualConfirmDialog(job, slot) {
    const box = modal("Xác nhận đã hẹn giờ trên X", slot.postId);
    box.append(textNode("p", `Chỉ xác nhận sau khi bạn đã tự dán nội dung, đính kèm ảnh (nếu có) và giao diện X native scheduler đã báo hẹn giờ thành công.`, "note"));

    const accLbl = textNode("label", "Tài khoản X đã dùng để hẹn giờ", "f");
    const accInput = textNode("input");
    accInput.value = job.accountLabel;
    accLbl.append(accInput);

    const dateLbl = textNode("label", "Ngày đã hẹn trên X", "f");
    const dateInput = textNode("input");
    dateInput.type = "date";
    dateInput.value = slot.date;
    dateLbl.append(dateInput);

    const timeLbl = textNode("label", `Giờ đã hẹn trên X (${job.timezone})`, "f");
    const timeInput = textNode("input");
    timeInput.type = "time";
    timeInput.value = slot.localTime;
    timeLbl.append(timeInput);

    const noteLbl = textNode("label", "Ghi chú xác nhận (tùy chọn)", "f");
    const noteInput = textNode("textarea");
    noteInput.rows = 2;
    noteLbl.append(noteInput);

    const chkNative = checkbox("Tôi xác nhận giao diện hẹn giờ gốc của X đã báo thành công cho đúng phiên bản bài này.");
    box.append(accLbl, dateLbl, timeLbl, noteLbl, chkNative.label, textNode("br"));

    submit(box, "Lưu xác nhận đã hẹn giờ trên X", async () => {
      await store.confirmManualScheduled(job.id, slot.id, slot.scheduleChangeId, {
        nativeConfirmed: chkNative.input.checked,
        confirmedAccountLabel: accInput.value,
        date: dateInput.value,
        localTime: timeInput.value,
        note: noteInput.value
      });
      box.close();
      toast("Đã ghi nhận bài ở trạng thái Đã hẹn giờ trên X.");
      await show(job.id);
    });
    box.showModal();
  }

  function openReconcileDialog(job, slot) {
    const box = modal("Xác nhận đã đối chiếu bản cũ trên X", slot.postId);
    box.append(
      textNode("p", `Bản cũ đã hẹn trên X: ${slot.confirmedXAccountLabel || job.accountLabel} · ${slot.confirmedXScheduledAt || slot.scheduledAt}`),
      textNode("p", "Hãy đảm bảo bạn đã hủy hoặc cập nhật bản cũ trong danh sách Scheduled posts trên X trước khi xác nhận.", "note")
    );
    const noteLbl = textNode("label", "Ghi chú đối chiếu (tùy chọn)", "f");
    const noteInput = textNode("textarea");
    noteInput.rows = 2;
    noteInput.placeholder = "Ví dụ: Đã xóa lịch cũ trên X để hẹn lại bản mới";
    noteLbl.append(noteInput);
    box.append(noteLbl);

    submit(box, "Xác nhận đã đối chiếu trên X", async () => {
      await store.resolveExternalReconciliation(job.id, slot.id, slot.scheduleChangeId, { resolutionNote: noteInput.value });
      box.close();
      toast("Đã hoàn tất đối chiếu. Bạn có thể duyệt và lập lịch lại cho bản mới.");
      await show(job.id);
    });
    box.showModal();
  }

  return show;
}

// ---------- Thanh tiến trình ----------
function renderJobBanner() {
  const el = $("#jobBanner");
  const j = S.jobs[0];
  const fresh = j && Date.now() - (j.completed_at || j.started_at) < 3 * 60e3;
  const running = j && j.status === "Running" && Date.now() - j.started_at < 30 * 60e3;
  $$("[data-needs-idle]").forEach((b) => (b.disabled = !!running));
  if (running) {
    el.className = "job on";
    el.innerHTML = `⏳ <b>${esc(j.label || "Đang chạy")}</b> <span>(${Math.round((Date.now() - j.started_at) / 1000)}s): ${esc(j.metadata?.step || "")}</span><span class="sp"></span><button class="b s bad" id="btnCancel">Huỷ</button>`;
    $("#btnCancel").onclick = () => send({ type: "studio-cancel" }).then(() => toast("Đang huỷ... (lần gọi AI đang chạy xong rồi mới dừng)"));
  } else if (fresh && (j.status === "Failed" || j.status === "Cancelled")) {
    el.className = "job on fail";
    el.innerHTML = `❌ ${esc(j.label || "")}: ${esc(j.error_message || STATUS_VI[j.status])}`;
  } else if (fresh && j.status === "Succeeded") {
    const m = j.metadata || {};
    el.className = "job on";
    el.innerHTML =
      j.job_type === "discover"
        ? `✅ Khám phá xong: ${m.opportunities || 0} cơ hội, ${m.ideas || 0} ý tưởng. <a href="#" data-goto-tab="ideas" data-status="New">Xem ý tưởng →</a>`
        : `✅ Đã viết ${m.posts || 0} bản nháp${m.images ? `, ${m.images} ảnh` : ""} cho "${esc(m.idea || "")}". <a href="#" data-goto-tab="posts" data-status="PendingReview">Xem bản nháp →</a>`;
    if (j.error_message) el.innerHTML += `<div class="warnbox" style="flex-basis:100%">Một phần lỗi: ${esc(j.error_message)}</div>`;
  } else if (fresh && j.status === "Skipped") {
    el.className = "job on";
    el.innerHTML = `⏭ Bỏ qua: ${esc(j.metadata?.note || "")}`;
  } else el.className = "job";
}
setInterval(() => S.jobs[0]?.status === "Running" && renderJobBanner(), 1000);

// ---------- Tính toán dùng chung ----------
const GOOD = ["Approved", "Filled", "Published"];
const ideaById = (id) => S.ideas.find((i) => i.id === id);
const oppById = (id) => S.opps.find((o) => o.id === id);
function rootOf(name) {
  const d = S.directions.find((x) => x.name === name);
  if (!d) return name;
  const p = d.parent_id && S.directions.find((x) => x.id === d.parent_id);
  return p ? p.name : d.name;
}
function usageCost(u) {
  const p = (S.config.prices || {})[u.pid] || { in: 0, out: 0 };
  return ((u.est_in || 0) * (Number(p.in) || 0) + (u.est_out || 0) * (Number(p.out) || 0)) / 1e6;
}
function dirDistribution() {
  const roots = S.directions.filter((d) => d.status === "active" && !d.parent_id);
  const cnt = {};
  let total = 0;
  S.posts.filter((p) => GOOD.includes(p.status)).forEach((p) => {
    const ds = [...new Set((ideaById(p.idea_id)?.directions || []).map(rootOf))];
    ds.forEach((d) => (cnt[d] = (cnt[d] || 0) + 1 / ds.length));
    if (ds.length) total++;
  });
  return roots.map((r) => ({ name: r.name, target: Number(r.share) || 0, actual: total ? Math.round(((cnt[r.name] || 0) / total) * 100) : 0 }));
}

// ---------- Tổng quan ----------
function ctxCard(title, snap, body) {
  const src = snap && !snap.error ? `${esc(snap.source)} · ${ago(snap.collected_at)} · tin cậy ${esc(snap.reliability)}` : "";
  const err = snap?.error ? `<div class="err">Lỗi: ${esc(snap.error)}</div>` : "";
  return `<div class="card"><h3>${title}</h3>${body || '<span class="muted small">Chưa có dữ liệu</span>'}${err}<div class="src">${src}</div></div>`;
}
const itemList = (items, n = 5) =>
  `<ul class="news">${(items || []).slice(0, n).map((it) => `<li>${it.link ? `<a href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title)} <span class="muted small">${esc(it.provider)}${it.extra ? ` · ${esc(it.extra)}` : ""}</span></li>`).join("")}</ul>`;
function renderDash() {
  $("#dashPos").innerHTML = `${esc(S.profile.positioning || "(chưa có)")} <a href="#" data-goto-tab="knowledge" class="small">sửa</a>`;
  const s = S.snaps || {};
  const w = s.weather?.content;
  const t = s.time?.content;
  const cal = s.calendar?.content;
  $("#ctxCards").innerHTML = [
    ctxCard("🕒 Thời gian", s.time, t ? `<b>${esc(t.text)}</b><div class="muted small">${esc(t.buoi)}${t.weekend ? " · cuối tuần" : ""}${t.end_of_month ? " · cuối tháng" : ""}</div>` : ""),
    ctxCard("🌤 Thời tiết", s.weather, w ? `<b style="font-size:22px">${esc(w.temp)}°C</b> <span>${esc(w.condition)}</span><div class="muted small">${esc(w.place)} · cảm giác ${esc(w.feels)}°C · ẩm ${esc(w.humidity)}%<br>Hôm nay ${esc(w.min)}–${esc(w.max)}°C · mưa 6h tới ${esc(w.rain_chance_6h)}%</div>` : ""),
    ctxCard("📅 Dịp sắp tới", s.calendar, cal ? (cal.upcoming.length ? `<ul class="news">${cal.upcoming.map((x) => `<li>${esc(x.name)} <span class="muted small">${x.days === 0 ? "hôm nay" : `${esc(x.date)} · còn ${x.days} ngày`}</span></li>`).join("")}</ul>` : '<span class="muted small">Không có dịp nào trong 14 ngày tới</span>') : ""),
    ctxCard("📰 Tin mới", s.news, s.news?.items?.length ? itemList(s.news.items) : ""),
    ctxCard("🟧 Hacker News", s.hn, s.hn?.items?.length ? itemList(s.hn.items) : ""),
    s.reddit?.items?.length || s.reddit?.error ? ctxCard("👥 Reddit", s.reddit, s.reddit?.items?.length ? itemList(s.reddit.items) : "") : ""
  ].join("");

  const good = S.posts.filter((p) => GOOD.includes(p.status));
  const decided = S.posts.filter((p) => p.status !== "PendingReview");
  const kept = S.ideas.filter((i) => ["Saved", "Drafted"].includes(i.status));
  const discoverJobs = S.jobs.filter((j) => j.job_type === "discover" && j.status === "Succeeded");
  const dropped = discoverJobs.reduce((a, j) => a + (j.metadata?.dropped?.length || 0), 0);
  const found = discoverJobs.reduce((a, j) => a + (j.metadata?.opportunities || 0), 0);
  const totalCost = S.usage.reduce((a, u) => a + usageCost(u), 0);
  const grounded = S.posts.filter((p) => (ideaById(p.idea_id)?.evidence || []).length).length;
  const stat = (n, l, tip = "") => `<div class="stat" title="${esc(tip)}"><b>${n}</b><span>${l}</span></div>`;
  $("#stats").innerHTML = [
    stat(S.ideas.filter((i) => i.status === "New").length, "Ý tưởng mới"),
    stat(S.posts.filter((p) => p.status === "PendingReview").length, "Bản nháp chờ duyệt"),
    stat(S.posts.filter((p) => p.status === "Published").length, "Đã đăng"),
    stat(pct(kept.length, S.ideas.length), "Ý tưởng được giữ", "Ý tưởng bạn lưu hoặc viết nháp / tổng ý tưởng. Chỉ số chính: agent có nghĩ ra thứ bạn muốn chia sẻ không."),
    stat(pct(good.length, decided.length), "Bản nháp được duyệt", "Trong các bản nháp bạn đã quyết"),
    stat(pct(good.filter((p) => p.edited).length, good.length), "Bài duyệt phải sửa tay", "Càng thấp nghĩa là AI viết càng đúng ý"),
    stat(pct(dropped, dropped + found), "Cơ hội bị loại vì trùng", "Tỉ lệ lặp chủ đề"),
    stat(pct(grounded, S.posts.length), "Bài có căn cứ nguồn"),
    stat(usd(discoverJobs.length ? totalCost / discoverJobs.length : 0), "Chi phí / phiên (ước tính)"),
    stat(usd(good.length ? totalCost / good.length : 0), "Chi phí / bài được duyệt")
  ].join("");

  const ideaRow = (i) => `<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)"><span class="badge">${i.score}</span> <a href="#" data-goto-tab="ideas" data-status="${i.status}">${esc(i.title)}</a> <span class="muted small">${esc(i.approach)}</span>${i.cross_domain ? ' <span class="badge cross">🔀</span>' : ""}</div>`;
  const topIdeas = S.ideas.filter((i) => i.status === "New").sort((a, b) => b.score - a.score).slice(0, 5);
  $("#dashIdeas").innerHTML = topIdeas.length ? topIdeas.map(ideaRow).join("") : '<div class="empty">Chưa có. Bấm <b>🔍 Khám phá nội dung</b>.</div>';
  const topOpps = S.opps.filter((o) => ["New", "Explored"].includes(o.status)).slice(0, 5);
  $("#dashOpps").innerHTML = topOpps.length
    ? topOpps.map((o) => `<div class="row" style="padding:5px 0;border-bottom:1px solid var(--line)"><span class="badge">${o.score}</span> <a href="#" data-goto-tab="discover" data-session="${esc(o.session_id)}">${esc(o.title)}</a> <span class="muted small">${esc((o.directions || []).join(", "))}</span></div>`).join("")
    : '<div class="empty">Chưa có cơ hội.</div>';
  const pv = (p) => `<div style="padding:5px 0;border-bottom:1px solid var(--line)"><a href="#" data-goto-tab="posts" data-status="${p.status}" style="color:inherit">${esc(String(p.content).slice(0, 140))}</a> <span class="muted small">${p.evaluation ? `· ${p.evaluation.overall} điểm` : ""} · ${fmtTime(p.created_at)}</span></div>`;
  const drafts = S.posts.filter((p) => p.status === "PendingReview").slice(0, 4);
  $("#dashDrafts").innerHTML = drafts.length ? drafts.map(pv).join("") : '<div class="empty">Không có bản nháp chờ duyệt.</div>';
  const pub = S.posts.filter((p) => p.status === "Published").sort((a, b) => (b.published_at || 0) - (a.published_at || 0)).slice(0, 4);
  $("#dashPublished").innerHTML = pub.length ? pub.map(pv).join("") : '<div class="empty">Chưa đăng bài nào qua Studio.</div>';
  const dist = dirDistribution();
  $("#dashDist").innerHTML = dist.length
    ? dist.map((d) => `<div class="distrow"><span>${esc(d.name)}</span><div class="distbar"><i style="width:${d.actual}%"></i>${d.target ? `<u style="left:${d.target}%"></u>` : ""}</div><span class="muted">${d.actual}% / ${d.target}%</span></div>`).join("")
    : '<div class="empty">Chưa có định hướng.</div>';
  const day = S.usage.filter((u) => u.at > Date.now() - 86400e3);
  const byP = {};
  day.forEach((u) => ((byP[u.provider] = byP[u.provider] || { n: 0, ok: 0 }), byP[u.provider].n++, u.ok && byP[u.provider].ok++));
  const cds = Object.entries(AIS.cooldowns || {}).filter(([, c]) => c.until > Date.now());
  $("#dashAi").innerHTML =
    (day.length ? `<div>${day.length} lần gọi · thành công ${pct(day.filter((u) => u.ok).length, day.length)} · ${day.filter((u) => u.fallback).length} lần chuyển bên</div>` : '<div class="muted">Chưa gọi AI hôm nay.</div>') +
    Object.entries(byP).map(([p, v]) => `<div class="small">${esc(p)}: ${v.n} lần, ${v.ok} thành công</div>`).join("") +
    cds.map(([k, c]) => `<div class="warnbox">⏸ ${esc(k)} nghỉ tới ${fmtTime(c.until)}: ${esc(c.reason)}</div>`).join("") +
    '<div style="margin-top:6px"><a href="#" data-goto-tab="ai" class="small">Chi tiết →</a></div>';
  $("#dashSessions").innerHTML = sessionRows(S.sessions.slice(0, 5)) || '<div class="empty">Chưa có phiên nào.</div>';
}
function sessionRows(list) {
  return list
    .map((s) => {
      const nO = S.opps.filter((o) => o.session_id === s.id).length;
      const nI = S.ideas.filter((i) => i.session_id === s.id).length;
      return `<div class="sess ${UI.sessionId === s.id && tab === "discover" ? "on" : ""}" data-goto-tab="discover" data-session="${esc(s.id)}">
        <div class="row"><b>${esc(M.entries?.[s.entry?.type || "discover"] || "Khám phá")}</b> ${badge(s.status)} <span class="sp"></span><span class="muted small">${fmtTime(s.created_at)}</span></div>
        <div class="muted small">${s.items?.length || 0} mục ngữ cảnh · ${nO} cơ hội · ${nI} ý tưởng${s.settings?.topic ? ` · "${esc(s.settings.topic)}"` : ""}${s.entry?.text ? ` · ${esc(String(s.entry.text).slice(0, 50))}` : ""}</div></div>`;
    })
    .join("");
}
$("#btnCollect").addEventListener("click", async (e) => {
  e.target.disabled = true;
  e.target.textContent = "Đang lấy...";
  const r = await send({ type: "studio-collect" });
  e.target.disabled = false;
  e.target.textContent = "🔄 Cập nhật";
  const errs = Object.entries(r.errors || {});
  toast(!r.ok ? `Lỗi: ${r.error}` : errs.length ? `Có nguồn lỗi: ${errs.map(([k, v]) => `${k}: ${v}`).join("; ")}` : "Đã cập nhật ngữ cảnh");
});
$("#btnQuickDiscover").dataset.needsIdle = "1";
$("#btnQuickDiscover").addEventListener("click", async () => {
  const r = await send({ type: "studio-discover", settings: {} });
  toast(r.ok ? "Bắt đầu khám phá (thường 30–90 giây), theo dõi ở thanh trên cùng" : `Lỗi: ${r.error}`);
});

// ---------- Khám phá ----------
let discoverFormBuilt = false;
function buildDiscoverForm() {
  const sd = S.config.session_defaults || {};
  const box = $("#discoverForm");
  const entries = Object.entries(M.entries || {});
  const active = S.directions.filter((d) => d.status === "active");
  const roots = active.filter((d) => !d.parent_id || !active.some((p) => p.id === d.parent_id));
  const dirOpts = active.map((d) => `<option value="${esc(d.name)}">${esc(d.name)}</option>`).join("");
  const groups = {};
  Object.entries(M.adapters || {}).forEach(([k, a]) => (groups[a.group] = groups[a.group] || []).push([k, a]));
  box.innerHTML = `
    <div class="row"><h3 style="margin:0">Phiên khám phá mới</h3><span class="sp"></span><span class="note">Để trống là dùng mặc định. Không cần điền hết.</span></div>
    <div class="cols3">
      <div>
        <label class="f">Bắt đầu từ</label>
        <select id="dEntry">${entries.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select>
        <div id="dEntryBox"></div>
        <label class="f">Chủ đề / từ khoá <small>Tuỳ chọn</small></label><input id="dTopic" placeholder="vd: AI agent, đi làm mùa lạnh" />
        <label class="f">Yêu cầu thêm cho AI</label><textarea id="dInstr" rows="2" placeholder="vd: ưu tiên góc nhìn của dev đi làm, có chút hài"></textarea>
      </div>
      <div>
        <label class="f">Nguồn <small>Mặc định: các nguồn đang bật</small></label>
        <div id="dSources">${Object.entries(groups).map(([g, list]) => `<div class="small muted" style="margin-top:4px">${esc(M.groups?.[g] || g)}</div><div class="chips">${list.map(([k, a]) => `<label class="chip"><input type="checkbox" value="${k}" ${S.sources[k]?.enabled ? "checked" : ""} /> ${esc(a.name)}</label>`).join("")}</div>`).join("")}
          <div class="note" style="margin-top:4px">X / Twitter Trends chưa có (X không có API miễn phí).</div></div>
        <label class="f">Thời gian của tin</label>
        <select id="dHours"><option value="24">24 giờ qua</option><option value="72">3 ngày qua</option><option value="168">7 ngày qua</option><option value="0">Không giới hạn</option></select>
      </div>
      <div>
        <label class="f">Định hướng <small>Không chọn = tất cả đang bật</small></label>
        <div class="chips" id="dDirs">${roots.map((r) => `<label class="chip"><input type="checkbox" value="${esc(r.id)}" /> ${esc(r.name)}</label>${active.filter((c) => c.parent_id === r.id).map((c) => `<label class="chip sub"><input type="checkbox" value="${esc(c.id)}" /> ${esc(c.name)}</label>`).join("")}`).join("")}</div>
        <div class="two">
          <div><label class="f">Độ sâu</label><select id="dDepth"><option value="quick">Nhanh</option><option value="normal">Vừa</option><option value="deep">Sâu</option></select></div>
          <div><label class="f">Số cơ hội</label><input id="dOpps" type="number" min="2" max="10" /></div>
          <div><label class="f">Số ý tưởng</label><input id="dIdeas" type="number" min="2" max="12" /></div>
          <div><label class="f">Tránh</label><input id="dExclude" placeholder="vd: chính trị, crypto" /></div>
        </div>
      </div>
    </div>
    <div class="row" style="margin-top:12px"><span class="sp"></span><button class="b p big" id="dStart" data-needs-idle="1">🔍 Bắt đầu khám phá</button></div>`;
  $("#dHours").value = String(sd.hours ?? 24);
  $("#dDepth").value = sd.depth || "normal";
  $("#dOpps").value = sd.opportunities || 5;
  $("#dIdeas").value = sd.ideas || 6;
  const entryBox = () => {
    const t = $("#dEntry").value;
    const ph = { topic: "Chủ đề bạn muốn khai thác", url: "https://... (bài báo, blog)", note: "Một ghi chú, suy nghĩ của bạn", project: "Dự án / trải nghiệm có thật bạn muốn kể", quote: "Câu trích dẫn, tên sách / phim / bài hát" }[t];
    if (t === "crossdomain")
      $("#dEntryBox").innerHTML = `<label class="f">Hai lĩnh vực muốn nối</label><div class="row"><select id="dX1" style="flex:1">${dirOpts}</select><span>+</span><select id="dX2" style="flex:1">${dirOpts}</select></div><input id="dX3" placeholder="hoặc gõ tự do: Cầu lông + Kỷ luật" style="margin-top:6px" />`;
    else if (ph) $("#dEntryBox").innerHTML = `<label class="f">Nội dung</label><textarea id="dEntryText" rows="3" placeholder="${esc(ph)}"></textarea>`;
    else $("#dEntryBox").innerHTML = t === "none" ? '<div class="note" style="margin-top:6px">Không đọc nguồn ngoài: chỉ dùng hồ sơ, kiến thức cá nhân và yêu cầu của bạn.</div>' : "";
    if (t === "crossdomain" && $("#dX2").options.length > 1) $("#dX2").selectedIndex = 1;
  };
  $("#dEntry").onchange = entryBox;
  entryBox();
  $("#dStart").onclick = startDiscovery;
  discoverFormBuilt = true;
}
async function startDiscovery() {
  const type = $("#dEntry").value;
  let text = $("#dEntryText")?.value.trim() || "";
  if (type === "crossdomain") text = $("#dX3").value.trim() || `${$("#dX1").value} + ${$("#dX2").value}`;
  if (["topic", "url", "note", "project", "quote"].includes(type) && !text) return toast("Điền nội dung cho điểm bắt đầu đã");
  if (type === "url") {
    let origin;
    try {
      origin = `${new URL(text).origin}/*`;
    } catch (_) {
      return toast("Link không hợp lệ");
    }
    const has = await chrome.permissions.contains({ origins: [origin] });
    if (!has && !(await chrome.permissions.request({ origins: [origin] }).catch(() => false))) return toast("Cần cho phép extension đọc trang này");
  }
  const settings = {
    entry: { type, text },
    sources: $$("#dSources input:checked").map((x) => x.value),
    directions: $$("#dDirs input:checked").map((x) => x.value),
    topic: $("#dTopic").value.trim(),
    instruction: $("#dInstr").value.trim(),
    hours: Number($("#dHours").value),
    depth: $("#dDepth").value,
    opportunities: Number($("#dOpps").value),
    ideas: Number($("#dIdeas").value),
    exclude: $("#dExclude").value.trim()
  };
  const r = await send({ type: "studio-discover", settings });
  toast(r.ok ? "Bắt đầu khám phá, theo dõi ở thanh trên cùng" : `Lỗi: ${r.error}`);
  UI.sessionId = null;
}
function renderDiscover(force) {
  if (!discoverFormBuilt || (force && !editing)) buildDiscoverForm();
  if (!force && !touched("sessions", "opps", "ideas")) return;
  if (!UI.sessionId || !S.sessions.some((s) => s.id === UI.sessionId)) UI.sessionId = S.sessions[0]?.id || null;
  $("#sessionList").innerHTML = sessionRows(S.sessions) || '<div class="empty">Chưa có phiên nào.</div>';
  const s = S.sessions.find((x) => x.id === UI.sessionId);
  const box = $("#sessionDetail");
  if (!s) {
    box.innerHTML = '<div class="card empty">Chọn hoặc bắt đầu một phiên khám phá.</div>';
    return;
  }
  const opps = S.opps.filter((o) => o.session_id === s.id).sort((a, b) => b.score - a.score);
  const errs = Object.entries(s.collect_errors || {});
  const st = s.settings || {};
  box.innerHTML = `
    <div class="card">
      <div class="row"><h3 style="margin:0">${esc(M.entries?.[s.entry?.type || "discover"] || "Khám phá")}</h3> ${badge(s.status)}<span class="sp"></span><span class="muted small">${fmtTime(s.created_at)}${s.ai ? ` · ${esc(s.ai)}` : ""}</span></div>
      <div class="meta">Nguồn: ${esc((st.sources || []).map((k) => M.adapters?.[k]?.name || k).join(", "))} · độ sâu ${esc(st.depth || "")}${st.topic ? ` · chủ đề "${esc(st.topic)}"` : ""}${st.instruction ? ` · yêu cầu: ${esc(st.instruction)}` : ""}${s.entry?.text ? `<br>Điểm bắt đầu: ${esc(String(s.entry.text).slice(0, 300))}` : ""}</div>
      ${errs.map(([k, v]) => `<div class="err">${esc(M.adapters?.[k]?.name || k)}: ${esc(v)}</div>`).join("")}
      <details style="margin-top:8px"><summary>Xem ${s.items?.length || 0} mục ngữ cảnh đã thu thập</summary>
        <div class="table-wrap"><table class="ctxtable"><tbody>${(s.items || []).map((it) => `<tr><td>${esc(it.ref)}</td><td>${it.link ? `<a href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title)}<div class="muted small">${esc(it.provider)}${it.published ? ` · ${ago(it.published)}` : ""}${it.extra ? ` · ${esc(it.extra)}` : ""} · ${esc(it.lang)} · tin cậy: ${esc(it.reliability)}</div></td></tr>`).join("")}</tbody></table></div>
      </details>
    </div>
    <h2>Cơ hội (${opps.length})</h2>
    <div class="list" id="oppList"></div>`;
  const list = $("#oppList");
  if (!opps.length) list.innerHTML = `<div class="card empty">${s.status === "Running" ? "Đang tìm cơ hội..." : "Phiên này không có cơ hội nào."}</div>`;
  opps.forEach((o) => list.appendChild(oppCard(o)));
}
const OPP_SC = { relevance: "Hợp bạn", freshness: "Mới, đúng lúc", originality: "Ít người nói", engagement: "Khơi phản hồi", confidence: "Bằng chứng" };
function oppCard(o) {
  const el = document.createElement("div");
  el.className = "card item";
  const nIdeas = S.ideas.filter((i) => i.opportunity_id === o.id).length;
  el.innerHTML = `
    <div class="hd">${ring(o.score, "Điểm cơ hội (trọng số chỉnh ở tab AI & chi phí)")}
      <div class="t"><h3>${esc(o.title)}</h3><div class="meta">${badge(o.status)} · ${nIdeas} ý tưởng</div><div class="refs">${dirChips(o.directions)}</div></div></div>
    <p><span class="lbl">Nguồn nói</span><br>${esc(o.summary)}</p>
    <p><span class="lbl">Vì sao đáng viết (AI diễn giải)</span><br>${esc(o.why)}</p>
    ${o.angles?.length ? `<div class="lbl">Góc khai thác</div><ul style="margin:2px 0 6px;padding-left:18px">${o.angles.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
    <div class="refs">${evChips(o.evidence) || '<span class="ref">Không có bằng chứng từ nguồn: dựa trên hồ sơ của bạn</span>'}</div>
    <div class="scores">${Object.entries(o.scores || {}).map(([k, v]) => `<span>${esc(OPP_SC[k] || k)}: <b>${v}</b></span>`).join("")}</div>
    ${o.risks ? `<div class="warnbox" style="margin-top:6px">⚠ ${esc(o.risks)}</div>` : ""}
    <div class="row" style="margin-top:10px">
      <button class="b s p" data-a="more">💡 Thêm ý tưởng</button>
      ${nIdeas ? `<button class="b s" data-goto-tab="ideas" data-opp="${esc(o.id)}" data-status="all">Xem ${nIdeas} ý tưởng</button>` : ""}
      ${o.status !== "Saved" ? '<button class="b s ok" data-a="Saved">⭐ Lưu</button>' : ""}
      ${o.status !== "Dismissed" ? '<button class="b s bad" data-a="Dismissed">✖ Bỏ qua</button>' : ""}
    </div><div class="ibox"></div>`;
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-a]");
    if (!b) return;
    if (b.dataset.a === "more") return askIdeas($(".ibox", el), { oppId: o.id });
    const r = await send({ type: "studio-patch-opp", id: o.id, patch: { status: b.dataset.a } });
    if (!r.ok) toast(`Lỗi: ${r.error}`);
  });
  return el;
}
function askIdeas(box, target) {
  box.innerHTML = `<form class="inline"><div class="row"><input class="ins" placeholder="Hướng muốn thử (tuỳ chọn), vd: góc hài, nối với thể thao" style="flex:1" /><input class="n inl" type="number" min="2" max="6" value="4" style="width:60px" /><button class="b s p">Nghĩ ý tưởng</button><button type="button" class="b s x">✕</button></div></form>`;
  $(".x", box).onclick = () => (box.innerHTML = "");
  $("form", box).onsubmit = async (e) => {
    e.preventDefault();
    const b = $("button.p", box);
    b.disabled = true;
    b.textContent = "Đang nghĩ...";
    const r = await send({ type: "studio-more-ideas", ...target, instruction: $(".ins", box).value.trim(), n: Number($(".n", box).value) || 4 });
    box.innerHTML = "";
    toast(r.ok ? `Thêm ${r.count} ý tưởng (${r.ai}). Xem ở tab Ý tưởng.` : `Lỗi: ${r.error}`);
  };
  $(".ins", box).focus();
}

// ---------- Ý tưởng ----------
function filterBar(el, items, cur, onPick, extra = "") {
  el.innerHTML = items.map(([k, label, n]) => `<button data-k="${k}" class="${k === cur ? "on" : ""}">${esc(label)}${n != null ? ` (${n})` : ""}</button>`).join("") + extra;
  el.onclick = (e) => {
    const b = e.target.closest("button[data-k]");
    if (b) onPick(b.dataset.k);
  };
}
const dirSelect = (cur) => `<select class="fdir"><option value="">Mọi định hướng</option>${S.directions.filter((d) => d.status !== "suggested").map((d) => `<option ${d.name === cur ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select>`;
function renderIdeas(force) {
  if (!force && !touched("ideas", "opps", "posts", "directions")) return;
  const base = S.ideas.filter((i) => !UI.ideaOpp || i.opportunity_id === UI.ideaOpp);
  const count = (s) => base.filter((i) => s === "all" || i.status === s).length;
  const opp = UI.ideaOpp && oppById(UI.ideaOpp);
  filterBar(
    $("#ideaFilters"),
    [["New", "Mới", count("New")], ["Saved", "Đã lưu", count("Saved")], ["Drafted", "Đã viết nháp", count("Drafted")], ["Dismissed", "Bỏ qua", count("Dismissed")], ["all", "Tất cả", count("all")]],
    UI.ideaStatus,
    (k) => ((UI.ideaStatus = k), renderIdeas(true)),
    ` ${dirSelect(UI.ideaDir)} <label class="chip"><input type="checkbox" class="fcross" ${UI.ideaCross ? "checked" : ""} /> 🔀 Kết nối lĩnh vực</label>
      <select class="fsort"><option value="score">Điểm cao trước</option><option value="time" ${UI.ideaSort === "time" ? "selected" : ""}>Mới nhất trước</option></select>
      ${opp ? `<span class="chip">Cơ hội: ${esc(opp.title.slice(0, 40))} <a href="#" class="xopp">✕</a></span>` : ""}`
  );
  const f = $("#ideaFilters");
  $(".fdir", f).onchange = (e) => ((UI.ideaDir = e.target.value), renderIdeas(true));
  $(".fcross", f).onchange = (e) => ((UI.ideaCross = e.target.checked), renderIdeas(true));
  $(".fsort", f).onchange = (e) => ((UI.ideaSort = e.target.value), renderIdeas(true));
  $(".xopp", f)?.addEventListener("click", (e) => (e.preventDefault(), (UI.ideaOpp = null), renderIdeas(true)));
  let list = base.filter((i) => (UI.ideaStatus === "all" || i.status === UI.ideaStatus) && (!UI.ideaDir || (i.directions || []).includes(UI.ideaDir) || (i.directions || []).map(rootOf).includes(UI.ideaDir)) && (!UI.ideaCross || i.cross_domain));
  list = list.sort((a, b) => (UI.ideaSort === "time" ? b.created_at - a.created_at : b.score - a.score));
  const box = $("#ideaList");
  box.innerHTML = list.length ? "" : '<div class="card empty">Không có ý tưởng nào ở mục này. Bắt đầu một phiên ở tab <b>Khám phá</b>.</div>';
  list.slice(0, 80).forEach((i) => box.appendChild(ideaCard(i)));
}
const IDEA_SC = { originality: "Mới lạ", relevance: "Hợp bạn", engagement: "Khơi phản hồi", authenticity: "Thật với bạn" };
function ideaCard(i) {
  const el = document.createElement("div");
  el.className = "card item";
  const opp = oppById(i.opportunity_id);
  const nPosts = S.posts.filter((p) => p.idea_id === i.id).length;
  el.innerHTML = `
    <div class="hd">${ring(i.score, "Điểm ý tưởng (trọng số chỉnh ở tab AI & chi phí)")}
      <div class="t"><h3>${esc(i.title)}</h3>
        <div class="meta">${badge(i.status)} ${i.approach ? `<span class="badge">${esc(i.approach)}</span>` : ""} ${i.cross_domain ? '<span class="badge cross">🔀 Kết nối lĩnh vực</span>' : ""} · ${fmtTime(i.created_at)}${opp ? ` · từ cơ hội "${esc(opp.title.slice(0, 50))}"` : ""}</div>
        <div class="refs">${dirChips(i.directions)}</div></div></div>
    ${i.hook ? `<div class="hook">${esc(i.hook)}</div>` : ""}
    <p>${esc(i.summary)}</p>
    ${i.rationale ? `<p class="small"><span class="lbl">Vì sao có thể hay</span><br>${esc(i.rationale)}</p>` : ""}
    <div class="refs">${evChips(i.evidence)}</div>
    <div class="scores">${Object.entries(i.scores || {}).map(([k, v]) => `<span>${esc(IDEA_SC[k] || k)}: <b>${v}</b></span>`).join("")}</div>
    ${i.risks ? `<div class="warnbox" style="margin-top:6px">⚠ ${esc(i.risks)}</div>` : ""}
    <div class="row" style="margin-top:10px">
      <button class="b s p" data-a="draft">✍ Viết bản nháp</button>
      ${nPosts ? `<button class="b s" data-goto-tab="posts" data-idea="${esc(i.id)}" data-status="all">Xem ${nPosts} bài</button>` : ""}
      <button class="b s" data-a="more">🔁 Phát triển tiếp</button>
      ${i.status !== "Saved" ? '<button class="b s ok" data-a="Saved">⭐ Lưu</button>' : ""}
      ${i.status !== "Dismissed" ? '<button class="b s bad" data-a="Dismissed">✖ Bỏ qua</button>' : ""}
    </div><div class="ibox"></div>`;
  const ibox = $(".ibox", el);
  if (UI.draftFor === i.id) draftForm(ibox, i);
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-a]");
    if (!b) return;
    const a = b.dataset.a;
    if (a === "draft") {
      UI.draftFor = UI.draftFor === i.id ? null : i.id;
      return UI.draftFor ? draftForm(ibox, i) : (ibox.innerHTML = "");
    }
    if (a === "more") return askIdeas(ibox, { ideaId: i.id });
    const r = await send({ type: "studio-patch-idea", id: i.id, patch: { status: a } });
    if (!r.ok) toast(`Lỗi: ${r.error}`);
  });
  return el;
}
function draftForm(box, idea) {
  const c = S.config;
  box.innerHTML = `<form class="inline">
    <div class="row">
      <label class="small">Số bản <input class="n inl" type="number" min="1" max="5" value="3" style="width:56px" /></label>
      <label class="small">Dạng <select class="fm inl">${Object.entries(M.formats || {}).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></label>
      <label class="small">Nền tảng <select class="pl inl">${Object.entries(M.platforms || {}).map(([k, v]) => `<option value="${k}" ${k === c.platform ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select></label>
    </div>
    <div class="small muted" style="margin:8px 0 4px">Giọng (không chọn = AI tự trộn)</div>
    <div class="chips">${(M.styles || []).map((s) => `<label class="chip"><input type="checkbox" value="${esc(s)}" /> ${esc(s)}</label>`).join("")}</div>
    <input class="ins" placeholder="Yêu cầu thêm (tuỳ chọn)" style="margin-top:8px" />
    <div class="row" style="margin-top:8px">
      <label class="chk small"><input type="checkbox" class="cr" checked /> Biên tập AI chấm + gợi ý bản sửa</label>
      <label class="chk small"><input type="checkbox" class="im" ${c.image_auto ? "checked" : ""} /> Tự vẽ ảnh cho bản đáng có ảnh</label>
      <span class="sp"></span><button class="b p s" data-needs-idle="1">Viết</button><button type="button" class="b s x">✕</button>
    </div></form>`;
  $(".x", box).onclick = () => ((UI.draftFor = null), (box.innerHTML = ""));
  $("form", box).onsubmit = async (e) => {
    e.preventDefault();
    const opts = {
      n: Number($(".n", box).value) || 3, format: $(".fm", box).value, platform: $(".pl", box).value,
      styles: $$(".chips input:checked", box).map((x) => x.value), instruction: $(".ins", box).value.trim(),
      critique: $(".cr", box).checked, images: $(".im", box).checked
    };
    const r = await send({ type: "studio-drafts", ideaId: idea.id, opts });
    if (!r.ok) return toast(`Lỗi: ${r.error}`);
    UI.draftFor = null;
    box.innerHTML = "";
    toast("Đang viết bản nháp, theo dõi ở thanh trên cùng");
  };
  renderJobBanner();
}

// ---------- Bài viết (Post Studio + thư viện) ----------
function renderPosts(force) {
  if (!force && !touched("posts", "ideas", "img")) return;
  const base = S.posts.filter((p) => !UI.postIdea || p.idea_id === UI.postIdea);
  const count = (s) => base.filter((p) => s === "all" || p.status === s).length;
  const idea = UI.postIdea && ideaById(UI.postIdea);
  filterBar(
    $("#postFilters"),
    [["PendingReview", "Chờ duyệt", count("PendingReview")], ["Approved", "Đã duyệt", count("Approved")], ["Filled", "Đã điền vào X", count("Filled")], ["Published", "Đã đăng", count("Published")], ["Rejected", "Bỏ", count("Rejected")], ["all", "Tất cả", count("all")]],
    UI.postStatus,
    (k) => ((UI.postStatus = k), renderPosts(true)),
    ` <input class="fq" placeholder="🔎 Tìm chữ" value="${esc(UI.postQ)}" /> ${dirSelect(UI.postDir)}
      <select class="fpl"><option value="">Mọi nền tảng</option>${Object.entries(M.platforms || {}).map(([k, v]) => `<option value="${k}" ${k === UI.postPlatform ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select>
      <label class="chip"><input type="checkbox" class="fsv" ${UI.postSaved ? "checked" : ""} /> ⭐ Đã lưu</label>
      ${idea ? `<span class="chip">Ý tưởng: ${esc(idea.title.slice(0, 40))} <a href="#" class="xidea">✕</a></span>` : ""}
      <span class="sp"></span><button class="b s" data-k2="new">＋ Bài tự viết</button>`
  );
  const f = $("#postFilters");
  $(".fq", f).oninput = (e) => {
    UI.postQ = e.target.value;
    clearTimeout(f._t);
    f._t = setTimeout(renderPostList, 250);
  };
  $(".fdir", f).onchange = (e) => ((UI.postDir = e.target.value), renderPostList());
  $(".fpl", f).onchange = (e) => ((UI.postPlatform = e.target.value), renderPostList());
  $(".fsv", f).onchange = (e) => ((UI.postSaved = e.target.checked), renderPostList());
  $(".xidea", f)?.addEventListener("click", (e) => (e.preventDefault(), (UI.postIdea = null), renderPosts(true)));
  $("[data-k2=new]", f).onclick = newPostForm;
  renderPostList();
}
function renderPostList() {
  const q = UI.postQ.trim().toLowerCase();
  const list = S.posts.filter((p) => {
    if (UI.postIdea && p.idea_id !== UI.postIdea) return false;
    if (UI.postStatus !== "all" && p.status !== UI.postStatus) return false;
    if (UI.postSaved && !p.saved) return false;
    if (UI.postPlatform && (p.platform || "x") !== UI.postPlatform) return false;
    if (q && !String(p.content).toLowerCase().includes(q)) return false;
    if (UI.postDir) {
      const ds = ideaById(p.idea_id)?.directions || [];
      if (!ds.includes(UI.postDir) && !ds.map(rootOf).includes(UI.postDir)) return false;
    }
    return true;
  });
  const box = $("#postList");
  box.innerHTML = list.length ? "" : '<div class="empty card" style="grid-column:1/-1">Không có bài nào ở mục này.</div>';
  list.slice(0, 60).forEach((p) => box.appendChild(postCard(p)));
}
function newPostForm() {
  const box = $("#newPostBox");
  if (box.innerHTML) return (box.innerHTML = "");
  box.innerHTML = `<form class="inline" style="margin-bottom:12px"><div class="lbl">Bài tự viết, hoặc dán bài cũ để AI chấm / viết lại / chuyển thể</div>
    <textarea class="c" rows="4" placeholder="Nội dung bài. Thread: ngăn các phần bằng một dòng chỉ có ---"></textarea>
    <div class="row" style="margin-top:6px"><select class="pl inl">${Object.entries(M.platforms || {}).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join("")}</select><span class="sp"></span><button class="b p s">Thêm vào Studio</button><button type="button" class="b s x">✕</button></div></form>`;
  $(".x", box).onclick = () => (box.innerHTML = "");
  $("form", box).onsubmit = async (e) => {
    e.preventDefault();
    const r = await send({ type: "studio-new-post", content: $("textarea", box).value, platform: $(".pl", box).value });
    if (!r.ok) return toast(`Lỗi: ${r.error}`);
    box.innerHTML = "";
    UI.postStatus = "PendingReview";
    UI.postIdea = null;
    toast("Đã thêm. Bấm 🧐 Chấm để biên tập AI đánh giá.");
  };
}

const REWRITES = [
  ["", "✍ Sửa với AI..."],
  ["viết lại theo góc khác, hay hơn", "Viết lại"],
  ["mở rộng, đầy đặn hơn nhưng vẫn gọn", "Mở rộng"],
  ["ngắn hơn, tối đa 1–2 câu", "Ngắn hơn"],
  ["mở đầu cuốn hơn (hook mạnh hơn)", "Hook mạnh hơn"],
  ["đổi giọng: nghiêm túc, sâu sắc hơn", "Giọng nghiêm túc"],
  ["đổi giọng: đời thường, thân mật hơn", "Giọng đời thường"],
  ["thêm chút hài hước, vẫn tự nhiên", "Thêm hài hước"],
  ["cá nhân hơn: dùng trải nghiệm có thật nếu có, nếu không thì nói rõ góc nhìn riêng", "Cá nhân hơn"],
  ["thử phản biện chính lập luận của bài, rồi viết lại bản chặt chẽ hơn", "Phản biện lập luận"],
  ["kết bằng một câu hỏi dễ trả lời", "Thêm câu hỏi"],
  ["bỏ hết emoji", "Bỏ emoji"],
  ["__thread", "🧵 Chuyển thành thread"],
  ["__single", "Gộp thành một bài"],
  ["__alt", "＋ Thêm 2 bản khác cùng ý tưởng"]
];
const imgCache = new Map();
async function loadImg(id) {
  const key = `studioImg:${id}`;
  return (await chrome.storage.local.get(key))[key] || "";
}
const partsOf = (p) => (p.parts && p.parts.length ? p.parts : [p.content || ""]);
const splitParts = (s) => s.split(/\n\s*---\s*\n/);
function evalPanel(p) {
  const ev = p.evaluation;
  if (!ev) return `<div class="eval row"><span class="muted">Chưa chấm.</span><span class="sp"></span><button class="b s" data-a="critique">🧐 Chấm bản này</button></div>`;
  const flags = [ev.fabricated_experience ? '<div class="flag">⚠ Có vẻ kể trải nghiệm không nằm trong "Trải nghiệm có thật" của bạn</div>' : "", ...(ev.unsupported_claims || []).map((c) => `<div class="flag">⚠ Khẳng định chưa có căn cứ: ${esc(c)}</div>`)].join("");
  return `<details class="eval" ${p.status === "PendingReview" ? "open" : ""}>
    <summary><span class="top" style="display:inline-flex">${ring(ev.overall, "Điểm biên tập (không đảm bảo viral)")}<span style="margin-left:8px">${esc(ev.reasoning)}</span></span></summary>
    <div class="dims">${Object.entries(ev.scores || {}).map(([k, v]) => `<div class="dim"><span>${esc(M.dims?.[k] || k)}</span><i style="--v:${v};--c:${v >= 75 ? "var(--ok)" : v >= 50 ? "var(--accent)" : "#f5a623"}"></i><span>${v}</span></div>`).join("")}</div>
    ${flags}
    ${ev.issues?.length ? `<div class="lbl">Vấn đề</div><ul>${ev.issues.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${ev.suggestions?.length ? `<div class="lbl">Gợi ý sửa</div><ul>${ev.suggestions.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${ev.revision ? `<div class="lbl">Bản sửa gợi ý</div><div class="rev">${esc(ev.revision.join("\n---\n"))}</div>` : ""}
    <div class="row">${ev.revision ? '<button class="b s ok" data-a="revision">✔ Dùng bản sửa</button>' : ""}<button class="b s" data-a="improve">✨ Viết lại theo góp ý</button><button class="b s" data-a="critique">🧐 Chấm lại</button><span class="sp"></span><span class="muted small">${esc(ev.by || "")} · ${fmtTime(ev.at)}</span></div>
  </details>`;
}
function postCard(p) {
  const el = document.createElement("div");
  el.className = "post";
  el.dataset.id = p.id;
  const idea = ideaById(p.idea_id);
  const pf = M.platforms?.[p.platform || "x"] || { name: "X", limit: 280 };
  const isThread = partsOf(p).length > 1 || p.format === "thread";
  el.innerHTML = `
    ${idea ? `<div class="idearef">💡 <a href="#" data-goto-tab="ideas" data-status="all">${esc(idea.title)}</a>${idea.approach ? ` · ${esc(idea.approach)}` : ""}</div>` : p.manual ? '<div class="idearef">✍ Bài bạn tự viết</div>' : ""}
    <div class="ph"><span class="badge x">${esc(pf.name)}</span>${isThread ? `<span class="badge">🧵 ${partsOf(p).length} phần</span>` : ""}${p.post_type ? `<span class="badge">${esc(p.post_type)}</span>` : ""} ${badge(p.status)}
      <button class="b s ${p.saved ? "on" : ""}" data-a="save" title="Lưu vào thư viện">⭐</button>
      <button class="b s ${p.liked === true ? "on" : ""}" data-a="like" title="Thích">👍</button><button class="b s ${p.liked === false ? "on" : ""}" data-a="dislike" title="Không thích">👎</button>
      <span class="cnt"></span></div>
    <textarea class="c" rows="5"></textarea>
    ${isThread ? '<div class="note">Thread: các phần ngăn nhau bằng một dòng chỉ có ---</div>' : ""}
    ${evalPanel(p)}
    ${p.claims?.length ? `<details><summary>Khẳng định trong bài (${p.claims.length})</summary>${p.claims.map((c) => `<div class="small" style="margin:3px 0"><span class="badge ${esc(c.kind)}">${esc({ fact: "sự thật", opinion: "ý kiến", hypothesis: "giả thuyết" }[c.kind] || c.kind)}</span> ${esc(c.text)} ${c.ref ? `<span class="muted">[${esc(c.ref)}]</span>` : ""}</div>`).join("")}</details>` : ""}
    <div class="img"><div class="none">${p.needs_image === false ? "AI thấy bài này không cần ảnh" : "Chưa có ảnh"}</div></div>
    ${p.image_concepts?.length || p.image_reason ? `<div class="note">🖼 ${esc(p.image_reason || "")}${p.image_concepts?.length ? `<br>Ý tưởng ảnh: ${p.image_concepts.map(esc).join(" · ")}` : ""}</div>` : ""}
    <details><summary>Prompt ảnh · từ khoá: ${esc(p.image_keywords || "")}</summary><textarea class="ip" rows="3"></textarea></details>
    <div class="row">
      <button class="b s" data-a="ai">🎨 ${p.image ? "Vẽ lại" : "Vẽ ảnh AI"}</button>
      <button class="b s" data-a="quote">🖋 Ảnh chữ</button>
      <button class="b s" data-a="search">🔎 Tìm ảnh</button>
      <button class="b s" data-a="upload">⬆ Tải lên</button>
      ${p.image ? '<button class="b s" data-a="noimg">✕ Bỏ ảnh</button>' : ""}
      <input type="file" accept="image/*" hidden />
    </div>
    <div class="sbox"></div>
    <div class="row">
      ${p.status !== "Approved" ? '<button class="b s ok" data-a="approve">✔ Duyệt</button>' : ""}
      ${p.status !== "Rejected" ? '<button class="b s bad" data-a="reject">✖ Bỏ</button>' : ""}
      <select class="rw inl">${REWRITES.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select>
      <select class="ad inl"><option value="">↪ Chuyển thể cho...</option>${Object.entries(M.platforms || {}).filter(([k]) => k !== (p.platform || "x")).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join("")}</select>
    </div>
    <div class="row">
      ${(p.platform || "x") === "x" ? '<button class="b s p" data-a="fill">📤 Điền vào X</button>' : ""}
      <button class="b s" data-a="copy">⧉ Sao chép</button>
      <span class="sp"></span><button class="b s" data-a="del" title="Xoá hẳn bài này">Xoá</button>
    </div>
    ${p.versions?.length ? `<details><summary>Lịch sử sửa (${p.versions.length})</summary>${p.versions.map((v, i) => `<div style="border-top:1px solid var(--line);padding:4px 0"><div class="row"><span class="muted small">${fmtTime(v.at)} · trước khi: ${esc(v.reason)}</span><span class="sp"></span><button class="b s" data-a="restore" data-i="${i}">Khôi phục</button></div><div class="small" style="white-space:pre-wrap">${esc((v.parts || []).join("\n---\n").slice(0, 400))}</div></div>`).join("")}</details>` : ""}`;
  const ta = $("textarea.c", el);
  const ip = $("textarea.ip", el);
  ta.value = partsOf(p).join("\n---\n");
  ip.value = p.image_prompt || "";
  const cnt = $(".cnt", el);
  const upd = () => {
    const parts = splitParts(ta.value);
    const max = Math.max(...parts.map((x) => [...x.trim()].length));
    cnt.textContent = parts.length > 1 ? `dài nhất ${max}/${pf.limit}` : `${max}/${pf.limit}`;
    cnt.classList.toggle("over", max > pf.limit);
  };
  ta.addEventListener("input", upd);
  upd();
  const saveText = () => (ta.value !== partsOf(p).join("\n---\n") ? send({ type: "studio-patch-post", postId: p.id, patch: { content: ta.value } }) : Promise.resolve());
  ta.addEventListener("change", saveText);
  ip.addEventListener("change", () => send({ type: "studio-patch-post", postId: p.id, patch: { image_prompt: ip.value } }));

  const imgBox = $(".img", el);
  const showImg = (url) => {
    if (!url) return;
    imgBox.innerHTML = `<img alt="" />${p.image?.credit ? `<span class="cr">${esc(p.image.credit)}</span>` : ""}`;
    $("img", imgBox).src = url;
  };
  if (p.image) {
    const cached = imgCache.get(p.id);
    if (cached && cached.at === p.image.at) showImg(cached.url);
    else loadImg(p.id).then((url) => (imgCache.set(p.id, { url, at: p.image.at }), showImg(url)));
  }
  const fileIn = $("input[type=file]", el);
  fileIn.addEventListener("change", () => {
    const f = fileIn.files[0];
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) return toast("Ảnh lớn quá (tối đa 8MB)");
    const rd = new FileReader();
    rd.onload = () => setImage(p, rd.result, { source: "upload", credit: "" });
    rd.readAsDataURL(f);
  });
  let palette = Math.floor(Math.random() * self.XCSImage.QUOTE_PALETTES.length);

  el.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-a]");
    if (!b) return;
    const a = b.dataset.a;
    const busy = (t) => {
      b.disabled = true;
      const old = b.textContent;
      b.textContent = t;
      return () => ((b.disabled = false), (b.textContent = old));
    };
    const patch = (pt) => send({ type: "studio-patch-post", postId: p.id, patch: pt }).then((r) => !r.ok && toast(`Lỗi: ${r.error}`));
    if (a === "approve" || a === "reject") {
      await saveText();
      await patch({ status: a === "approve" ? "Approved" : "Rejected" });
    } else if (a === "save") await patch({ saved: !p.saved });
    else if (a === "like") await patch({ liked: p.liked === true ? null : true });
    else if (a === "dislike") await patch({ liked: p.liked === false ? null : false });
    else if (a === "critique" || a === "improve" || a === "revision") {
      await saveText();
      const done = busy(a === "critique" ? "Đang chấm..." : "Đang sửa...");
      const r =
        a === "critique"
          ? await send({ type: "studio-critique", postId: p.id })
          : a === "revision"
            ? await send({ type: "studio-apply-revision", postId: p.id })
            : await send({ type: "studio-rewrite", postId: p.id, instruction: "sửa theo đúng các góp ý của biên tập, giữ ý chính" });
      done();
      toast(r.ok ? (a === "critique" ? "Đã chấm" : "Đã sửa. Bấm 🧐 Chấm để chấm bản mới.") : `Lỗi: ${r.error}`);
    } else if (a === "ai") {
      const done = busy("Đang vẽ...");
      imgBox.innerHTML = '<div class="none">Đang vẽ ảnh (10–60 giây, máy vẽ miễn phí phải xếp hàng)...</div>';
      const r = await send({ type: "studio-image-ai", postId: p.id, prompt: ip.value });
      done();
      if (!r.ok) (toast(`Không vẽ được: ${r.error}`), render());
    } else if (a === "quote") {
      palette = (palette + 1) % self.XCSImage.QUOTE_PALETTES.length;
      await setImage(p, self.XCSImage.quoteCard(splitParts(ta.value)[0], palette), { source: "quote", credit: "" });
    } else if (a === "upload") fileIn.click();
    else if (a === "noimg") await send({ type: "studio-set-image", postId: p.id, dataUrl: null });
    else if (a === "search") searchUI(p, $(".sbox", el), p.image_keywords || "");
    else if (a === "fill") {
      await saveText();
      const done = busy("Đang mở X...");
      const r = await send({ type: "studio-fill", postId: p.id });
      done();
      if (r.ok && r.rest?.length) {
        await navigator.clipboard.writeText(r.rest.join("\n\n")).catch(() => {});
        toast(`Đã điền phần 1 vào X. ${r.rest.length} phần còn lại đã sao chép: bấm + trên X để thêm vào thread.`);
      } else toast(r.ok ? "Đã điền vào X. Sang tab X đọc lại rồi tự bấm Đăng." : `Lỗi: ${r.error || "không điền được"}`);
    } else if (a === "copy") {
      await navigator.clipboard.writeText(splitParts(ta.value).join("\n\n")).catch(() => {});
      toast("Đã sao chép");
    } else if (a === "restore") {
      const r = await send({ type: "studio-restore-version", postId: p.id, index: Number(b.dataset.i) });
      toast(r.ok ? "Đã khôi phục" : `Lỗi: ${r.error}`);
    } else if (a === "del") {
      if (confirm("Xoá hẳn bài này?")) await send({ type: "studio-delete-post", postId: p.id });
    }
  });
  $("select.rw", el).addEventListener("change", async (e) => {
    const v = e.target.value;
    if (!v) return;
    e.target.disabled = ta.disabled = true;
    await saveText();
    let r;
    if (v === "__alt") {
      if (!p.idea_id) r = { ok: false, error: "Bài tự viết không có ý tưởng gốc" };
      else r = await send({ type: "studio-drafts", ideaId: p.idea_id, opts: { n: 2, platform: p.platform, format: p.format === "thread" ? "thread" : "single" } });
    } else if (v === "__thread") r = await send({ type: "studio-rewrite", postId: p.id, instruction: "chuyển thành thread 3–6 phần, phần đầu là hook", format: "thread" });
    else if (v === "__single") r = await send({ type: "studio-rewrite", postId: p.id, instruction: "gộp thành một bài duy nhất, gọn", format: "single" });
    else r = await send({ type: "studio-rewrite", postId: p.id, instruction: v });
    e.target.disabled = ta.disabled = false;
    e.target.value = "";
    toast(r.ok ? (r.started ? "Đang viết thêm bản nháp..." : `Đã sửa (${r.ai})`) : `Lỗi: ${r.error}`);
  });
  $("select.ad", el).addEventListener("change", async (e) => {
    const pl = e.target.value;
    if (!pl) return;
    e.target.disabled = true;
    await saveText();
    const r = await send({ type: "studio-adapt", postId: p.id, platform: pl });
    e.target.disabled = false;
    e.target.value = "";
    toast(r.ok ? `Đã tạo bản cho ${M.platforms[pl].name} (Chờ duyệt)` : `Lỗi: ${r.error}`);
  });
  return el;
}
async function setImage(p, dataUrl, meta) {
  const r = await send({ type: "studio-set-image", postId: p.id, dataUrl, meta });
  if (!r.ok) toast(`Lỗi lưu ảnh: ${r.error}`);
}
function searchUI(p, box, q) {
  box.innerHTML = `<div class="row" style="margin-bottom:6px"><input class="q" placeholder="từ khoá tiếng Anh, vd: iced coffee" style="flex:1;padding:4px 10px" /><button class="b s go">Tìm</button><button class="b s x">✕</button></div><div class="res"></div>`;
  const inp = $(".q", box);
  inp.value = q;
  const res = $(".res", box);
  $(".x", box).onclick = () => (box.innerHTML = "");
  const run = async () => {
    const qq = inp.value.trim();
    if (!qq) return;
    res.innerHTML = '<div class="note">Đang tìm trên Openverse...</div>';
    const r = await send({ type: "xcs-image", kind: "search", q: qq });
    if (r.error) return (res.innerHTML = `<div class="err">${esc(r.error)}</div>`);
    if (!r.items?.length) return (res.innerHTML = '<div class="note">Không có ảnh nào, thử từ khoá ngắn hơn.</div>');
    res.innerHTML = '<div class="sgrid"></div><div class="note">Bấm ảnh để chọn. Ảnh CC BY sẽ tự ghi nguồn khi điền vào X.</div>';
    r.items.forEach((it) => {
      const im = document.createElement("img");
      im.src = it.thumbData;
      im.title = it.credit || "CC0 / public domain, không cần ghi nguồn";
      im.onclick = async () => {
        res.innerHTML = '<div class="note">Đang tải ảnh lớn...</div>';
        const f = await send({ type: "xcs-image", kind: "fetch", id: it.id });
        await setImage(p, f.dataUrl || it.thumbData, { source: "search", provider: "Openverse", credit: it.credit || "" });
        box.innerHTML = "";
      };
      $(".sgrid", res).appendChild(im);
    });
  };
  $(".go", box).onclick = run;
  inp.onkeydown = (e) => e.key === "Enter" && run();
  if (q) run();
}

// ---------- Kiến thức cá nhân ----------
const PF = ["display_name", "occupation", "age_range", "city", "positioning", "audience", "audience_interests", "tone", "language", "length", "emoji", "questions", "objectives", "engagement_style"];
function renderKnowledge(force) {
  if (force || touched("posts", "feedback")) renderPrefs();
  if (force || touched("knowledge")) renderKn();
  if (!force && (editing || !touched("profile"))) return;
  const p = S.profile;
  $("#profileCard").innerHTML = `
    <h3>👤 Bạn là ai</h3>
    <div class="two">
      <div><label class="f">Tên hiển thị</label><input id="p_display_name" /></div>
      <div><label class="f">Nghề</label><input id="p_occupation" placeholder="vd: dev backend" /></div>
      <div><label class="f">Độ tuổi (tuỳ chọn)</label><input id="p_age_range" /></div>
      <div><label class="f">Thành phố <small>Cho thời tiết, chỉ cần cấp thành phố</small></label><input id="p_city" /></div>
    </div>
    <label class="f">Định vị thương hiệu cá nhân <small>Điểm xuất phát, sửa lúc nào cũng được</small></label><textarea id="p_positioning" rows="2"></textarea>
    <div class="two">
      <div><label class="f">Người đọc mục tiêu</label><input id="p_audience" placeholder="dev trẻ, dân văn phòng" /></div>
      <div><label class="f">Họ quan tâm</label><input id="p_audience_interests" /></div>
    </div>
    <h3 style="margin-top:16px">✍️ Cách viết ưa thích</h3>
    <label class="f">Giọng văn</label><input id="p_tone" />
    <div class="two">
      <div><label class="f">Ngôn ngữ</label><select id="p_language"><option value="vi">Tiếng Việt</option><option value="en">English</option></select></div>
      <div><label class="f">Độ dài</label><select id="p_length"><option value="short">Ngắn</option><option value="medium">Vừa</option><option value="mixed">Trộn</option></select></div>
      <div><label class="f">Emoji</label><select id="p_emoji"><option>không</option><option>ít</option><option>vừa</option></select></div>
      <div><label class="f">&nbsp;</label><label class="chk"><input id="p_questions" type="checkbox" /> Cho đặt câu hỏi</label></div>
    </div>
    <label class="f">Mục tiêu</label><input id="p_objectives" />
    <label class="f">Cách khơi tương tác</label><input id="p_engagement_style" />
    <div class="row" style="margin-top:12px"><button class="b p" id="saveProfile">Lưu</button><span class="small muted" id="profileStatus"></span></div>`;
  for (const k of PF) {
    const el = $(`#p_${k}`);
    if (el.type === "checkbox") el.checked = !!p[k];
    else el.value = p[k] ?? "";
  }
  $("#saveProfile").onclick = saveProfile;
}
async function saveProfile() {
  const p = { ...S.profile };
  for (const k of PF) {
    const el = $(`#p_${k}`);
    p[k] = el.type === "checkbox" ? el.checked : el.value.trim();
  }
  const r = await send({ type: "studio-save", name: "profile", value: p });
  if (!r.ok) return toast(`Lỗi: ${r.error}`);
  if ((S.sources.weather?.city || "") !== p.city && !S.sources.weather?.manual) {
    await send({ type: "studio-save", name: "sources", value: { ...S.sources, weather: { ...(S.sources.weather || {}), city: p.city, lat: null, lon: null, label: "" } } });
  }
  $("#profileStatus").textContent = "Đã lưu ✓";
  setTimeout(() => ($("#profileStatus").textContent = ""), 2500);
}
async function renderPrefs() {
  const box = $("#prefsCard");
  const r = await send({ type: "studio-prefs" });
  if (!r.ok) return (box.innerHTML = `<h3>🧠 Đã học từ phản hồi</h3><div class="err">${esc(r.error)}</div>`);
  box.innerHTML = `<h3>🧠 Đã học từ phản hồi của bạn</h3>
    <div class="small muted">${r.approved} bài được duyệt/đăng/thích · ${r.rejected} bài bị bỏ · ${r.edits} lần bạn sửa tay</div>
    ${r.text ? `<div class="small" style="white-space:pre-wrap;margin-top:6px">${esc(r.text)}</div>` : '<div class="note" style="margin-top:6px">Chưa đủ dữ liệu. Cứ duyệt / bỏ / sửa / 👍 👎 các bản nháp, Studio sẽ tự rút ra xu hướng và đưa vào prompt.</div>'}
    <div class="note" style="margin-top:6px">Đây chỉ là xu hướng tham khảo, AI được dặn không bắt chước máy móc bài cũ. Điều bạn muốn AI nhớ chắc chắn thì thêm vào Kiến thức (mục "Cách viết ưa thích" hoặc "Chủ đề tránh").</div>`;
}
function renderKn() {
  const cats = M.kn_cats || {};
  const box = $("#knCard");
  const kn = S.knowledge;
  const shown = kn.filter((k) => !UI.knCat || k.category === UI.knCat);
  box.innerHTML = `
    <div class="row"><h3 style="margin:0">📚 Kiến thức cá nhân</h3><span class="sp"></span><select class="inl" id="knFilter"><option value="">Tất cả (${kn.length})</option>${Object.entries(cats).map(([k, v]) => `<option value="${k}" ${UI.knCat === k ? "selected" : ""}>${esc(v)} (${kn.filter((x) => x.category === k).length})</option>`).join("")}</select></div>
    <form id="knAdd" class="inline">
      <div class="row"><select class="inl" id="knCat">${Object.entries(cats).map(([k, v]) => `<option value="${k}" ${k === (UI.knCat || "experiences") ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>
        <select class="inl" id="knOrigin">${Object.entries(ORIGIN_VI).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select>
        <select class="inl" id="knConf"><option value="cao">tin chắc</option><option value="vừa">khá chắc</option><option value="thấp">chưa chắc</option></select></div>
      <textarea id="knText" rows="2" placeholder="Mỗi dòng một mục. vd: đi làm bằng xe máy / đang làm extension gợi ý bình luận / không bàn chính trị" style="margin-top:6px"></textarea>
      <div class="row" style="margin-top:6px"><span class="note">Nhiều dòng = nhiều mục.</span><span class="sp"></span><button class="b p s">＋ Thêm</button></div>
    </form>
    <div id="knList" style="margin-top:8px"></div>`;
  $("#knFilter").onchange = (e) => ((UI.knCat = e.target.value), renderKn());
  $("#knAdd").onsubmit = (e) => {
    e.preventDefault();
    const lines = $("#knText").value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (!lines.length) return;
    const now = Date.now();
    const add = lines.map((text) => ({ id: crypto.randomUUID(), category: $("#knCat").value, text, origin: $("#knOrigin").value, confidence: $("#knConf").value, active: true, created_at: now }));
    saveKn([...add, ...S.knowledge]);
  };
  const list = $("#knList");
  const groups = Object.keys(cats).filter((c) => shown.some((k) => k.category === c));
  list.innerHTML = groups.length
    ? groups.map((c) => `<div class="lbl" style="margin-top:10px">${esc(cats[c])}</div>${shown.filter((k) => k.category === c).map((k) => `
      <div class="kn ${k.active === false ? "off" : ""}" data-id="${esc(k.id)}">
        <input class="tx" value="${esc(k.text)}" />
        <div class="row"><select class="inl og">${Object.entries(ORIGIN_VI).map(([o, v]) => `<option value="${o}" ${o === k.origin ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>
          <span class="badge o-${esc(k.origin)}" title="${TRUSTED.includes(k.origin) ? "AI coi là sự thật về bạn" : "AI KHÔNG coi là sự thật về bạn"}">${TRUSTED.includes(k.origin) ? "✓ thật" : "? chưa xác minh"}</span>
          <label class="chk small" title="Bỏ chọn để AI tạm không dùng"><input type="checkbox" class="ac" ${k.active !== false ? "checked" : ""} /></label>
          <button class="b s" data-del="1" title="Xoá">✕</button></div>
      </div>`).join("")}`).join("")
    : '<div class="empty">Chưa có gì. Thêm vài dòng về bạn: nghề, dự án đang làm, trải nghiệm có thật, quan điểm, chủ đề tránh.</div>';
  list.onchange = (e) => {
    const row = e.target.closest(".kn");
    if (!row) return;
    const all = clone(S.knowledge);
    const k = all.find((x) => x.id === row.dataset.id);
    if (!k) return;
    if (e.target.classList.contains("tx")) k.text = e.target.value.trim();
    if (e.target.classList.contains("og")) k.origin = e.target.value;
    if (e.target.classList.contains("ac")) k.active = e.target.checked;
    k.updated_at = Date.now();
    saveKn(all.filter((x) => x.text));
  };
  list.onclick = (e) => {
    const b = e.target.closest("[data-del]");
    if (!b) return;
    const id = b.closest(".kn").dataset.id;
    saveKn(S.knowledge.filter((x) => x.id !== id));
  };
}
async function saveKn(list) {
  S.knowledge = list;
  const r = await send({ type: "studio-save", name: "knowledge", value: list });
  if (!r.ok) toast(`Lỗi: ${r.error}`);
  editing = false;
  renderKn();
}

// ---------- Định hướng ----------
let dirDraft = null; // bản đang sửa
let dirDirty = false;
function renderDirections(force) {
  if (!force && !touched("directions")) return;
  if (!dirDraft || !dirDirty) dirDraft = clone(S.directions.filter((d) => d.status !== "suggested"));
  renderDirSuggest();
  if (!editing || force) drawDirTree();
}
function renderDirSuggest() {
  const sugg = S.directions.filter((d) => d.status === "suggested");
  const roots = S.directions.filter((d) => d.status !== "suggested" && d.status !== "archived" && !d.parent_id);
  const box = $("#dirSuggest");
  box.innerHTML = sugg.length
    ? `<div class="card" style="margin-bottom:12px"><h3>✨ AI gợi ý định hướng mới</h3><p class="note">AI thấy bạn hay quan tâm các mảng này. Không có gì thay đổi cho tới khi bạn chọn.</p>${sugg
        .map((d) => `<div class="dir" data-id="${esc(d.id)}"><div class="row"><b>${esc(d.name)}</b><span class="muted small">${esc(d.description)}</span></div>${d.reason ? `<div class="note">Vì sao: ${esc(d.reason)}</div>` : ""}
          <div class="row" style="margin-top:6px"><button class="b s ok" data-s="accept">✔ Thêm</button><button class="b s" data-s="temp">🧪 Thử tạm</button>
          <select class="inl mg"><option value="">⇢ Gộp vào...</option>${roots.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("")}</select>
          <button class="b s bad" data-s="drop">✖ Bỏ</button></div></div>`)
        .join("")}</div>`
    : "";
  const act = async (id, fn) => {
    const all = clone(S.directions);
    const d = all.find((x) => x.id === id);
    const r = await send({ type: "studio-save", name: "directions", value: fn(all, d) });
    if (!r.ok) toast(`Lỗi: ${r.error}`);
    if (!dirDirty) dirDraft = null;
    discoverFormBuilt = false;
  };
  box.onclick = (e) => {
    const b = e.target.closest("[data-s]");
    if (!b) return;
    const id = b.closest(".dir").dataset.id;
    const s = b.dataset.s;
    if (s === "accept") act(id, (all, d) => ((d.status = "active"), all));
    if (s === "temp") act(id, (all, d) => ((d.status = "active"), (d.temporary = true), all));
    if (s === "drop") act(id, (all) => all.filter((x) => x.id !== id));
  };
  box.onchange = (e) => {
    if (!e.target.classList.contains("mg") || !e.target.value) return;
    const id = e.target.closest(".dir").dataset.id;
    act(id, (all, d) => {
      const t = all.find((x) => x.id === e.target.value);
      t.keywords = [t.keywords, d.name].filter(Boolean).join(", ");
      if (d.description) t.description = [t.description, d.description].filter(Boolean).join("; ");
      return all.filter((x) => x.id !== id);
    });
  };
}
function dirHtml(d, isRoot) {
  const kids = dirDraft.filter((c) => c.parent_id === d.id);
  const dist = isRoot ? dirDistribution().find((x) => x.name === d.name) : null;
  return `<div class="dir ${esc(d.status)}" data-id="${esc(d.id)}">
    <div class="dh"><input class="nm" value="${esc(d.name)}" placeholder="Tên định hướng" />
      <select class="inl st">${["active", "paused", "archived"].map((s) => `<option value="${s}" ${d.status === s ? "selected" : ""}>${STATUS_VI[s]}</option>`).join("")}</select>
      <label class="small muted" title="Tỉ lệ nhắm tới, chỉ để tham khảo">nhắm <input class="inl sh" type="number" min="0" max="100" value="${Number(d.share) || 0}" style="width:58px" />%</label>
      ${dist ? `<span class="small muted" title="Tỉ lệ thực tế trong bài đã duyệt/đăng">thực tế ${dist.actual}%</span>` : ""}
      ${d.temporary ? '<span class="badge suggested">thử tạm</span>' : ""}
      <button class="b s" data-d="more" title="Chi tiết">⋯</button>${isRoot ? '<button class="b s" data-d="child">＋ con</button>' : ""}<button class="b s" data-d="del" title="Xoá">✕</button></div>
    <div class="more" hidden>
      <div><label>Mô tả</label><input class="ds" value="${esc(d.description)}" /></div>
      <div><label>Từ khoá / chủ đề liên quan</label><input class="kw" value="${esc(d.keywords)}" /></div>
      <div><label>Tránh trong hướng này</label><input class="ex" value="${esc(d.exclude)}" /></div>
      <div><label>Kiến thức cá nhân liên quan</label><input class="kn2" value="${esc(d.knowledge || "")}" /></div>
      <div><label>Giọng ưa thích</label><input class="sy" value="${esc(d.styles)}" placeholder="vd: hài hước, thực tế" /></div>
      <div><label>Dạng bài ưa thích</label><input class="fm" value="${esc(d.formats)}" placeholder="vd: thread, câu hỏi" /></div>
      <div><label>Mức quan tâm (1–5)</label><input class="in" type="number" min="1" max="5" value="${Number(d.interest) || 3}" /></div>
      <div><label>Mức am hiểu (1–5)</label><input class="xp" type="number" min="1" max="5" value="${Number(d.expertise) || 3}" /></div>
      <div><label class="chk"><input type="checkbox" class="tp" ${d.temporary ? "checked" : ""} /> Chỉ thử tạm thời</label></div>
    </div>
    ${kids.length ? `<div class="kids">${kids.map((c) => dirHtml(c, false)).join("")}</div>` : ""}
  </div>`;
}
function dirSumText() {
  const roots = dirDraft.filter((d) => !d.parent_id || !dirDraft.some((p) => p.id === d.parent_id));
  const sum = roots.filter((r) => r.status === "active").reduce((a, r) => a + (Number(r.share) || 0), 0);
  $("#dirSum").textContent = `Tổng tỉ lệ nhắm (hướng chính): ${sum}%${dirDirty ? " · có thay đổi chưa lưu" : ""}`;
}
function drawDirTree() {
  const roots = dirDraft.filter((d) => !d.parent_id || !dirDraft.some((p) => p.id === d.parent_id));
  const box = $("#dirTree");
  box.innerHTML = roots.map((r) => dirHtml(r, true)).join("") || '<div class="empty">Chưa có định hướng nào.</div>';
  dirSumText();
  box.oninput = () => {
    dirDirty = true;
    readDirs();
    dirSumText();
  };
  box.onclick = (e) => {
    const b = e.target.closest("[data-d]");
    if (!b) return;
    const el = b.closest(".dir");
    const id = el.dataset.id;
    if (b.dataset.d === "more") return ($(":scope > .more", el).hidden = !$(":scope > .more", el).hidden);
    readDirs();
    if (b.dataset.d === "child") dirDraft.push(newDir(id));
    if (b.dataset.d === "del") {
      if (!confirm('Xoá định hướng này? (Hướng con sẽ thành hướng chính. Muốn giữ lại để xem sau thì chọn "Lưu trữ".)')) return;
      dirDraft = dirDraft.filter((d) => d.id !== id).map((d) => (d.parent_id === id ? { ...d, parent_id: null } : d));
    }
    dirDirty = true;
    drawDirTree();
  };
}
const newDir = (parent_id = null) => ({ id: crypto.randomUUID(), name: "", description: "", parent_id, keywords: "", exclude: "", interest: 3, expertise: 3, formats: "", styles: "", share: 0, status: "active", temporary: false, knowledge: "", sources: [], origin: "user", created_at: Date.now() });
function readDirs() {
  $$("#dirTree .dir").forEach((el) => {
    const d = dirDraft.find((x) => x.id === el.dataset.id);
    if (!d) return;
    const v = (c) => $(`:scope > .more .${c}`, el)?.value ?? "";
    d.name = $(":scope > .dh .nm", el).value.trim();
    d.status = $(":scope > .dh .st", el).value;
    d.share = Number($(":scope > .dh .sh", el).value) || 0;
    Object.assign(d, { description: v("ds"), keywords: v("kw"), exclude: v("ex"), knowledge: v("kn2"), styles: v("sy"), formats: v("fm"), interest: Number(v("in")) || 3, expertise: Number(v("xp")) || 3, temporary: !!$(":scope > .more .tp", el)?.checked });
  });
}
$("#addRootDir").onclick = () => {
  readDirs();
  dirDraft.push(newDir());
  dirDirty = true;
  drawDirTree();
  $(".nm", $$("#dirTree > .dir").pop())?.focus();
};
$("#saveDirs").onclick = async () => {
  readDirs();
  const clean = dirDraft.filter((d) => d.name);
  const sugg = S.directions.filter((d) => d.status === "suggested");
  const r = await send({ type: "studio-save", name: "directions", value: [...clean, ...sugg] });
  if (!r.ok) return toast(`Lỗi: ${r.error}`);
  dirDirty = false;
  dirDraft = null;
  discoverFormBuilt = false;
  toast("Đã lưu định hướng");
};

// ---------- Nguồn dữ liệu ----------
function renderSources(force) {
  if (!force && (editing || !touched("sources", "snaps"))) return;
  const box = $("#sourceCards");
  box.innerHTML = "";
  for (const [k, ad] of Object.entries(M.adapters || {})) {
    const src = S.sources[k] || { enabled: false };
    const sn = S.snaps[k];
    const el = document.createElement("div");
    el.className = "card";
    let cfg = "";
    if (k === "weather")
      cfg = `<label class="f">Thành phố</label><div class="row"><input class="city" style="flex:1" /><button class="b s" data-a="geo">Tìm</button><button class="b s" data-a="gps" title="Hỏi vị trí của trình duyệt">📍</button></div>
        <div class="note">${src.label ? `Đang dùng: ${esc(src.label)} (${Number(src.lat).toFixed(2)}, ${Number(src.lon).toFixed(2)})` : "Chưa có toạ độ"}</div>`;
    if (k === "news") cfg = `<label class="f">Nguồn RSS / Atom <small>Mỗi dòng một link</small></label><textarea class="feeds" rows="3"></textarea>`;
    if (k === "hn") cfg = `<label class="f">Điểm tối thiểu</label><input class="minp" type="number" min="0" />`;
    if (k === "github") cfg = `<label class="f">Ngôn ngữ lập trình <small>Để trống = mọi ngôn ngữ</small></label><input class="lang" placeholder="vd: python" />`;
    if (k === "reddit") cfg = `<label class="f">Subreddit <small>Cách nhau bằng dấu phẩy</small></label><input class="subs" />`;
    const filt = ["news", "hn", "github", "reddit"].includes(k)
      ? `<div class="two"><div><label class="f">Chỉ lấy mục có từ</label><input class="kw" placeholder="để trống = tất cả" /></div><div><label class="f">Bỏ mục có từ</label><input class="exw" /></div></div>
         <label class="f">Tối đa số mục</label><input class="lim" type="number" min="3" max="50" style="width:90px" />`
      : "";
    const h = sn?.health;
    const items = sn?.items || [];
    el.innerHTML = `
      <div class="row"><h3 style="margin:0">${esc(ad.name)}</h3><span class="badge">${esc(M.groups?.[ad.group] || ad.group)}</span><span class="sp"></span>
        <label class="chk small"><input type="checkbox" class="en" ${src.enabled ? "checked" : ""} /> Bật</label></div>
      <div class="note">${esc(ad.desc)}</div>
      ${cfg}${filt}
      ${k !== "weather" && (cfg || filt) ? '<button class="b s" data-a="save" style="margin-top:8px">Lưu cấu hình</button>' : ""}
      <div class="small" style="margin-top:8px">${sn?.error ? `<div class="err">Lỗi: ${esc(sn.error)}</div>` : ""}${items.length ? `${items.length} mục:<br>${items.slice(0, 3).map((n) => `• ${esc(String(n.title).slice(0, 110))}`).join("<br>")}` : sn?.error ? "" : '<span class="muted">Chưa lấy dữ liệu</span>'}</div>
      <div class="src">${h ? (h.ok ? `🟢 Ổn · lấy ${ago(h.at)} · ${h.count} mục` : `🔴 Lỗi ${ago(h.at)}`) : ""}${sn && !sn.error ? ` · hết hạn ${fmtTime(sn.expires_at)} · tin cậy ${esc(sn.reliability)}` : ""}</div>
      <button class="b s" data-a="test" style="margin-top:8px">Thử kết nối</button>`;
    const set = (sel, v) => $(sel, el) && ($(sel, el).value = v ?? "");
    set(".city", src.city || S.profile.city || "");
    set(".feeds", (src.feeds || []).join("\n"));
    set(".minp", src.min_points);
    set(".lang", src.language);
    set(".subs", src.subs);
    set(".kw", src.keywords);
    set(".exw", src.exclude);
    set(".lim", src.limit);
    const saveSrc = (patch) => send({ type: "studio-save", name: "sources", value: { ...S.sources, [k]: { ...src, ...patch } } }).then((r) => (r.ok ? true : (toast(`Lỗi: ${r.error}`), false)));
    $(".en", el).onchange = (e) => saveSrc({ enabled: e.target.checked }).then(() => (discoverFormBuilt = false));
    el.addEventListener("click", async (e) => {
      const b = e.target.closest("button[data-a]");
      if (!b) return;
      const a = b.dataset.a;
      if (a === "test") {
        b.textContent = "Đang thử...";
        const r = await send({ type: "studio-collect", only: [k] });
        toast(!r.ok ? `Lỗi: ${r.error}` : r.errors?.[k] ? `Lỗi: ${r.errors[k]}` : "Kết nối được ✓");
        renderSources(true);
      } else if (a === "geo") {
        const city = $(".city", el).value.trim();
        const r = await send({ type: "studio-geocode", city });
        if (!r.ok) return toast(r.error);
        await saveSrc({ city, lat: r.lat, lon: r.lon, label: r.label, manual: false });
        toast(`Đã chọn ${r.label}`);
      } else if (a === "gps") {
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            const lat = Math.round(pos.coords.latitude * 100) / 100; // làm tròn ~1km
            const lon = Math.round(pos.coords.longitude * 100) / 100;
            await saveSrc({ lat, lon, label: "Vị trí hiện tại", manual: true });
            toast("Đã dùng vị trí hiện tại (làm tròn ~1km)");
          },
          (err) => toast(`Không lấy được vị trí: ${err.message}`),
          { timeout: 15000 }
        );
      } else if (a === "save") {
        const patch = {};
        if ($(".feeds", el)) {
          const feeds = $(".feeds", el).value.split(/\s+/).map((x) => x.trim()).filter((x) => /^https?:\/\//.test(x));
          const origins = [...new Set(feeds.map((f) => `${new URL(f).origin}/*`))];
          if (origins.length && !(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins }).catch(() => false))) return toast("Cần cho phép extension đọc các trang RSS mới");
          patch.feeds = feeds;
        }
        if ($(".minp", el)) patch.min_points = Number($(".minp", el).value) || 0;
        if ($(".lang", el)) patch.language = $(".lang", el).value.trim();
        if ($(".subs", el)) patch.subs = $(".subs", el).value.trim();
        if ($(".kw", el)) Object.assign(patch, { keywords: $(".kw", el).value.trim(), exclude: $(".exw", el).value.trim(), limit: Number($(".lim", el).value) || 20 });
        if (await saveSrc(patch)) toast("Đã lưu");
      }
    });
    box.appendChild(el);
  }
  const x = document.createElement("div");
  x.className = "card";
  x.innerHTML = `<h3>𝕏 X / Twitter Trends</h3><div class="note">Chưa có: X không có API xu hướng miễn phí. Khi có quyền truy cập API, đây sẽ là một adapter mới mà không cần sửa bộ khám phá.</div>`;
  box.appendChild(x);
}

// ---------- AI & chi phí ----------
function renderAi(force) {
  if (!force && (editing || !touched("config", "usage", "jobs", "sessions"))) return;
  const c = S.config;
  $("#routingCard").innerHTML = `<h3>🧭 Định tuyến theo loại việc</h3>
    <p class="note">"Tự chọn" = Groq → Gemini → Claude → Ollama. Bên nào lỗi / hết lượt thì tự chuyển bên kế tiếp, lỗi tạm thời được thử lại 1 lần. Ollama trên máy hợp với gợi ý bình luận hơn là khám phá nội dung.</p>
    ${Object.entries(c.routing || {}).map(([t, v]) => `<div class="row" style="margin:6px 0"><span style="width:140px">${esc(TASK_VI[t] || t)}</span><select class="inl rt" data-t="${t}" style="flex:1"><option value="auto">Tự chọn</option>${Object.entries(PROVIDERS).map(([id, n]) => `<option value="${id}" ${v === id ? "selected" : ""} ${providerReady(id) ? "" : "disabled"}>${esc(n)}${providerReady(id) ? "" : " (chưa cấu hình)"}</option>`).join("")}</select></div>`).join("")}
    <div class="note">Phiên bản prompt: ${Object.entries(M.prompt_versions || {}).map(([k, v]) => `${esc(TASK_VI[k] || k)} ${esc(v)}`).join(" · ")}</div>`;
  $$("#routingCard .rt").forEach((s) => (s.onchange = () => saveConfig({ routing: { ...c.routing, [s.dataset.t]: s.value } })));
  const cds = AIS.cooldowns || {};
  $("#providerCard").innerHTML = `<h3>🔌 Nhà cung cấp</h3>
    <table><tbody>${Object.entries(PROVIDERS).map(([id, n]) => {
      const cd = Object.entries(cds).find(([k, v]) => k.startsWith(id) && v.until > Date.now());
      return `<tr><td><b>${esc(n)}</b><div class="muted small">${esc(providerModel(id) || "")}</div></td><td>${providerReady(id) ? "🟢 có" : "⚪ chưa cấu hình"}${cd ? `<div class="warnbox">⏸ nghỉ tới ${fmtTime(cd[1].until)}: ${esc(cd[1].reason)}</div>` : ""}</td><td class="num">${providerReady(id) ? `<button class="b s" data-test="${id}">Thử</button>` : ""}</td></tr>`;
    }).join("")}</tbody></table>
    <div class="note" style="margin-top:6px">Điền key / chọn model ở <a href="options.html#ai" target="_blank">Cài đặt extension</a>. Key chỉ nằm trên máy này và không có trong file xuất dữ liệu.</div>`;
  $$("#providerCard [data-test]").forEach((b) =>
    (b.onclick = async () => {
      b.textContent = "...";
      const r = await send({ type: "studio-test-ai", provider: b.dataset.test });
      b.textContent = "Thử";
      toast(r.ok ? `OK: ${r.ai} (${r.ms}ms)` : `Lỗi: ${r.error}`);
    })
  );

  const U = S.usage;
  const agg = (keyFn) => {
    const m = {};
    U.forEach((u) => {
      const a = (m[keyFn(u)] = m[keyFn(u)] || { n: 0, ok: 0, ms: 0, tin: 0, tout: 0, cost: 0, fb: 0 });
      a.n++;
      if (u.ok) a.ok++;
      a.ms += u.ms || 0;
      a.tin += u.est_in || 0;
      a.tout += u.est_out || 0;
      a.cost += usageCost(u);
      if (u.fallback) a.fb++;
    });
    return Object.entries(m).sort((a, b) => b[1].n - a[1].n);
  };
  const aggTable = (rows, label) => `<div class="table-wrap"><table><thead><tr><th>${label}</th><th class="num">Lần</th><th class="num">OK</th><th class="num">TB</th><th class="num">Token vào/ra</th><th class="num">Chi phí</th></tr></thead><tbody>${rows.map(([k, a]) => `<tr><td>${esc(k)}${a.fb ? `<div class="muted small">${a.fb} lần là bên dự phòng</div>` : ""}</td><td class="num">${a.n}</td><td class="num">${pct(a.ok, a.n)}</td><td class="num">${(a.ms / a.n / 1000).toFixed(1)}s</td><td class="num">${Math.round(a.tin / 1000)}k / ${Math.round(a.tout / 1000)}k</td><td class="num">${usd(a.cost)}</td></tr>`).join("") || '<tr><td colspan="6" class="empty">Chưa có</td></tr>'}</tbody></table></div>`;
  const sessCost = S.sessions.slice(0, 10).map((s) => {
    const us = U.filter((u) => u.session_id === s.id);
    return `<tr><td>${fmtTime(s.created_at)} · ${esc(M.entries?.[s.entry?.type || "discover"] || "")}</td><td class="num">${us.length}</td><td class="num">${Math.round(us.reduce((a, u) => a + (u.est_in || 0) + (u.est_out || 0), 0) / 1000)}k</td><td class="num">${usd(us.reduce((a, u) => a + usageCost(u), 0))}</td></tr>`;
  });
  $("#usageCard").innerHTML = `<h3>📊 Mức dùng AI (${U.length} lần gọi, giữ 90 ngày)</h3>
    <p class="note">Token là ước lượng theo độ dài chữ. Bản miễn phí có thể đổi hạn mức bất cứ lúc nào: đừng coi là không giới hạn.</p>
    <div class="cols"><div><div class="lbl">Theo AI</div>${aggTable(agg((u) => `${u.provider} · ${u.model}`), "AI")}</div><div><div class="lbl">Theo loại việc</div>${aggTable(agg((u) => TASK_VI[u.task] || u.task), "Việc")}</div></div>
    <div class="cols" style="margin-top:12px"><div><div class="lbl">Chi phí theo phiên khám phá</div><table><thead><tr><th>Phiên</th><th class="num">Lần gọi</th><th class="num">Token</th><th class="num">Chi phí</th></tr></thead><tbody>${sessCost.join("") || '<tr><td colspan="4" class="empty">Chưa có</td></tr>'}</tbody></table></div>
      <div><div class="lbl">Giá tham khảo (USD / 1 triệu token, tự sửa)</div><table><tbody>${Object.entries(c.prices || {}).map(([id, p]) => `<tr><td>${esc(PROVIDERS[id] || id)}</td><td>vào <input class="inl pin" data-id="${id}" type="number" step="0.01" min="0" value="${p.in}" style="width:80px" /></td><td>ra <input class="inl pout" data-id="${id}" type="number" step="0.01" min="0" value="${p.out}" style="width:80px" /></td></tr>`).join("")}</tbody></table></div></div>
    <details style="margin-top:12px"><summary>40 lần gọi gần nhất</summary><div class="table-wrap"><table><thead><tr><th>Lúc</th><th>Việc</th><th>AI</th><th>Kết quả</th><th class="num">Thời gian</th><th class="num">Token</th></tr></thead><tbody>${U.slice(0, 40).map((u) => `<tr><td>${fmtTime(u.at)}</td><td>${esc(TASK_VI[u.task] || u.task)}${u.label ? `<div class="muted small">${esc(u.label)}</div>` : ""}</td><td>${esc(u.provider)} · ${esc(u.model)}${u.fallback ? ' <span class="badge">dự phòng</span>' : ""}${u.retry ? ' <span class="badge">thử lại</span>' : ""}</td><td>${u.ok ? "✓" : `<span class="err">${esc(u.error || "lỗi")}</span>`}</td><td class="num">${((u.ms || 0) / 1000).toFixed(1)}s</td><td class="num">${u.est_in || 0}/${u.est_out || 0}</td></tr>`).join("")}</tbody></table></div></details>`;
  $("#usageCard").onchange = (e) => {
    if (!e.target.matches(".pin, .pout")) return;
    const prices = clone(c.prices);
    $$("#usageCard .pin").forEach((x) => (prices[x.dataset.id].in = Number(x.value) || 0));
    $$("#usageCard .pout").forEach((x) => (prices[x.dataset.id].out = Number(x.value) || 0));
    saveConfig({ prices });
  };

  const wrow = (key, title, labels) => `<div><div class="lbl">${title}</div>${Object.entries(c[key] || {}).map(([k, v]) => `<div class="row" style="margin:3px 0"><span style="flex:1" class="small">${esc(labels[k] || k)}</span><input class="inl w" data-g="${key}" data-k="${k}" type="number" min="0" max="100" value="${v}" style="width:70px" /></div>`).join("")}</div>`;
  $("#weightsCard").innerHTML = `<h3>⚖ Trọng số chấm điểm</h3><p class="note">Điểm tổng = trung bình có trọng số của các điểm thành phần. Đặt 0 để bỏ một tiêu chí. Điểm cao không đảm bảo bài sẽ viral.</p>
    <div class="cols3">${wrow("opp_weights", "Cơ hội", OPP_SC)}${wrow("idea_weights", "Ý tưởng", IDEA_SC)}${wrow("critic_weights", "Biên tập bản nháp", M.dims || {})}</div>`;
  $("#weightsCard").onchange = (e) => {
    if (!e.target.classList.contains("w")) return;
    const g = e.target.dataset.g;
    saveConfig({ [g]: { ...c[g], [e.target.dataset.k]: Number(e.target.value) || 0 } });
  };
  renderJobs();
}
async function saveConfig(patch) {
  const r = await send({ type: "studio-save", name: "config", value: { ...S.config, ...patch } });
  toast(r.ok ? "Đã lưu" : `Lỗi: ${r.error}`);
}
function renderJobs() {
  const rows = S.jobs.map((j) => {
    const dur = j.completed_at ? `${Math.round((j.completed_at - j.started_at) / 1000)}s` : "";
    const m = j.metadata || {};
    const result =
      j.status === "Succeeded"
        ? j.job_type === "discover"
          ? `${m.opportunities || 0} cơ hội, ${m.ideas || 0} ý tưởng${m.ai ? ` · ${esc(m.ai)}` : ""}${m.dropped?.length ? `<div class="note">Bỏ vì trùng: ${esc(m.dropped.join("; "))}</div>` : ""}`
          : `${m.posts || 0} bản nháp, ${m.images || 0} ảnh · ${esc(m.idea || "")}`
        : esc(m.step || m.note || "");
    return `<tr><td>${fmtTime(j.started_at)}</td><td>${esc(j.label || j.job_type)}<div class="muted small">${esc({ manual: "bấm tay", schedule: "theo lịch", retry: "chạy lại" }[j.trigger] || j.trigger)}</div></td>
      <td>${badge(j.status)}</td><td>${result}${j.error_message ? `<div class="${j.status === "Succeeded" ? "warnbox" : "err"}">${esc(j.error_message)}</div>` : ""}</td><td class="num">${dur}</td></tr>`;
  });
  $("#jobRows").innerHTML = rows.join("") || '<tr><td colspan="5" class="empty">Chưa chạy lần nào</td></tr>';
}

// ---------- Cài đặt ----------
function renderSettings(force) {
  if (!force && (editing || !touched("config"))) return;
  const c = S.config;
  const sd = c.session_defaults || {};
  $("#setGeneral").innerHTML = `<h3>⚙ Chung</h3>
    <label class="f">Nền tảng mặc định</label><select id="sPlatform">${Object.entries(M.platforms || {}).map(([k, v]) => `<option value="${k}" ${k === c.platform ? "selected" : ""}>${esc(v.name)} (tối đa ${v.limit} ký tự)</option>`).join("")}</select>
    <div class="lbl" style="margin-top:14px">Mặc định cho phiên khám phá</div>
    <div class="two">
      <div><label class="f">Độ sâu</label><select id="sDepth"><option value="quick">Nhanh</option><option value="normal">Vừa</option><option value="deep">Sâu</option></select></div>
      <div><label class="f">Thời gian của tin</label><select id="sHours"><option value="24">24 giờ</option><option value="72">3 ngày</option><option value="168">7 ngày</option><option value="0">Không giới hạn</option></select></div>
      <div><label class="f">Số cơ hội</label><input id="sOpps" type="number" min="2" max="10" /></div>
      <div><label class="f">Số ý tưởng</label><input id="sIdeas" type="number" min="2" max="12" /></div>
    </div>
    <div class="lbl" style="margin-top:14px">Ảnh</div>
    <label class="chk" style="margin-top:6px"><input id="sImgAuto" type="checkbox" /> Tự vẽ ảnh khi viết nháp (chỉ cho bản AI thấy đáng có ảnh)</label>
    <label class="f">Phong cách ảnh</label><input id="sImgStyle" />
    <label class="f">Khung ảnh</label><select id="sImgAspect"><option value="1:1">1:1 vuông</option><option value="4:5">4:5 dọc</option><option value="16:9">16:9 ngang</option></select>
    <p class="note">Ảnh AI vẽ bằng Pollinations (miễn phí, ~30 giây/ảnh, có dấu "pollinations.ai"). Mỗi bài còn có Ảnh chữ, Tìm ảnh (Openverse, có ghi nguồn) và Tải ảnh lên.</p>
    <div class="lbl" style="margin-top:14px">Khám phá theo lịch (tuỳ chọn)</div>
    <label class="chk" style="margin-top:6px"><input id="sSched" type="checkbox" /> Tự khám phá vào các giờ (chỉ tạo cơ hội + ý tưởng, không viết bài, không đăng)</label>
    <input id="sTimes" placeholder="07:00, 17:00" style="margin-top:6px" />
    <p class="note">Mặc định tắt: Studio chạy khi bạn bấm. Chrome phải đang mở. Phiên nào ngữ cảnh không đổi so với phiên trước thì tự bỏ qua.</p>
    <div class="row" style="margin-top:10px"><button class="b p" id="sSave">Lưu cài đặt</button></div>`;
  $("#sDepth").value = sd.depth || "normal";
  $("#sHours").value = String(sd.hours ?? 24);
  $("#sOpps").value = sd.opportunities || 5;
  $("#sIdeas").value = sd.ideas || 6;
  $("#sImgAuto").checked = !!c.image_auto;
  $("#sImgStyle").value = c.image_style || "";
  $("#sImgAspect").value = c.image_aspect || "1:1";
  $("#sSched").checked = !!c.schedule_enabled;
  $("#sTimes").value = (c.schedule_times || []).join(", ");
  $("#sSave").onclick = async () => {
    await saveConfig({
      platform: $("#sPlatform").value,
      session_defaults: { depth: $("#sDepth").value, hours: Number($("#sHours").value), opportunities: Number($("#sOpps").value) || 5, ideas: Number($("#sIdeas").value) || 6 },
      image_auto: $("#sImgAuto").checked, image_style: $("#sImgStyle").value.trim(), image_aspect: $("#sImgAspect").value,
      schedule_enabled: $("#sSched").checked,
      schedule_times: $("#sTimes").value.split(/[,\s]+/).filter((x) => /^\d{1,2}:\d{2}$/.test(x)).map((x) => x.padStart(5, "0"))
    });
    discoverFormBuilt = false;
  };
  $("#setData").innerHTML = `<h3>🗄 Dữ liệu của bạn</h3>
    <p class="note">Mọi thứ của Studio nằm trong bộ nhớ của Chrome trên máy này. Chỉ phần chữ cần thiết được gửi tới AI bạn chọn khi chạy.</p>
    <label class="chk"><input type="checkbox" id="exImg" /> Kèm ảnh (file sẽ nặng)</label>
    <div class="row" style="margin-top:8px"><button class="b" id="btnExport">⬇ Xuất dữ liệu (JSON)</button><button class="b" id="btnImport">⬆ Nhập từ file</button><input type="file" id="importFile" accept="application/json" hidden /></div>
    <p class="note">File xuất có hồ sơ, kiến thức, định hướng, nguồn, cơ hội, ý tưởng, bài, phản hồi, nhật ký AI. Không có API key.</p>
    <div class="row" style="margin-top:14px"><button class="b" id="btnPrune">🧹 Dọn thứ cũ hơn 30 ngày</button><button class="b bad" id="btnWipe">Xoá toàn bộ dữ liệu Studio</button></div>
    <p class="note">Dọn: giữ lại bài đã duyệt / đăng / lưu và các ý tưởng, cơ hội gắn với chúng.</p>`;
  $("#btnExport").onclick = exportData;
  $("#btnImport").onclick = () => $("#importFile").click();
  $("#importFile").onchange = importData;
  $("#btnPrune").onclick = async () => {
    const r = await send({ type: "studio-prune" });
    toast(r.ok ? "Đã dọn" : `Lỗi: ${r.error}`);
  };
  $("#btnWipe").onclick = async () => {
    if (!confirm("Xoá TOÀN BỘ dữ liệu Content Studio (hồ sơ, kiến thức, ý tưởng, bài, ảnh...)? Không hoàn tác được. Nên Xuất dữ liệu trước.")) return;
    if (prompt("Gõ XOA để xác nhận") !== "XOA") return toast("Đã huỷ");
    const r = await send({ type: "studio-wipe" });
    toast(r.ok ? `Đã xoá ${r.removed} mục` : `Lỗi: ${r.error}`);
    if (r.ok) setTimeout(() => location.reload(), 800);
  };
}
async function exportData() {
  const all = await chrome.storage.local.get(null);
  const withImg = $("#exImg").checked;
  const data = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith("studio") && (withImg || !k.startsWith("studioImg:"))));
  const blob = new Blob([JSON.stringify({ app: "content-studio", version: 2, exported_at: new Date().toISOString(), data }, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `content-studio-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importData(e) {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.app !== "content-studio" || !j.data) throw new Error("Không phải file xuất của Content Studio");
    const data = Object.fromEntries(Object.entries(j.data).filter(([k]) => k.startsWith("studio")));
    if ((await send({ type: "studio-busy" })).busy) throw new Error("Đang có việc chạy, đợi xong đã");
    if (!confirm(`Nhập ${Object.keys(data).length} mục? Dữ liệu cùng loại hiện có sẽ bị thay thế.`)) return;
    await chrome.storage.local.set(data);
    toast("Đã nhập dữ liệu");
    setTimeout(() => location.reload(), 800);
  } catch (err) {
    toast(`Lỗi: ${err.message}`);
  }
}

// ---------- Khởi động ----------
(async () => {
  await load();
  let start = "dash";
  try { start = localStorage.getItem("studioTab") || "dash"; } catch (_) {}
  showTab($(`#nav [data-tab="${start}"]`) ? start : "dash");
  // Lần đầu mở: lấy ngữ cảnh luôn cho có cái xem.
  if (!S.snaps.weather && !S.snaps.news) $("#btnCollect").click();
})();
