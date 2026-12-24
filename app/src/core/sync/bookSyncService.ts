import {
  BookImportResult,
  BookPack,
  BooksManifest,
  BooksManifestEntry,
} from '../types';
import { AppRepository } from '../db/repository';
import { decompressPackBytes } from './syncService';

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function normalizeBookServerUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Vui lòng nhập địa chỉ máy chủ PC (ví dụ: 192.168.1.10:8765).');
  }
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  if (/books_manifest\.json(\?.*)?$/i.test(withScheme)) {
    return withScheme;
  }
  return `${withScheme.replace(/\/+$/, '')}/books_manifest.json`;
}

export function resolveBookAssetUrl(
  manifestUrl: string,
  assetPath: string
): string {
  if (/^https?:\/\//i.test(assetPath)) {
    return assetPath;
  }
  const base = manifestUrl
    .trim()
    .replace(/\/books_manifest\.json(\?.*)?$/i, '')
    .replace(/\/+$/, '');
  const rel = assetPath.replace(/^\/+/, '');
  return `${base}/${rel}`;
}

export function validateBooksManifest(data: unknown): BooksManifest {
  if (!data || typeof data !== 'object') {
    throw new Error('Danh sách sách (books_manifest.json) không hợp lệ.');
  }
  const obj = data as Record<string, unknown>;
  if (obj.schema_version !== 1) {
    throw new Error(
      `Phiên bản schema books_manifest không được hỗ trợ: ${String(obj.schema_version)}`
    );
  }
  if (!Array.isArray(obj.books)) {
    throw new Error('books_manifest.json thiếu danh sách books.');
  }
  for (const item of obj.books) {
    if (!item || typeof item !== 'object') {
      throw new Error('Mục sách trong books_manifest.json không hợp lệ.');
    }
    const b = item as Record<string, unknown>;
    if (typeof b.id !== 'string' || !b.id.trim()) {
      throw new Error('Mục sách thiếu id.');
    }
    if (typeof b.title !== 'string' || !b.title.trim()) {
      throw new Error(`Sách "${b.id}" thiếu tiêu đề.`);
    }
    if (typeof b.url !== 'string' || !b.url.trim()) {
      throw new Error(`Sách "${b.title}" thiếu đường dẫn tải.`);
    }
  }
  return obj as unknown as BooksManifest;
}

export function validateBookPack(data: unknown): BookPack {
  if (!data || typeof data !== 'object') {
    throw new Error('File sách không hợp lệ (không phải JSON object).');
  }
  const obj = data as Record<string, unknown>;
  if (obj.schema_version !== 1) {
    throw new Error(
      `Phiên bản schema gói sách không được hỗ trợ: ${String(obj.schema_version)}`
    );
  }
  if (obj.pack_type !== 'book') {
    throw new Error(
      'File này không phải gói sách (thiếu pack_type: "book"). Hãy dùng mục Nhập báo nếu đây là gói tin tức.'
    );
  }
  if (!obj.book || typeof obj.book !== 'object') {
    throw new Error('Gói sách thiếu thông tin book.');
  }
  const book = obj.book as Record<string, unknown>;
  if (typeof book.id !== 'string' || !book.id.trim()) {
    throw new Error('Thông tin sách thiếu id.');
  }
  if (typeof book.title !== 'string' || !book.title.trim()) {
    throw new Error('Thông tin sách thiếu title.');
  }
  if (book.language !== 'ja' && book.language !== 'zh') {
    throw new Error(`Ngôn ngữ sách không được hỗ trợ: ${String(book.language)}`);
  }
  if (
    book.script !== 'ja' &&
    book.script !== 'zh-Hans' &&
    book.script !== 'zh-Hant'
  ) {
    throw new Error(`Hệ chữ sách không được hỗ trợ: ${String(book.script)}`);
  }
  if (!Array.isArray(obj.chapters) || obj.chapters.length === 0) {
    throw new Error('Gói sách không có chương nào (chapters rỗng).');
  }
  if (!obj.vocab || typeof obj.vocab !== 'object') {
    throw new Error('Gói sách thiếu từ điển vocab.');
  }
  return obj as unknown as BookPack;
}

