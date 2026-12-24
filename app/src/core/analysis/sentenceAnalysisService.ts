import {
  Language,
  ScriptType,
  Sentence,
  SentenceAnalysis,
  SentenceClause,
  SentenceGrammarPoint,
  Token,
} from '../types';

export function makeSentenceAnalysisKey(
  language: Language,
  sentenceText: string
): string {
  const normalized = sentenceText.trim().replace(/\s+/g, ' ').toLowerCase();
  return `${language}:${normalized}`;
}

interface GrammarPatternRule {
  pattern: string;
  level: string;
  explanation: string;
  test: (text: string, tokens: Token[]) => boolean;
}

const JA_GRAMMAR_RULES: GrammarPatternRule[] = [
  {
    pattern: 'Aにも、Bにも〜',
    level: 'N4',
    explanation: 'Nhấn mạnh "cả ở A lẫn ở B đều...": kết hợp trợ từ に (đích/đối tượng/nơi chốn) với も (cũng).',
    test: (t) => /にも[^。！？]{0,20}にも/.test(t),
  },
  {
    pattern: '〜ている / 〜ていた',
    level: 'N5',
    explanation: 'Diễn tả hành động đang diễn ra hoặc trạng thái tiếp diễn (〜ていた là quá khứ của 〜ている).',
    test: (t) => /(ている|ていた|てる|てた|でいる|でいた|でる|でた|ており|ていて|でいて)/.test(t),
  },
  {
    pattern: '〜てしまう / 〜しまった',
    level: 'N4',
    explanation: 'Diễn tả hành động đã hoàn tất trọn vẹn, hoặc xảy ra ngoài ý muốn / mang sắc thái tiếc nuối.',
    test: (t) => /(てしまう|てしまった|でしまう|でしまった|ちゃう|ちゃった|じゃう|じゃった)/.test(t),
  },
  {
    pattern: '〜てみる',
    level: 'N4',
    explanation: 'Làm thử điều gì đó để xem kết quả ra sao.',
    test: (t) => /(てみる|てみた|てみて|でみる|でみた|でみて)/.test(t),
  },
  {
    pattern: '〜ておく',
    level: 'N4',
    explanation: 'Làm sẵn việc gì đó trước để chuẩn bị cho sau này.',
    test: (t) => /(ておく|ておいた|ておいて|でおく|でおいた|でおいて|とく|といた)/.test(t),
  },
  {
    pattern: '〜てくる / 〜ていく',
    level: 'N4',
    explanation: 'Chỉ sự thay đổi hoặc chuyển động hướng lại gần hiện tại/người nói (くる) hoặc đi xa dần về tương lai (いく).',
    test: (t) => /(てくる|てきた|ていく|ていった|でくる|できた|でいく|でいった)/.test(t),
  },
  {
    pattern: '〜ことができる',
    level: 'N5',
    explanation: 'Diễn tả khả năng hoặc điều kiện cho phép làm gì ("có thể...").',
    test: (t) => /ことができ/.test(t),
  },
  {
    pattern: '〜なければならない',
    level: 'N4',
    explanation: 'Diễn tả nghĩa vụ, bắt buộc phải làm gì.',
    test: (t) => /(なければならない|なければならなかった|なければいけない|なきゃ|なくちゃ)/.test(t),
  },
  {
    pattern: '〜かもしれない',
    level: 'N4',
    explanation: 'Diễn tả sự phỏng đoán không chắc chắn ("có lẽ, có thể là...").',
    test: (t) => /(かもしれない|かもしれません|かもしれなかった)/.test(t),
  },
  {
    pattern: '〜ように',
    level: 'N3',
    explanation: 'Chỉ mục đích "để cho...", hoặc sự ví von/tình trạng "giống như...".',
    test: (t) => /ように/.test(t),
  },
  {
    pattern: '〜ために',
    level: 'N4',
    explanation: 'Chỉ mục đích ("để làm gì") hoặc nguyên nhân khách quan ("vì / do...").',
    test: (t) => /ために/.test(t),
  },
  {
    pattern: '〜のに',
    level: 'N4',
    explanation: 'Nối hai vế tương phản mang sắc thái bất ngờ, trách móc hoặc tiếc nuối ("mặc dù... vậy mà...").',
    test: (t) => /のに/.test(t),
  },
  {
    pattern: '〜ので',
    level: 'N4',
    explanation: 'Nối nguyên nhân – kết quả một cách khách quan, lịch sự ("vì... nên...").',
    test: (t) => /ので/.test(t),
  },
  {
    pattern: '〜ながら',
    level: 'N4',
    explanation: 'Diễn tả hai hành động diễn ra đồng thời ("vừa... vừa...").',
    test: (t) => /ながら/.test(t),
  },
  {
    pattern: '〜たり〜たり',
    level: 'N4',
    explanation: 'Liệt kê một vài hành động/trạng thái tiêu biểu ("lúc thì... lúc thì...").',
    test: (t) => /(たり|だり)[^。！？]{1,20}(たり|だり)/.test(t),
  },
  {
    pattern: '〜つもり',
    level: 'N4',
    explanation: 'Diễn tả dự định hoặc ý định thực hiện một việc.',
    test: (t) => /つもり/.test(t),
  },
  {
    pattern: '〜ばかり',
    level: 'N3',
    explanation: 'Chỉ việc vừa mới xảy ra, hoặc toàn làm một việc duy nhất.',
    test: (t) => /ばかり/.test(t),
  },
  {
    pattern: '〜らしい',
    level: 'N4',
    explanation: 'Phỏng đoán dựa trên nguồn tin nghe được hoặc đặc trưng điển hình ("có vẻ, hình như...").',
    test: (t) => /らしい/.test(t),
  },
  {
    pattern: '〜ようだ / 〜ような',
    level: 'N3',
    explanation: 'Diễn tả sự phỏng đoán chủ quan hoặc ví von ("dường như, trông như...").',
    test: (t) => /(ようだ|ような|ようで|ようです)/.test(t),
  },
  {
    pattern: '〜わけだ / 〜わけではない',
    level: 'N3',
    explanation: 'Giải thích lý do/hệ quả tất yếu ("thảo nào, có nghĩa là...") hoặc phủ định một phần ("không hẳn là...").',
    test: (t) => /(わけだ|わけではない|わけではなかった|わけない|わけにはいかない)/.test(t),
  },
  {
    pattern: '〜について',
    level: 'N3',
    explanation: 'Đề cập đến chủ đề/đối tượng ("về, liên quan đến...").',
    test: (t) => /について/.test(t),
  },
  {
    pattern: '〜にとって',
    level: 'N3',
    explanation: 'Đánh giá từ góc nhìn của một đối tượng ("đối với...").',
    test: (t) => /にとって/.test(t),
  },
  {
    pattern: '〜によって / 〜による',
    level: 'N3',
    explanation: 'Chỉ nguyên nhân, phương tiện, chủ thể hành động bị động hoặc sự phụ thuộc ("bởi, nhờ vào, tùy theo...").',
    test: (t) => /(によって|による)/.test(t),
  },
  {
    pattern: '〜という',
    level: 'N4',
    explanation: 'Dùng để định nghĩa, trích dẫn tên gọi hoặc giải thích nội dung ("gọi là, rằng là...").',
    test: (t) => /(という|といった|といえば)/.test(t),
  },
  {
    pattern: '〜は〜が / 〜という構文',
    level: 'N5',
    explanation: 'Cấu trúc chủ đề (は) đi kèm chủ ngữ phụ (が), rất phổ biến trong văn kể chuyện và miêu tả tiếng Nhật.',
    test: (_, tokens) => {
      const hasWa = tokens.some((tk) => tk.s === 'は');
      const hasGa = tokens.some((tk) => tk.s === 'が');
      return hasWa && hasGa;
    },
  },
  {
    pattern: '〜から (Lý do / Xuất phát)',
    level: 'N5',
    explanation: 'Diễn tả nguyên nhân ("vì...") hoặc điểm bắt đầu thời gian/không gian ("từ...").',
    test: (t) => t.includes('から'),
  },
  {
    pattern: '〜けれど / 〜けど / 〜だが',
    level: 'N4',
    explanation: 'Liên từ nối tương phản ("nhưng mà, tuy nhiên...").',
    test: (t) => /(けれど|けれども|だけど|だが|しかし)/.test(t),
  },
  {
    pattern: '〜たい / 〜たかった',
    level: 'N5',
    explanation: 'Diễn tả mong muốn làm một hành động ("muốn...").',
    test: (t) => /(たい|たかった|たくない|たくなかった)(です|と|の|が|、|。|$)/.test(t),
  },
  {
    pattern: '〜こと (Danh từ hóa)',
    level: 'N4',
    explanation: 'Biến động từ/mệnh đề thành cụm danh từ ("việc...").',
    test: (t) => /こと(が|は|を|に|も|だ|です|で)/.test(t),
  },
  {
    pattern: '〜ても / 〜でも',
    level: 'N4',
    explanation: 'Diễn tả giả định nhượng bộ ("dù... cũng...").',
    test: (t) => /(ても|でも)[^。！？]{1,25}(ない|いい|構わない|かまわない|大丈夫|できる|ある|いる|する)/.test(t),
  },
];

