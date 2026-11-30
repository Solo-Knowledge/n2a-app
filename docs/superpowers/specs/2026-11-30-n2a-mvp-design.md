# n2a-cli — Thiết kế MVP: chuyển tiểu thuyết (.txt) thành audio

Ngày: 2026-11-30

## 1. Mục đích

Người dùng muốn **tự nghe** tiểu thuyết tiếng Việt thay vì đọc. MVP cần hoàn thành **một lần chuyển thể trọn vẹn**: đưa vào một file `.txt` tiếng Việt dài từ 1000 từ trở lên, nhận về **một file audio** nghe liền mạch từ đầu đến cuối.

Hiện tại dùng dịch vụ TTS miễn phí. Sau này có thể chuyển sang dịch vụ khác hoặc công cụ TTS open-source chạy trên máy. Vì vậy phần giao tiếp với dịch vụ TTS phải **được chuẩn hóa và tách thành module riêng** (đây là yêu cầu của người dùng).

## 2. Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Chạy một lệnh: file `.txt` (UTF-8, tiếng Việt) → một file `.mp3`.
- Chạy được với văn bản từ 1000 từ đến cỡ vài chương (khoảng 5.000–20.000 từ) mà không cần can thiệp tay.
- Giọng đọc tiếng Việt nghe tự nhiên và rõ ràng. Có thể chọn giọng và tốc độ đọc.
- Thêm provider mới chỉ cần viết một module mới. Không phải sửa phần cắt văn bản, phần điều phối hay phần ghép audio.

**Không làm trong MVP**
- Mỗi nhân vật một giọng, đọc có cảm xúc, nhạc nền.
- Đầu vào epub, pdf hoặc lấy truyện từ web.
- Giao diện đồ họa hoặc web.
- Chuẩn hóa văn bản tiếng Việt chuyên sâu (đọc số, viết tắt, từ Hán Việt...). Để dịch vụ TTS tự xử lý.
- Phát hành hoặc chia sẻ audio cho người khác.

**Phản mục tiêu** (dù chạy được vẫn tính là thất bại)
- **Âm thầm bỏ sót hoặc lặp lại** một đoạn văn bản. Nếu một đoạn không chuyển được thì phải báo lỗi rõ ràng, không được xuất ra một file thiếu nội dung như thể đã xong.
- Phần lõi phụ thuộc trực tiếp vào `edge-tts`, tức là đổi provider phải sửa nhiều chỗ.
- Hỏng ở đoạn thứ 80/100 thì phải chạy lại từ đầu.

## 3. Ràng buộc

- Môi trường: Linux (WSL2). Đã có sẵn Python 3.14, `uv` và `ffmpeg`.
- Miễn phí: không cần API key cho provider đầu tiên.
- Provider đầu tiên là `edge-tts`. Đây là thư viện Python dùng dịch vụ đọc của Microsoft Edge, **không phải API chính thức**, nên có thể bị giới hạn tốc độ hoặc ngừng hoạt động. Giọng tiếng Việt: `vi-VN-HoaiMyNeural` (nữ), `vi-VN-NamMinhNeural` (nam). Cần có mạng.

## 4. Các hướng đã cân nhắc

| Hướng | Ưu | Nhược |
|---|---|---|
| **A. edge-tts** ✅ *đã chọn* | Miễn phí, không cần key hay GPU, giọng tiếng Việt tốt nhất trong nhóm miễn phí, ra kết quả nhanh | Không chính thức, có thể bị chặn, cần mạng |
| B. Mô hình open-source chạy local (VieNeu-TTS, F5-TTS bản tiếng Việt, viXTTS) | Offline, không phụ thuộc bên ngoài, nhân bản được giọng | Cài đặt nặng, gần như cần GPU, chạy CPU rất chậm, đôi khi đọc sai hoặc lặp |
| C. Gói miễn phí của dịch vụ có tài khoản (FPT.AI, Zalo AI, Google Cloud) | Ổn định, chất lượng tốt | Cần tài khoản và key, hạn mức nhỏ so với độ dài tiểu thuyết |

