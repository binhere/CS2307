# Design spec: whole-app redesign (structure, flow, feedback, accessibility, palette)

Output (c): code in the project. Scope: every route of `frontend/` plus the AI chat. The layout
system stays (3-column compact grid, centred hero); the colour theme was replaced at the product
owner's request. Screenshots are in `screenshots/` (`before-*` = current state, `after-*` = result).

```mermaid
flowchart LR
  Home["/ Tìm nhà<br/>keyword + filters + results"] -->|open a card| Detail["/chi-tiet/id<br/>price, estimate, amenities"]
  Detail -->|Back or 'Tìm nhà': keyword, filters, sort, page restored| Home
  Home -->|"Chưa rõ nhu cầu? Hỏi trợ lý AI"| Advisor["/tim-kiem-chuyen-sau<br/>Tư vấn AI"]
  Advisor -->|no key: 'Thêm API key'| Settings["/cai-dat-ai"]
  Settings -->|save: back via ?next=| Advisor
  Header["Header: Đăng tin"] --> Post["/dang-tin<br/>form or zip"]
  Post -->|signed out| SignIn["/dang-nhap ↔ /dang-ky<br/>next= kept"] -->|signed in| Post
```

## 1. Problem and goals

The current app works, but the buyer loses context: Back from a listing empties the keyword,
filters and page; applied filters are invisible above the results; the price is not the dominant
figure on a card or on the listing; the price estimate and nearby amenities sit four screens down,
under a graph only an expert can read. Sellers must type JSON with English keys. Navy was brand,
chrome and action colour at once, and the price gold failed contrast (4.41:1).

Goals, judged by the expert walkthrough here and by the usability test in section 8:
- a buyer can open five listings in a row from one search without re-entering anything;
- the price, the estimate and the nearest amenities of a listing are visible without the graph;
- a seller posts a listing without writing JSON;
- WCAG 2.2 AA on every buyer page in light mode, and on the defined dark tokens.

## 2. Users (assumptions, not research)

| Persona | Need | Context |
|---|---|---|
| Minh, 31, first-time buyer | 2-bedroom flat under 5 tỷ near work | Phone, short sessions, compares many cards |
| Cô Hạnh, 58, renter, low vision | Flat near her daughter in Thủ Đức | Desktop at 200% zoom, keyboard more than mouse |
| Lan, 45, agent | Posts 40 listings a month, fixes rejected ones | Desktop, zip upload, not technical |
| Project team member | Data quality, model training | Desktop, `/du-lieu`, knows the field names |

## 3. Current-state evaluation (input to the design)

Evaluated with `ui-ux-evaluate` steps 3–5 before any change: 20 screenshots, keyboard pass, audit of
8 routes at 1280 and 320 px, and code, task, visual and IA reviews. Main findings:

