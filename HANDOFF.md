# HANDOFF — X Content Automation Extension V2 (`x_rep`)

- **Ngày tạo:** 2026-11-29
- **Nhánh Git:** `feature/content-studio` (HEAD `93a4407`, theo dõi `origin/feature/content-studio`, chưa stage/commit)
- **Nguồn phiên Codex mới nhất của dự án:** `C:\Users\NguyenDuy\.codex\sessions\2026\11\29\rollout-2026-11-29T12-27-40-01a225c5-f800-7911-a483-842c9749be60.jsonl`
  - **Lưu ý phân biệt session chính vs subagent:** File `rollout-2026-11-29T12-32-26-01a225ca-5299-7392-b2cc-47892e242ec0.jsonl` có `mtime` tệp mới hơn trên NTFS nhưng là subagent `architect` (`parent_thread_id = 01a225c5-f800-7911-a483-842c9749be60`) chạy ở Phase 0. File `12-27-40` mới là phiên chính (`parent_thread_id = null`), hoạt động tới `2026-11-29T07:14:41Z` (`14:14:41 +07:00`), gồm **941 dòng JSONL** (`response_item`: 477, `event_msg`: 274, `token_usage_record`: 169, `session_meta`: 7, `turn_context`: 7, `world_state`: 4, `inter_agent_communication_metadata`: 3), trong đó có **7 tin nhắn text của user** (`event_msg.user_message` kèm 5 brief đính kèm) và **24 tin nhắn text của assistant** (`event_msg.agent_message`).

---

## 1. Mục tiêu chính và tiến độ đã hoàn thành

### Mục tiêu chính
Xây dựng luồng sản xuất nội dung tuần **Workflow A: Generate → Review → Schedule** (mục tiêu tài khoản `@MrdDailyX`) trực tiếp trên extension Chrome/Brave Manifest V3 hiện có (không tách thành app độc lập):
1. Lập kế hoạch tuần 7 ngày, tối thiểu 10 bài/ngày (mặc định 70 bài/tuần) theo tỉ lệ cố định **50% Relatable + Honest / 30% Food & Everyday Life + Humor / 20% Mindset + Strong Question**.
2. Sinh prompt và nhập bài viết tiếng Việt thủ công từ **ChatGPT Web** (không tự động scrape).
3. Quản lý hàng chờ tạo ảnh và nhập ảnh thủ công từ **Gemini Web** (không tự động scrape), khớp đúng ID bài và phiên bản văn bản.
4. Duyệt từng bài/nhiều bài trên **Review Board** với cơ chế phê duyệt gắn chặt phiên bản (version-bound approval).
5. Lập lịch 7 ngày và xuất bản tuân thủ nền tảng (bàn giao thủ công sang X native scheduler cho MVP; X API chính thức là tùy chọn sau khi có quyền truy cập và xác nhận của owner).

### Tiến độ theo từng Phase