Người dùng chọn **A** và yêu cầu chuẩn hóa giao tiếp provider để sau này chuyển sang B hoặc C.

## 5. Thiết kế

### 5.1 Cách dùng (CLI)

```
n2a convert truyen.txt -o truyen.mp3 \
    [--provider edge] [--voice vi-VN-HoaiMyNeural] [--rate 1.0]
n2a voices [--provider edge] [--lang vi]      # liệt kê giọng có sẵn
```

- Mặc định: `--provider edge`, `--voice vi-VN-HoaiMyNeural`, tốc độ bình thường.
- `--rate` là hệ số trung lập, không theo cú pháp của provider nào (`1.0` = bình thường, `1.2` = nhanh hơn 20%). Nếu sau này có `--volume`/`--pitch` thì cũng theo cách này. Việc quy đổi sang cú pháp riêng (edge: `"+20%"`) nằm trong adapter. *(quyết định của Claude)* Nếu không có `-o`, file ra lấy tên file vào và đổi đuôi thành `.mp3`.
- Trong lúc chạy, hiển thị tiến độ dạng `đoạn 37/120`.
- Kết thúc: in ra đường dẫn file và thời lượng audio. Nếu thất bại thì trả mã lỗi khác 0 và nêu rõ đoạn nào hỏng.

### 5.2 Luồng xử lý

```
.txt → [đọc file] → [làm sạch] → [cắt đoạn] → [tổng hợp từng đoạn qua provider] → [ghép] → .mp3
                                                  ↕
                                            cache theo đoạn (để chạy tiếp)
```

1. **Đọc file**: đọc UTF-8 (bỏ BOM nếu có). Nếu file không phải UTF-8 thì báo lỗi rõ ràng, không đoán bảng mã.
2. **Làm sạch**: chuẩn hóa Unicode về NFC (rất quan trọng với dấu tiếng Việt), gộp khoảng trắng thừa, bỏ ký tự điều khiển, giữ nguyên dấu câu. Giữ ranh giới đoạn văn.
   - **Nhận biết đoạn văn** *(quyết định của Claude, đã đối chiếu với file mẫu, xem 5.4)*: nếu file có dòng trống thì dòng trống là ranh giới đoạn văn. Nếu không có thì mỗi lần xuống dòng là một đoạn văn. Trong cả hai trường hợp, hai dòng sẽ được **nối lại** khi dòng trên không kết thúc bằng dấu câu kết thúc câu và dòng dưới bắt đầu bằng chữ thường, để xử lý file bị ngắt dòng cố định giữa câu. Cần có test cho cả ba kiểu file.
   - **Đoạn văn không có dấu kết câu** (tiêu đề chương, dòng thông báo hệ thống như `Cấp bậc danh sách hiện tại: cấp 1, Bạo Thực Giả`): thêm dấu `.` vào cuối khi gửi cho provider, để giọng đọc ngắt nghỉ chứ không đọc dính vào câu sau. Dấu được thêm này không tính khi kiểm tra bất biến ở bước 3, vì bất biến chỉ so phần chữ và số. Tiêu đề chương (dòng đầu file, hoặc dòng bắt đầu bằng `Chương <số>`) được tách thành một đoạn gửi đi riêng, sau nó là khoảng lặng dài (khoảng 1,5 giây). *(quyết định của Claude)*
3. **Cắt đoạn**: tách theo đoạn văn trước, rồi theo câu (`.`, `!`, `?`, `…`, dấu ngoặc kép đóng). Gom các câu lại thành từng đoạn không vượt quá `max_chunk_chars` do provider khai báo. Câu nào dài hơn giới hạn thì cắt ở dấu phẩy hoặc chấm phẩy, cuối cùng mới cắt ở khoảng trắng. **Bất biến bắt buộc**: nối văn bản của tất cả các đoạn lại (bỏ qua khoảng trắng) phải bằng đúng văn bản sau khi làm sạch. Cần có test kiểm tra điều này.
   - **Đoạn văn ngắn**: nhiều đoạn văn ngắn liền nhau (ví dụ lời thoại) được gom vào chung một đoạn gửi đi, miễn là không vượt giới hạn. Mục đích là tránh gửi hàng trăm request nhỏ. Khoảng lặng giữa các đoạn văn (bước 6) chỉ chèn ở chỗ ranh giới đoạn gửi đi trùng với cuối đoạn văn. Bên trong một đoạn gửi đi, dấu câu tự tạo ra quãng nghỉ. *(quyết định của Claude)*
   - **Phần không đọc được**: dòng không có chữ cái hay chữ số nào (dấu ngắt cảnh `***`, `---`, `* * *`, dòng chỉ có dấu câu) thì không gửi cho provider. Thay vào đó là một khoảng lặng dài hơn (khoảng 1,5 giây). Những dòng này được đánh dấu "không đọc" và vẫn tính trong bất biến ở trên, nên không bị coi là bỏ sót. *(quyết định của Claude)*