| ID | Page | Finding | Principle | Severity | Basis | Outcome |
|---|---|---|---|---|---|---|
| E1 | Home | Back from a listing loses keyword, filters, sort and page | Nielsen #3, #6 | Major | Code (no state persisted) | D5 |
| E2 | Home | Applied filters invisible above results; static heading; raw error text, no retry | Nielsen #1, #9 | Major | Code, screenshot | D6 |
| E3 | Home | Price 4.41:1 on white (12 labels) | WCAG 1.4.3 | Major | Measured | D1 |
| E4 | Home, advisor | Filter drawer on phone is not a dialog: no focus move, trap, Escape | WCAG 2.1.1, 2.4.3, 4.1.2 | Major | Code | D10 |
| E5 | Cards | Save button nested in the card link; title read twice | WCAG 4.1.2, 1.1.1 | Major | Code | D7 |
| E6 | Header | Tabs icon-only below 1024 px; Đăng tin and Cài đặt AI icon-only at every width; team page in buyer nav | Nielsen #6, Hick | Major | Code, screenshot | D3 |
| E7 | Detail | Price not dominant; estimate and amenities below a tall map and the graph | Visual hierarchy, Nielsen #8 | Major | Screenshot | D8, D9 |
| E8 | Detail | Graph labels overlap; categories by colour only; no readable distance list | Nielsen #2, WCAG 1.4.1 | Major | Screenshot | D9 |
| E9 | Advisor | No h1; 10–11 px text; no-key notice styled as a hint | WCAG 1.3.1, Nielsen #1 | Major | Measured | D12 |
| E10 | Posting | Optional facts as raw JSON with English keys and codes | Nielsen #2, #5 | Major | Code, screenshot | D11 |
| E11 | Posting | Photo error far from the photo field; focus stays on the button | Nielsen #9, WCAG 3.3.1 | Major | Screenshot | D13 |
| E12 | Zip upload | Expired session: no sign-in link; failed rows give no next step | Nielsen #9 | Major | Code | D14 |
| E13 | Auth | No `main`; h2 before h1; `next` dropped on the way to sign-up; only exit is the logo | WCAG 1.3.1, Nielsen #3 | Minor | Measured | D14 |
| E14 | All | Focus ring at 50% strength (2.3–2.7:1); input borders 1.3:1; `transition-all` | WCAG 2.4.7, 1.4.11 | Major | Measured | D15 |
| E15 | All | No skip link; three unnamed `nav` landmarks; same title on 4 routes | WCAG 2.4.1, 2.4.2 | Minor | Measured | D15 |

## 4. Task analysis (HTA, Must-have tasks)

```
0 Find a listing worth contacting (buyer)
  1 Describe the need: 1.1 type a keyword | 1.2 set filters (type, price, area, rooms, ward) and apply
  2 Scan results: 2.1 read the applied criteria  2.2 compare price, area, rooms on cards  2.3 page
  3 Inspect a listing: 3.1 open  3.2 read price and estimate  3.3 facts and description
                      3.4 nearest amenities  3.5 map
  4 Go back and open the next candidate
  5 (optional) Ask Tư vấn AI: 5.1 open  5.2 add an API key if missing  5.3 ask
  Plan 0: 1, 2; then 3–4 per candidate; 5 when unsure what to ask for.
  Before: step 4 meant redoing 1.1–1.2 (≈3–6 actions per candidate). After: 1 action.

0 Post one listing (seller)
  1 Sign in (or sign up; both return to /dang-tin)  2 Required fields  3 Pin on map  4 Photos
  5 Optional facts (now labelled fields, not JSON)  6 Check (optional)  7 Post  8 View or post another
0 Post many (seller): 1 choose zip  2 check  3 upload  4 read failures  5 fix in the zip  6 re-upload
  (already-posted listings are skipped by the server)
```

## 5. Structure and navigation

```mermaid
flowchart LR
  subgraph Header
    T1[Tìm nhà] --- T2[Tư vấn AI]
    P[Đăng tin] --- K[Cài đặt AI icon + status dot] --- A[Đăng nhập / tài khoản]
  end
  subgraph PhoneMenu["Phone menu (below 768 px)"]
    M1[Đăng tin] --- M2[Cài đặt AI] --- M3[Dữ liệu] --- M4[Đăng nhập / Đăng ký / Đăng xuất]
  end
  subgraph Footer
    F[Tìm nhà · Tư vấn AI · Đăng tin · Cài đặt AI · Dữ liệu]
  end
```

- Primary navigation holds the two buyer destinations, labelled at every width (Hick: two choices
  instead of three icon tabs). "Đăng tin" is a labelled button from 768 px; below that it is the first
  item of the menu. "Dữ liệu" is a team page: footer and phone menu.
- Where am I: the active tab (Tìm nhà stays highlighted on a listing), a skip link, page titles,
  one h1 per page. How do I go back: breadcrumb and Back restore the search; auth pages have
  "Quay lại" to the `next` page.

## 6. Alternatives considered for the main screen