| Phase | Phạm vi | Trạng thái | Kết quả chính đã đạt |
|---|---|---|---|
| **Phase 0 — Repository Audit** | Giải nén spec V2, kiểm toán mã nguồn hiện có, lập lộ trình & ma trận vấn đề | **Hoàn thành** | Giải nén và đối chiếu SHA-256 đủ 10 file Markdown trong `specs/v1/X_Content_Automation_Extension_Spec_V2/`. Lập báo cáo kiểm toán, xác định các khoảng trống V2 và xung đột release gate (`AT-070`). |
| **Phase 1 — Weekly Job & Planner** | Tạo việc tuần, lịch 7 ngày, tính quota 50/30/20, xoay chủ đề, ID ổn định, lưu IndexedDB | **Hoàn thành** | Thêm tab **Content Studio → Kế hoạch tuần**, `weekly-planner.mjs`, `weekly-store.mjs` (DB v1), `tests/weekly-planner.test.mjs`. Hỗ trợ mặc định 7×10 (35/21/14) và nâng chỉ tiêu (vd 7×11 = 77 → 39/23/15), phát hiện trùng tài khoản/tuần trong transaction. |
| **Phase 2 — ChatGPT Prompt & Text Import** | Master prompt + 7 daily prompts, chọn/xác nhận personal context, dán & kiểm tra JSON, revision | **Hoàn thành** | Thêm `weekly-text.mjs`, nâng cấp IndexedDB v1→v2 (`weeklyTextImports`, `weeklyPostRevisions`), cập nhật `studio.html`/`studio.js` và `tests/weekly-text.test.mjs`. Hỗ trợ xem trước, cảnh báo chất lượng/trùng lặp/dữ kiện cá nhân, lưu raw import khi lỗi, replay an toàn và bảo vệ stale preview. |
| **Phase 3 — Gemini Image Workflow** | Hàng chờ ảnh theo bài, copy prompt/mở Gemini, xác thực & lưu Blob ảnh, lịch sử ảnh, ngoại lệ không ảnh | **Hoàn thành** (+ bảo trì test hồi quy) | Thêm `weekly-assets.mjs`, nâng cấp IndexedDB v2→v3 (`weeklyAssets`), cập nhật UI **Hàng chờ ảnh Gemini** và `tests/weekly-assets.test.mjs`. Đã hoàn tất bước bảo trì test Phase 2 (`tests/weekly-text.test.mjs`) trỏ vào hằng số version DB. |
| **Phase 4 — Review & Approval** | Bảng duyệt 7 ngày, chỉnh sửa/khôi phục text, duyệt đơn/chọn nhiều, từ chối/hoãn/mở lại, vô hiệu hóa duyệt khi sửa | **Hoàn thành** | Thêm `weekly-review.mjs`, nâng cấp IndexedDB v3→v4 (`weeklyApprovals`, `weeklyReviewEvents`), cập nhật UI **Bảng duyệt** và `tests/weekly-review.test.mjs`. Cung cấp hàm guard dùng lại cho Phase 5: `store.checkPostApproval()` và `assertPostApprovedForCurrentSnapshot()`. |
| **Phase 5 — Scheduling & Publishing** | Lịch 7 ngày, xác nhận lịch, bàn giao thủ công X native scheduler (MVP), tùy chọn Official X API | **Chưa bắt đầu** | Đang chờ quyết định của owner về ranh giới release (`AT-070` / code legacy X) và phạm vi Phase 5. |
| **Phase 6 — Performance Tracking** | Theo dõi views, replies, likes, tỉ lệ `replies / likes` | **Chưa bắt đầu** | Đang chờ chốt nguồn dữ liệu và công thức metric (`OD-008`). |

### Trạng thái kiểm chứng thực tế tại thời điểm bàn giao
- **Đã chạy trực tiếp khi lập bàn giao:**
  - `node --test tests/weekly-planner.test.mjs tests/weekly-text.test.mjs tests/weekly-assets.test.mjs tests/weekly-review.test.mjs`: **31 passed, 0 failed, 3 skipped** (3 test bỏ qua là các test IndexedDB thật trên Brave cô lập, chỉ chạy khi đặt biến môi trường `XCS_TEST_BRAVE`).
  - `node scripts/build.mjs --check`: **PASS** (`OK: 30 files referenced, all packaged`).
  - `node --check` trên 9 file JS/MJS đã sửa/thêm mới: **PASS**.
  - `git diff --check`: **PASS** (exit code 0).
- **Theo log kiểm thử cuối cùng của phiên Codex (2026-11-29 14:14 +07:00):**
  - Chạy đủ 4 bộ test với `XCS_TEST_BRAVE` bật: **34/34 passed, 0 skipped** (Planner 9/9, Text 11/11, Assets 7/7, Review 7/7), kèm kiểm thử UI trực tiếp trên Brave cô lập cho luồng duyệt, sửa/khôi phục, ảnh cũ, batch stale, và hồi quy tính năng Studio cũ.

---

## 2. Các quyết định kiến trúc và ràng buộc đã thống nhất

