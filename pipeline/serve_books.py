"""Private local Wi-Fi HTTP server for transferring .book.json.gz packs to mobile app."""
from __future__ import annotations

import argparse
import functools
import json
import socket
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import List, Optional


def detect_lan_ip() -> str:
    """Detect local LAN IP address without sending external packets."""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
        finally:
            sock.close()
    except OSError:
        pass
    try:
        hostname_ip = socket.gethostbyname(socket.gethostname())
        if hostname_ip:
            return hostname_ip
    except OSError:
        pass
    return "127.0.0.1"


class BookServerHandler(SimpleHTTPRequestHandler):
    """CORS-enabled static handler with accurate Content-Type for .book.json.gz and .json."""

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".gz": "application/gzip",
        ".json": "application/json; charset=utf-8",
    }

    def guess_type(self, path: str) -> str:
        low = str(path).lower()
        if low.endswith(".book.json.gz") or low.endswith(".gz"):
            return "application/gzip"
        if low.endswith(".json"):
            return "application/json; charset=utf-8"
        return super().guess_type(path)

    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.end_headers()

    def log_message(self, format: str, *args) -> None:
        sys.stdout.write(f"[HTTP] {self.address_string()} - {format % args}\n")
        sys.stdout.flush()


def _print_qr(url: str) -> None:
    try:
        import qrcode  # type: ignore

        qr = qrcode.QRCode(border=1)
        qr.add_data(url)
        qr.make(fit=True)
        print("\nMã QR (quét để mở hoặc copy URL):")
        qr.print_ascii(invert=True)
    except Exception:
        print(f"\n(Không hiển thị được QR code; hãy nhập thủ công URL: {url})")


def _print_manifest_summary(serve_dir: Path) -> None:
    manifest_path = serve_dir / "books_manifest.json"
    if not manifest_path.exists():
        print("  (Chưa tìm thấy books_manifest.json trong thư mục này.)")
        return
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        books = data.get("books", [])
        if not books:
            print("  (Danh sách sách trống.)")
            return
        print(f"\nDanh sách sách sẵn sàng ({len(books)} cuốn):")
        for idx, b in enumerate(books, start=1):
            size_kb = b.get("size_bytes", 0) / 1024.0
            print(
                f"  {idx}. {b.get('title')} — {b.get('author') or 'Khuyết danh'} "
                f"[{b.get('script')}, {b.get('chapter_count')} chương, {size_kb:.1f} KB]"
            )
    except Exception as exc:
        print(f"  (Lỗi đọc books_manifest.json: {exc})")


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Serve packaged JP/ZH books over private local Wi-Fi."
    )
    parser.add_argument(
        "--dir",
        type=str,
        default="pipeline/books_out",
        help="Directory containing books_manifest.json and *.book.json.gz (default: pipeline/books_out).",
    )
    parser.add_argument("--port", type=int, default=8765, help="Port to bind on 0.0.0.0 (default: 8765).")
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    serve_dir = Path(args.dir).resolve()
    serve_dir.mkdir(parents=True, exist_ok=True)

    lan_ip = detect_lan_ip()
    base_url = f"http://{lan_ip}:{args.port}"

    print("=" * 60)
    print("  MÁY CHỦ SÁCH RIÊNG TƯ QUA WI-FI NỘI BỘ (JP/ZH Reader)")
    print("=" * 60)
    print(f"Thư mục phục vụ : {serve_dir}")
    print(f"Địa chỉ máy chủ : {base_url}")
    print(f"Manifest JSON   : {base_url}/books_manifest.json")
    print("\nHướng dẫn:")
    print("  1. Kết nối điện thoại và máy tính vào CÙNG mạng Wi-Fi.")
    print(f"  2. Mở app JP/ZH Reader -> Thư viện sách -> Nhập địa chỉ: {base_url}")
    print("  3. Chọn sách muốn tải về máy để đọc 100% offline.")
    print("  4. Nhấn Ctrl+C để dừng máy chủ sau khi tải xong.")

    _print_manifest_summary(serve_dir)
    _print_qr(base_url)

    handler = functools.partial(BookServerHandler, directory=str(serve_dir))
    server = ThreadingHTTPServer(("0.0.0.0", args.port), handler)
    print(f"\nĐang lắng nghe tại 0.0.0.0:{args.port} ...\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nĐã dừng máy chủ sách.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
