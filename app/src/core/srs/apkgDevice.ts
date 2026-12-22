import { AppRepository } from '../db/repository';
import { createExpoSqliteAdapter } from '../db/expoAdapter';
import { SqliteFileCodec } from '../types';
import { exportDeckToApkgBytes, importApkgBytes } from './apkg';

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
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
 * Device-side SqliteFileCodec using expo-sqlite + expo-file-system.
 */
export function createExpoSqliteFileCodec(): SqliteFileCodec {
  return {
    async createDatabase(build) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const SQLite = require('expo-sqlite');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const FileSystem = require('expo-file-system');

      const tempName = `export_${Date.now()}.anki2`;
      const dir = `${FileSystem.cacheDirectory}apkg_tmp/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });

      const nativeDb = await SQLite.openDatabaseAsync(tempName, {}, dir);
      try {
        const adapter = createExpoSqliteAdapter(nativeDb);
        await build(adapter);
      } finally {
        await nativeDb.closeAsync?.();
      }

      const filePath = `${dir}${tempName}`;
      const b64 = await FileSystem.readAsStringAsync(filePath, {
        encoding: FileSystem.EncodingType.Base64,
      });
      await FileSystem.deleteAsync(filePath, { idempotent: true });
      return base64ToUint8(b64);
    },

    async readDatabase(bytes, read) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const SQLite = require('expo-sqlite');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const FileSystem = require('expo-file-system');

      const tempName = `import_${Date.now()}.anki2`;
      const dir = `${FileSystem.cacheDirectory}apkg_tmp/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
      const filePath = `${dir}${tempName}`;

      await FileSystem.writeAsStringAsync(filePath, uint8ToBase64(bytes), {
        encoding: FileSystem.EncodingType.Base64,
      });

      const nativeDb = await SQLite.openDatabaseAsync(tempName, {}, dir);
      try {
        const adapter = createExpoSqliteAdapter(nativeDb);
        return await read(adapter);
      } finally {
        await nativeDb.closeAsync?.();
        await FileSystem.deleteAsync(filePath, { idempotent: true });
      }
    },
  };
}

export async function shareDeckAsApkg(
  repo: AppRepository,
  deckId: string
): Promise<{ uri: string; cardCount: number }> {
  const deck = await repo.getDeckById(deckId);
  if (!deck) {
    throw new Error('Không tìm thấy bộ thẻ.');
  }
  const cards = await repo.getCardsByDeck(deckId);
  const codec = createExpoSqliteFileCodec();
  const bytes = await exportDeckToApkgBytes(deck, cards, codec);

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const FileSystem = require('expo-file-system');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Sharing = require('expo-sharing');

  const safeSlug = deck.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'deck';
  const uri = `${FileSystem.cacheDirectory}${safeSlug}.apkg`;

  await FileSystem.writeAsStringAsync(uri, uint8ToBase64(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/octet-stream',
      dialogTitle: `Xuất bộ thẻ "${deck.name}" (.apkg)`,
    });
  }

  return { uri, cardCount: cards.length };
}

export async function pickAndImportApkg(
  repo: AppRepository
): Promise<{ deckId: string; deckName: string; importedCards: number } | null> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const DocumentPicker = require('expo-document-picker');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const FileSystem = require('expo-file-system');

  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/octet-stream', 'application/zip', '*/*'],
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const b64 = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = base64ToUint8(b64);

  const codec = createExpoSqliteFileCodec();
  const imported = await importApkgBytes(bytes, codec);
  const deck = await repo.createDeck(
    imported.deckName,
    'Nhập từ file Anki .apkg',
    imported.config
  );

  for (const card of imported.cards) {
    await repo.insertCard({ ...card, deckId: deck.id });
  }

  return {
    deckId: deck.id,
    deckName: deck.name,
    importedCards: imported.cards.length,
  };
}