### A. Quy tắc làm việc & an toàn mã nguồn (`AGENTS.md` + Git Safety)
- **Phân loại tác vụ & điều phối (`AGENTS.md`):** Chỉ dùng tối đa 2 subagent đồng thời; phân quyền sở hữu file rõ ràng (không sửa cùng một file song song); chỉ nhờ `architect` khi có quyết định kiến trúc lớn hoặc thất bại 2 lần; không tự ý gọi reviewer cho thay đổi nhỏ; **không bao giờ báo pass một bước kiểm tra nếu chưa thực sự chạy**.
- **Bảo vệ mã legacy MV3:** Đây là Chrome/Brave Manifest V3 extension (`background.js` classic service worker + `studio-core.js`, content scripts cho X/Facebook/Threads, options UI, Windows native host `com.xcs.saver`, pipeline `scripts/build.mjs`). Luôn giữ nguyên hành vi cũ trừ khi được yêu cầu rõ ràng.
- **An toàn Git:** Giữ nguyên nhánh `feature/content-studio`; **không** `git reset`, `git clean`, đổi nhánh, hủy thay đổi sẵn có của user, hay tự stage/commit khi chưa được yêu cầu; không sửa 10 file spec V2.

### B. Ràng buộc tuân thủ nền tảng (bắt buộc)
- **ChatGPT Web & Gemini Web:** Chỉ hỗ trợ thao tác thủ công của người dùng (xây prompt, Copy, mở tab, dán JSON hoặc chọn file ảnh tải về). **Cấm** content script đọc DOM, tự gửi prompt, scrape phản hồi, gọi endpoint ẩn hoặc trích xuất session/cookie.
- **X (Twitter):** Luồng V2 **không** script trang web X để đăng hoặc hẹn giờ. MVP dùng bàn giao thủ công sang X native scheduler (chỉ cho bài đã duyệt); tự động đăng chỉ được phép qua Official X API khi owner xác nhận quyền và cấu hình OAuth. Không tự động reply, like, follow, repost hay DM.
- **Tính chân thực (Authenticity):** Không bao giờ bịa đặt trải nghiệm cá nhân. Dữ liệu `imported`/`derived` của Studio cũ không được tự động tin cậy hay nâng cấp thành verified context; chỉ đưa vào prompt khi user chọn và xác nhận tường minh cho ngày đó (`personal_context_ids`).

### C. Các quyết định kiến trúc & mặc định sản phẩm đã triển khai (Phase 1–4)
1. **Kho dữ liệu tách biệt (IndexedDB):**
   - Dùng IndexedDB riêng ở extension origin: `xcs-weekly-planner`, hiện tại **`WEEKLY_DATABASE_VERSION = 4`**, gồm 8 object stores:
     - v1: `weeklyJobs` (index `accountWeek`), `weeklyDays` (index `job`), `weeklyPlanItems` (index `job`)
     - v2: `weeklyTextImports` (index `job`), `weeklyPostRevisions` (index `job`)
     - v3: `weeklyAssets` (index `job`, `hash`)
     - v4: `weeklyApprovals` (index `job`), `weeklyReviewEvents` (index `job`)
   - Lý do tách khỏi `chrome.storage.local`: dữ liệu lớn (Blob ảnh, revision, raw import), cần giao dịch atomic, và `chrome.storage.local` có thể bị content scripts truy cập mặc định (không phù hợp lưu ghi chú cá nhân hoặc OAuth token sau này).
