# JustTrans: extension dịch manhwa sang tiếng Việt, thiết kế

Trạng thái: đã duyệt. Mục đánh dấu (*) là đề xuất của Claude, chưa được người dùng xác nhận riêng.

## Mục đích
Đọc manhwa trên web với lời thoại tiếng Việt nằm ngay trong tranh, miễn phí. Giả định (*): để tự đọc, không để đăng lại.

## Phạm vi
**Có:** Chrome, Edge, Cốc Cốc trên máy tính; bản gốc tiếng Hàn và tiếng Anh; chạy chung cho nhiều trang (*).
**Chưa có:** chữ hiệu ứng (SFX), điện thoại, tải chương về máy, đưa lên Chrome Web Store.
**Không được xảy ra:** tự gửi ảnh khi chưa bấm Dịch; tự chuyển sang mô hình trả phí hoặc chậm; làm hỏng trang gốc; lộ API key.

## Cách dùng
1. Cài thư mục extension. Key người dùng đã đưa được nạp sẵn; đổi key hoặc bấm "Kiểm tra key" trong phần cài đặt.
2. Mở chương truyện, bấm biểu tượng extension, bấm "Dịch trang này".
3. Cuộn đọc. Extension luôn dịch sẵn 6 trang phía trước chỗ đang đọc, để khi kéo không phải chờ.
4. Nút nổi ở góc trang: tiến độ, Bản dịch/Bản gốc, Dừng.

Cửa sổ extension có ô ghi chú cho từng bộ (tên nhân vật, xưng hô). Bộ truyện được nhận theo địa chỉ trang, người dùng sửa được tên (*).

## Các cách đã cân nhắc
- **A. Gemini gói miễn phí (đã chọn):** dịch tự nhiên, nhanh; có hạn mức ngày, ảnh gửi tới Google.
- **B. Chạy trên máy (PaddleOCR + trình dịch Chrome):** không giới hạn, riêng tư; dịch cứng, dễ sai xưng hô.
- **AI trả phí:** loại, vì người dùng muốn miễn phí.

## Cách hoạt động
- **Mô hình:** `gemini-3.5-flash-lite`; dự phòng `gemini-3.1-flash-lite` khi lỗi máy chủ hoặc hết hạn mức. Không dùng Flash thường: đo được 28,8 giây đến quá 45 giây mỗi lượt.
- **Tìm ảnh truyện:** ảnh lớn trong trang, kể cả ảnh tải muộn; bỏ qua logo, quảng cáo, ảnh đại diện.
- **Lấy ảnh:** tải qua phần nền của extension, kèm địa chỉ trang gốc cho trang chặn tải ngoài. Nếu vẫn bị chặn, chụp vùng đang hiển thị.
- **Ghép và cắt:** ghép các dải ảnh liền nhau để giảm số lượt; dải quá dài thì cắt ở hàng đồng màu, hoặc cho gối nhau và bỏ bong bóng trùng.
- **Dịch:** gửi ảnh, ghi chú của bộ và vài câu thoại trước đó; nhận về JSON gồm vị trí, câu gốc, câu dịch. Dữ liệu sai định dạng thì thử lại một lần.
- **Dịch trước:** một "trang" là một ảnh truyện. Nếu web cắt chương thành nhiều dải ngắn thì tính tối thiểu 6 màn hình (*). Phần đang xem luôn được ưu tiên; phần dịch trước chạy song song 2 lượt (*) và tự giảm khi bị báo quá nhanh. Kéo nhảy xa thì bỏ các lượt đang xếp hàng ở đoạn cũ, dịch từ chỗ mới. Web chỉ tải ảnh khi cuộn tới thì extension lấy địa chỉ ảnh có sẵn trong trang để tải sớm; trang không để sẵn địa chỉ thì không dịch trước được. Ảnh phải chụp màn hình mới lấy được cũng vậy.
- **Hiển thị:** lớp phủ đặt trên ảnh, nền lấy theo màu bong bóng, chữ tự co cho vừa. Ảnh gốc không bị sửa. Chữ chèn dạng văn bản thuần, không chèn HTML.
- **Lưu lại:** kết quả lưu trên máy theo ảnh và ghi chú; có nút xóa.
- **Key:** chỉ lưu trong bộ nhớ cục bộ của extension, chỉ gửi tới API của Google. Nạp lần đầu từ `config.local.json`, tách khỏi code và nằm trong `.gitignore`. Người dùng chọn dùng luôn key đã gửi, không đổi.

## Khi có lỗi
- Key sai: báo và mở phần cài đặt.
- Quá nhanh: tự chờ rồi thử lại.
- Hết hạn mức ngày ở cả hai mô hình: dừng, báo rõ, giữ phần đã dịch.
- Ảnh bị AI từ chối hoặc không tải được: giữ ảnh gốc, đánh dấu và cho thử lại.

## Kỹ thuật (*)
Manifest V3, JavaScript thuần, không cần bước build. Cần quyền đọc các trang web để tải ảnh từ máy chủ ảnh khác tên miền.

## Kiểm tra
- Kiểm thử tự động: dịch trước đủ 6 trang và ưu tiên đúng khi kéo nhảy, ghép/cắt ảnh, quy đổi tọa độ, bỏ trùng, lưu lại, xử lý lỗi.
- Chạy extension thật trong Chromium với trang truyện giả và API giả lập, có ảnh chụp để xem.
- Người dùng thử trên trang thật bằng key đã đưa. Chất lượng trên tranh thật chưa được kiểm chứng.

## Còn mở
Trang ưu tiên và ngôn ngữ bản gốc hay đọc. Chưa có thì làm bản chung trước.
