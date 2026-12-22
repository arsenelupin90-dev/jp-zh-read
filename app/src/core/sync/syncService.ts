import pako from 'pako';
import {
  ContentPack,
  Manifest,
  ManifestPackEntry,
  SyncResult,
} from '../types';
import { AppRepository } from '../db/repository';

export function validateManifest(data: unknown): Manifest {
  if (!data || typeof data !== 'object') {
    throw new Error('Manifest không hợp lệ (không phải JSON object).');
  }
  const obj = data as Record<string, unknown>;
  if (obj.schema_version !== 1) {
    throw new Error(`Phiên bản schema manifest không được hỗ trợ: ${String(obj.schema_version)}`);
  }
  if (!Array.isArray(obj.packs)) {
    throw new Error('Manifest thiếu danh sách packs.');
  }
  return obj as unknown as Manifest;
}

export function validateContentPack(data: unknown): ContentPack {
  if (!data || typeof data !== 'object') {
    throw new Error('Gói nội dung không hợp lệ (không phải JSON object).');
  }
  const obj = data as Record<string, unknown>;
  if (obj.schema_version !== 1) {
    throw new Error(`Phiên bản schema pack không được hỗ trợ: ${String(obj.schema_version)}`);
  }
  if (typeof obj.pack_id !== 'string' || !obj.pack_id.trim()) {
    throw new Error('Gói nội dung thiếu pack_id.');
  }
  if (!Array.isArray(obj.articles)) {
    throw new Error('Gói nội dung thiếu mảng articles.');
  }
  if (!obj.vocab || typeof obj.vocab !== 'object') {
    throw new Error('Gói nội dung thiếu từ điển vocab.');
  }
  return obj as unknown as ContentPack;
}

export function decompressPackBytes(bytes: Uint8Array): string {
  // Check gzip magic header 0x1f 0x8b
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip) {
    return pako.ungzip(bytes, { to: 'string' });
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export function resolvePackUrl(baseFeedUrl: string, packPath: string): string {
  if (/^https?:\/\//i.test(packPath)) {
    return packPath;
  }
  const cleanBase = baseFeedUrl.trim().replace(/\/manifest\.json$/i, '').replace(/\/+$/, '');
  const cleanPath = packPath.replace(/^\/+/, '');
  return `${cleanBase}/${cleanPath}`;
}

function normalizeManifestUrl(feedUrl: string): string {
  const trimmed = feedUrl.trim();
  if (!trimmed) {
    throw new Error('Chưa cấu hình URL nguồn báo (Feed URL).');
  }
  if (/manifest\.json(\?.*)?$/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed.replace(/\/+$/, '')}/manifest.json`;
}

export async function importPackFromJson(
  repo: AppRepository,
  rawJson: string,
  meta?: { date?: string; sha256?: string; sizeBytes?: number }
): Promise<{ packId: string; articlesAdded: number; vocabAdded: number }> {
  const parsed = JSON.parse(rawJson) as unknown;
  const pack = validateContentPack(parsed);
  const { articlesAdded, vocabAdded } = await repo.upsertContentPack(pack, meta);
  return { packId: pack.pack_id, articlesAdded, vocabAdded };
}

export async function importPackFromGzip(
  repo: AppRepository,
  gzipBytes: Uint8Array,
  meta?: { date?: string; sha256?: string; sizeBytes?: number }
): Promise<{ packId: string; articlesAdded: number; vocabAdded: number }> {
  const rawJson = decompressPackBytes(gzipBytes);
  return importPackFromJson(repo, rawJson, {
    ...meta,
    sizeBytes: meta?.sizeBytes ?? gzipBytes.byteLength,
  });
}

/**
 * Fetches manifest.json from the configured GitHub Pages feed URL,
 * downloads any unseen (or updated sha256) packs, gunzips via pako,
 * validates schema_version, and upserts transactionally into SQLite.
 */
export async function syncFromFeed(
  repo: AppRepository,
  feedUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<SyncResult> {
  const updatedAt = new Date().toISOString();
  let packsDownloaded = 0;
  let articlesAdded = 0;
  let vocabAdded = 0;
  let skippedPacks = 0;

  try {
    const manifestUrl = normalizeManifestUrl(feedUrl);
    const manifestRes = await fetchImpl(manifestUrl);
    if (!manifestRes.ok) {
      throw new Error(`Không thể tải manifest (${manifestRes.status})`);
    }
    const manifest = validateManifest(await manifestRes.json());

    for (const entry of manifest.packs as ManifestPackEntry[]) {
      const alreadySynced = await repo.hasSyncedPack(entry.id, entry.sha256);
      if (alreadySynced) {
        skippedPacks += 1;
        continue;
      }

      const packUrl = resolvePackUrl(manifestUrl, entry.url);
      const packRes = await fetchImpl(packUrl);
      if (!packRes.ok) {
        throw new Error(`Không thể tải gói ${entry.id} (${packRes.status})`);
      }

      const buf = new Uint8Array(await packRes.arrayBuffer());
      const res = await importPackFromGzip(repo, buf, {
        date: entry.date,
        sha256: entry.sha256,
        sizeBytes: entry.size_bytes || buf.byteLength,
      });
      packsDownloaded += 1;
      articlesAdded += res.articlesAdded;
      vocabAdded += res.vocabAdded;
    }

    await repo.updateSettings({ lastSyncAt: updatedAt });

    return {
      ok: true,
      packsDownloaded,
      articlesAdded,
      vocabAdded,
      skippedPacks,
      updatedAt,
    };
  } catch (err) {
    return {
      ok: false,
      packsDownloaded,
      articlesAdded,
      vocabAdded,
      skippedPacks,
      error: err instanceof Error ? err.message : String(err),
      updatedAt,
    };
  }
}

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

/**
 * Picks a local .json or .json.gz pack via expo-document-picker and imports it offline.
 */
export async function pickAndImportLocalPack(
  repo: AppRepository
): Promise<SyncResult | null> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const DocumentPicker = require('expo-document-picker') as {
    getDocumentAsync: (opts?: Record<string, unknown>) => Promise<{
      canceled: boolean;
      assets?: Array<{ uri: string; name: string; size?: number }>;
    }>;
  };
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const FileSystem = require('expo-file-system') as {
    readAsStringAsync: (uri: string, opts?: Record<string, unknown>) => Promise<string>;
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
  const updatedAt = new Date().toISOString();

  try {
    const isGz = asset.name.toLowerCase().endsWith('.gz');
    let imported: { packId: string; articlesAdded: number; vocabAdded: number };

    if (isGz) {
      const b64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const bytes = base64ToUint8Array(b64);
      imported = await importPackFromGzip(repo, bytes, {
        sizeBytes: asset.size ?? bytes.byteLength,
      });
    } else {
      const text = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      imported = await importPackFromJson(repo, text, {
        sizeBytes: asset.size ?? text.length,
      });
    }

    await repo.updateSettings({ lastSyncAt: updatedAt });

    return {
      ok: true,
      packsDownloaded: 1,
      articlesAdded: imported.articlesAdded,
      vocabAdded: imported.vocabAdded,
      skippedPacks: 0,
      updatedAt,
    };
  } catch (err) {
    return {
      ok: false,
      packsDownloaded: 0,
      articlesAdded: 0,
      vocabAdded: 0,
      skippedPacks: 0,
      error: err instanceof Error ? err.message : String(err),
      updatedAt,
    };
  }
}
