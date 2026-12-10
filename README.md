# Mac MetaTFT — Đội hình Meta & Bậc Lõi Công Nghệ (S–F) cho macOS

Ứng dụng thay thế MetaTFT dành riêng cho **macOS (Apple Silicon)**, tự động cập nhật dữ liệu trận đấu **Thách Đấu / Đại Cao Thủ / Cao Thủ** từ Riot API, hiển thị **Tỉ lệ thắng (Win%)**, **Top 4%**, **Hạng TB**, **Đồ chuẩn BIS**, **Bảng xếp hạng & So sánh 3 Lõi Công Nghệ (Bậc S / A / B / C / F)** cùng **Mini Overlay nổi đè lên màn hình game TFT**.

## Tính năng nổi bật

- **Đội hình Meta trực tiếp (Live Comps):** Xếp hạng bậc **`S / A / B / C / F`**, hiển thị **% Thắng (Top 1)**, **% Top 4**, **Hạng TB**, lối chơi (`Fast 8/9`, `Slow Roll Lv5/6/7`), và trang bị chuẩn **BIS** cho từng tướng.
- **Lõi Công Nghệ (Augments — Bậc `S / A / B / C / F` & Win%):**
  - Tự động tải đầy đủ bộ Lõi Công Nghệ tiếng Việt từ Riot Data Dragon.
  - **Khung so sánh 3 Lõi được chọn:** Chọn 3 Lõi xuất hiện trong trận để xem ngay **Bậc (`S / A / B / C / F`)**, **% Thắng**, **% Top 4**, **Hạng TB** và tự động gợi ý **Lõi tốt nhất nên chọn**.
- **Mini Overlay nổi trên cửa sổ game TFT (`⌘⇧T`):**
  - Chuyển nhanh giữa 2 tab **`Đội hình`** và **`Lõi S-F`** ngay trong game.
  - Hỗ trợ **Xuyên chuột (`⌘⇧L`)** để thao tác trong game không bị vướng.
- **Tự động cập nhật dữ liệu Meta (không cần cài API Key cho người dùng phổ thông):** Mặc định App tự tải bản cập nhật mới nhất từ GitHub Cloud snapshot.

---

## 1. Tải về & Chơi ngay (macOS)

1. Vào mục **[Releases](https://github.com/RyoPg/mac-metatft/releases)** ở cột bên phải và tải tệp **`.dmg`** (hoặc **`.zip`**) mới nhất.
2. Mở tệp `.dmg`, kéo **`Mac MetaTFT.app`** vào thư mục **Applications**.
3. Nếu macOS báo ứng dụng chưa ký Apple Developer, chạy 1 lần trong Terminal:
   ```bash
   xattr -cr "/Applications/Mac MetaTFT.app"
   ```
   Sau đó mở **Mac MetaTFT** và vào game TFT!

### Phím tắt trong trận
- `Cmd + Shift + T`: Ẩn / Hiện nhanh cửa sổ Mini Overlay.
- `Cmd + Shift + L`: Bật / Tắt chế độ **Xuyên chuột (Click-through)**.

---

## 2. Chạy hoặc Tự Build từ mã nguồn

```bash
git clone https://github.com/RyoPg/mac-metatft.git
cd mac-metatft
npm ci
```

- **Chạy App macOS:**
  ```bash
  npm run start:mac
  ```
- **Đóng gói file `Mac MetaTFT.app`:**
  ```bash
  npm run build:app
  ```
- **Đóng gói file cài đặt `.dmg`:**
  ```bash
  npm run build:dmg
  ```
- **Chạy bản Web (Safari / Chrome):**
  ```bash
  npm run dev
  ```

---

## 3. Tự đồng bộ Riot API (Tùy chọn cho chủ repo / Power User)

1. Lấy Riot API Key tại [Riot Developer Portal](https://developer.riotgames.com/).
2. Trong ứng dụng → bấm **Cấu hình Riot API** → dán `RGAPI-...` → **Lưu & Kéo dữ liệu ngay**.
3. Để GitHub Actions tự cập nhật mỗi 4 giờ: vào `Settings → Secrets and variables → Actions` → tạo/cập nhật Secret `RIOT_API_KEY`.
