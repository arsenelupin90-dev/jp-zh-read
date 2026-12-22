# Ứng dụng Học Tiếng Nhật & Tiếng Trung Offline (Reader + Anki SRS)

Ứng dụng di động **offline-first** (React Native / Expo) kết hợp **Python pipeline tự động** chạy định kỳ trên GitHub Actions — **0 tốn quota AI khi sử dụng**.

## Tính năng chính

1. **Đọc báo chính thống (Offline Reader)**
   - Nguồn báo cấu hình sẵn (đã lọc HTML, quảng cáo, menu, phát hiện bài paywall/bị cắt cụt):
     - **Tiếng Nhật (`ja`)**: Asahi Shimbun (`asahi.com`), Mainichi Shimbun (`mainichi.jp`)
     - **Tiếng Trung Giản thể (`zh-Hans`)**: 澎湃新闻 (`thepaper.cn`), 南方周末 (`infzm.com`), 联合早报 (`zaobao.com`)
     - **Tiếng Trung Phồn thể (`zh-Hant`)**: 联合报 (`udn.com`)
   - Bật/tắt **Furigana** (Nhật) và **Pinyin** (Trung).
   - Tô màu từ theo cấp độ **JLPT (N5–N1)** / **HSK 3.0 (HSK1–HSK6, HSK7-9)** hoặc trạng thái học (`Chưa biết` / `Đang học` / `Đã thuộc`).
   - Chạm từ vựng để mở popup: dạng gốc, Giản/Phồn thể (Trung), cách đọc, **âm Hán-Việt**, cấp độ, nghe phát âm TTS, nghĩa **Việt + Anh**, và nút **+ Thêm vào Flashcard** (tự động đính kèm câu ví dụ gốc + bản dịch + tên báo).
   - Mở bản dịch Tiếng Việt theo từng câu, từng đoạn hoặc toàn bài.
   - Trình đọc văn bản bằng **TTS offline của điện thoại** (đọc từng câu, tô sáng câu đang đọc, chỉnh tốc độ 0.6x–1.5x).

2. **Flashcards Spaced Repetition chuẩn Anki**
   - Hỗ trợ cả **FSRS** (Anki đời mới, chỉnh `desiredRetention` 0.70–0.97) và **SM-2** (Anki cổ điển).
   - Tùy chỉnh đầy đủ như Anki: số thẻ mới/ngày, giới hạn ôn/ngày, learning/relearning steps, graduating/easy interval, ease factor, interval modifier, leech threshold.
   - Hỗ trợ **xuất/nhập file `.apkg`** chuẩn Anki thật.

3. **Tự động cập nhật báo mới & Build `.apk` (Miễn phí trên GitHub)**
   - `.github/workflows/update-content.yml`: Chạy Python pipeline hàng ngày lúc `02:00 UTC` (09:00 sáng giờ VN), đóng gói `docs/feed/manifest.json` và `docs/feed/packs/pack_YYYY-MM-DD.json.gz`. App trên điện thoại khi có Wi-Fi sẽ tự kiểm tra và tải gói mới.
   - `.github/workflows/build-apk.yml`: Tự động build file cài đặt **`app-release.apk`** cho Android trên máy chủ GitHub — **không cần cài Android Studio hay cắm cáp điện thoại**.

---

## Cấu trúc thư mục

```text
├── app/                     # Ứng dụng React Native (Expo SDK 52, TypeScript, Expo Router)
│   ├── app/                 # Các màn hình (Đọc báo, Flashcards, Từ vựng, Cài đặt, Reader, Study, Deck Options)
│   ├── assets/              # Icon, splash và seed_pack.json (bài mẫu offline sẵn khi mở app lần đầu)
│   └── src/
│       ├── core/            # SQLite DB, FSRS, SM-2, scheduler, .apkg, sync, TTS & Jest tests
│       └── ui/              # Theme (Light/Dark), components & AppContext
├── pipeline/                # Python pipeline cào báo, NLP Nhật/Trung, từ điển offline & dịch
│   ├── config/sources.json  # Cấu hình 6 tờ báo
│   ├── src/                 # scrapers, nlp (fugashi/jieba/pypinyin/OpenCC), dictionaries (JMdict/CC-CEDICT/HSK 3.0/JLPT/Hán-Việt), translator, packager
│   ├── cache/               # Cache từ điển offline & SQLite cache bản dịch (tạo khi chạy)
│   ├── output/sample_pack.json
│   └── tests/               # Bộ test pytest
├── docs/feed/               # Static feed (manifest.json + packs/*.json.gz) cho GitHub Pages
└── .github/workflows/
    ├── update-content.yml   # Cron tự động cào báo hàng ngày
    └── build-apk.yml        # Tự động build file Android .apk
```

