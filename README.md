# n2a — chuyển tiểu thuyết thành audio

Công cụ dòng lệnh chuyển một file `.txt` tiếng Việt (UTF-8) thành một file `.mp3` đọc liền mạch.

## Cài đặt

Cần có [uv](https://docs.astral.sh/uv/) và `ffmpeg`:

```bash
sudo apt install ffmpeg
uv sync                 # chạy trong repo: uv run n2a ...
uv tool install .       # hoặc cài lệnh n2a dùng ở mọi nơi
```

## Sử dụng

```bash
n2a convert truyen.txt                          # → truyen.mp3
n2a convert truyen.txt -o out/chuong1.mp3 --voice vi-VN-NamMinhNeural --rate 1.2
n2a voices --lang vi                            # liệt kê giọng đọc
```

| Tuỳ chọn | Mặc định | Ý nghĩa |
|---|---|---|
| `--provider` | `edge` | dịch vụ đọc |
| `--voice` | `vi-VN-HoaiMyNeural` | giọng đọc (nam: `vi-VN-NamMinhNeural`) |
| `--rate` | `1.0` | hệ số tốc độ; `1.2` = nhanh hơn 20% |
| `--concurrency` | `2` | số đoạn gửi đi cùng lúc; tăng lên để chạy nhanh hơn, nhưng dễ bị giới hạn hơn |
| `--keep-work` | tắt | giữ lại audio từng đoạn trong `.n2a/` |

Một chương khoảng 16.000 ký tự cho ra khoảng 13 phút audio. Với `--concurrency 2`, thời gian chạy khoảng 8–9 phút.

**Lưu ý:** provider `edge` dùng dịch vụ đọc của Microsoft Edge qua thư viện [edge-tts](https://github.com/rany2/edge-tts). Đây không phải API chính thức, cần có mạng và có thể bị giới hạn bất cứ lúc nào.

## Khi bị lỗi giữa chừng

Audio của từng đoạn được lưu trong `.n2a/`. Nếu lần chạy bị lỗi hoặc bạn bấm Ctrl+C, hãy chạy lại đúng lệnh cũ: các đoạn đã xong sẽ được dùng lại. Nếu đổi giọng hoặc tốc độ, các đoạn sẽ được đọc lại từ đầu.

Công cụ không bao giờ xuất file thiếu nội dung. Nếu một đoạn không đọc được sau 4 lần thử, hoặc audio trả về ngắn bất thường, lệnh dừng lại và báo rõ đoạn nào bị lỗi.

## Thêm provider mới

1. Tạo `src/n2a/providers/<ten>.py` cài đặt interface `TTSProvider` trong `providers/base.py` (`synthesize`, `list_voices`, `max_chunk_chars`). Đổi lỗi của thư viện sang `TransientProviderError` hoặc `PermanentProviderError`.
2. Gọi `register("<ten>", MyProvider)` ở cuối module và import module đó trong `providers/__init__.py`.
3. Viết test kế thừa `tests/providers/contract.py::ProviderContract`.

Không cần sửa phần cắt văn bản, phần điều phối hay phần ghép audio.

## Phát triển

```bash
uv run pytest                 # test offline (dùng provider giả)
uv run pytest -m network      # test thật với edge-tts
```