const ZH_GRAMMAR_RULES: GrammarPatternRule[] = [
  {
    pattern: '把字句 (把 + O + V + …)',
    level: 'HSK3',
    explanation: 'Câu chữ 把 nhấn mạnh sự tác động/xử lý làm thay đổi trạng thái hoặc vị trí của tân ngữ.',
    test: (t) => t.includes('把'),
  },
  {
    pattern: '被字句 (被 + (người) + V)',
    level: 'HSK3',
    explanation: 'Câu bị động chữ 被 ("bị / được..."), nhấn mạnh đối tượng chịu tác động.',
    test: (t) => t.includes('被'),
  },
  {
    pattern: '虽然…但是…',
    level: 'HSK3',
    explanation: 'Cặp liên từ nhượng bộ tương phản ("tuy... nhưng...").',
    test: (t) => (t.includes('虽然') || t.includes('雖然')) && (t.includes('但是') || t.includes('可是') || t.includes('但')),
  },
  {
    pattern: '因为…所以…',
    level: 'HSK3',
    explanation: 'Cặp liên từ nguyên nhân – kết quả ("vì... cho nên...").',
    test: (t) => (t.includes('因为') || t.includes('因為')) && t.includes('所以'),
  },
  {
    pattern: '不但…而且…',
    level: 'HSK4',
    explanation: 'Cặp liên từ tăng tiến ("không những... mà còn...").',
    test: (t) => (t.includes('不但') || t.includes('不仅') || t.includes('不僅')) && (t.includes('而且') || t.includes('还') || t.includes('還')),
  },
  {
    pattern: '如果…就…',
    level: 'HSK3',
    explanation: 'Cấu trúc giả thiết ("nếu... thì...").',
    test: (t) => t.includes('如果') && t.includes('就'),
  },
  {
    pattern: '只要…就…',
    level: 'HSK4',
    explanation: 'Điều kiện đủ ("chỉ cần... là / thì...").',
    test: (t) => t.includes('只要') && t.includes('就'),
  },
  {
    pattern: '只有…才…',
    level: 'HSK4',
    explanation: 'Điều kiện cần duy nhất ("chỉ có... mới...").',
    test: (t) => t.includes('只有') && t.includes('才'),
  },
  {
    pattern: '无论…都…',
    level: 'HSK5',
    explanation: 'Câu điều kiện toàn diện ("bất kể... đều...").',
    test: (t) => (t.includes('无论') || t.includes('無論')) && t.includes('都'),
  },
  {
    pattern: '一边…一边…',
    level: 'HSK3',
    explanation: 'Hai hành động diễn ra song song ("vừa... vừa...").',
    test: (t) => /(一边|一邊).+(一边|一邊)/.test(t),
  },
  {
    pattern: '越来越…',
    level: 'HSK3',
    explanation: 'Chỉ mức độ tăng dần theo thời gian ("càng ngày càng...").',
    test: (t) => /越来越|越來越/.test(t),
  },
  {
    pattern: '除了…以外…',
    level: 'HSK4',
    explanation: 'Diễn tả ngoại trừ hoặc bổ sung ("ngoài... ra (còn / đều)...").',
    test: (t) => t.includes('除了'),
  },
  {
    pattern: '一…就…',
    level: 'HSK3',
    explanation: 'Hành động thứ hai xảy ra ngay sau hành động thứ nhất ("hễ... là / vừa... thì...").',
    test: (t) => /一[^，。！？]{1,8}就/.test(t),
  },
  {
    pattern: '比…更…',
    level: 'HSK2',
    explanation: 'Câu so sánh hơn dùng 比 ("A ... hơn B").',
    test: (t) => /比[^，。！？]{1,12}(更|还|還)/.test(t),
  },
  {
    pattern: '是…的',
    level: 'HSK2',
    explanation: 'Cấu trúc nhấn mạnh thời gian, địa điểm, cách thức hoặc chủ thể của hành động đã xảy ra.',
    test: (t) => /是[^，。！？]{2,20}的/.test(t),
  },
  {
    pattern: 'V + 着 (trạng thái tiếp diễn)',
    level: 'HSK2',
    explanation: 'Trợ từ động thái 着 (zhe) biểu thị trạng thái hoặc hành động đang duy trì.',
    test: (t) => t.includes('着') || t.includes('著'),
  },
  {
    pattern: 'V + 过 (kinh nghiệm)',
    level: 'HSK2',
    explanation: 'Trợ từ động thái 过 (guò) biểu thị đã từng trải nghiệm hành động trong quá khứ.',
    test: (t) => t.includes('过') || t.includes('過'),
  },
  {
    pattern: 'V + 了 (hoàn thành / biến đổi)',
    level: 'HSK1',
    explanation: 'Trợ từ 了 biểu thị hành động đã hoàn tất hoặc xuất hiện sự thay đổi trạng thái mới.',
    test: (t) => t.includes('了'),
  },
  {
    pattern: 'V + 得 (bổ ngữ trình độ/khả năng)',
    level: 'HSK3',
    explanation: 'Trợ từ 得 (de) nối động từ với bổ ngữ đánh giá mức độ hoặc khả năng thực hiện.',
    test: (t) => t.includes('得'),
  },
  {
    pattern: '在…中 / 在…下 / 在…上',
    level: 'HSK3',
    explanation: 'Cụm giới từ định vị hoàn cảnh, phạm vi hoặc bối cảnh hành động.',
    test: (t) => /在[^，。！？]{1,15}(中|下|上|里|裡)/.test(t),
  },
];