```
A (chosen) one search page                    B  search and advisor merged
┌──────────────────────────────────┐          ┌──────────────────────────────────┐
│ hero: [keyword____][Tìm kiếm]    │          │ ( ) Lọc   ( ) Hỏi AI              │
│ Hỏi trợ lý AI →                  │          ├────────┬─────────────────────────┤
├────────┬─────────────────────────┤          │filters │ results  OR  chat         │
│filters │ Kết quả tìm kiếm  N tin  │          │        │                           │
│        │ [Căn hộ][5–10 tỷ] Xóa…  │          └────────┴─────────────────────────┘
│        │ ▢ ▢ ▢  cards, price 1st │
└────────┴─────────────────────────┘
```

B would remove the duplicated filter column, but without an API key half of the page is disabled
for most visitors, and it rebuilds the chat. A third option, a horizontal filter bar over a
full-width grid, hides the current values inside dropdowns and replaces the teammate's layout.

## 7. Visual direction (palette)

Tokens live in `frontend/app/globals.css` (`:root` and `.dark`; Tailwind v4 `@theme inline`).
60% warm neutral surfaces, 30% white cards and a light teal tint (hero, selected states), 10% deep
teal for the one primary action, links and focus.

| Role | Light | Dark | Measured |
|---|---|---|---|
| Action `--primary` / `--ring` | oklch(0.47 0.085 188) | oklch(0.76 0.105 185) | white on it 6.31; on card 6.49 / 8.61 |
| Ink `--foreground`, `--price` | oklch(0.22 0.02 210) | oklch(0.95 0.006 85) | 17.2 / 15.3 on card |
| Muted text | oklch(0.47 0.018 215) | oklch(0.74 0.015 210) | 6.07 on muted / 6.95 |
| Tint `--secondary` | oklch(0.955 0.022 185) | oklch(0.27 0.03 195) | its text 9.99 / 11.87 |
| Error `--destructive` + `-soft` | oklch(0.53 0.2 27) | oklch(0.72 0.16 25) | 5.13 on soft / 5.79 |
| Success, warning (+ `-soft`) | green 150°, amber 65° | lighter | ≥ 5.09 on their soft fills |
| Control border `--input` | oklch(0.64 0.02 210) | oklch(0.52 0.02 210) | 3.34 / 3.23 (SC 1.4.11) |

The `--viz-*` chart palette is unchanged (a validated dataviz set).

## 8. Design decisions

