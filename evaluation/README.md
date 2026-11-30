# Retrieval Evaluation (`evaluation/`)

Bộ đánh giá **Retrieval** (150 câu truy vấn tiếng Việt đã kiểm chứng) hỗ trợ **4 phương pháp truy vấn (Ablation Study)**, chạy được theo **2 cách**:
1. **Trực tiếp trên web (vào tab `Dữ liệu` → tab `Đánh giá tìm kiếm`)** *(khuyên dùng cho môi trường đã deploy)*: chạy nền ngay trong backend (`backend/src/services/retrieval_evaluation/`), lưu lịch sử vào PostgreSQL (`retrieval_eval_runs`) và hiển thị bảng so sánh công khai trên dashboard.
2. **Qua CLI local (`evaluation/run_retrieval_eval.py`)**: chỉ dùng thư viện chuẩn Python, gọi trực tiếp `http://localhost:8001/v1/search` và xuất `summary.json`, `per_query.json`.

---

## 1. Hệ thống chấm điểm như thế nào?

Mục tiêu của bộ đánh giá là trả lời câu hỏi: ***"Khi người dùng gõ một yêu cầu tìm nhà bằng tiếng Việt tự nhiên, 10 căn nhà đầu tiên hệ thống trả về có thật sự đúng yêu cầu đó không, và mất bao lâu?"***

Bộ dataset `queries.json` gồm **150 câu hỏi mẫu** (do Gemini sinh ra). Mỗi câu có 2 phần:
- **`query`**: Câu truy vấn bằng ngôn ngữ tự nhiên do người dùng gõ — **đầu vào duy nhất được dùng cho hệ thống tìm kiếm** (không gắn thêm bộ lọc).
- **`expected_constraints`**: Nhãn chuẩn chứa các ràng buộc cần kiểm tra lại *(đáp án chấm bài — hệ thống không nhìn thấy phần này)*.

---

### Bước 1: Chấm trên **1 câu truy vấn** (so khớp dữ liệu thật với `expected_constraints`)

Với mỗi tin BĐS hệ thống trả về, bộ chấm **so khớp từng trường dữ liệu thật (các khía cạnh của căn nhà)** với nhãn `expected_constraints` để ghi **Đúng (1)** hoặc **Sai (0)**:
- **Loại BĐS, giá, diện tích, số phòng ngủ, số phòng tắm, khu vực**: so khớp trực tiếp từ các trường dữ liệu của tin BĐS.
- **Tiện ích xung quanh** *(gần trường học, bệnh viện, metro, chợ, TTTM, công viên)*: so khớp bằng khoảng cách lái xe thực tế do OSM / Neo4j tính (đạt khi nằm trong ngưỡng `driving_distance_km <= threshold_km`).
- **Tiện nghi nội khu** *(hồ bơi, gym, sân thượng, ban công, gara, thang máy...)*: so khớp qua cờ thuộc tính (nếu có) hoặc từ khóa tương ứng trong tiêu đề / mô tả của tin BĐS.

**Ví dụ minh họa với câu `Q041`**:
- **Câu gửi vào hệ thống (`query`)**: `"căn hộ 2 phòng ngủ ở Thủ Đức dưới 5 tỷ"`
- **Nhãn chuẩn (`expected_constraints`)**: Loại = Căn hộ, ≥ 2 PN, Giá ≤ 5 tỷ, Khu vực = Thủ Đức.

Giả sử hệ thống trả về 4 căn:

| Căn nhà trả về | Loại = Căn hộ | ≥ 2 PN | Giá ≤ 5 tỷ | Ở Thủ Đức | **EM (xét theo hàng)** | **Tỷ lệ khớp $r_i$** |
|---|---|---|---|---|---|---|
| Căn A: Căn hộ, 2 PN, 4,2 tỷ, Thủ Đức | 1 | 1 | 1 | 1 | 1 *(đúng hết)* | 1,00 *(4/4)* |
| Căn B: Căn hộ, 2 PN, 4,8 tỷ, Bình Thạnh | 1 | 1 | 1 | 0 | 0 *(sai khu vực)* | 0,75 *(3/4)* |
| Căn C: Căn hộ, 1 PN, 3,5 tỷ, Thủ Đức | 1 | 0 | 1 | 1 | 0 *(sai số PN)* | 0,75 *(3/4)* |
| Căn D: Nhà riêng, 3 PN, 6,0 tỷ, Gò Vấp | 0 | 1 | 0 | 0 | 0 *(sai 3 trường)* | 0,25 *(1/4)* |