4. **Tổng hợp**: gọi provider cho từng đoạn. Lỗi tạm thời được thử lại với thời gian chờ tăng dần (mặc định 3 lần). Hết số lần thử thì dừng và báo lỗi.
   - Edge trả về "không có audio" (`NoAudioReceived`) cho một đoạn có chữ thì tính là lỗi tạm thời: thử lại, hết lượt thì dừng. *(quyết định của Claude)*
   - **Kiểm tra độ phủ**: dùng `ffprobe` đo thời lượng audio của mỗi đoạn rồi so với độ dài văn bản. Nếu ngắn bất thường (ví dụ dưới khoảng 40% thời lượng dự kiến theo tốc độ đọc) thì coi là audio bị cụt: thử lại, hết lượt thì dừng. Ngưỡng này hiệu chỉnh khi thử nghiệm thực tế. MVP chưa dùng word-boundary của edge. *(quyết định của Claude)* Số request chạy song song thấp và cấu hình được (mặc định 1–2), để tránh bị giới hạn.
5. **Cache và chạy tiếp**: audio của mỗi đoạn được lưu vào thư mục làm việc (ví dụ `.n2a/<hash-file>/`). Khóa cache là hash của (provider, voice, cài đặt, văn bản đoạn). Chạy lại cùng lệnh thì bỏ qua các đoạn đã có. Xóa thư mục làm việc sau khi thành công (có cờ `--keep-work` để giữ lại).
6. **Ghép**: dùng `ffmpeg` nối các đoạn theo đúng thứ tự thành một file mp3. Chèn một khoảng lặng ngắn giữa các đoạn văn (khoảng 0,5–0,8 giây) để nghe tự nhiên. Ghép bằng ffmpeg thì vẫn hoạt động khi provider sau này trả về WAV hoặc định dạng khác.

### 5.3 Chuẩn giao tiếp provider (phần người dùng yêu cầu)

Phần lõi chỉ biết đến interface này. Chỉ module `providers/edge.py` được import `edge_tts`.

```python
@dataclass(frozen=True)
class Voice:
    id: str            # "vi-VN-HoaiMyNeural"
    name: str
    language: str      # "vi-VN"
    gender: str | None

@dataclass(frozen=True)
class SynthesisSettings:
    voice: str
    rate: float = 1.0      # hệ số; 1.0 = bình thường; adapter tự quy đổi (edge: 1.2 → "+20%")
    volume: float = 1.0
    pitch: float = 0.0     # đơn vị do provider quy đổi; provider không hỗ trợ thì bỏ qua

@dataclass(frozen=True)
class AudioChunk:
    data: bytes
    format: str            # "mp3" | "wav" ...
    sample_rate: int | None

class TTSProvider(Protocol):
    name: str
    max_chunk_chars: int                       # giới hạn để bộ cắt đoạn dùng
    async def synthesize(self, text: str, settings: SynthesisSettings) -> AudioChunk: ...
    async def list_voices(self, language: str | None = None) -> list[Voice]: ...
```