---

## Hướng dẫn đưa lên GitHub để dùng tự động (Khuyến nghị)

1. Tạo một repository mới trên [GitHub](https://github.com/new) (ví dụ: `jp-zh-reader`).
2. Đưa toàn bộ thư mục dự án lên GitHub (dùng **GitHub Desktop**, cài **Git**, hoặc upload trực tiếp; lưu ý không cần upload `app/node_modules/` và `pipeline/cache/`).
3. **Bật GitHub Pages để app tự tải báo mới:**
   - Vào **Settings → Pages → Build and deployment → Source**: chọn **Deploy from a branch** → nhánh `main`, thư mục **`/docs`**.
   - Link Feed của bạn sẽ là: `https://<ten-github>.github.io/<ten-repo>/feed/manifest.json`
   - Dán link này vào mục **Cài đặt → Nguồn dữ liệu (Feed URL)** trong app trên điện thoại.
4. **Tải file `.apk` cài lên Android:**
   - Vào tab **Actions → Build Android APK → Run workflow** (hoặc chờ tự chạy khi push vào `app/`).
   - Khi chạy xong, tải artifact **`app-release-apk`**, giải nén lấy file `.apk` và cài lên điện thoại Android.
5. **Chạy cập nhật báo lần đầu (tùy chọn):**
   - Vào tab **Actions → Update Daily News Content → Run workflow**.
   - Đảm bảo **Settings → Actions → General → Workflow permissions** bật **Read and write permissions**.

---

## Chạy cục bộ (Development)

### Python Pipeline
```powershell
cd pipeline
pip install -r requirements.txt
python run_pipeline.py --build-dict --limit 2 --out ../docs/feed
pytest tests -v
```
- Thêm `--no-translate` để bỏ qua bước dịch tự động (chạy cực nhanh, 100% offline).
- Thêm `--sources asahi,thepaper` để chỉ cào một số tờ báo.

### Mobile App
```powershell
cd app
npm install
npm test
npx tsc --noEmit
npx expo start
```
Quét mã QR bằng app **Expo Go** trên Android hoặc iPhone (cùng mạng Wi-Fi) để xem thử nhanh.

---

## Lưu ý hiện tại về nguồn báo & dịch tự động

- **Nguồn báo chạy trực tiếp ổn định (4/6):** `thepaper` (澎湃新闻), `infzm` (南方周末 — tự lọc bỏ bài thành viên/bị cắt cụt), `zaobao` (联合早报), `asahi` (朝日新聞).
- **Nguồn đang bị HTTP 403 từ IP hiện tại (2/6):** `udn` (联合报) và `mainichi` (毎日新聞). Khi chạy trên GitHub Actions (IP khác) có thể truy cập được, hoặc có thể đổi sang RSS mirror công khai trong `pipeline/config/sources.json`.
- **Dịch tự động Tiếng Việt:** Sử dụng `deep-translator` (Google Translate miễn phí) kèm SQLite cache. Khi gửi nhiều yêu cầu liên tục từ một IP có thể gặp HTTP 429; pipeline đã có **circuit breaker** tự ngắt an toàn để không treo và sẽ tiếp tục dịch bổ sung ở các lần chạy sau (trong khi đó app vẫn có sẵn nghĩa Anh + âm Hán-Việt + cấp độ JLPT/HSK 3.0 offline từ CC-CEDICT/JMdict/HSK 3.0/JLPT).
