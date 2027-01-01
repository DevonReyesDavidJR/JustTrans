# JustTrans

Dịch lời thoại trong tranh manhwa (tiếng Hàn, tiếng Anh) sang tiếng Việt ngay trên trang, dùng Gemini Flash-Lite. Khi hai mô hình Flash-Lite hết lượt miễn phí trong ngày, extension tự chuyển sang Gemma 4 (có hạn mức riêng, chậm hơn).

## Cài đặt
1. Giải nén vào một thư mục cố định. Xóa thư mục là extension ngừng chạy.
2. Mở `chrome://extensions` (Edge: `edge://extensions`, Cốc Cốc: `coccoc://extensions`).
3. Bật **Chế độ dành cho nhà phát triển**, bấm **Tải tiện ích đã giải nén**, chọn thư mục có tệp `manifest.json`.

API key: dán vào phần cài đặt của extension, hoặc tạo tệp `config.local.json` cạnh `manifest.json` với nội dung `{"geminiApiKey":"..."}` để nạp sẵn. Tệp này không nằm trong git. Đừng chia sẻ thư mục hay tệp zip có chứa nó.

## Cách dùng
1. Mở một chương truyện, bấm biểu tượng extension, bấm **Dịch trang này**.
2. Cuộn đọc. Extension dịch sẵn 6 trang phía trước.
3. Bảng ở góc phải dưới: xem bản gốc, dừng, tiếp tục.

AI tự nhận ra thể loại, bối cảnh, nhân vật và vai vế (ai gọi ai là gì), bổ sung dần khi đọc và dùng cho mọi chương. Bấm **Vai vế** ở góc trang truyện để xem các cặp AI đề xuất, chốt hoặc sửa lại. Xem kết quả trong cửa sổ extension; nếu sai, bấm **Phân tích lại và dịch lại**, hoặc ghi tên nhân vật và cách xưng hô vào ô ghi chú (ghi chú luôn được ưu tiên).

## Tự cập nhật
1. Mở phần cài đặt của extension, bấm **Chọn thư mục cài đặt**, chọn đúng thư mục đã nạp vào Chrome.
2. Khi Chrome hỏi quyền, chọn **Cho phép trong mọi lần truy cập**.

Extension kiểm tra GitHub mỗi 6 giờ và khi mở Chrome, rồi tự cài nếu bạn không dịch trong 10 phút gần nhất. Nếu Chrome thu lại quyền ghi, biểu tượng hiện chữ "Mới"; mở phần cài đặt và bấm **Cập nhật**. Key, ghi chú và bản dịch đã lưu được giữ nguyên.

**Phát hành bản mới:** tăng `version` trong `manifest.json` rồi push lên nhánh `main`. Repo phải ở chế độ public.

## Giới hạn
- Ảnh, tên bộ truyện và ghi chú được gửi tới Google để dịch.
- Chữ nằm trên tranh được xóa theo từng nét rồi vá nền; chỗ vá có thể hơi nhòe nếu nền nhiều chi tiết.
- Mỗi lần mở chương mới phải bấm nút lại.
- Chữ vốn đã là tiếng Việt được giữ nguyên. Chương hầu hết là tiếng Việt thì extension tự dừng.
- Chỗ nào không chắc là chữ thì giữ nguyên tranh, nên đôi khi chữ gốc còn lộ dưới bản dịch.
- Không dịch chữ hiệu ứng vẽ trong tranh. Không chạy với trang vẽ truyện bằng canvas hoặc nhúng truyện trong khung (iframe).
- Trang chặn tải ảnh thì extension chụp màn hình, nên chỉ dịch được phần đang xem.

## Kiểm thử
`node --test test/*.test.js`, `node test/e2e.js` và `node test/e2e-update.js` (cần Playwright; `REAL=1` gọi Gemini thật và tốn lượt).