2. **Mặc định lập kế hoạch tuần (đã được owner phê duyệt cho OD-001..003):**
   - Múi giờ: `Asia/Ho_Chi_Minh`; tuần bắt đầu **thứ Hai** (mặc định thứ Hai kế tiếp theo giờ VN).
   - Số bài/ngày: mặc định **10**, tối thiểu **10** (70 bài/tuần); cho phép tăng nhưng không cho giảm dưới 10.
   - Tỉ lệ cố định cho MVP (chỉ đọc, không cho sửa): **50% `relatable_honest` / 30% `food_everyday_humor` / 20% `mindset_question`**.
   - Thuật toán chia quota khi >10 bài/ngày: tính quota **cả tuần trước** bằng largest-remainder (thứ tự tie-break cố định: `relatable_honest` → `food_everyday_humor` → `mindset_question`), sau đó chia đều vào 7 ngày sao cho mỗi ngày đúng chỉ tiêu (vd 11/ngày = 77 bài → tuần `39 / 23 / 15`, mỗi ngày đúng 11 bài).
   - Khung giờ & giãn cách (hiện mới là planning preferences): hoạt động `07:00–22:00`, khung ưu tiên `07:00–09:00` và `11:00–13:00`, giãn cách tối thiểu `60` phút.
   - Nhận diện tài khoản: `accountLabel` do người dùng nhập tường minh (không lấy tự động handle cache dễ cũ trên trang X). Trùng tài khoản + tuần sẽ mở lại kế hoạch cũ và chỉ tạo kế hoạch riêng khi user chọn tường minh.
3. **Văn bản & kiểm tra nhập (Phase 2):**
   - ID bài ổn định dạng `<jobUUID>` + ngày + slot, cấp trước khi sinh prompt và bắt buộc khớp 1-1 khi dán JSON.
   - Parser chỉ chấp nhận 1 JSON object hợp lệ (hoặc 1 outer JSON fence), từ chối văn bản thừa xung quanh; render HTML-like text hoàn toàn thụ động (inert text).
   - Mọi bản nhập lỗi đều lưu raw response + danh sách lỗi để sửa; bản nhập hợp lệ ghi atomic; nhập lặp giống hệt ghi replay không tạo revision mới; nhập có chỉnh sửa tạo revision bất biến mới; kiểm tra stale preview chống ghi đè giữa nhiều tab.
   - Đếm ký tự theo trọng số ước lượng (**weighted estimate**); giới hạn ký tự X mặc định để trống vì chưa xác minh gói tài khoản (`OD-007`).
4. **Quy trình ảnh Gemini (Phase 3):**
   - Chỉ chấp nhận **JPEG, PNG, WebP tĩnh**; kiểm tra chữ ký file (magic bytes), cấu trúc định dạng, MIME, đuôi file, kích thước ảnh trước decode và decode thực tế trên trình duyệt.
   - Giới hạn an toàn của extension (không tuyên bố là giới hạn của X/Gemini): tối đa **8 MiB**, **8.192 px/cạnh**, **16.777.216 tổng pixel**.
   - Lưu Blob + metadata bất biến trong `weeklyAssets`; tách riêng `source` (`gemini_web_user_download` | `user_upload`) và `role` (`illustrative_ai` | `actual_user_photo` | `no_image_exception`).
   - Đổi văn bản đánh dấu ảnh cũ là `stale_image` (không tính là sẵn sàng); dùng lại ảnh trùng hash SHA-256 sang bài khác phải xác nhận lần 2; cho phép ghi nhận và đảo ngược `no_image_exception`.
5. **Bất biến phê duyệt gắn phiên bản (Phase 4 — bắt buộc cho Phase 5):**
   - Phê duyệt gắn chặt: `weeklyJobId`, `postId`, `contentRevisionId`, `imageAssetId` (hoặc `noImageExceptionId` + lý do), `imageChangeId`, `reviewChangeId`, đủ **4 xác nhận thủ công** (`text`, `image`, `warnings`, `ready`) và toàn bộ quyết định xử lý cảnh báo.
   - Cảnh báo `potential_unsupported_personal_claim` là **blocking**: chỉ qua được khi có trạng thái `grounded` kèm tuyên bố dữ kiện thật; các cảnh báo thường yêu cầu `acknowledged`.
   - Mọi thay đổi văn bản, khôi phục bản cũ, nhập lại JSON, thay/khôi phục ảnh, sửa alt text hay bật/tắt ngoại lệ ảnh đều **vô hiệu hóa phê duyệt hiện tại trong cùng transaction** và lưu dấu vết vào `weeklyReviewEvents`.
   - Duyệt theo lô (`approvePosts`) kiểm tra snapshot của toàn bộ lô; nếu bất kỳ bài nào stale/không hợp lệ, hủy toàn bộ lô và báo rõ bài cần xem lại.
   - **Điểm chặn cho Phase 5:** Không tin vào trạng thái hiển thị trên UI; mọi thao tác lập lịch/bàn giao/gửi bài ở Phase 5 phải gọi `store.checkPostApproval(weeklyJobId, postId)` (dùng `assertPostApprovedForCurrentSnapshot`).