const JA_PUNCT_SPLIT_RE = /^[、，；：,;。！？!?「」『』（）()…]$/;
const ZH_PUNCT_SPLIT_RE = /^[，、；：,;。！？!?“”‘’「」『』（）()…]$/;

function buildReadingFull(tokens: Token[], language: Language): string {
  if (!tokens || tokens.length === 0) return '';
  if (language === 'ja') {
    return tokens
      .map((tk) => {
        if (tk.p) return tk.s;
        return tk.r && tk.r.trim() ? tk.r.trim() : tk.s;
      })
      .join('');
  }
  const parts: string[] = [];
  for (const tk of tokens) {
    if (tk.p) {
      if (parts.length > 0) {
        parts[parts.length - 1] += tk.s;
      } else {
        parts.push(tk.s);
      }
      continue;
    }
    const r = tk.r && tk.r.trim() ? tk.r.trim() : tk.s;
    parts.push(r);
  }
  return parts.join(' ').trim();
}

function guessJaClauseRole(chunkText: string, isLast: boolean): string {
  if (chunkText.endsWith('は')) return 'Chủ đề câu (は)';
  if (chunkText.endsWith('が')) return 'Chủ ngữ / liên từ (が)';
  if (chunkText.endsWith('を')) return 'Tân ngữ trực tiếp (を)';
  if (chunkText.endsWith('にも')) return 'Nơi chốn / đối tượng nhấn mạnh (にも)';
  if (chunkText.endsWith('に')) return 'Thời gian / địa điểm / đích (に)';
  if (chunkText.endsWith('で')) return 'Địa điểm / phương tiện (で)';
  if (chunkText.endsWith('と')) return 'Đối tượng / trích dẫn (と)';
  if (chunkText.endsWith('も')) return 'Cũng / nhấn mạnh (も)';
  if (chunkText.endsWith('から')) return 'Điểm xuất phát / lý do (から)';
  if (chunkText.endsWith('まで')) return 'Giới hạn đến (まで)';
  if (chunkText.endsWith('ので') || chunkText.endsWith('のに')) return 'Mệnh đề phụ (ので/のに)';
  if (chunkText.endsWith('けれど') || chunkText.endsWith('けど')) return 'Mệnh đề tương phản';
  if (isLast) return 'Vị ngữ / kết thúc câu';
  return 'Cụm thành phần';
}

