import JSZip from 'jszip';
import {
  Card,
  CardState,
  Deck,
  DeckConfig,
  Language,
  ScriptType,
  SqliteFileCodec,
} from '../types';
import { DEFAULT_DECK_CONFIG, MS_PER_DAY } from './sm2';

const FIELD_SEPARATOR = '\x1f';
const ANKI_MODEL_ID = 1700000000001;
const ANKI_DECK_BASE_ID = 1700000001000;

export const ANKI_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS col (
  id INTEGER PRIMARY KEY,
  crt INTEGER NOT NULL,
  mod INTEGER NOT NULL,
  scm INTEGER NOT NULL,
  ver INTEGER NOT NULL,
  dty INTEGER NOT NULL,
  usn INTEGER NOT NULL,
  ls INTEGER NOT NULL,
  conf TEXT NOT NULL,
  models TEXT NOT NULL,
  decks TEXT NOT NULL,
  dconf TEXT NOT NULL,
  tags TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY,
  guid TEXT NOT NULL,
  mid INTEGER NOT NULL,
  mod INTEGER NOT NULL,
  usn INTEGER NOT NULL,
  tags TEXT NOT NULL,
  flds TEXT NOT NULL,
  sfld TEXT NOT NULL,
  csum INTEGER NOT NULL,
  flags INTEGER NOT NULL,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY,
  nid INTEGER NOT NULL,
  did INTEGER NOT NULL,
  ord INTEGER NOT NULL,
  mod INTEGER NOT NULL,
  usn INTEGER NOT NULL,
  type INTEGER NOT NULL,
  queue INTEGER NOT NULL,
  due INTEGER NOT NULL,
  ivl INTEGER NOT NULL,
  factor INTEGER NOT NULL,
  reps INTEGER NOT NULL,
  lapses INTEGER NOT NULL,
  left INTEGER NOT NULL,
  odue INTEGER NOT NULL,
  odid INTEGER NOT NULL,
  flags INTEGER NOT NULL,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS revlog (
  id INTEGER PRIMARY KEY,
  cid INTEGER NOT NULL,
  usn INTEGER NOT NULL,
  ease INTEGER NOT NULL,
  ivl INTEGER NOT NULL,
  lastIvl INTEGER NOT NULL,
  factor INTEGER NOT NULL,
  time INTEGER NOT NULL,
  type INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS graves (
  usn INTEGER NOT NULL,
  oid INTEGER NOT NULL,
  type INTEGER NOT NULL
);
`;

export interface ApkgImportResult {
  deckName: string;
  config: DeckConfig;
  cards: Card[];
}

interface CardMetaPayload {
  v: 1;
  language: Language;
  script: ScriptType;
  simplified: string | null;
  traditional: string | null;
  pos: string;
  vocabId: string | null;
  stability: number;
  difficulty: number;
  isLeech: boolean;
  deckConfig?: DeckConfig;
}

function simpleChecksum(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeGuid(seed: string): string {
  const h1 = simpleChecksum(seed).toString(36);
  const h2 = simpleChecksum(`${seed}_guid`).toString(36);
  return `${h1}${h2}`.slice(0, 10);
}

function cardStateToAnkiType(state: CardState): number {
  switch (state) {
    case 'new':
      return 0;
    case 'learning':
      return 1;
    case 'review':
      return 2;
    case 'relearning':
      return 3;
  }
}

function ankiTypeToCardState(type: number): CardState {
  switch (type) {
    case 1:
      return 'learning';
    case 2:
      return 'review';
    case 3:
      return 'relearning';
    case 0:
    default:
      return 'new';
  }
}

export function buildAnkiPackageJson(deck: Deck, nowMs: number = Date.now()) {
  const nowSec = Math.floor(nowMs / 1000);
  const deckId = ANKI_DECK_BASE_ID + (simpleChecksum(deck.id) % 1_000_000);

  const models = {
    [String(ANKI_MODEL_ID)]: {
      id: ANKI_MODEL_ID,
      name: 'JP-ZH News Reader',
      type: 0,
      mod: nowSec,
      usn: -1,
      sortf: 0,
      did: deckId,
      tmpls: [
        {
          name: 'Card 1',
          ord: 0,
          qfmt: '<div class="word">{{Front}}</div>',
          afmt: '{{FrontSide}}<hr id="answer"><div class="reading">{{Reading}}</div><div class="hv">{{HanViet}}</div><div class="level">{{Level}}</div><div class="meaning">{{MeaningsVi}}</div><div class="meaning-en">{{MeaningsEn}}</div><div class="example">{{Example}}</div><div class="example-vi">{{ExampleVi}}</div><div class="source">{{Source}}</div>',
          bqfmt: '',
          bafmt: '',
          did: null,
          bfont: '',
          bsize: 0,
        },
      ],
      flds: [
        'Front',
        'Reading',
        'HanViet',
        'Level',
        'MeaningsVi',
        'MeaningsEn',
        'Example',
        'ExampleVi',
        'Source',
        'Meta',
      ].map((name, ord) => ({
        name,
        ord,
        sticky: false,
        rtl: false,
        font: 'Arial',
        size: 20,
        media: [],
      })),
      css: '.card { font-family: sans-serif; font-size: 20px; text-align: center; } .word { font-size: 36px; font-weight: bold; } .hv { color: #b45309; font-weight: 600; }',
      latexPre: '',
      latexPost: '',
      latexsvg: false,
      req: [[0, 'all', [0]]],
    },
  };

  const decks = {
    '1': {
      id: 1,
      mod: nowSec,
      name: 'Default',
      usn: 0,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      browserCollapsed: false,
      desc: '',
      dyn: 0,
      conf: 1,
      extendNew: 0,
      extendRev: 0,
    },
    [String(deckId)]: {
      id: deckId,
      mod: nowSec,
      name: deck.name,
      usn: -1,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      browserCollapsed: false,
      desc: deck.description,
      dyn: 0,
      conf: 1,
      extendNew: 0,
      extendRev: 0,
    },
  };

  const dconf = {
    '1': {
      id: 1,
      mod: nowSec,
      name: 'Default',
      usn: 0,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      new: {
        bury: false,
        delays: deck.config.learningSteps,
        initialFactor: Math.round(deck.config.startingEase * 1000),
        ints: [deck.config.graduatingIntervalDays, deck.config.easyIntervalDays, 0],
        order: 1,
        perDay: deck.config.newCardsPerDay,
      },
      rev: {
        bury: false,
        ease4: deck.config.easyBonus,
        ivlFct: deck.config.intervalModifier,
        maxIvl: deck.config.maxIntervalDays,
        perDay: deck.config.maxReviewsPerDay,
        hardFactor: deck.config.hardIntervalMultiplier,
      },
      lapse: {
        delays: deck.config.relearningSteps,
        leechAction: 1,
        leechFails: deck.config.leechThreshold,
        minInt: deck.config.minIntervalDays,
        mult: deck.config.lapseNewIntervalMultiplier,
      },
    },
  };

  const conf = {
    activeDecks: [deckId],
    curDeck: deckId,
    newSpread: 0,
    collapseTime: 1200,
    timeLim: 0,
    estTimes: true,
    dueCounts: true,
    curModel: String(ANKI_MODEL_ID),
    nextPos: 1,
    sortType: 'noteFld',
    sortBackwards: false,
    addToCur: true,
    jpzhConfig: deck.config,
  };

  return { deckId, models, decks, dconf, conf };
}

/**
 * Exports a deck and its cards into a real Anki .apkg zip archive bytes
 * containing collection.anki2 (SQLite) + media ("{}").
 */
export async function exportDeckToApkgBytes(
  deck: Deck,
  cards: Card[],
  codec: SqliteFileCodec,
  nowMs: number = Date.now()
): Promise<Uint8Array> {
  const nowSec = Math.floor(nowMs / 1000);
  const { deckId, models, decks, dconf, conf } = buildAnkiPackageJson(deck, nowMs);

  const sqliteBytes = await codec.createDatabase(async (adapter) => {
    await adapter.execAsync(ANKI_SCHEMA_SQL);
    await adapter.runAsync(
      `INSERT INTO col (id, crt, mod, scm, ver, dty, usn, ls, conf, models, decks, dconf, tags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        1,
        nowSec,
        nowMs,
        nowMs,
        11,
        0,
        0,
        0,
        JSON.stringify(conf),
        JSON.stringify(models),
        JSON.stringify(decks),
        JSON.stringify(dconf),
        '{}',
      ]
    );

    for (let i = 0; i < cards.length; i += 1) {
      const card = cards[i];
      const noteId = nowMs + i * 2;
      const ankiCardId = noteId + 1;

      const meta: CardMetaPayload = {
        v: 1,
        language: card.language,
        script: card.script,
        simplified: card.simplified,
        traditional: card.traditional,
        pos: card.pos,
        vocabId: card.vocabId,
        stability: card.stability,
        difficulty: card.difficulty,
        isLeech: card.isLeech,
      };

      const fields = [
        card.frontWord,
        card.reading,
        card.hanViet,
        card.level ?? '',
        card.meaningsVi.join('; '),
        card.meaningsEn.join('; '),
        card.exampleSentence,
        card.exampleTranslationVi,
        card.sourceArticleTitle,
        JSON.stringify(meta),
      ];

      const flds = fields.join(FIELD_SEPARATOR);
      const tags = [
        card.language,
        card.level ? card.level.replace(/\s+/g, '') : '',
        card.isLeech ? 'leech' : '',
      ]
        .filter(Boolean)
        .join(' ');

      await adapter.runAsync(
        `INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          noteId,
          makeGuid(card.id),
          ANKI_MODEL_ID,
          nowSec,
          -1,
          tags ? ` ${tags} ` : '',
          flds,
          card.frontWord,
          simpleChecksum(card.frontWord),
          0,
          '',
        ]
      );

      const ankiType = cardStateToAnkiType(card.state);
      const queue = card.suspended
        ? -1
        : card.state === 'new'
          ? 0
          : card.state === 'review'
            ? 2
            : 1;
      const due =
        card.state === 'new'
          ? i + 1
          : card.state === 'review'
            ? Math.max(0, Math.round((card.dueAt - nowMs) / MS_PER_DAY))
            : Math.floor(card.dueAt / 1000);
      const ivl =
        card.state === 'review'
          ? Math.max(1, Math.round(card.intervalDays))
          : 0;
      const factor = Math.round((card.easeFactor || DEFAULT_DECK_CONFIG.startingEase) * 1000);

      await adapter.runAsync(
        `INSERT INTO cards (id, nid, did, ord, mod, usn, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ankiCardId,
          noteId,
          deckId,
          0,
          nowSec,
          -1,
          ankiType,
          queue,
          due,
          ivl,
          factor,
          card.reps,
          card.lapses,
          card.stepIndex,
          0,
          0,
          0,
          JSON.stringify({ s: card.stability, d: card.difficulty }),
        ]
      );
    }
  });

  const zip = new JSZip();
  zip.file('collection.anki2', sqliteBytes);
  zip.file('media', '{}');

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function splitList(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Imports a real Anki .apkg archive (both packs exported by this app and generic Anki decks).
 */
export async function importApkgBytes(
  apkgBytes: Uint8Array,
  codec: SqliteFileCodec,
  targetDeckName?: string,
  nowMs: number = Date.now()
): Promise<ApkgImportResult> {
  const zip = await JSZip.loadAsync(apkgBytes);
  const dbEntry =
    zip.file('collection.anki21') ?? zip.file('collection.anki2');
  if (!dbEntry) {
    throw new Error('File .apkg không hợp lệ: thiếu collection.anki2.');
  }
  const dbBytes = await dbEntry.async('uint8array');

  return codec.readDatabase(dbBytes, async (adapter) => {
    const colRow = await adapter.getFirstAsync<Record<string, unknown>>(
      'SELECT crt, conf, decks, dconf FROM col LIMIT 1'
    );

    const crtSec = Number(colRow?.crt ?? Math.floor(nowMs / 1000));
    let deckName = targetDeckName?.trim() || 'Bộ thẻ nhập từ Anki';
    let config: DeckConfig = { ...DEFAULT_DECK_CONFIG };

    if (colRow?.decks) {
      try {
        const decksObj = JSON.parse(String(colRow.decks)) as Record<
          string,
          { name?: string }
        >;
        if (!targetDeckName) {
          const nonDefault = Object.entries(decksObj).find(
            ([id, d]) => id !== '1' && d?.name && d.name !== 'Default'
          );
          if (nonDefault?.[1]?.name) {
            deckName = nonDefault[1].name;
          }
        }
      } catch {
        // fallback deck name
      }
    }

    if (colRow?.conf) {
      try {
        const confObj = JSON.parse(String(colRow.conf)) as {
          jpzhConfig?: Partial<DeckConfig>;
        };
        if (confObj.jpzhConfig) {
          config = { ...config, ...confObj.jpzhConfig };
        }
      } catch {
        // ignore
      }
    }

    const rows = await adapter.getAllAsync<Record<string, unknown>>(
      `SELECT
         c.id AS cid, c.type, c.queue, c.due, c.ivl, c.factor, c.reps, c.lapses, c.left, c.data AS cdata,
         n.flds, n.tags
       FROM cards c
       INNER JOIN notes n ON n.id = c.nid
       ORDER BY c.id ASC`
    );

    const cards: Card[] = rows.map((row, idx) => {
      const flds = String(row.flds ?? '').split(FIELD_SEPARATOR);
      const frontWord = flds[0] ?? '';
      let reading = '';
      let hanViet = '';
      let level: string | null = null;
      let meaningsVi: string[] = [];
      let meaningsEn: string[] = [];
      let exampleSentence = '';
      let exampleTranslationVi = '';
      let sourceArticleTitle = '';
      let meta: Partial<CardMetaPayload> = {};

      if (flds.length >= 10) {
        reading = flds[1] ?? '';
        hanViet = flds[2] ?? '';
        level = flds[3] || null;
        meaningsVi = splitList(flds[4] ?? '');
        meaningsEn = splitList(flds[5] ?? '');
        exampleSentence = flds[6] ?? '';
        exampleTranslationVi = flds[7] ?? '';
        sourceArticleTitle = flds[8] ?? '';
        try {
          meta = JSON.parse(flds[9] || '{}') as Partial<CardMetaPayload>;
        } catch {
          meta = {};
        }
      } else {
        // Generic Anki deck fallback (e.g. Basic Front/Back)
        meaningsVi = flds[1] ? [flds[1].replace(/<[^>]+>/g, '').trim()] : [];
        reading = flds[2] ? flds[2].replace(/<[^>]+>/g, '').trim() : '';
      }

      const language: Language =
        meta.language === 'ja' || meta.language === 'zh'
          ? meta.language
          : /[\u3040-\u30ff]/.test(frontWord + reading)
            ? 'ja'
            : 'zh';
      const script: ScriptType =
        meta.script ?? (language === 'ja' ? 'ja' : 'zh-Hans');

      const state = ankiTypeToCardState(Number(row.type ?? 0));
      const queue = Number(row.queue ?? 0);
      const suspended = queue === -1;
      const ivlRaw = Number(row.ivl ?? 0);
      const intervalDays =
        ivlRaw > 0 ? ivlRaw : ivlRaw < 0 ? Math.abs(ivlRaw) / 86400 : 0;
      const easeRaw = Number(row.factor ?? 2500);
      const easeFactor = easeRaw > 0 ? easeRaw / 1000 : config.startingEase;

      let dueAt = nowMs;
      const dueRaw = Number(row.due ?? 0);
      if (state === 'review') {
        // In our export we store relative days from export time (nowMs) when crtSec ≈ nowSec
        dueAt = (crtSec + dueRaw * 86400) * 1000;
      } else if (state === 'learning' || state === 'relearning') {
        dueAt = dueRaw > 1_000_000_000 ? dueRaw * 1000 : nowMs;
      }

      let stability = meta.stability ?? 0;
      let difficulty = meta.difficulty ?? 0;
      if (!stability && row.cdata) {
        try {
          const parsed = JSON.parse(String(row.cdata)) as { s?: number; d?: number };
          if (typeof parsed.s === 'number') stability = parsed.s;
          if (typeof parsed.d === 'number') difficulty = parsed.d;
        } catch {
          // ignore
        }
      }

      return {
        id: `apkg_${nowMs}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
        deckId: '',
        vocabId: meta.vocabId ?? null,
        language,
        script,
        frontWord,
        simplified: meta.simplified ?? null,
        traditional: meta.traditional ?? null,
        reading,
        hanViet,
        level,
        pos: meta.pos ?? '',
        meaningsVi,
        meaningsEn,
        exampleSentence,
        exampleTranslationVi,
        sourceArticleId: null,
        sourceArticleTitle,
        state,
        stepIndex: Number(row.left ?? 0),
        dueAt,
        lastReviewAt: Number(row.reps ?? 0) > 0 ? nowMs - intervalDays * MS_PER_DAY : null,
        reps: Number(row.reps ?? 0),
        lapses: Number(row.lapses ?? 0),
        suspended,
        isLeech: Boolean(meta.isLeech),
        intervalDays,
        easeFactor,
        stability,
        difficulty,
        scheduledDays: state === 'review' ? intervalDays : 0,
        elapsedDays: 0,
        createdAt: nowMs + idx,
        updatedAt: nowMs + idx,
      };
    });

    return { deckName, config, cards };
  });
}