6. **Build & Alarm Namespace:**
   - `scripts/build.mjs` dùng allowlist `FILES` và `--check` kiểm tra cả tham chiếu ES module (`import`/`export`) từ các file được đóng gói. Mọi module `.mjs` mới phải thêm vào `FILES`.
   - Nếu Phase 5 có dùng `chrome.alarms` cho hàng đợi xuất bản, **bắt buộc dùng prefix khác `studio-`** vì cấu hình discovery cũ trong `studio-core.js` xóa toàn bộ alarm có tiền tố `studio-`.

---

## 3. Danh sách file đã sửa và lỗi/vấn đề còn tồn đọng

### A. File đã sửa (tracked, chưa commit)
- **Thay đổi có sẵn của user từ trước Phase 0 (đã bảo toàn nguyên vẹn):**
  - `background.js` — cải thiện nhận diện tiếng Việt không dấu (`VN_ACCENT_RE`/`VN_PLAIN_RE`), cache key `v2` cho style Ollama, và `oneEmoji` khi chủ bài trả lời bình luận.
  - `content.js` — hiệu ứng đóng/mở bảng gợi ý mượt kiểu macOS, đặt bảng cạnh hộp trả lời nổi (`replyModalRect`/`placeBesideModal`), tái sử dụng composer modal và tự đóng bảng sau khi gửi.
  - `native/cai-dat.ps1` — hỗ trợ đăng ký nhiều extension ID cho native host + kiểm tra định dạng ID.
  - `native/com.xcs.saver.json` — đường dẫn `xcs_saver.bat` cục bộ và allowed origin `hmnkjnaniecchokakekldlmegddjbhjl`.
- **File tracked đã sửa cho V2 (Phase 1–4):**
  - `scripts/build.mjs` — bổ sung 5 module `weekly-*.mjs` vào allowlist `FILES`, thêm `tests/` vào `EXCLUDE`, mở rộng `--check` quét cả relative ES module imports (giữ nguyên phần `--check` và `fbxguide.js` có sẵn của user).
  - `studio.html` — thêm nút điều hướng & nút dashboard vào tab `Kế hoạch tuần`, form tạo kế hoạch, banner xử lý trùng, chọn kế hoạch đã lưu và các khung `#weeklyPlan`, `#weeklyText`, `#weeklyImages`, `#weeklyReview`.
  - `studio.js` (+1.240 dòng) — lazy-load các module tuần và dựng đầy đủ giao diện Phase 1 (Planner), Phase 2 (Tạo nội dung & nhập JSON), Phase 3 (Hàng chờ ảnh Gemini) và Phase 4 (Bảng duyệt).

### B. File mới tạo (untracked)
- **Production V2 modules (5 file — đã nằm trong allowlist `scripts/build.mjs`):**
  - `weekly-planner.mjs`
  - `weekly-store.mjs`
  - `weekly-text.mjs`
  - `weekly-assets.mjs`
  - `weekly-review.mjs`
- **Automated tests (4 file — đã loại khỏi gói release):**
  - `tests/weekly-planner.test.mjs`
  - `tests/weekly-text.test.mjs`
  - `tests/weekly-assets.test.mjs`
  - `tests/weekly-review.test.mjs`