Từ bảng so khớp này, ta đọc ra **4 độ đo** theo 2 góc nhìn:
1. **Xét ngang theo từng hàng** *(trên từng căn nhà trả về của câu hỏi)*:
   - **`EM` (Exact Matching — khớp chính xác tất cả ràng buộc)**: Một căn chỉ đạt `1` khi **tất cả các trường trên hàng đó đều bằng `1`**. Với $m = \min(\text{số căn trả về}, K)$:
     $$\text{EM@}K(q) = \frac{\text{số căn có EM} = 1 \text{ trong } m \text{ căn đầu}}{m} \qquad (\text{nếu } m = 0 \text{ thì bằng } 0)$$
     Ở ví dụ trên chỉ có Căn A đúng hết → `EM@4 = 1/4 = 25%`. Trên web, ta tính cho **5 căn đầu (`EM@5`)** và **10 căn đầu (`EM@10`)**, rồi lấy trung bình cộng trên 150 câu.
     > **Lưu ý về mẫu số & trần 100%**: Nếu một câu hỏi mà trong DB thực tế có ít hơn 10 căn khớp (ví dụ chỉ có 3 căn) nhưng hệ thống trả đủ 10 căn (3 căn khớp + 7 căn mở rộng gần giống), điểm trần của câu đó sẽ bị kéo xuống dưới 100% (`EM@5 ≤ 60%`, `EM@10 ≤ 30%`). Vì vậy, cả 150 câu trong `queries.json` đã được kiểm chứng đều có **tối thiểu 11 căn khớp thật** trong tập 3.857 tin (`data/gold`), đảm bảo tình huống này không xảy ra và mọi câu đều có thể đạt trần `100%` ở cả `EM@5` lẫn `EM@10`.
   - **`MRR@10` (Mean Reciprocal Rank)**: Đo **vị trí của căn `EM = 1` đầu tiên** xuất hiện trong top-10 bằng $1 / \text{rank}$ (đứng #1 → `1,00`, đứng #2 → `0,50`, không có căn `EM = 1` nào → `0,00`). Ở ví dụ trên, Căn A đứng #1 → `RR = 1/1 = 1,00`.
   - **`nDCG@10` (Normalized Discounted Cumulative Gain)**: Đo **chất lượng xếp hạng của cả danh sách top-10**, dùng tỷ lệ khớp liên tục $r_i \in [0, 1]$ trên từng hàng làm độ liên quan $\text{rel}_i$ theo công thức gốc:
     $$\text{DCG@}K = \sum_{i=1}^{K} \frac{r_i}{\log_2(i + 1)}, \qquad \text{nDCG@}K = \frac{\text{DCG@}K}{\sum_{i=1}^{K} \frac{1}{\log_2(i + 1)}}$$
     Căn khớp nhiều hơn (`4/4 > 3/4 > 2/4 > 1/4`) và nằm càng gần top đầu thì điểm càng cao.
2. **Xét dọc theo từng cột** *(độ khớp riêng của 1 trường dữ liệu, không ảnh hưởng bởi các trường khác)*:
   - Loại BĐS: `3/4 = 75%` · Số PN: `3/4 = 75%` · Khoảng giá: `3/4 = 75%` · Khu vực: `2/4 = 50%`.

---

### Bước 2: Gom **150 câu truy vấn** thành **3 bảng trên trang `/du-lieu`**

Chạy lặp lại Bước 1 cho cả **150 câu**, rồi lấy trung bình cộng để hiển thị thành 3 bảng:

1. **Bảng 1 — So sánh 4 phương pháp (Ablation Study)**
   - Chạy cùng 150 câu trên 4 phương pháp truy vấn (`fts`, `vector`, `hybrid`, `hybrid_graph`) để thấy mỗi thành phần đóng góp bao nhiêu:
     - **`EM@5` / `EM@10`**: Trung bình tỷ lệ Exact Matching (theo hàng) của cả 150 câu *(càng cao càng tốt)*.
     - **`nDCG@10`**: Trung bình chất lượng xếp hạng toàn bộ top-10 *(xét cả vị trí lẫn khớp từng phần $r_i$)*.
     - **`MRR@10`**: Trung bình $1 / \text{rank}$ của căn `EM = 1` đầu tiên trong top-10.
     - **0 kết quả**: Phần trăm số câu bị trả về danh sách trống *(càng gần `0%` càng tốt)*.
     - **Latency p50**: Thời gian phản hồi ở mức trung vị (50% câu chạy nhanh hơn mức này).
     - **Latency p95**: Thời gian phản hồi ở mức chậm (95% câu chạy nhanh hơn mức này — giúp phát hiện các câu bị chậm bất thường).

2. **Bảng 2 — Tỷ lệ thỏa từng loại ràng buộc @10** *(xét dọc theo từng cột giữa các câu query)*
   - Lấy riêng từng trường dữ liệu (`Loại BĐS`, `Khoảng giá`, `Diện tích`, `Phòng ngủ`, `Phòng tắm`, `Khu vực`, `Tiện ích`) và tính trung bình **chỉ trên những câu query có yêu cầu trường đó** (câu không hỏi về phòng tắm thì không đưa vào mẫu số của dòng Phòng tắm).
   - **Công dụng**: Soi ra ngay trường dữ liệu nào hệ thống đang làm tốt và trường nào còn yếu (có thể chọn xem từng phương pháp trên UI).

3. **Bảng 3 — `EM@10` theo 7 nhóm truy vấn** *(xét theo từng nhóm bài toán)*
   - Chia 150 câu thành 7 nhóm từ dễ đến khó (ngân sách căn hộ, ngân sách nhà đất, khu vực + giá, gần tiện ích, tiện nghi nội khu, ngữ nghĩa văn nói, đa ràng buộc 4–6 điều kiện), rồi tính trung bình `EM@10` riêng trong từng nhóm.
   - **Công dụng**: Biết hệ thống giải quyết tốt nhóm câu hỏi nào và hay hụt ở nhóm câu khó nào.

---

## 2. 4 phương pháp truy vấn (`retrieval_mode`)

| Mã (`--mode`) | Tên chính xác | Thành phần bật |
|---|---|---|
| `fts` | **PostgreSQL FTS (`ts_rank_cd`) + Structured SQL** | PostgreSQL FTS + lọc/chấm điểm tiêu chí *(tắt Vector, tắt Graph)* |
| `vector` | **pgvector Cosine Similarity** | Thuần vector `qwen3-embedding:0.6b` *(tắt FTS/criteria, tắt Graph)* |
| `hybrid` | **Hybrid (FTS + SQL + pgvector)** | PostgreSQL FTS + Structured + pgvector *(tắt Neo4j Graph)* |
| `hybrid_graph` | **Hybrid + Neo4j Graph** *(mặc định)* | Toàn bộ pipeline production: PostgreSQL + pgvector + Neo4j Graph |

---

## 3. 7 nhóm câu truy vấn trong `queries.json` (150 câu)

Mỗi câu trong 150 câu đều đã kiểm chứng có **tối thiểu 11 căn khớp thật** trong tập 3.857 tin (`data/gold`) — trung vị **116 căn/câu**, cao nhất **2.730 căn/câu**, không có câu nào dưới 10 căn (để mọi câu đều có thể đạt trần `100%` khi chấm `@10`). File được đóng gói đồng bộ tại `backend/src/services/retrieval_evaluation/queries.json`.

| Nhóm (`category`) | Số câu | Mã câu | Mục đích kiểm tra |
|---|---|---|---|
| `budget_apartment` | 20 | Q001–Q020 | Căn hộ theo khoảng giá (2–12+ tỷ), diện tích (45–100+ m²), số PN/WC |
| `budget_house` | 20 | Q021–Q040 | Nhà riêng / nhà phố / biệt thự theo giá (3,5–25+ tỷ), diện tích, số PN/WC |
| `location_price` | 34 | Q041–Q074 | Kết hợp khu vực (16 quận/huyện cũ & 15 phường/xã mới đông tin nhất) + mức giá |
| `amenity_graph` | 24 | Q075–Q098 | Gần tiện ích xung quanh (trường học, bệnh viện, metro, chợ, TTTM, công viên, cao tốc) — kiểm tra **Graph / OSM** |
| `feature_specific` | 20 | Q099–Q118 | Tiện nghi nội khu & kiến trúc (hồ bơi, gym, BBQ, thang máy, bãi xe, view sông, ban công, sân vườn, gara, sân thượng) |
| `semantic_intent` | 16 | Q119–Q134 | Nhu cầu văn nói / ngữ nghĩa (*gia đình trẻ, hẻm yên tĩnh, dòng tiền, vào ở ngay, đầu tư, người lớn tuổi...*) — kiểm tra **Vector search** |
| `complex_multi_constraint` | 16 | Q135–Q150 | Truy vấn khó kết hợp đồng thời 4–6 điều kiện (loại nhà + diện tích + phòng + khu vực + giá + tiện ích) |

---

## 4. Cấu trúc file liên quan

```text
evaluation/                                          # Bộ CLI chạy đánh giá local
├── README.md
├── queries.json                                     # 150 câu truy vấn chuẩn
├── metrics.py                                       # EM@K, nDCG@K, MRR@K, Per-Constraint@K, Latency p50/p95
├── run_retrieval_eval.py                            # Chạy local qua HTTP và lưu summary.json, per_query.json
├── tests/test_metrics.py                            # Unit test (python -m unittest)
└── results/                                         # Output chạy CLI local (git-ignored)

backend/src/services/retrieval_evaluation/           # Dịch vụ chạy nền trên server (đồng bộ queries.json & metrics.py)
backend/src/api/v1/endpoints/evaluation/             # GET /v1/evaluation/retrieval/runs & POST /v1/evaluation/retrieval/run
backend/migrations/versions/20261128_0011_retrieval_eval_runs.py
frontend/components/data-dashboard/retrieval-evaluation.tsx   # Tab "Đánh giá tìm kiếm" trên /du-lieu
```

---

## 5. Cách sử dụng

### Cách A — Chạy trực tiếp trên Dashboard `/du-lieu` (khuyên dùng)
1. Mở trang **`/du-lieu`** → chuyển sang tab **"Đánh giá tìm kiếm"**.
2. Đăng nhập (chỉ người dùng đã đăng nhập mới được bấm chạy; xem kết quả là công khai).
3. Chọn **"Cả 4 phương pháp (Ablation)"** (hoặc 1 phương pháp riêng) → bấm **"Chạy đánh giá"**.
4. Hệ thống chạy nền trong backend (tối đa 1 lượt tại 1 thời điểm), tự cập nhật tiến độ và lưu lịch sử vào bảng `retrieval_eval_runs`.

### Cách B — Chạy CLI ở local (cần backend chạy tại `http://localhost:8001`)
```powershell
# 1. Chạy unit test (không cần backend)
python -m unittest discover -s evaluation/tests -v

# 2. Chạy đủ 4 phương pháp qua backend local
python evaluation/run_retrieval_eval.py --backend-url http://localhost:8001 --mode fts --run-name fts
python evaluation/run_retrieval_eval.py --backend-url http://localhost:8001 --mode vector --run-name vector
python evaluation/run_retrieval_eval.py --backend-url http://localhost:8001 --mode hybrid --run-name hybrid
python evaluation/run_retrieval_eval.py --backend-url http://localhost:8001 --mode hybrid_graph --run-name hybrid_graph
```