- **Lỗi chuẩn hóa**: `ProviderError` là lớp gốc, gồm `TransientProviderError` (mạng, bị giới hạn tốc độ, timeout, nên thử lại) và `PermanentProviderError` (giọng không tồn tại, văn bản bị từ chối, không thử lại). Provider phải chuyển lỗi riêng của thư viện thành các loại lỗi này.
- **Registry**: một bảng `tên → factory` (ví dụ `{"edge": EdgeProvider}`). CLI chọn provider qua `--provider`. Thêm provider mới gồm: viết module, đăng ký tên, viết test theo bộ test chung.
- **Bộ test chung cho provider**: một bộ test mà provider nào cũng phải qua, kiểm tra trả về audio không rỗng, `format` hợp lệ, lỗi được chuyển đúng loại và `list_voices` có lọc theo ngôn ngữ.
- **FakeProvider** cho test: sinh audio im lặng (hoặc tiếng beep) có độ dài tỉ lệ với văn bản, để test toàn bộ luồng mà không cần mạng.

### 5.4 File mẫu thực tế: `god-eater-chapter1.txt`

Người dùng cung cấp một chương mẫu ở thư mục gốc repo. Kết quả phân tích:
- UTF-8, không có BOM, xuống dòng kiểu LF, đã ở dạng NFC.
- Khoảng 2.666 từ (tính theo âm tiết) và khoảng 16.000 ký tự. Như vậy là trên ngưỡng 1000 từ, và với giới hạn khoảng 2.000 ký tự thì cần khoảng 8–10 request.
- 147 đoạn văn, ngăn cách bằng **đúng một dòng trống**. Không có dòng nào bị ngắt giữa câu. Đoạn dài nhất 317 ký tự.
- Khoảng 40 đoạn là lời thoại trong ngoặc kép thẳng `"`. Ký tự đặc biệt chỉ gồm `. , " ? : '`. Không có dấu ngắt cảnh, ký tự lạ hay từ tiếng Anh. Có số kiểu `ngày 1 tháng 1 năm 2000` và `24 giờ`, để edge tự đọc.
- 4 đoạn không có dấu kết câu: tiêu đề chương và 3 dòng thông báo hệ thống. Đây là lý do có quy tắc thêm dấu `.` ở 5.2.

File này là **bài kiểm tra nghiệm thu thủ công** cho MVP (mục 6). Vì là nội dung truyện có bản quyền, file **không được commit** mà được thêm vào `.gitignore`. Test tự động dùng văn bản tự soạn mô phỏng các đặc điểm trên. *(quyết định của Claude)*

### 5.5 Cấu trúc mã đề xuất

```
src/n2a/
  cli.py            # lệnh convert, voices
  text/loader.py    # đọc file
  text/clean.py     # làm sạch
  text/chunker.py   # cắt đoạn
  pipeline.py       # điều phối: tổng hợp, retry, cache, tiến độ
  audio/assemble.py # ghép bằng ffmpeg
  providers/base.py # interface, dataclass, lỗi, registry
  providers/edge.py
  providers/fake.py
tests/
```

Viết bằng Python, quản lý bằng `uv`, cài thành lệnh `n2a`.

## 6. Tiêu chí hoàn thành MVP

- Với `god-eater-chapter1.txt` (và sau đó một chương dài hơn nếu có), `n2a convert` cho ra một file mp3 phát được trọn vẹn. Nghe lại thấy không mất hoặc lặp đoạn, dấu tiếng Việt được đọc đúng.
- Ngắt mạng giữa chừng rồi chạy lại: chỉ các đoạn còn thiếu được tổng hợp lại.
- Toàn bộ luồng chạy được với `FakeProvider` trong test mà không cần mạng. Bộ test chung chạy được với `edge`, đánh dấu là test cần mạng.
- Chuyển provider (`--provider fake`) không phải sửa gì ngoài thư mục `providers/`.

## 7. Để lại cho người xây dựng

- Chọn thư viện CLI (argparse/typer/click) và cách hiển thị tiến độ.
- Con số cụ thể cho `max_chunk_chars` của edge. Nên thử nghiệm thực tế; khoảng 1.500–3.000 ký tự là hợp lý.
- Độ dài khoảng lặng giữa các đoạn văn, bitrate mp3 đầu ra.
- Kiểm tra phiên bản `edge-tts` hiện tại còn hoạt động không, và API cụ thể của nó (`Communicate`, `list_voices`) trước khi viết adapter.