- **Đặc tả V2 & cấu hình dự án (untracked):**
  - `specs/v1/X_Content_Automation_Extension_Spec_V2/` (10 file Markdown giải nén ở Phase 0 từ `specs/v1/X_Content_Automation_Extension_Spec_V2.zip`)
  - `specs/v1/X_Content_Automation_Product_Spec_V2.md`, `specs/v1/X_Content_Automation_Extension_Spec_V2.zip` (có sẵn từ trước)
  - `AGENTS.md`, `.agents/skills/test-x-schedule/SKILL.md`, `.codex/config.toml`, `.codex/agents/*.toml` (có sẵn từ trước)

### C. Lỗi hiện có & các vấn đề/rủi ro còn tồn đọng
- **Lỗi runtime / unit test hiện tại:** **Không có test fail.** (Lưu ý: chạy `node --test` mặc định không có `XCS_TEST_BRAVE` sẽ skip 3 bài test trình duyệt Brave thật — cần bật `XCS_TEST_BRAVE` để chạy đủ 34/34).
- **Vấn đề P0 chặn phát hành V2 — Xung đột Release Gate (`I-01` / `AT-070`):**
  - Gói extension hiện tại vẫn chứa đường dẫn thao tác DOM trang X cũ: Studio Fill (`studio-core.js`), Facebook→X `schedPending` (`fbsave.js` + `content.js`), và `xhook.js`.
  - Chỉ ẩn nút trong giao diện V2 không đạt cổng phát hành `AT-070`. Cần quyết định rõ từ owner: tách gói build riêng cho V2 không bao gồm các đường dẫn này, hay cho phép chỉnh/tắt các luồng X cũ.
- **Các quyết định mở còn tồn đọng (Open Decisions):**
  1. **Đóng tuần thiếu chỉ tiêu (`I-04`):** Chưa chốt điều kiện đóng ngày/tuần khi số bài đã duyệt thấp hơn target do bị từ chối/hoãn/bỏ qua.
  2. **Phase 5 — Bàn giao thủ công lên X:** Cần chốt cách ghi nhận xác nhận lịch hẹn thủ công (tài khoản, thời gian) và cách xử lý đối chiếu khi người dùng sửa bài đã hẹn giờ thủ công trên X.
  3. **Phase 5 — Tùy chọn Official X API (`OD-004`, `OD-005`, `I-07`, `I-09`):** Chưa xác nhận Developer App, OAuth 2.0 PKCE scopes (`tweet.read`, `tweet.write`, `users.read`, `media.write`, `offline.access`), credits/rate limits, chính sách lưu/thu hồi token, ngưỡng quá hạn `missed` cho alarm trễ, và luồng `needs_attention` khi worker khởi động lại giữa lúc đang gửi.
  4. **Giới hạn ký tự tài khoản X (`OD-007`):** Chưa xác minh gói tài khoản (280 ký tự chuẩn hay bài dài); hiện để trống và đếm ước lượng có trọng số.
  5. **Nguồn chiến lược gốc (`I-10`):** File rời `MrdDailyX_Content_Strategy.md` không có trong workspace; hiện dùng baseline nhúng trong 10 file spec V2.
  6. **Export/Import gói tuần (`FR-017` / `I-11`) & Phase 6 Analytics (`OD-008` / `I-12`):** Chưa chốt đặc tả gói di động và nguồn số liệu/công thức `replies / likes` (trường hợp 0 like hoặc thiếu dữ liệu).
- **Rủi ro vận hành & kiểm thử chưa phủ:**
  - `accountLabel` hiện do user tự nhập, chưa xác minh trùng khớp tài khoản X thực tế.
  - Kiểm thử live thực tế trên ChatGPT Web, Gemini Web, Facebook/Threads và Windows native host chưa nằm trong bộ test tự động.
  - Git có cảnh báo `LF will be replaced by CRLF` trên 5 file (`content.js`, `native/cai-dat.ps1`, `scripts/build.mjs`, `studio.html`, `studio.js`); toàn bộ thay đổi Phase 0–4 và thay đổi cũ của user đều đang nằm ở working tree chưa commit.

