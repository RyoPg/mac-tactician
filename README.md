# Mac Tactician — TFT Meta, TFT Tactician & Trợ Lý Đấu Trường Chân Lý Cho macOS

**Mac Tactician** (**TFT Tactician / TFT Meta**) là ứng dụng trợ lý **Đấu Trường Chân Lý (Teamfight Tactics)** mã nguồn mở dành cho Web và **macOS (Apple Silicon M1/M2/M3/M4)** — tự động cập nhật đội hình **TFT Meta** mạnh nhất từ dữ liệu trận đấu Thách Đấu / Cao Thủ thực tế, tra cứu & chấm bậc **`S / A / B / C / F`** cho hơn **345+ Lõi Công Nghệ TFT**, kèm **HUD trong suốt tự động hiển thị ngay trong trận đấu**.

> **Dùng ngay bản Web trực tuyến (PC / Mac / Điện thoại / iPad):** **[https://ryopg.github.io/mac-tactician/](https://ryopg.github.io/mac-tactician/)**
>
> **Tải về bản App cài đặt macOS (có HUD tự đọc Lõi trong trận):** **[GitHub Releases — Mac Tactician (.dmg)](https://github.com/RyoPg/mac-tactician/releases/latest)**

---

## Ứng dụng có thể làm được những gì?

### 1. Bảng Xếp Hạng Đội Hình Mạnh Nhất Theo Thời Gian Thực (Live Comps)
- **Dữ liệu thực tế từ bậc rank cao:** Tự động thu thập và gom cụm hàng trăm bàn đấu **Thách Đấu / Đại Cao Thủ / Cao Thủ** từ Riot API (`VN2`, `KR`, `NA1`, `EUW1`).
- **Xếp hạng & Chỉ số đầy đủ:** Phân bậc **`S / A / B / C / F`**, hiển thị **Tỉ lệ thắng (Top 1%)**, **Tỉ lệ vào Top 4%**, **Hạng trung bình**, **Tỉ lệ chọn** và xu hướng tăng/giảm theo từng bản cập nhật.
- **Gợi ý lối chơi & Trang bị chuẩn (BIS):** Tự nhận diện lối chơi (`Fast 8`, `Fast 9`, `Slow Roll Lv5/6/7`, tướng nào cần ưu tiên lên `3★`), gợi ý **3 món đồ chuẩn nhất (BIS)** + đồ thay thế cho tướng chủ lực / chống chịu.
- **Copy mã Đội Hình (Team Planner):** Hỗ trợ sao chép mã đội hình để dán trực tiếp vào khung Lập Đội trong game.
- **Bộ lọc thông minh:** Tìm nhanh đội hình theo tên tướng, tộc/hệ, trang bị hoặc lối chơi.

### 2. Bảng Xếp Hạng & So Sánh 3 Lõi Công Nghệ (Bậc `S → F` & `% Thắng`)
- **Đầy đủ 345+ Lõi tiếng Việt mới nhất:** Tự động đồng bộ tên, biểu tượng và mô tả tiếng Việt chính thức từ Riot Data Dragon.
- **Chấm Bậc `S / A / B / C / F` & Tỉ lệ thắng:** Lọc nhanh theo bậc sức mạnh (`S → F`), độ hiếm (`Bạc`, `Vàng`, `Kim Cương`) và nhóm Lõi (`Tộc/Hệ`, `Kinh tế`, `Chiến đấu`, `Trang bị`, `Reroll`).
- **Khung So Sánh 3 Lõi Trực Quan:** Chọn hoặc gõ tên 3 Lõi xuất hiện trong trận để đặt cạnh nhau, xem ngay **`% Thắng`**, **`% Top 4`**, **`Hạng TB`** và tự động đánh dấu **🏆 Khuyên chọn tốt nhất**.

### 3. HUD Trong Suốt Tự Động Ngay Trên Màn Hình Game (In-Game Smart Overlay)
Được thiết kế riêng cho bản **TFT Unreal Engine trên macOS** — hoàn toàn trong suốt, xuyên chuột 100% (không bao giờ cản thao tác click chuột trong game):
- **Tự ẩn thông minh:** Hoàn toàn biến mất khi bạn đang ở ngoài Sảnh (Lobby), màn hình tải trận, vòng đi chợ hoặc lúc đang dàn trận mua tướng — không che bất kỳ chi tiết nào của game.
- **Tự hiện `Tỉ lệ thắng %` khi Giao Tranh:** Ngay giây đội hình đối thủ xuất hiện trên sân để giao tranh, thanh **`Tỉ lệ thắng XX.X%`** tự động hiện gọn ở mép trên màn hình dựa trên các Tộc/Hệ bạn đang kích hoạt; vừa dứt giao tranh sẽ tự ẩn đi.
- **Tự đọc & gắn Bậc `S–F` ngay dưới 3 Lõi Công Nghệ (`2-1`, `3-2`, `4-2`):** Sử dụng **Apple Vision OCR** tích hợp sẵn trên macOS để tự đọc 3 lá bài Lõi trên màn hình trong ~0.5 giây và đặt **3 thẻ Bậc (`S / A / B / C / F`) + `% Thắng` + `Hạng TB` + 🏆** nằm ngay bên dưới từng Lõi. Chọn Lõi xong thẻ tự biến mất.

### 4. Mở Lên Là Dùng Ngay — Không Cần Tự Đăng Ký API Key
- Mặc định ứng dụng tự động tải dữ liệu tổng hợp mới nhất từ Cloud của dự án (được GitHub Actions cập nhật định kỳ mỗi 4 giờ).
- Người dùng nâng cao vẫn có thể tự nhập **Riot API Key** cá nhân trong phần **Cấu hình Riot API** nếu muốn tự quét trận mới trực tiếp trên máy.

---

## Hướng dẫn tải về & cài đặt chi tiết (Từng bước cho người mới)

### Bước 1: Tải bộ cài `.dmg`
1. Truy cập trang **[Releases của Mac Tactician](https://github.com/RyoPg/mac-tactician/releases/latest)**.
2. Tại mục **Assets**, bấm tải tệp **`Mac.Tactician-x.x.x-arm64.dmg`** (dành cho máy Mac chip Apple Silicon M1/M2/M3/M4).

### Bước 2: Cài đặt vào thư mục Applications
1. Mở tệp `.dmg` vừa tải về.
2. Kéo biểu tượng **`Mac Tactician`** thả vào thư mục **`Applications`** (Ứng dụng).

### Bước 3: Mở khóa ứng dụng lần đầu trên macOS
Vì đây là ứng dụng mã nguồn mở miễn phí (không đóng phí chứng chỉ Apple Developer \$99/năm), lần đầu mở macOS có thể hỏi xác nhận. Bạn mở **Terminal** (nhấn `Cmd + Space` → gõ `Terminal` → Enter), dán lệnh sau và nhấn **Enter**:

```bash
xattr -cr "/Applications/Mac Tactician.app"
```

Sau đó mở **`Mac Tactician`** từ Launchpad hoặc thư mục `Applications` bình thường!

### Bước 4: Cấp quyền Ghi màn hình (Để HUD tự đọc 3 Lõi & Giao tranh)
Để ứng dụng nhìn thấy màn hình chọn Lõi và lúc bắt đầu giao tranh trong game:
1. Mở **Cài đặt hệ thống (System Settings)** → **Quyền riêng tư & Bảo mật (Privacy & Security)** → **Ghi màn hình & âm thanh hệ thống (Screen & System Audio Recording)** *(hoặc bấm thẳng nút **Mở Cài đặt Ghi màn hình** ngay trên cửa sổ chính của App)*.
2. Bấm dấu **`+`**, chọn **`/Applications/Mac Tactician.app`** và gạt nút sang **Bật (ON)**.
3. Chọn **Thoát & Mở lại (Quit & Reopen)** khi macOS hỏi.

### Bước 5: Chỉnh chế độ màn hình trong game TFT & Vào trận!
1. Trong game **Đấu Trường Chân Lý**, vào **Cài đặt (Settings) → Hình ảnh (Video) → Chế độ cửa sổ (Window Mode)**.
2. Chọn **Không viền (Borderless)** hoặc **Cửa sổ (Windowed)** *(khuyên dùng **Không viền** để vừa tràn toàn màn hình vừa cho phép HUD nổi mượt lên trên game)*.
3. Giữ **`Mac Tactician`** chạy ngầm (biểu tượng **`TFT`** nhỏ sẽ nằm trên thanh Menu Bar góc phải trên cùng của Mac) và bắt đầu vào trận!

### Phím tắt tiện lợi trong trận
| Phím tắt | Chức năng |
| :--- | :--- |
| `Cmd + Shift + A` | Quét nhanh màn hình hiện tại ngay lập tức (kiểm tra Lõi / Tỉ lệ thắng) |
| `Cmd + Shift + T` | Ẩn / Hiện thủ công lớp HUD nổi |
| `Cmd + Shift + L` | Bật / Tắt chế độ Xuyên chuột (mặc định luôn bật xuyên chuột) |

---

## Dành cho Lập trình viên (Chạy hoặc Tự Build từ mã nguồn)

Yêu cầu: **macOS 13+** (có sẵn Swift / Apple Vision) và **Node.js 22.5+ / 24+**.

```bash
# 1. Tải mã nguồn
git clone https://github.com/RyoPg/mac-tactician.git
cd mac-tactician

# 2. Cài đặt thư viện
npm ci

# 3. Chạy thử ngay ở chế độ App macOS
npm run build:ocr && npm run start:mac

# 4. Đóng gói ra file cài đặt .dmg hoàn chỉnh (nằm trong thư mục release/)
npm run build:dmg
```

---

## Tuyên bố miễn trừ bản quyền (Disclaimer)

**Mac Tactician** là dự án cộng đồng mã nguồn mở độc lập, hoàn toàn miễn phí và phi thương mại:
- Ứng dụng **không** liên kết, không được tài trợ hay chứng nhận bởi **Riot Games** cũng như bất kỳ nền tảng bên thứ ba nào khác.
- Dự án tuân thủ chính sách dành cho nhà phát triển của Riot Games (*Riot Games Legal Jibber Jabber*), chỉ sử dụng **Riot Official API**, dữ liệu tĩnh từ **Data Dragon / CommunityDragon**, và công nghệ đọc hình ảnh màn hình của hệ điều hành macOS (**không** can thiệp, sửa đổi hay đọc bộ nhớ RAM của trò chơi — an toàn 100% cho tài khoản người chơi).