function guessZhClauseRole(chunkText: string, isLast: boolean, isFirst: boolean): string {
  if (chunkText.includes('把')) return 'Cấu trúc xử lý (把)';
  if (chunkText.includes('被')) return 'Cấu trúc bị động (被)';
  if (chunkText.includes('虽然') || chunkText.includes('雖然')) return 'Mệnh đề nhượng bộ';
  if (chunkText.includes('但是') || chunkText.includes('可是')) return 'Mệnh đề tương phản';
  if (chunkText.includes('因为') || chunkText.includes('因為')) return 'Mệnh đề nguyên nhân';
  if (chunkText.includes('所以')) return 'Mệnh đề kết quả';
  if (chunkText.includes('如果') || chunkText.includes('只要')) return 'Mệnh đề điều kiện';
  if (chunkText.includes('在')) return 'Cụm địa điểm / bối cảnh (在)';
  if (isFirst) return 'Chủ đề / mở đầu câu';
  if (isLast) return 'Vị ngữ / kết luận';
  return 'Vế câu bổ sung';
}

function buildOfflineClauses(
  sentence: Sentence,
  language: Language
): SentenceClause[] {
  const tokens = sentence.tokens ?? [];
  const clauses: SentenceClause[] = [];
  const splitPunct = language === 'ja' ? JA_PUNCT_SPLIT_RE : ZH_PUNCT_SPLIT_RE;

  if (tokens.length === 0) {
    const clean = sentence.text.trim();
    if (!clean) return [];
    return [
      {
        text: clean,
        role: 'Toàn câu',
        meaning_vi: sentence.translation_vi || 'Chạm "Phân tích sâu bằng AI" để xem giải thích chi tiết.',
      },
    ];
  }

  const rawChunks: Token[][] = [];
  let buf: Token[] = [];

  for (const tk of tokens) {
    if (tk.p && splitPunct.test(tk.s.trim())) {
      if (buf.length > 0) {
        rawChunks.push(buf);
        buf = [];
      }
      continue;
    }
    buf.push(tk);
    // For Japanese, also break cleanly after primary clause particles when chunk is long enough
    if (
      language === 'ja' &&
      buf.length >= 2 &&
      (tk.s === 'は' || tk.s === 'が' || tk.s === 'を' || tk.s === 'にも' || tk.s === 'から' || tk.s === 'ので' || tk.s === 'のに')
    ) {
      rawChunks.push(buf);
      buf = [];
    }
  }
  if (buf.length > 0) {
    rawChunks.push(buf);
  }

  const limited = rawChunks.slice(0, 8);
  limited.forEach((chunk, idx) => {
    const text = chunk.map((c) => c.s).join('').trim();
    if (!text) return;
    const isFirst = idx === 0;
    const isLast = idx === limited.length - 1;
    const role =
      language === 'ja'
        ? guessJaClauseRole(text, isLast)
        : guessZhClauseRole(text, isLast, isFirst);

    const readingHint =
      language === 'ja'
        ? chunk
            .filter((c) => !c.p && c.r && c.r !== c.s)
            .map((c) => `${c.s}(${c.r})`)
            .slice(0, 3)
            .join(' · ')
        : chunk
            .filter((c) => !c.p && c.r)
            .map((c) => c.r)
            .join(' ');

    const levels = Array.from(
      new Set(
        chunk
          .map((c) => (c.lvl ? String(c.lvl) : null))
          .filter((l): l is string => l !== null)
      )
    );
    const levelNote = levels.length > 0 ? ` [${levels.join(', ')}]` : '';

    clauses.push({
      text,
      role,
      meaning_vi: readingHint
        ? `Phiên âm: ${readingHint}${levelNote}`
        : `Thành phần câu${levelNote}`,
    });
  });

  if (clauses.length === 0 && sentence.text.trim()) {
    clauses.push({
      text: sentence.text.trim(),
      role: 'Toàn câu',
      meaning_vi: sentence.translation_vi || 'Chưa có bản dịch câu.',
    });
  }

  return clauses;
}