---

## 4. Bước tiếp theo cần làm ngay

1. **Xin Owner chốt các quyết định mở trước khi viết code Phase 5:**
   - **Quan trọng nhất (`I-01` / `AT-070`):** Chọn phương án đóng gói/phát hành V2 so với các đường dẫn thao tác X cũ (`Studio Fill`, `Facebook→X schedPending`, `xhook.js`).
   - **Quy tắc thiếu chỉ tiêu (`I-04`):** Có cho phép đóng tuần dưới target khi đã đánh dấu bỏ qua/từ chối rõ ràng hay bắt buộc tạo bài thay thế đúng category.
   - **Phạm vi Phase 5:** Xác nhận triển khai **MVP Manual X Native-Scheduler Handoff** trước (theo khuyến nghị trong `ROADMAP_AND_OPEN_DECISIONS.md`), và tách riêng phần Official X API cho tới khi có xác nhận `OD-004`/`OD-005`.
   - **(Tùy chọn) Checkpoint Git:** Hỏi owner có muốn commit/tách các thay đổi Phase 0–4 hiện tại trước khi bước sang Phase 5 không (không tự ý commit).

2. **Chạy lại kiểm tra baseline đầy đủ có trình duyệt Brave trước khi sửa code:**
   - Chạy bộ 4 test với `XCS_TEST_BRAVE` bật để xác nhận đủ **34/34 passed (0 skipped)**, kèm `node scripts/build.mjs --check` và `git diff --check`.

3. **Triển khai Phase 5 — Scheduling & Publishing (MVP Manual Handoff trước):**
   - **Dữ liệu & Migration:** Nâng cấp IndexedDB `xcs-weekly-planner` từ v4 → v5 (thêm store cho `weeklyScheduleSlots` và lịch sử bàn giao/xác nhận), giữ nguyên toàn bộ dữ liệu v1–v4 và kiểm thử migration từ DB v4 có sẵn dữ liệu.
   - **File dự kiến:** Tạo `weekly-schedule.mjs`, `x-native-handoff.mjs`, `tests/weekly-schedule.test.mjs`; cập nhật `weekly-store.mjs`, `studio.html`, `studio.js`, `scripts/build.mjs`.
   - **Cổng phê duyệt bắt buộc:** Mọi thao tác tạo slot lịch, xác nhận lịch và mở hành động bàn giao (Copy Text, Download Image, Open X, Confirm Scheduled) phải kiểm tra nguyên tử qua `store.checkPostApproval()` / `assertPostApprovedForCurrentSnapshot()`.
   - **Ràng buộc lịch & đồng bộ trạng thái:**
     - Tạo lịch 7 ngày theo múi giờ đã lưu (`Asia/Ho_Chi_Minh`), ưu tiên `07:00–09:00` và `11:00–13:00`, giãn cách tối thiểu `60` phút, kiểm tra sức chứa ngày, đụng lịch và chuyển đổi DST.
     - Cho phép chỉnh sửa giờ và yêu cầu xác nhận lịch tường minh trước khi bàn giao.
     - Khi chỉnh sửa bài/ảnh làm mất phê duyệt ở Phase 4: tự động vô hiệu hóa slot chưa bàn giao trong cùng transaction; nếu slot đã được user xác nhận là đã hẹn giờ trên X, hiển thị cảnh báo nổi bật yêu cầu chỉnh tay trên X.
   - **Nếu mở rộng sang Official X API sau khi owner duyệt (`OD-004`/`OD-005`):** Tạo `x-api-publisher.mjs`, `x-oauth.mjs`, `tests/x-publisher.test.mjs`; dùng alarm prefix **khác `studio-`**; lưu bản ghi attempt trước khi gọi mạng; đưa kết quả không rõ ràng về trạng thái `needs_attention`; không bao giờ lưu OAuth token trong `chrome.storage.local` dùng chung với content script.
