# Mac MetaTFT — Theo dõi Đội hình Meta Cập nhật Liên tục trên macOS

Ứng dụng cá nhân thay thế MetaTFT dành riêng cho **macOS (Apple Silicon)**, tập trung vào việc **tự động thu thập trận đấu Thách Đấu / Đại Cao Thủ / Cao Thủ từ Riot API**, gom cụm thành các bài Meta chuẩn (`Tier S/A/B/C`, `Avg Place`, `Top 4%`, `Win%`, `Pick Rate`, `Đồ chuẩn BIS`) kèm **cửa sổ Mini Overlay nổi trên màn hình game TFT**.

## 1. Cách chạy nhanh

### Chế độ App macOS + Mini Overlay (Khuyên dùng)
Nhấp đúp trực tiếp vào tệp **`Khởi chạy Mac MetaTFT.command`** trong Finder, hoặc mở Terminal tại thư mục dự án:

```bash
npm run start:mac
```

- **Phím tắt trong trận:**
  - `Cmd + Shift + T`: Ẩn / Hiện nhanh cửa sổ Mini Overlay góc màn hình.
  - `Cmd + Shift + L`: Bật / Tắt chế độ **Xuyên chuột (Click-through)** để thao tác chuột trong game TFT không vướng cửa sổ ghim.

### Chế độ Web (Xem trên Safari/Chrome, màn hình phụ hoặc iPad)
```bash
npm run dev
```
Sau đó mở `http://localhost:5173`.

## 2. Kích hoạt Cập nhật Đội hình Thực tế Liên tục (0đ)

1. Truy cập [Riot Developer Portal](https://developer.riotgames.com/), đăng nhập tài khoản Riot để copy **Development API Key** (hoặc đăng ký **Personal API Key** miễn phí dùng lâu dài).
2. Mở ứng dụng → bấm nút **Cấu hình Riot API** ở góc phải trên cùng → dán mã `RGAPI-...` → bấm **Lưu & Kéo dữ liệu ngay**.
3. Chọn chế độ tự động cập nhật:
   - **Tự động trong App (Mặc định):** Tự kéo trận mới mỗi `30 phút` khi mở ứng dụng.
   - **Chạy ngầm trên macOS (`launchd`) kể cả khi đóng App:**
     ```bash
     npm run daemon:install
     ```
     *(Gỡ bỏ bất kỳ lúc nào bằng `npm run daemon:uninstall`)*.
   - **Chạy 24/7 trên GitHub Actions:** Đẩy thư mục lên GitHub cá nhân, thêm Secret `RIOT_API_KEY` — workflow `.github/workflows/sync-meta.yml` sẽ tự cập nhật `data/comps.json` mỗi 4 giờ.
