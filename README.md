# JustTrans

Dịch lời thoại trong tranh manhwa (tiếng Hàn, tiếng Anh) sang tiếng Việt ngay trên trang, dùng Gemini Flash-Lite.

## Cài đặt
1. Giải nén vào một thư mục cố định. Xóa thư mục là extension ngừng chạy.
2. Mở `chrome://extensions` (Edge: `edge://extensions`, Cốc Cốc: `coccoc://extensions`).
3. Bật **Chế độ dành cho nhà phát triển**, bấm **Tải tiện ích đã giải nén**, chọn thư mục có tệp `manifest.json`.

API key: dán vào phần cài đặt của extension, hoặc tạo tệp `config.local.json` cạnh `manifest.json` với nội dung `{"geminiApiKey":"..."}` để nạp sẵn. Tệp này không nằm trong git. Đừng chia sẻ thư mục hay tệp zip có chứa nó.

## Cách dùng
1. Mở một chương truyện, bấm biểu tượng extension, bấm **Dịch trang này**.
2. Cuộn đọc. Extension dịch sẵn 6 trang phía trước.
3. Bảng ở góc phải dưới: xem bản gốc, dừng, tiếp tục.

Ghi tên nhân vật và cách xưng hô vào ô ghi chú để các chương dịch nhất quán.

## Giới hạn
- Ảnh được gửi tới Google để dịch.
- Mỗi lần mở chương mới phải bấm nút lại.
- Không dịch chữ hiệu ứng vẽ trong tranh. Không chạy với trang vẽ truyện bằng canvas hoặc nhúng truyện trong khung (iframe).
- Trang chặn tải ảnh thì extension chụp màn hình, nên chỉ dịch được phần đang xem.

## Kiểm thử
`node --test test/*.test.js` và `node test/e2e.js` (cần Playwright; `REAL=1` gọi Gemini thật và tốn lượt).