export async function importBookPackFromBytes(
  repo: AppRepository,
  bytes: Uint8Array
): Promise<BookImportResult> {
  try {
    const rawJson = decompressPackBytes(bytes);
    const parsed = JSON.parse(rawJson) as unknown;
    const pack = validateBookPack(parsed);
    const { bookId, chaptersAdded, vocabAdded } = await repo.upsertBookPack(pack);
    return {
      ok: true,
      bookId,
      title: pack.book.title,
      chaptersAdded,
      vocabAdded,
    };
  } catch (err) {
    return {
      ok: false,
      chaptersAdded: 0,
      vocabAdded: 0,
      error:
        err instanceof Error
          ? err.message
          : 'Không thể giải nén hoặc đọc file gói sách.',
    };
  }
}

export async function pickAndImportLocalBook(
  repo: AppRepository
): Promise<BookImportResult | null> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const DocumentPicker = require('expo-document-picker') as {
    getDocumentAsync: (opts?: Record<string, unknown>) => Promise<{
      canceled: boolean;
      assets?: Array<{ uri: string; name: string; size?: number }>;
    }>;
  };
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const FileSystem = require('expo-file-system') as {
    readAsStringAsync: (
      uri: string,
      opts?: Record<string, unknown>
    ) => Promise<string>;
    EncodingType: { Base64: string; UTF8: string };
  };

  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'application/gzip', 'application/x-gzip', '*/*'],
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  try {
    const isGz = asset.name.toLowerCase().endsWith('.gz');
    if (isGz) {
      const b64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const bytes = base64ToUint8Array(b64);
      return importBookPackFromBytes(repo, bytes);
    }

    const text = await FileSystem.readAsStringAsync(asset.uri, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    const parsed = JSON.parse(text) as unknown;
    const pack = validateBookPack(parsed);
    const { bookId, chaptersAdded, vocabAdded } = await repo.upsertBookPack(pack);
    return {
      ok: true,
      bookId,
      title: pack.book.title,
      chaptersAdded,
      vocabAdded,
    };
  } catch (err) {
    return {
      ok: false,
      chaptersAdded: 0,
      vocabAdded: 0,
      error:
        err instanceof Error
          ? err.message
          : 'Lỗi đọc file sách từ thiết bị.',
    };
  }
}

async function fetchWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetchImpl(url);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Hết thời gian kết nối. Hãy kiểm tra PC và điện thoại đang cùng mạng Wi-Fi.'
      );
    }
    throw new Error(
      'Không kết nối được máy chủ Wi-Fi PC. Hãy kiểm tra địa chỉ IP, cổng và tường lửa.'
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBooksManifest(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<BooksManifest> {
  const manifestUrl = normalizeBookServerUrl(serverUrl);
  const res = await fetchWithTimeout(manifestUrl, fetchImpl, 12000);
  if (!res.ok) {
    throw new Error(
      `Máy chủ trả về lỗi HTTP ${res.status} khi tải books_manifest.json.`
    );
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error('Phản hồi từ máy chủ không phải JSON hợp lệ.');
  }
  return validateBooksManifest(data);
}

export async function downloadAndImportBookFromServer(
  repo: AppRepository,
  serverUrl: string,
  entry: BooksManifestEntry,
  fetchImpl: typeof fetch = fetch
): Promise<BookImportResult> {
  try {
    const manifestUrl = normalizeBookServerUrl(serverUrl);
    const packUrl = resolveBookAssetUrl(manifestUrl, entry.url);
    const res = await fetchWithTimeout(packUrl, fetchImpl, 45000);
    if (!res.ok) {
      throw new Error(
        `Không thể tải sách "${entry.title}" (HTTP ${res.status}).`
      );
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return await importBookPackFromBytes(repo, bytes);
  } catch (err) {
    return {
      ok: false,
      chaptersAdded: 0,
      vocabAdded: 0,
      error:
        err instanceof Error
          ? err.message
          : 'Tải sách từ Wi-Fi PC thất bại.',
    };
  }
}