export function buildOfflineSentenceAnalysis(
  sentence: Sentence,
  language: Language,
  _script: ScriptType
): SentenceAnalysis {
  const text = (sentence.text ?? '').trim();
  const tokens = sentence.tokens ?? [];
  const rules = language === 'ja' ? JA_GRAMMAR_RULES : ZH_GRAMMAR_RULES;
  const grammarPoints: SentenceGrammarPoint[] = [];

  for (const rule of rules) {
    if (rule.test(text, tokens)) {
      grammarPoints.push({
        pattern: rule.pattern,
        level: rule.level,
        explanation: rule.explanation,
      });
    }
    if (grammarPoints.length >= 6) break;
  }

  return {
    reading_full: buildReadingFull(tokens, language),
    translation_vi: sentence.translation_vi ?? '',
    clauses: buildOfflineClauses(sentence, language),
    grammar_points: grammarPoints,
    source: 'offline',
    updated_at: new Date().toISOString(),
  };
}

function stripJsonCodeFences(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '');
    cleaned = cleaned.replace(/\s*```$/, '');
  }
  return cleaned.trim();
}

export interface GeminiAnalyzeParams {
  sentenceText: string;
  language: Language;
  script: ScriptType;
  existingTranslationVi?: string;
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
}

function buildGeminiPrompt(params: GeminiAnalyzeParams): string {
  const langLabel =
    params.language === 'ja'
      ? 'tiếng Nhật (日本語)'
      : params.script === 'zh-Hant'
        ? 'tiếng Trung Phồn thể (繁體中文)'
        : 'tiếng Trung Giản thể (简体中文)';

  const readingDesc =
    params.language === 'ja'
      ? 'toàn bộ câu viết bằng Hiragana (có khoảng cách dễ đọc nếu cần)'
      : 'toàn bộ câu viết bằng Pinyin có dấu thanh điệu';

  const transHint = params.existingTranslationVi?.trim()
    ? `\nBản dịch tham khảo hiện có: "${params.existingTranslationVi.trim()}"`
    : '';

  return `Bạn là giáo viên ngôn ngữ chuyên sâu ${langLabel} cho người Việt Nam.
Hãy phân tích chi tiết câu sau và TRẢ VỀ DUY NHẤT một JSON object hợp lệ (không kèm markdown):

Câu gốc: "${params.sentenceText}"${transHint}

Schema JSON bắt buộc:
{
  "reading_full": "${readingDesc}",
  "translation_vi": "Bản dịch tiếng Việt tự nhiên, sát nghĩa văn cảnh",
  "clauses": [
    {
      "text": "Cụm từ/vế câu nguyên văn",
      "role": "Vai trò ngữ pháp ngắn gọn bằng tiếng Việt (vd: Chủ ngữ, Trạng ngữ nơi chốn, Vị ngữ chính...)",
      "meaning_vi": "Giải thích ngắn gọn ý nghĩa cụm này trong câu"
    }
  ],
  "grammar_points": [
    {
      "pattern": "Mẫu ngữ pháp cụ thể xuất hiện trong câu",
      "level": "JLPT (N5..N1) hoặc HSK (HSK1..HSK7-9) nếu rõ, hoặc null",
      "explanation": "Giải thích rõ ràng cách dùng, sắc thái và ý nghĩa trong câu này bằng tiếng Việt"
    }
  ]
}

Yêu cầu:
- Trình bày súc tích, dễ hiểu cho người Việt học ${langLabel}.
- clauses chia 2-6 thành phần chính theo thứ tự câu.
- grammar_points chọn 1-5 cấu trúc đáng học nhất thực sự xuất hiện trong câu.`;
}

function normalizeAiAnalysis(raw: unknown, fallbackTranslation: string): SentenceAnalysis {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Phản hồi AI không phải JSON object hợp lệ.');
  }
  const obj = raw as Record<string, unknown>;
  const reading_full =
    typeof obj.reading_full === 'string' ? obj.reading_full.trim() : '';
  const translation_vi =
    typeof obj.translation_vi === 'string' && obj.translation_vi.trim()
      ? obj.translation_vi.trim()
      : fallbackTranslation;

  const clauses: SentenceClause[] = Array.isArray(obj.clauses)
    ? obj.clauses
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          text: String(c.text ?? '').trim(),
          role: String(c.role ?? '').trim() || 'Thành phần câu',
          meaning_vi: String(c.meaning_vi ?? '').trim(),
        }))
        .filter((c) => c.text.length > 0)
    : [];

  const grammar_points: SentenceGrammarPoint[] = Array.isArray(obj.grammar_points)
    ? obj.grammar_points
        .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
        .map((g) => ({
          pattern: String(g.pattern ?? '').trim(),
          explanation: String(g.explanation ?? '').trim(),
          level:
            typeof g.level === 'string' && g.level.trim()
              ? g.level.trim()
              : null,
        }))
        .filter((g) => g.pattern.length > 0)
    : [];

  return {
    reading_full,
    translation_vi,
    clauses,
    grammar_points,
    source: 'ai',
    updated_at: new Date().toISOString(),
  };
}

export const GEMINI_MODEL_OPTIONS = [
  'auto',
  'gemini-helium',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
] as const;

export const GEMINI_PREFERRED_ORDER = [
  'gemini-helium',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
] as const;

const GEMINI_EXCLUDED_MODEL_RE =
  /(embedding|imagen|veo|tts|audio|aqa|bisection|robotics)/i;

const GEMINI_MODEL_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_GEMINI_CANDIDATES = 4;

interface GeminiModelCacheEntry {
  models: string[];
  fetchedAt: number;
}

const geminiModelCache = new Map<string, GeminiModelCacheEntry>();

export function clearGeminiModelCache(): void {
  geminiModelCache.clear();
}

export async function discoverAvailableGeminiModels(
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<string[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return [];

  const now = Date.now();
  const cached = geminiModelCache.get(cleanKey);
  if (cached && now - cached.fetchedAt < GEMINI_MODEL_CACHE_TTL_MS) {
    return [...cached.models];
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
    cleanKey
  )}`;

  try {
    const res = await fetchImpl(url, { method: 'GET' });
    if (!res.ok) return [];

    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const seen = new Set<string>();
    const discovered: string[] = [];

    for (const item of rawModels) {
      if (!item || typeof item.name !== 'string') continue;
      const methods = Array.isArray(item.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : [];
      if (!methods.includes('generateContent')) continue;

      const shortName = item.name.replace(/^models\//, '').trim();
      if (!shortName) continue;
      if (GEMINI_EXCLUDED_MODEL_RE.test(shortName)) continue;
      if (seen.has(shortName)) continue;

      seen.add(shortName);
      discovered.push(shortName);
    }

    geminiModelCache.set(cleanKey, { models: discovered, fetchedAt: now });
    return [...discovered];
  } catch {
    return [];
  }
}

function rankGeminiCandidates(discovered: string[]): string[] {
  const seen = new Set<string>();
  const ranked: string[] = [];

  const push = (name: string) => {
    const clean = name.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    ranked.push(clean);
  };

  for (const preferred of GEMINI_PREFERRED_ORDER) {
    for (const model of discovered) {
      if (model.toLowerCase() === preferred.toLowerCase()) {
        push(model);
      }
    }
    for (const model of discovered) {
      if (model.toLowerCase().startsWith(preferred.toLowerCase())) {
        push(model);
      }
    }
  }

  for (const model of discovered) {
    if (/^gemini-.*flash/i.test(model)) {
      push(model);
    }
  }

  for (const model of discovered) {
    if (/^gemini-/i.test(model)) {
      push(model);
    }
  }

  for (const fallback of GEMINI_PREFERRED_ORDER) {
    push(fallback);
  }

  return ranked;
}

async function isModelUnsupported400(res: Response): Promise<boolean> {
  if (res.status !== 400) return false;
  try {
    const bodyText =
      typeof res.text === 'function'
        ? await res.text()
        : typeof res.json === 'function'
          ? JSON.stringify(await res.json())
          : '';
    return /(model.*not\s*found|not\s*supported|unsupported\s*model|unknown\s*model|does\s*not\s*exist)/i.test(
      bodyText
    );
  } catch {
    return false;
  }
}

async function callGeminiEndpoint(
  model: string,
  apiKey: string,
  prompt: string,
  fetchImpl: typeof fetch
): Promise<Response> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    return await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      }),
    });
  } catch {
    throw new Error(
      'Lỗi kết nối mạng khi gọi Gemini AI. Hãy kiểm tra Internet và thử lại.'
    );
  }
}