| # | Decision | Reason (user task or principle) | Alternative considered |
|---|---|---|---|
| D1 | Deep teal action colour, warm neutrals, price in ink, semantic success/warning/error tokens | Navy was brand, chrome and action at once (60-30-10 lost); price gold failed 4.5:1 and read like the warning amber; teal and green are common property-brand colours (Jakob); keeps red for errors only | Keep navy (role overload); terracotta or brick (too close to the error red, the chat's red error bubble must stay red); forest green (same as success); gold price (failed contrast) |
| D2 | Hero on the light tint, centred layout kept | Squint test: the search button becomes the only saturated block in the first view | Saturated band (button lost inside it) |
| D3 | Two labelled tabs; "Đăng tin" labelled; "Dữ liệu" to footer and phone menu; menu button below 768 px | Recognition over recall; Hick; team page is not a buyer task | Bottom tab bar (collides with the listing's price bar and the chat composer); icons only (status quo) |
| D4 | "Đăng nhập" outline, not filled | One filled button per view | Filled (competed with "Tìm kiếm") |
| D5 | Search state (keyword, filters, form values, sort, page) kept in `sessionStorage` and restored before the first fetch | Task 0.4: compare by opening listings one by one (Nielsen #3, #6) | URL parameters: shareable, but the form cannot rebuild its values from API filters yet (R3) |
| D6 | Heading by state ("Tin đăng tại TP.HCM" / "Kết quả tìm kiếm"), static criteria chips, "Xóa bộ lọc", retry on error, hidden status line | Nielsen #1, #3, #9; WCAG 4.1.3 | Removable chip per group (needs two-way sync with the form, R13) |
| D7 | Card: price first and largest, stretched title link, save button outside the link, 16:10 image on phones | Price is the most compared figure (C.R.A.P. contrast); valid HTML; price in the first phone viewport | Horizontal phone card (changes the teammate's grid) |
| D8 | Listing order: gallery, header with a 30 px price, estimate, facts, description, amenities, nearby, map | Tasks 3.2–3.4 within the first scrolls; map gets a loading text and a shorter box | Status quo order |
| D9 | "Tiện ích xung quanh": nearest amenity per category as a list; graph behind "Xem knowledge graph" | Readable distances (Nielsen #2); graph labels overlapped and used colour only | Graph always open; remove the graph |
| D10 | Filter drawer is a modal dialog below 1024 px; skip link past the filter column on desktop | WCAG 2.1.1, 2.4.1, 2.4.3, 4.1.2 | Separate mobile filter page |
| D11 | Labelled fields write into the JSON text; raw JSON kept under "Nhập dạng JSON (nâng cao)" | Sellers are not technical (Nielsen #2, #5); one source of truth, posted document unchanged | Remove JSON (loses keys such as nearby_amenities) |
| D12 | Advisor: chat title is the h1; no-key notice on the warning tint with one button; 12 px minimum text | WCAG 1.3.1; blocking state must look blocking (Nielsen #1) | Hidden h1 |
| D13 | Photo error inside the photo section; focus to the first invalid field; "Đăng tin khác" after success | Errors next to the field (Nielsen #9, WCAG 3.3.1); no accidental re-post | Error summary at the top |
| D14 | Sign-in link in a new tab during a zip upload; next step under "Tin có lỗi"; `next` carried through sign-up; "Quay lại" on auth pages | Recovery without losing the opened zip (Nielsen #9, #3) | Re-upload from scratch |
| D15 | Full-strength 2 px focus ring with offset; skip link; named landmarks; titles for 3 more routes | WCAG 2.4.1, 2.4.2, 2.4.7, 1.4.11 | Keep the 50% ring (2.3:1) |
| D16 | Ranges worded "từ 10 tỷ", "đến 80 m²" | Users' words; "10 – Không giới hạn tỷ" reads oddly in a chip | Old wording |

## 9. Open questions and validation plan

1. Compare: a compare tray (≤3 listings, table view) or the saved list, or leave comparing to the
   advisor? (R1)
2. Should keyword and filters carry into Tư vấn AI, and chat answers link back to the list? (R2)
3. "Dữ liệu": who is the team, and should the page require sign-in? (R10)
4. Detail aside: lead with the contact form (lead capture) or with save, share and ask-AI? (R5)
5. Keep the demo account and its password on the sign-in page? (R4)

Validation: 5 participants (3 buyers including one keyboard or zoom user, 2 agents), think-aloud,
tasks: find two 2-bedroom flats under 5 tỷ in one ward and say which is better value; check whether
a listing's price is fair and how far the nearest school is; post one listing with legal status and
furnishing; recover from a zip with two rejected listings. Measure task success, time, errors and
SUS; the riskiest assumptions are D3 (Dữ liệu out of the header), D5 (sessionStorage instead of
URLs) and D9 (graph hidden by default).

## 10. Evaluation of the result, and what changed after it

The built result went through the evaluate steps again: `after-*` and `final-*` screenshots, the
same 8-route audit (light, plus `.dark` forced), a keyboard pass, a design review and a task
walkthrough of every flow. Changed after evaluating:

| Found | Change |
|---|---|
| Two filled teal buttons in the first desktop view ("Tìm kiếm", "Xem kết quả") | Filter apply button is the tinted secondary style from 1024 px; filled only inside the phone drawer |
| Ward list squeezed to two rows on a short laptop screen | Filter body scrolls as one area, buttons pinned, ward list at least about 7 rows |
| Estimate block repeated the listing price three times | Verdict leads ("Sát mức ước tính"), then "Giá ước tính" and its range; "Giá rao" removed |
| Nearest-amenity rows: name and distance about 900 px apart | List capped at `max-w-2xl`, three-column rows |
| "Hỏi trợ lý AI" tile in the listing aside looked static | Arrow, hover and focus styles on the (already linked) tile |
| Back restored the search but not the scroll position | Position saved on leaving, restored after the results render (measured: back at y 1146) |
| "Xóa bộ lọc" in the criteria row left the keyword | Criteria row button is "Xóa tất cả" (keyword and filters); the filter form keeps "Xóa bộ lọc" |
| Header sign-in dropped the current page | Header and phone-menu sign-in and sign-up links carry `?next=` |
| Posting form fields and sections still used the 50% focus ring | Full-strength ring, offset on sections |
| Disabled chat composer said nothing | Placeholder "Thêm API key để đặt câu hỏi" while no key is set |
| `/` overflowed at 320 px (scrollWidth 342, also before the redesign): numbered pager about 380 px wide | Below 640 px the pager is previous, "Trang X / Y", next; measured 305 px |
| Skip-to-results link missing from the build | "Bỏ qua bộ lọc, xem kết quả" before the filter column |

## 11. Measured before and after (audit at 1280 px unless noted)

| Route | Text contrast < 4.5:1 | Text < 12 px | Heading or landmark problems | Notes |
|---|---|---|---|---|
| `/` | 12 → 0 | 2 → 0 | no skip link → skip link | 320 px horizontal scroll: yes → no |
| `/tim-kiem-chuyen-sau` | 0 → 0 | 3 → 0 | no h1 → h1 | title now "Tư vấn AI" |
| `/chi-tiet/44961905` | 6 → 0 | 2 → 0 | – | small targets 5 → 0 (besides the hidden skip link) |
| `/dang-tin` | 0 → 0 | 2 → 0 | – | small targets 3 → 1 (Leaflet attribution, third-party) |
| `/du-lieu` | 0 → 5 * | 2 → 0 | – | * chart labels, see R8 |
| `/cai-dat-ai` | 0 → 0 | 2 → 0 | – | |
| `/dang-nhap`, `/dang-ky` | 0 → 0 | 1 → 0 | no main, h2 before h1 → fixed | titles added |

- Dark tokens (forced `.dark`; the app never switches them on): 0 contrast failures on 7 routes;
  `/du-lieu` chart labels as in R8.
- Remaining small targets: the 16 × 16 ward and "remember" checkboxes sit in 32 px label rows (they
  pass by the SC 2.5.8 spacing exception); the skip link measures small only while hidden.
- Keyboard pass: the keyword input reports no own focus style; its form draws the ring
  (`focus-within:ring-2 ring-ring`).
- `*` The before run loaded fewer dashboard elements (153 against 261 text elements), so the chart
  labels were not measured then. The chart code and the `--viz-*` colours are unchanged.

## 12. Recommendations (not built; need a decision)

| ID | Recommendation | Why |
|---|---|---|
| R1 | Compare tray (≤ 3 listings, table) or a saved-listings page | Buyer task "compare"; today only by opening listings one by one |
| R2 | Carry keyword and filters into Tư vấn AI; link chat answers back to the list | Two tools with separate state (Nielsen #4) |
| R3 | Search state in the URL (shareable) once the filter form can rebuild from API filters | D5 keeps it per tab only |
| R4 | Hide or warn on the demo account and password on `/dang-nhap` | Real users may post into a shared account (Nielsen #5) |
| R5 | Listing aside: contact form first, or save / share / ask-AI first | Lead capture versus research |
| R6 | Listing title as the page title (`generateMetadata`) | Every listing tab reads the same title |
| R7 | `AuthProvider` drops the token on any `/api/auth/me` failure, including a network abort or 502 (seen during capture) | Users get signed out by a slow request; only a 401 should sign out. Business logic, not changed here |
| R8 | `/du-lieu` chart labels: white on the viz red and blue (3.79 and 4.13; dark 2.81–3.43) | WCAG 1.4.3; choose label ink by measured contrast or put labels outside the bars |
| R9 | Dark mode: tokens defined and measured, but nothing switches them on; the graph canvas is fixed white | Decide whether to ship a theme switch |
| R10 | Gate "Dữ liệu" behind sign-in, or keep it public | Team page |
| R11 | Advisor criteria column (340 px) as a collapsible summary above the chat; h1 before the column's h2 | Two competing tasks on one screen |
| R12 | Remove one filter group from its chip | Needs two-way sync with the form |
| R13 | Default after sign-in is Tư vấn AI, which is blocked without a key; consider `/` | Unchanged behaviour |

## 13. UI strings for language review

New or changed Vietnamese strings, by file (all under `frontend/`):

- `app/layout.tsx`: new "Chuyển đến nội dung chính".
- `app/{tim-kiem-chuyen-sau,dang-nhap,dang-ky}/layout.tsx`: titles "Tư vấn AI", "Đăng nhập", "Đăng ký".
- `components/header.tsx`: new "Điều hướng chính", "Mở menu", "Đóng menu", "Đã lưu API key"; "Đăng tin" and "Đăng nhập" now visible labels.
- `components/footer.tsx`: new "Liên kết chân trang"; links "Đăng tin", "Cài đặt AI", "Dữ liệu" added.
- `app/page.tsx`: new "Bỏ qua bộ lọc, xem kết quả".
- `components/property-listings.tsx`: "Bất động sản đang bán tại TP.HCM" → "Tin đăng tại TP.HCM" / "Kết quả tìm kiếm"; "Không thể tải danh sách bất động sản. Vui lòng thử lại sau. ({error})" → "Không tải được danh sách tin. Vui lòng thử lại."; new "Thử lại", "Xóa tất cả", "Xóa bộ lọc", "Đang tải kết quả…", "Tìm thấy N tin", "Không có tin phù hợp", "Trang N", "Trang X / Y".
- `components/advanced-filter.tsx`: "Xóa lọc" → "Xóa bộ lọc".
- `lib/filter-summary.ts`: "Giá: 10 – Không giới hạn tỷ" → "Giá: từ 10 tỷ"; "Diện tích: 0 – 80 m²" → "Diện tích: đến 80 m²".
- `components/property-card.tsx`: image alt "Hình ảnh bất động sản" / title → empty (decorative).
- `components/ai-chat.tsx`: new placeholder "Thêm API key để đặt câu hỏi".
- `components/llm-settings-form.tsx`: "Đã lưu." → "Đã lưu. Tư vấn AI đã sẵn sàng."; new "Mở Tư vấn AI", "Ẩn API key".
- `components/property-detail/knowledge-graph-section.tsx`: "Bản đồ liên kết khu vực" → "Tiện ích xung quanh"; new "Tiện ích gần nhất theo loại", "Xem knowledge graph", "Ẩn knowledge graph".
- `components/property-detail/location-section.tsx`: new "Đang tải bản đồ…".
- `components/property-detail/price-estimate-section.tsx`: "Giá rao" removed.
- `components/listing-form/listing-form.tsx`: "Thông tin thêm (JSON)" → "Thông tin thêm"; "Kiểm tra" → "Kiểm tra trước khi đăng"; "Tin hợp lệ." → "Tin hợp lệ. Bấm Đăng tin để hoàn tất."; new "Không bắt buộc", "Số phòng ngủ", "Số phòng tắm", "Pháp lý", "Nội thất", "Đường", "Dự án", "Chưa chọn", "Nhập dạng JSON (nâng cao)", "Sửa lỗi JSON bên dưới để dùng các ô này.", "Đăng tin khác", "Cần tài khoản để quản lý các tin bạn đã đăng.", "Đăng ký".
- `components/listing-form/listing-archive-upload.tsx`: new "Đăng nhập trong tab mới", "Sửa các tin này trong file zip rồi chọn lại file. Tin đã đăng sẽ không bị đăng lại."; "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." → "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại trong một tab mới, rồi quay về trang này và thử lại."
- `components/listing-form/location-picker.tsx`: new "Có N gợi ý địa chỉ".
- `components/auth-shell.tsx`: new "Quay lại".