export async function analyzeSentenceWithGemini(
  params: GeminiAnalyzeParams
): Promise<SentenceAnalysis> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error(
      'Chưa cấu hình Gemini API key. Hãy vào tab Cài đặt để thêm key miễn phí từ Google AI Studio.'
    );
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const prompt = buildGeminiPrompt(params);
  const requestedModel = (params.model ?? '').trim();
  const isAutoMode = !requestedModel || requestedModel === 'auto';

  let candidatesToTry: string[];
  if (isAutoMode) {
    const discovered = await discoverAvailableGeminiModels(apiKey, fetchImpl);
    candidatesToTry = rankGeminiCandidates(discovered).slice(
      0,
      MAX_GEMINI_CANDIDATES
    );
  } else {
    candidatesToTry = [requestedModel];
  }

  let res: Response | null = null;
  let lastModel = candidatesToTry[0];
  let loadedFallbackCandidates = isAutoMode;

  for (let i = 0; i < candidatesToTry.length && i < MAX_GEMINI_CANDIDATES; i += 1) {
    const targetModel = candidatesToTry[i];
    lastModel = targetModel;
    res = await callGeminiEndpoint(targetModel, apiKey, prompt, fetchImpl);

    if (res.ok) break;

    const shouldFallback =
      res.status === 404 || (await isModelUnsupported400(res));
    if (!shouldFallback) break;

    if (!loadedFallbackCandidates) {
      loadedFallbackCandidates = true;
      const discovered = await discoverAvailableGeminiModels(apiKey, fetchImpl);
      const ranked = rankGeminiCandidates(discovered);
      for (const candidate of ranked) {
        if (candidatesToTry.length >= MAX_GEMINI_CANDIDATES) break;
        if (!candidatesToTry.includes(candidate)) {
          candidatesToTry.push(candidate);
        }
      }
    }
  }

  if (!res) {
    throw new Error('Không tìm thấy model Gemini khả dụng cho API key này.');
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        'Gemini API key không hợp lệ hoặc chưa được cấp quyền. Vui lòng kiểm tra lại trong Cài đặt.'
      );
    }
    if (res.status === 429) {
      throw new Error(
        'Đã vượt giới hạn lượt gọi Gemini AI (429). Vui lòng đợi một lát rồi thử lại.'
      );
    }
    if (res.status === 404) {
      throw new Error(
        `Không tìm thấy model Gemini khả dụng (404, thử cuối: ${lastModel}). Hãy chọn "Tự động" hoặc kiểm tra API key.`
      );
    }
    if (res.status === 400) {
      throw new Error(
        'Yêu cầu phân tích AI không hợp lệ (400). Kiểm tra lại API key hoặc model Gemini.'
      );
    }
    throw new Error(`Gemini AI trả về lỗi HTTP ${res.status}.`);
  }

  let body: Record<string, unknown>;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new Error('Không thể đọc phản hồi JSON từ Gemini AI.');
  }

  const candidates = body.candidates as
    | Array<{ content?: { parts?: Array<{ text?: string }> } }>
    | undefined;
  const textOut = candidates?.[0]?.content?.parts?.[0]?.text;
  if (!textOut || typeof textOut !== 'string') {
    throw new Error('Gemini AI không trả về nội dung phân tích.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonCodeFences(textOut));
  } catch {
    throw new Error('Nội dung phân tích từ Gemini AI không đúng định dạng JSON.');
  }

  return normalizeAiAnalysis(parsed, params.existingTranslationVi ?? '');
}
