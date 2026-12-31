"""Offline dictionary lookup merging cached JMdict/CC-CEDICT/JLPT/HSK 3.0 with built-in tables."""
from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from pipeline.src.dictionaries.builder import DICT_CACHE_DIR
from pipeline.src.dictionaries.hanviet import HanVietLookup

logger = logging.getLogger(__name__)

# Compact built-in Japanese news & core dictionary (JMdict/JLPT N5-N1 + VI glosses)
BUILTIN_JA: Dict[str, Dict[str, Any]] = {
    "経済": {"reading": "けいざい", "level": "N3", "pos": "noun", "meanings_vi": ["kinh tế"], "meanings_en": ["economy", "economics"]},
    "政府": {"reading": "せいふ", "level": "N3", "pos": "noun", "meanings_vi": ["chính phủ"], "meanings_en": ["government", "administration"]},
    "発表": {"reading": "はっぴょう", "level": "N4", "pos": "noun", "meanings_vi": ["công bố", "phát biểu"], "meanings_en": ["announcement", "publication"]},
    "日本": {"reading": "にほん", "level": "N5", "pos": "noun", "meanings_vi": ["Nhật Bản"], "meanings_en": ["Japan"]},
    "東京": {"reading": "とうきょう", "level": "N5", "pos": "noun", "meanings_vi": ["Tokyo"], "meanings_en": ["Tokyo"]},
    "新聞": {"reading": "しんぶん", "level": "N5", "pos": "noun", "meanings_vi": ["báo chí", "tờ báo"], "meanings_en": ["newspaper"]},
    "国際": {"reading": "こくさい", "level": "N4", "pos": "noun", "meanings_vi": ["quốc tế"], "meanings_en": ["international"]},
    "社会": {"reading": "しゃかい", "level": "N4", "pos": "noun", "meanings_vi": ["xã hội"], "meanings_en": ["society"]},
    "政治": {"reading": "せいじ", "level": "N4", "pos": "noun", "meanings_vi": ["chính trị"], "meanings_en": ["politics"]},
    "環境": {"reading": "かんきょう", "level": "N2", "pos": "noun", "meanings_vi": ["môi trường"], "meanings_en": ["environment"]},
    "問題": {"reading": "もんだい", "level": "N5", "pos": "noun", "meanings_vi": ["vấn đề"], "meanings_en": ["problem", "question"]},
    "対策": {"reading": "たいさく", "level": "N2", "pos": "noun", "meanings_vi": ["đối sách", "biện pháp"], "meanings_en": ["countermeasure", "measure"]},
    "計画": {"reading": "けいかく", "level": "N4", "pos": "noun", "meanings_vi": ["kế hoạch"], "meanings_en": ["plan", "project"]},
    "教育": {"reading": "きょういく", "level": "N4", "pos": "noun", "meanings_vi": ["giáo dục"], "meanings_en": ["education"]},
    "学校": {"reading": "がっこう", "level": "N5", "pos": "noun", "meanings_vi": ["trường học"], "meanings_en": ["school"]},
    "大学": {"reading": "だいがく", "level": "N5", "pos": "noun", "meanings_vi": ["đại học"], "meanings_en": ["university"]},
    "学生": {"reading": "がくせい", "level": "N5", "pos": "noun", "meanings_vi": ["học sinh", "sinh viên"], "meanings_en": ["student"]},
    "研究": {"reading": "けんきゅう", "level": "N4", "pos": "noun", "meanings_vi": ["nghiên cứu"], "meanings_en": ["research", "study"]},
    "技術": {"reading": "ぎじゅつ", "level": "N4", "pos": "noun", "meanings_vi": ["kỹ thuật", "công nghệ"], "meanings_en": ["technology", "technique"]},
    "開発": {"reading": "かいはつ", "level": "N2", "pos": "noun", "meanings_vi": ["phát triển", "khai phát"], "meanings_en": ["development"]},
    "企業": {"reading": "きぎょう", "level": "N2", "pos": "noun", "meanings_vi": ["doanh nghiệp"], "meanings_en": ["enterprise", "company"]},
    "市場": {"reading": "しじょう", "level": "N2", "pos": "noun", "meanings_vi": ["thị trường"], "meanings_en": ["market"]},
    "投資": {"reading": "とうし", "level": "N1", "pos": "noun", "meanings_vi": ["đầu tư"], "meanings_en": ["investment"]},
    "成長": {"reading": "せいちょう", "level": "N3", "pos": "noun", "meanings_vi": ["tăng trưởng"], "meanings_en": ["growth"]},
    "増加": {"reading": "ぞうか", "level": "N3", "pos": "noun", "meanings_vi": ["gia tăng"], "meanings_en": ["increase"]},
    "減少": {"reading": "げんしょう", "level": "N2", "pos": "noun", "meanings_vi": ["giảm sút"], "meanings_en": ["decrease", "decline"]},
    "影響": {"reading": "えいきょう", "level": "N3", "pos": "noun", "meanings_vi": ["ảnh hưởng"], "meanings_en": ["influence", "impact"]},
    "重要": {"reading": "じゅうよう", "level": "N3", "pos": "na-adj", "meanings_vi": ["quan trọng"], "meanings_en": ["important"]},
    "必要": {"reading": "ひつよう", "level": "N4", "pos": "na-adj", "meanings_vi": ["cần thiết"], "meanings_en": ["necessary"]},
    "可能": {"reading": "かのう", "level": "N3", "pos": "na-adj", "meanings_vi": ["có thể", "khả thi"], "meanings_en": ["possible"]},
    "現在": {"reading": "げんざい", "level": "N3", "pos": "noun", "meanings_vi": ["hiện tại"], "meanings_en": ["present", "currently"]},
    "今年": {"reading": "ことし", "level": "N5", "pos": "noun", "meanings_vi": ["năm nay"], "meanings_en": ["this year"]},
    "来年": {"reading": "らいねん", "level": "N5", "pos": "noun", "meanings_vi": ["năm sau"], "meanings_en": ["next year"]},
    "去年": {"reading": "きょねん", "level": "N5", "pos": "noun", "meanings_vi": ["năm ngoái"], "meanings_en": ["last year"]},
    "今日": {"reading": "きょう", "level": "N5", "pos": "noun", "meanings_vi": ["hôm nay"], "meanings_en": ["today"]},
    "時間": {"reading": "じかん", "level": "N5", "pos": "noun", "meanings_vi": ["thời gian"], "meanings_en": ["time"]},
    "世界": {"reading": "せかい", "level": "N4", "pos": "noun", "meanings_vi": ["thế giới"], "meanings_en": ["world"]},
    "生活": {"reading": "せいかつ", "level": "N4", "pos": "noun", "meanings_vi": ["cuộc sống", "sinh hoạt"], "meanings_en": ["life", "living"]},
    "安全": {"reading": "あんぜん", "level": "N4", "pos": "na-adj", "meanings_vi": ["an toàn"], "meanings_en": ["safety", "safe"]},
    "支援": {"reading": "しえん", "level": "N2", "pos": "noun", "meanings_vi": ["hỗ trợ", "chi viện"], "meanings_en": ["support", "aid"]},
    "協力": {"reading": "きょうりょく", "level": "N3", "pos": "noun", "meanings_vi": ["hợp tác"], "meanings_en": ["cooperation"]},
    "会議": {"reading": "かいぎ", "level": "N4", "pos": "noun", "meanings_vi": ["hội nghị", "cuộc họp"], "meanings_en": ["meeting", "conference"]},
    "首相": {"reading": "しゅしょう", "level": "N2", "pos": "noun", "meanings_vi": ["thủ tướng"], "meanings_en": ["prime minister"]},
    "選挙": {"reading": "せんきょ", "level": "N2", "pos": "noun", "meanings_vi": ["bầu cử"], "meanings_en": ["election"]},
    "法律": {"reading": "ほうりつ", "level": "N4", "pos": "noun", "meanings_vi": ["pháp luật"], "meanings_en": ["law"]},
    "規制": {"reading": "きせい", "level": "N1", "pos": "noun", "meanings_vi": ["quy chế", "kiểm soát"], "meanings_en": ["regulation"]},
    "変化": {"reading": "へんか", "level": "N3", "pos": "noun", "meanings_vi": ["biến đổi", "thay đổi"], "meanings_en": ["change"]},
    "気候": {"reading": "きこう", "level": "N2", "pos": "noun", "meanings_vi": ["khí hậu"], "meanings_en": ["climate"]},
    "地震": {"reading": "じしん", "level": "N4", "pos": "noun", "meanings_vi": ["động đất"], "meanings_en": ["earthquake"]},
    "台風": {"reading": "たいふう", "level": "N4", "pos": "noun", "meanings_vi": ["bão"], "meanings_en": ["typhoon"]},
    "人口": {"reading": "じんこう", "level": "N4", "pos": "noun", "meanings_vi": ["dân số"], "meanings_en": ["population"]},
    "貿易": {"reading": "ぼうえき", "level": "N4", "pos": "noun", "meanings_vi": ["thương mại", "mậu dịch"], "meanings_en": ["trade"]},
    "物価": {"reading": "ぶっか", "level": "N2", "pos": "noun", "meanings_vi": ["vật giá", "giá cả"], "meanings_en": ["prices"]},
    "情報": {"reading": "じょうほう", "level": "N3", "pos": "noun", "meanings_vi": ["thông tin"], "meanings_en": ["information"]},
    "医療": {"reading": "いりょう", "level": "N2", "pos": "noun", "meanings_vi": ["y tế"], "meanings_en": ["medical care"]},
    "健康": {"reading": "けんこう", "level": "N3", "pos": "noun", "meanings_vi": ["sức khỏe"], "meanings_en": ["health"]},
    "観光": {"reading": "かんこう", "level": "N2", "pos": "noun", "meanings_vi": ["du lịch"], "meanings_en": ["tourism", "sightseeing"]},
    "鉄道": {"reading": "てつどう", "level": "N2", "pos": "noun", "meanings_vi": ["đường sắt"], "meanings_en": ["railway"]},
    "産業": {"reading": "さんぎょう", "level": "N4", "pos": "noun", "meanings_vi": ["ngành công nghiệp"], "meanings_en": ["industry"]},
    "改革": {"reading": "かいかく", "level": "N1", "pos": "noun", "meanings_vi": ["cải cách"], "meanings_en": ["reform"]},
    "調査": {"reading": "ちょうさ", "level": "N2", "pos": "noun", "meanings_vi": ["điều tra", "khảo sát"], "meanings_en": ["investigation", "survey"]},
    "報道": {"reading": "ほうどう", "level": "N2", "pos": "noun", "meanings_vi": ["đưa tin", "báo chí"], "meanings_en": ["news report", "coverage"]},
    "実施": {"reading": "じっし", "level": "N1", "pos": "noun", "meanings_vi": ["thực thi", "triển khai"], "meanings_en": ["implementation"]},
    "推進": {"reading": "すいしん", "level": "N1", "pos": "noun", "meanings_vi": ["thúc đẩy"], "meanings_en": ["promotion", "driving forward"]},
    "拡大": {"reading": "かくだい", "level": "N2", "pos": "noun", "meanings_vi": ["mở rộng"], "meanings_en": ["expansion"]},
    "強化": {"reading": "きょうか", "level": "N2", "pos": "noun", "meanings_vi": ["tăng cường"], "meanings_en": ["strengthening"]},
    "改善": {"reading": "かいぜん", "level": "N2", "pos": "noun", "meanings_vi": ["cải thiện"], "meanings_en": ["improvement"]},
    "課題": {"reading": "かだい", "level": "N2", "pos": "noun", "meanings_vi": ["thách thức", "vấn đề cần giải quyết"], "meanings_en": ["task", "challenge", "issue"]},
    "対応": {"reading": "たいおう", "level": "N1", "pos": "noun", "meanings_vi": ["ứng phó", "đối ứng"], "meanings_en": ["response", "handling"]},
    "方針": {"reading": "ほうしん", "level": "N2", "pos": "noun", "meanings_vi": ["phương châm", "chính sách"], "meanings_en": ["policy", "course"]},
    "政策": {"reading": "せいさく", "level": "N1", "pos": "noun", "meanings_vi": ["chính sách"], "meanings_en": ["policy"]},
    "予算": {"reading": "よさん", "level": "N2", "pos": "noun", "meanings_vi": ["ngân sách"], "meanings_en": ["budget"]},
    "円": {"reading": "えん", "level": "N5", "pos": "noun", "meanings_vi": ["yên (tiền Nhật)"], "meanings_en": ["yen"]},
    "人": {"reading": "ひと", "level": "N5", "pos": "noun", "meanings_vi": ["người"], "meanings_en": ["person", "people"]},
    "年": {"reading": "ねん", "level": "N5", "pos": "noun", "meanings_vi": ["năm"], "meanings_en": ["year"]},
    "月": {"reading": "つき", "level": "N5", "pos": "noun", "meanings_vi": ["tháng", "mặt trăng"], "meanings_en": ["month", "moon"]},
    "日": {"reading": "ひ", "level": "N5", "pos": "noun", "meanings_vi": ["ngày", "mặt trời"], "meanings_en": ["day", "sun"]},
    "行く": {"reading": "いく", "level": "N5", "pos": "verb", "meanings_vi": ["đi"], "meanings_en": ["to go"]},
    "見る": {"reading": "みる", "level": "N5", "pos": "verb", "meanings_vi": ["xem", "nhìn"], "meanings_en": ["to see", "to watch"]},
    "食べる": {"reading": "たべる", "level": "N5", "pos": "verb", "meanings_vi": ["ăn"], "meanings_en": ["to eat"]},
    "する": {"reading": "する", "level": "N5", "pos": "verb", "meanings_vi": ["làm"], "meanings_en": ["to do"]},
    "言う": {"reading": "いう", "level": "N5", "pos": "verb", "meanings_vi": ["nói"], "meanings_en": ["to say"]},
    "分かる": {"reading": "わかる", "level": "N5", "pos": "verb", "meanings_vi": ["hiểu"], "meanings_en": ["to understand"]},
    "始める": {"reading": "はじめる", "level": "N4", "pos": "verb", "meanings_vi": ["bắt đầu"], "meanings_en": ["to start", "to begin"]},
    "続ける": {"reading": "つづける", "level": "N4", "pos": "verb", "meanings_vi": ["tiếp tục"], "meanings_en": ["to continue"]},
    "進める": {"reading": "すすめる", "level": "N3", "pos": "verb", "meanings_vi": ["thúc đẩy", "tiến hành"], "meanings_en": ["to advance", "to proceed"]},
    "目指す": {"reading": "めざす", "level": "N3", "pos": "verb", "meanings_vi": ["hướng tới", "nhắm tới"], "meanings_en": ["to aim for"]},
    "述べる": {"reading": "のべる", "level": "N2", "pos": "verb", "meanings_vi": ["phát biểu", "nêu rõ"], "meanings_en": ["to state", "to express"]},
    "求める": {"reading": "もとめる", "level": "N3", "pos": "verb", "meanings_vi": ["yêu cầu", "tìm kiếm"], "meanings_en": ["to seek", "to request"]},
    "高まる": {"reading": "たかまる", "level": "N2", "pos": "verb", "meanings_vi": ["tăng lên", "dâng cao"], "meanings_en": ["to rise", "to heighten"]},
    # Common JLPT N5 particles / auxiliaries & frequent news words missing from open word lists
    "は": {"reading": "は", "level": "N5", "pos": "particle", "meanings_vi": ["thì, là (trợ từ chủ đề)"], "meanings_en": ["topic marker"]},
    "が": {"reading": "が", "level": "N5", "pos": "particle", "meanings_vi": ["(trợ từ chủ ngữ)"], "meanings_en": ["subject marker"]},
    "を": {"reading": "を", "level": "N5", "pos": "particle", "meanings_vi": ["(trợ từ tân ngữ)"], "meanings_en": ["object marker"]},
    "に": {"reading": "に", "level": "N5", "pos": "particle", "meanings_vi": ["ở, vào, cho, đến"], "meanings_en": ["to, at, in"]},
    "で": {"reading": "で", "level": "N5", "pos": "particle", "meanings_vi": ["tại, bằng"], "meanings_en": ["at, by, with"]},
    "の": {"reading": "の", "level": "N5", "pos": "particle", "meanings_vi": ["của"], "meanings_en": ["of (possessive)"]},
    "へ": {"reading": "へ", "level": "N5", "pos": "particle", "meanings_vi": ["về phía, đến"], "meanings_en": ["toward"]},
    "と": {"reading": "と", "level": "N5", "pos": "particle", "meanings_vi": ["và, với, rằng"], "meanings_en": ["and, with, that"]},
    "も": {"reading": "も", "level": "N5", "pos": "particle", "meanings_vi": ["cũng"], "meanings_en": ["also, too"]},
    "や": {"reading": "や", "level": "N5", "pos": "particle", "meanings_vi": ["và (liệt kê không đầy đủ)"], "meanings_en": ["and (non-exhaustive)"]},
    "か": {"reading": "か", "level": "N5", "pos": "particle", "meanings_vi": ["không? / hay là"], "meanings_en": ["question marker / or"]},
    "ね": {"reading": "ね", "level": "N5", "pos": "particle", "meanings_vi": ["nhé, nhỉ"], "meanings_en": ["right? / isn't it?"]},
    "よ": {"reading": "よ", "level": "N5", "pos": "particle", "meanings_vi": ["đấy, nha"], "meanings_en": ["emphasis particle"]},
    "から": {"reading": "から", "level": "N5", "pos": "particle", "meanings_vi": ["từ / vì"], "meanings_en": ["from / because"]},
    "まで": {"reading": "まで", "level": "N5", "pos": "particle", "meanings_vi": ["cho đến"], "meanings_en": ["until, up to"]},
    "より": {"reading": "より", "level": "N4", "pos": "particle", "meanings_vi": ["hơn / từ"], "meanings_en": ["than / from"]},
    "けど": {"reading": "けど", "level": "N5", "pos": "particle", "meanings_vi": ["nhưng mà"], "meanings_en": ["but, although"]},
    "ので": {"reading": "ので", "level": "N4", "pos": "particle", "meanings_vi": ["vì, do"], "meanings_en": ["because, since"]},
    "のに": {"reading": "のに", "level": "N4", "pos": "particle", "meanings_vi": ["mặc dù vậy"], "meanings_en": ["even though"]},
    "て": {"reading": "て", "level": "N5", "pos": "particle", "meanings_vi": ["(nối động từ/câu)"], "meanings_en": ["te-form conjunctive"]},
    "た": {"reading": "た", "level": "N5", "pos": "aux", "meanings_vi": ["đã (quá khứ)"], "meanings_en": ["past tense marker"]},
    "だ": {"reading": "だ", "level": "N5", "pos": "aux", "meanings_vi": ["là (thể thường)"], "meanings_en": ["is/be (plain)"]},
    "です": {"reading": "です", "level": "N5", "pos": "aux", "meanings_vi": ["là (lịch sự)"], "meanings_en": ["is/be (polite)"]},
    "ます": {"reading": "ます", "level": "N5", "pos": "aux", "meanings_vi": ["(đuôi động từ lịch sự)"], "meanings_en": ["polite verb suffix"]},
    "ない": {"reading": "ない", "level": "N5", "pos": "aux", "meanings_vi": ["không"], "meanings_en": ["not"]},
    "れる": {"reading": "れる", "level": "N4", "pos": "aux", "meanings_vi": ["bị, được / có thể"], "meanings_en": ["passive / potential"]},
    "られる": {"reading": "られる", "level": "N4", "pos": "aux", "meanings_vi": ["bị, được / có thể"], "meanings_en": ["passive / potential"]},
    "せる": {"reading": "せる", "level": "N4", "pos": "aux", "meanings_vi": ["bắt, để cho"], "meanings_en": ["causative"]},
    "させる": {"reading": "させる", "level": "N4", "pos": "aux", "meanings_vi": ["bắt, để cho"], "meanings_en": ["causative"]},
    "いる": {"reading": "いる", "level": "N5", "pos": "verb", "meanings_vi": ["ở, đang (người/động vật)"], "meanings_en": ["to exist (animate)"]},
    "ある": {"reading": "ある", "level": "N5", "pos": "verb", "meanings_vi": ["có, ở (đồ vật)"], "meanings_en": ["to exist (inanimate)"]},
    "なる": {"reading": "なる", "level": "N5", "pos": "verb", "meanings_vi": ["trở thành"], "meanings_en": ["to become"]},
    "こと": {"reading": "こと", "level": "N5", "pos": "noun", "meanings_vi": ["việc, điều"], "meanings_en": ["thing, matter"]},
    "もの": {"reading": "もの", "level": "N5", "pos": "noun", "meanings_vi": ["vật, thứ"], "meanings_en": ["thing, object"]},
    "普通": {"reading": "ふつう", "level": "N4", "pos": "noun", "meanings_vi": ["bình thường, phổ thông"], "meanings_en": ["normal, ordinary"]},
    "事故": {"reading": "じこ", "level": "N4", "pos": "noun", "meanings_vi": ["tai nạn, sự cố"], "meanings_en": ["accident, incident"]},
    "再開": {"reading": "さいかい", "level": "N2", "pos": "noun", "meanings_vi": ["tái mở cửa, hoạt động lại"], "meanings_en": ["resumption, reopening"]},
    "発生": {"reading": "はっせい", "level": "N3", "pos": "noun", "meanings_vi": ["phát sinh, xảy ra"], "meanings_en": ["occurrence, outbreak"]},
    "確認": {"reading": "かくにん", "level": "N3", "pos": "noun", "meanings_vi": ["xác nhận"], "meanings_en": ["confirmation"]},
    "関係": {"reading": "かんけい", "level": "N4", "pos": "noun", "meanings_vi": ["quan hệ, liên quan"], "meanings_en": ["relation, relationship"]},
    "利用": {"reading": "りよう", "level": "N4", "pos": "noun", "meanings_vi": ["sử dụng, tận dụng"], "meanings_en": ["use, utilization"]},
    "説明": {"reading": "せつめい", "level": "N4", "pos": "noun", "meanings_vi": ["giải thích"], "meanings_en": ["explanation"]},
    "地域": {"reading": "ちいき", "level": "N3", "pos": "noun", "meanings_vi": ["khu vực, địa phương"], "meanings_en": ["region, area"]},
    "状況": {"reading": "じょうきょう", "level": "N3", "pos": "noun", "meanings_vi": ["tình hình, tình trạng"], "meanings_en": ["situation, condition"]},
    "被害": {"reading": "ひがい", "level": "N3", "pos": "noun", "meanings_vi": ["thiệt hại"], "meanings_en": ["damage, harm"]},
    "原因": {"reading": "げんいん", "level": "N4", "pos": "noun", "meanings_vi": ["nguyên nhân"], "meanings_en": ["cause, reason"]},
    "結果": {"reading": "けっか", "level": "N3", "pos": "noun", "meanings_vi": ["kết quả"], "meanings_en": ["result, outcome"]},
    "今後": {"reading": "こんご", "level": "N3", "pos": "noun", "meanings_vi": ["từ nay về sau"], "meanings_en": ["from now on, future"]},
    "以上": {"reading": "いじょう", "level": "N4", "pos": "noun", "meanings_vi": ["trở lên, trên"], "meanings_en": ["more than, above"]},
    "以下": {"reading": "いか", "level": "N4", "pos": "noun", "meanings_vi": ["trở xuống, dưới"], "meanings_en": ["less than, below"]},
    "以内": {"reading": "いない", "level": "N4", "pos": "noun", "meanings_vi": ["trong vòng"], "meanings_en": ["within"]},
    "以外": {"reading": "いがい", "level": "N4", "pos": "noun", "meanings_vi": ["ngoài ra"], "meanings_en": ["other than, except"]},
    "広がる": {"reading": "ひろがる", "level": "N3", "pos": "verb", "meanings_vi": ["lan rộng"], "meanings_en": ["to spread", "to expand"]},
    "示す": {"reading": "しめす", "level": "N3", "pos": "verb", "meanings_vi": ["cho thấy", "chỉ ra"], "meanings_en": ["to show", "to indicate"]},
    "新しい": {"reading": "あたらしい", "level": "N5", "pos": "i-adj", "meanings_vi": ["mới"], "meanings_en": ["new"]},
    "大きい": {"reading": "おおきい", "level": "N5", "pos": "i-adj", "meanings_vi": ["lớn", "to"], "meanings_en": ["big", "large"]},
    "高い": {"reading": "たかい", "level": "N5", "pos": "i-adj", "meanings_vi": ["cao", "đắt"], "meanings_en": ["high", "expensive"]},
    "多い": {"reading": "おおい", "level": "N5", "pos": "i-adj", "meanings_vi": ["nhiều"], "meanings_en": ["many", "much"]},
    "強い": {"reading": "つよい", "level": "N5", "pos": "i-adj", "meanings_vi": ["mạnh"], "meanings_en": ["strong"]},
}

# Compact built-in Chinese news & core dictionary (CC-CEDICT / HSK 3.0 HSK1..HSK6 & HSK7-9 + VI glosses)
BUILTIN_ZH: Dict[str, Dict[str, Any]] = {
    "经济": {"traditional": "經濟", "level": "HSK3", "pos": "noun", "meanings_vi": ["kinh tế"], "meanings_en": ["economy", "economic"]},
    "政府": {"traditional": "政府", "level": "HSK4", "pos": "noun", "meanings_vi": ["chính phủ"], "meanings_en": ["government"]},
    "发展": {"traditional": "發展", "level": "HSK3", "pos": "verb", "meanings_vi": ["phát triển"], "meanings_en": ["to develop", "development"]},
    "中国": {"traditional": "中國", "level": "HSK1", "pos": "place", "meanings_vi": ["Trung Quốc"], "meanings_en": ["China"]},
    "新闻": {"traditional": "新聞", "level": "HSK2", "pos": "noun", "meanings_vi": ["tin tức", "báo chí"], "meanings_en": ["news"]},
    "国际": {"traditional": "國際", "level": "HSK4", "pos": "noun", "meanings_vi": ["quốc tế"], "meanings_en": ["international"]},
    "社会": {"traditional": "社會", "level": "HSK3", "pos": "noun", "meanings_vi": ["xã hội"], "meanings_en": ["society"]},
    "政治": {"traditional": "政治", "level": "HSK5", "pos": "noun", "meanings_vi": ["chính trị"], "meanings_en": ["politics"]},
    "环境": {"traditional": "環境", "level": "HSK3", "pos": "noun", "meanings_vi": ["môi trường"], "meanings_en": ["environment"]},
    "问题": {"traditional": "問題", "level": "HSK2", "pos": "noun", "meanings_vi": ["vấn đề"], "meanings_en": ["problem", "question"]},
    "计划": {"traditional": "計劃", "level": "HSK3", "pos": "noun", "meanings_vi": ["kế hoạch"], "meanings_en": ["plan", "to plan"]},
    "教育": {"traditional": "教育", "level": "HSK3", "pos": "noun", "meanings_vi": ["giáo dục"], "meanings_en": ["education"]},
    "学校": {"traditional": "學校", "level": "HSK1", "pos": "noun", "meanings_vi": ["trường học"], "meanings_en": ["school"]},
    "大学": {"traditional": "大學", "level": "HSK1", "pos": "noun", "meanings_vi": ["đại học"], "meanings_en": ["university"]},
    "研究": {"traditional": "研究", "level": "HSK3", "pos": "verb", "meanings_vi": ["nghiên cứu"], "meanings_en": ["research", "to study"]},
    "技术": {"traditional": "技術", "level": "HSK3", "pos": "noun", "meanings_vi": ["kỹ thuật", "công nghệ"], "meanings_en": ["technology", "technique"]},
    "科技": {"traditional": "科技", "level": "HSK4", "pos": "noun", "meanings_vi": ["khoa học công nghệ"], "meanings_en": ["science and technology"]},
    "企业": {"traditional": "企業", "level": "HSK4", "pos": "noun", "meanings_vi": ["doanh nghiệp"], "meanings_en": ["enterprise", "company"]},
    "市场": {"traditional": "市場", "level": "HSK3", "pos": "noun", "meanings_vi": ["thị trường"], "meanings_en": ["market"]},
    "投资": {"traditional": "投資", "level": "HSK4", "pos": "verb", "meanings_vi": ["đầu tư"], "meanings_en": ["investment", "to invest"]},
    "增长": {"traditional": "增長", "level": "HSK4", "pos": "verb", "meanings_vi": ["tăng trưởng"], "meanings_en": ["to grow", "growth"]},
    "增加": {"traditional": "增加", "level": "HSK3", "pos": "verb", "meanings_vi": ["tăng thêm"], "meanings_en": ["to increase"]},
    "减少": {"traditional": "減少", "level": "HSK3", "pos": "verb", "meanings_vi": ["giảm bớt"], "meanings_en": ["to reduce", "to decrease"]},
    "影响": {"traditional": "影響", "level": "HSK3", "pos": "noun", "meanings_vi": ["ảnh hưởng"], "meanings_en": ["influence", "impact"]},
    "重要": {"traditional": "重要", "level": "HSK2", "pos": "adj", "meanings_vi": ["quan trọng"], "meanings_en": ["important"]},
    "需要": {"traditional": "需要", "level": "HSK2", "pos": "verb", "meanings_vi": ["cần"], "meanings_en": ["to need"]},
    "可能": {"traditional": "可能", "level": "HSK2", "pos": "adverb", "meanings_vi": ["có thể"], "meanings_en": ["maybe", "possible"]},
    "目前": {"traditional": "目前", "level": "HSK4", "pos": "time", "meanings_vi": ["hiện tại", "trước mắt"], "meanings_en": ["at present", "currently"]},
    "今年": {"traditional": "今年", "level": "HSK1", "pos": "time", "meanings_vi": ["năm nay"], "meanings_en": ["this year"]},
    "世界": {"traditional": "世界", "level": "HSK2", "pos": "noun", "meanings_vi": ["thế giới"], "meanings_en": ["world"]},
    "生活": {"traditional": "生活", "level": "HSK2", "pos": "noun", "meanings_vi": ["cuộc sống"], "meanings_en": ["life"]},
    "安全": {"traditional": "安全", "level": "HSK2", "pos": "adj", "meanings_vi": ["an toàn"], "meanings_en": ["safe", "safety"]},
    "合作": {"traditional": "合作", "level": "HSK4", "pos": "verb", "meanings_vi": ["hợp tác"], "meanings_en": ["to cooperate", "cooperation"]},
    "会议": {"traditional": "會議", "level": "HSK3", "pos": "noun", "meanings_vi": ["hội nghị", "cuộc họp"], "meanings_en": ["meeting", "conference"]},
    "政策": {"traditional": "政策", "level": "HSK5", "pos": "noun", "meanings_vi": ["chính sách"], "meanings_en": ["policy"]},
    "法律": {"traditional": "法律", "level": "HSK4", "pos": "noun", "meanings_vi": ["pháp luật"], "meanings_en": ["law"]},
    "改革": {"traditional": "改革", "level": "HSK5", "pos": "verb", "meanings_vi": ["cải cách"], "meanings_en": ["reform"]},
    "气候": {"traditional": "氣候", "level": "HSK4", "pos": "noun", "meanings_vi": ["khí hậu"], "meanings_en": ["climate"]},
    "变化": {"traditional": "變化", "level": "HSK3", "pos": "noun", "meanings_vi": ["thay đổi", "biến hóa"], "meanings_en": ["change"]},
    "能源": {"traditional": "能源", "level": "HSK5", "pos": "noun", "meanings_vi": ["năng lượng"], "meanings_en": ["energy"]},
    "人工智能": {"traditional": "人工智能", "level": "HSK7-9", "pos": "noun", "meanings_vi": ["trí tuệ nhân tạo"], "meanings_en": ["artificial intelligence"]},
    "半导体": {"traditional": "半導體", "level": "HSK7-9", "pos": "noun", "meanings_vi": ["bán dẫn"], "meanings_en": ["semiconductor"]},
    "供应链": {"traditional": "供應鏈", "level": "HSK7-9", "pos": "noun", "meanings_vi": ["chuỗi cung ứng"], "meanings_en": ["supply chain"]},
    "通货膨胀": {"traditional": "通貨膨脹", "level": "HSK7-9", "pos": "noun", "meanings_vi": ["lạm phát"], "meanings_en": ["inflation"]},
    "数据": {"traditional": "數據", "level": "HSK4", "pos": "noun", "meanings_vi": ["dữ liệu"], "meanings_en": ["data"]},
    "网络": {"traditional": "網絡", "level": "HSK3", "pos": "noun", "meanings_vi": ["mạng lưới", "internet"], "meanings_en": ["network", "internet"]},
    "信息": {"traditional": "信息", "level": "HSK3", "pos": "noun", "meanings_vi": ["thông tin"], "meanings_en": ["information"]},
    "创新": {"traditional": "創新", "level": "HSK5", "pos": "verb", "meanings_vi": ["đổi mới sáng tạo"], "meanings_en": ["innovation", "to innovate"]},
    "建设": {"traditional": "建設", "level": "HSK4", "pos": "verb", "meanings_vi": ["xây dựng"], "meanings_en": ["construction", "to build"]},
    "推动": {"traditional": "推動", "level": "HSK5", "pos": "verb", "meanings_vi": ["thúc đẩy"], "meanings_en": ["to promote", "to drive"]},
    "提高": {"traditional": "提高", "level": "HSK3", "pos": "verb", "meanings_vi": ["nâng cao"], "meanings_en": ["to raise", "to improve"]},
    "加强": {"traditional": "加強", "level": "HSK4", "pos": "verb", "meanings_vi": ["tăng cường"], "meanings_en": ["to strengthen"]},
    "改善": {"traditional": "改善", "level": "HSK4", "pos": "verb", "meanings_vi": ["cải thiện"], "meanings_en": ["to improve"]},
    "支持": {"traditional": "支持", "level": "HSK3", "pos": "verb", "meanings_vi": ["ủng hộ", "hỗ trợ"], "meanings_en": ["to support"]},
    "表示": {"traditional": "表示", "level": "HSK3", "pos": "verb", "meanings_vi": ["cho biết", "bày tỏ"], "meanings_en": ["to express", "to state"]},
    "宣布": {"traditional": "宣布", "level": "HSK5", "pos": "verb", "meanings_vi": ["tuyên bố", "công bố"], "meanings_en": ["to announce"]},
    "报道": {"traditional": "報道", "level": "HSK4", "pos": "noun", "meanings_vi": ["bản tin", "đưa tin"], "meanings_en": ["news report"]},
    "调查": {"traditional": "調查", "level": "HSK3", "pos": "verb", "meanings_vi": ["điều tra", "khảo sát"], "meanings_en": ["to investigate", "survey"]},
    "专家": {"traditional": "專家", "level": "HSK4", "pos": "noun", "meanings_vi": ["chuyên gia"], "meanings_en": ["expert"]},
    "消费": {"traditional": "消費", "level": "HSK4", "pos": "verb", "meanings_vi": ["tiêu dùng"], "meanings_en": ["consumption", "to consume"]},
    "贸易": {"traditional": "貿易", "level": "HSK5", "pos": "noun", "meanings_vi": ["thương mại"], "meanings_en": ["trade"]},
    "金融": {"traditional": "金融", "level": "HSK6", "pos": "noun", "meanings_vi": ["tài chính"], "meanings_en": ["finance"]},
    "挑战": {"traditional": "挑戰", "level": "HSK5", "pos": "noun", "meanings_vi": ["thách thức"], "meanings_en": ["challenge"]},
    "趋势": {"traditional": "趨勢", "level": "HSK5", "pos": "noun", "meanings_vi": ["xu hướng"], "meanings_en": ["trend"]},
    "全球": {"traditional": "全球", "level": "HSK5", "pos": "noun", "meanings_vi": ["toàn cầu"], "meanings_en": ["global"]},
    "地区": {"traditional": "地區", "level": "HSK4", "pos": "noun", "meanings_vi": ["khu vực"], "meanings_en": ["region", "area"]},
    "台湾": {"traditional": "台灣", "level": "HSK3", "pos": "place", "meanings_vi": ["Đài Loan"], "meanings_en": ["Taiwan"]},
    "新加坡": {"traditional": "新加坡", "level": "HSK3", "pos": "place", "meanings_vi": ["Singapore"], "meanings_en": ["Singapore"]},
    "日本": {"traditional": "日本", "level": "HSK1", "pos": "place", "meanings_vi": ["Nhật Bản"], "meanings_en": ["Japan"]},
    "北京": {"traditional": "北京", "level": "HSK1", "pos": "place", "meanings_vi": ["Bắc Kinh"], "meanings_en": ["Beijing"]},
    "上海": {"traditional": "上海", "level": "HSK1", "pos": "place", "meanings_vi": ["Thượng Hải"], "meanings_en": ["Shanghai"]},
    "美国": {"traditional": "美國", "level": "HSK1", "pos": "place", "meanings_vi": ["Mỹ", "Hoa Kỳ"], "meanings_en": ["United States"]},
    "产业": {"traditional": "產業", "level": "HSK5", "pos": "noun", "meanings_vi": ["ngành công nghiệp"], "meanings_en": ["industry"]},
    "旅游": {"traditional": "旅遊", "level": "HSK2", "pos": "noun", "meanings_vi": ["du lịch"], "meanings_en": ["tourism", "travel"]},
    "健康": {"traditional": "健康", "level": "HSK2", "pos": "adj", "meanings_vi": ["khỏe mạnh", "sức khỏe"], "meanings_en": ["healthy", "health"]},
    "人口": {"traditional": "人口", "level": "HSK4", "pos": "noun", "meanings_vi": ["dân số"], "meanings_en": ["population"]},
    "工作": {"traditional": "工作", "level": "HSK1", "pos": "verb", "meanings_vi": ["làm việc", "công việc"], "meanings_en": ["work", "job"]},
    "学习": {"traditional": "學習", "level": "HSK1", "pos": "verb", "meanings_vi": ["học tập"], "meanings_en": ["to study", "to learn"]},
    "时间": {"traditional": "時間", "level": "HSK1", "pos": "noun", "meanings_vi": ["thời gian"], "meanings_en": ["time"]},
    "国家": {"traditional": "國家", "level": "HSK2", "pos": "noun", "meanings_vi": ["quốc gia", "đất nước"], "meanings_en": ["country", "nation"]},
    "人民": {"traditional": "人民", "level": "HSK4", "pos": "noun", "meanings_vi": ["nhân dân"], "meanings_en": ["the people"]},
    "公司": {"traditional": "公司", "level": "HSK1", "pos": "noun", "meanings_vi": ["công ty"], "meanings_en": ["company"]},
    "项目": {"traditional": "項目", "level": "HSK4", "pos": "noun", "meanings_vi": ["dự án"], "meanings_en": ["project", "item"]},
    "目标": {"traditional": "目標", "level": "HSK4", "pos": "noun", "meanings_vi": ["mục tiêu"], "meanings_en": ["goal", "target"]},
    "成功": {"traditional": "成功", "level": "HSK2", "pos": "verb", "meanings_vi": ["thành công"], "meanings_en": ["success", "to succeed"]},
    "未来": {"traditional": "未來", "level": "HSK3", "pos": "time", "meanings_vi": ["tương lai"], "meanings_en": ["future"]},
    "继续": {"traditional": "繼續", "level": "HSK3", "pos": "verb", "meanings_vi": ["tiếp tục"], "meanings_en": ["to continue"]},
    "开始": {"traditional": "開始", "level": "HSK1", "pos": "verb", "meanings_vi": ["bắt đầu"], "meanings_en": ["to begin", "to start"]},
    "新": {"traditional": "新", "level": "HSK1", "pos": "adj", "meanings_vi": ["mới"], "meanings_en": ["new"]},
    "大": {"traditional": "大", "level": "HSK1", "pos": "adj", "meanings_vi": ["lớn"], "meanings_en": ["big"]},
    "小": {"traditional": "小", "level": "HSK1", "pos": "adj", "meanings_vi": ["nhỏ"], "meanings_en": ["small"]},
    "多": {"traditional": "多", "level": "HSK1", "pos": "adj", "meanings_vi": ["nhiều"], "meanings_en": ["many", "much"]},
    "少": {"traditional": "少", "level": "HSK1", "pos": "adj", "meanings_vi": ["ít"], "meanings_en": ["few", "little"]},
    "好": {"traditional": "好", "level": "HSK1", "pos": "adj", "meanings_vi": ["tốt"], "meanings_en": ["good"]},
    "高": {"traditional": "高", "level": "HSK1", "pos": "adj", "meanings_vi": ["cao"], "meanings_en": ["high", "tall"]},
    "人": {"traditional": "人", "level": "HSK1", "pos": "noun", "meanings_vi": ["người"], "meanings_en": ["person"]},
    "的": {"traditional": "的", "level": "HSK1", "pos": "particle", "meanings_vi": ["của"], "meanings_en": ["of", "(possessive particle)"]},
    "在": {"traditional": "在", "level": "HSK1", "pos": "prep", "meanings_vi": ["ở", "đang"], "meanings_en": ["at", "in"]},
    "是": {"traditional": "是", "level": "HSK1", "pos": "verb", "meanings_vi": ["là"], "meanings_en": ["to be"]},
    "有": {"traditional": "有", "level": "HSK1", "pos": "verb", "meanings_vi": ["có"], "meanings_en": ["to have"]},
    "和": {"traditional": "和", "level": "HSK1", "pos": "conjunction", "meanings_vi": ["và"], "meanings_en": ["and"]},
    "了": {"traditional": "了", "level": "HSK1", "pos": "particle", "meanings_vi": ["rồi"], "meanings_en": ["(aspect particle)"]},
    "也": {"traditional": "也", "level": "HSK1", "pos": "adverb", "meanings_vi": ["cũng"], "meanings_en": ["also"]},
    "不": {"traditional": "不", "level": "HSK1", "pos": "adverb", "meanings_vi": ["không"], "meanings_en": ["not"]},
    "为": {"traditional": "為", "level": "HSK2", "pos": "prep", "meanings_vi": ["vì", "là"], "meanings_en": ["for", "to be"]},
    "对": {"traditional": "對", "level": "HSK2", "pos": "prep", "meanings_vi": ["đối với", "đúng"], "meanings_en": ["toward", "correct"]},
    "将": {"traditional": "將", "level": "HSK4", "pos": "adverb", "meanings_vi": ["sẽ"], "meanings_en": ["will", "shall"]},
    "已经": {"traditional": "已經", "level": "HSK2", "pos": "adverb", "meanings_vi": ["đã"], "meanings_en": ["already"]},
    "通过": {"traditional": "通過", "level": "HSK3", "pos": "prep", "meanings_vi": ["thông qua"], "meanings_en": ["through", "by means of"]},
    "进行": {"traditional": "進行", "level": "HSK3", "pos": "verb", "meanings_vi": ["tiến hành"], "meanings_en": ["to carry out"]},
    "成为": {"traditional": "成為", "level": "HSK3", "pos": "verb", "meanings_vi": ["trở thành"], "meanings_en": ["to become"]},
    "希望": {"traditional": "希望", "level": "HSK2", "pos": "verb", "meanings_vi": ["hy vọng"], "meanings_en": ["to hope"]},
    "指出": {"traditional": "指出", "level": "HSK4", "pos": "verb", "meanings_vi": ["chỉ ra"], "meanings_en": ["to point out"]},
    "强调": {"traditional": "強調", "level": "HSK5", "pos": "verb", "meanings_vi": ["nhấn mạnh"], "meanings_en": ["to emphasize"]},
    "预测": {"traditional": "預測", "level": "HSK6", "pos": "verb", "meanings_vi": ["dự đoán"], "meanings_en": ["to forecast", "to predict"]},
    "显著": {"traditional": "顯著", "level": "HSK6", "pos": "adj", "meanings_vi": ["rõ rệt", "đáng kể"], "meanings_en": ["remarkable", "significant"]},
    "稳定": {"traditional": "穩定", "level": "HSK4", "pos": "adj", "meanings_vi": ["ổn định"], "meanings_en": ["stable"]},
    "持续": {"traditional": "持續", "level": "HSK5", "pos": "verb", "meanings_vi": ["liên tục", "kéo dài"], "meanings_en": ["to continue", "sustainable"]},
    "面对": {"traditional": "面對", "level": "HSK4", "pos": "verb", "meanings_vi": ["đối mặt"], "meanings_en": ["to face"]},
    "采取": {"traditional": "採取", "level": "HSK5", "pos": "verb", "meanings_vi": ["áp dụng", "thực hiện"], "meanings_en": ["to adopt", "to take"]},
    "措施": {"traditional": "措施", "level": "HSK5", "pos": "noun", "meanings_vi": ["biện pháp"], "meanings_en": ["measure", "step"]},
}

# Compact built-in German learner dictionary (~185 essential A1-B1 words + news terms)
BUILTIN_DE: Dict[str, Dict[str, Any]] = {
    # Articles, pronouns, determiners
    "der": {"level": "A1", "pos": "article", "meanings_vi": ["cái/người (mạo từ giống đực)"], "meanings_en": ["the (masculine)"]},
    "die": {"level": "A1", "pos": "article", "meanings_vi": ["cái/người (mạo từ giống cái / số nhiều)"], "meanings_en": ["the (feminine / plural)"]},
    "das": {"level": "A1", "pos": "article", "meanings_vi": ["cái/người (mạo từ giống trung)"], "meanings_en": ["the (neuter)"]},
    "ein": {"level": "A1", "pos": "article", "meanings_vi": ["một (mạo từ không xác định)"], "meanings_en": ["a", "an"]},
    "eine": {"level": "A1", "pos": "article", "meanings_vi": ["một (giống cái)"], "meanings_en": ["a", "an (feminine)"]},
    "kein": {"level": "A1", "pos": "article", "meanings_vi": ["không có"], "meanings_en": ["no", "not a"]},
    "ich": {"level": "A1", "pos": "pronoun", "meanings_vi": ["tôi"], "meanings_en": ["I"]},
    "du": {"level": "A1", "pos": "pronoun", "meanings_vi": ["bạn (thân mật)"], "meanings_en": ["you (informal)"]},
    "er": {"level": "A1", "pos": "pronoun", "meanings_vi": ["anh ấy", "nó"], "meanings_en": ["he", "it"]},
    "sie": {"level": "A1", "pos": "pronoun", "meanings_vi": ["cô ấy", "họ", "ngài"], "meanings_en": ["she", "they", "you (formal)"]},
    "es": {"level": "A1", "pos": "pronoun", "meanings_vi": ["nó"], "meanings_en": ["it"]},
    "wir": {"level": "A1", "pos": "pronoun", "meanings_vi": ["chúng tôi", "chúng ta"], "meanings_en": ["we"]},
    "ihr": {"level": "A1", "pos": "pronoun", "meanings_vi": ["các bạn", "của cô ấy/họ"], "meanings_en": ["you (plural)", "her", "their"]},
    "man": {"level": "A1", "pos": "pronoun", "meanings_vi": ["người ta"], "meanings_en": ["one", "people"]},
    "sich": {"level": "A2", "pos": "pronoun", "meanings_vi": ["tự mình (phản thân)"], "meanings_en": ["oneself", "itself"]},
    "dieser": {"level": "A1", "pos": "pronoun", "meanings_vi": ["này"], "meanings_en": ["this"]},
    "welcher": {"level": "A1", "pos": "pronoun", "meanings_vi": ["nào"], "meanings_en": ["which"]},
    "mein": {"level": "A1", "pos": "pronoun", "meanings_vi": ["của tôi"], "meanings_en": ["my"]},
    "dein": {"level": "A1", "pos": "pronoun", "meanings_vi": ["của bạn"], "meanings_en": ["your"]},
    "unser": {"level": "A1", "pos": "pronoun", "meanings_vi": ["của chúng tôi"], "meanings_en": ["our"]},
    "all": {"level": "A1", "pos": "pronoun", "meanings_vi": ["tất cả"], "meanings_en": ["all", "every"]},
    "viel": {"level": "A1", "pos": "adj", "meanings_vi": ["nhiều"], "meanings_en": ["much", "many"]},
    "wenig": {"level": "A1", "pos": "adj", "meanings_vi": ["ít"], "meanings_en": ["little", "few"]},
    "einige": {"level": "A2", "pos": "pronoun", "meanings_vi": ["một vài"], "meanings_en": ["some", "several"]},
    "andere": {"level": "A1", "pos": "adj", "meanings_vi": ["khác"], "meanings_en": ["other", "another"]},
    # Prepositions & conjunctions
    "in": {"level": "A1", "pos": "prep", "meanings_vi": ["trong", "ở"], "meanings_en": ["in", "into"]},
    "im": {"level": "A1", "pos": "prep", "meanings_vi": ["trong (in + dem)"], "meanings_en": ["in the"]},
    "ins": {"level": "A1", "pos": "prep", "meanings_vi": ["vào trong (in + das)"], "meanings_en": ["into the"]},
    "auf": {"level": "A1", "pos": "prep", "meanings_vi": ["trên"], "meanings_en": ["on", "onto"]},
    "an": {"level": "A1", "pos": "prep", "meanings_vi": ["ở, tại, vào"], "meanings_en": ["at", "on", "to"]},
    "am": {"level": "A1", "pos": "prep", "meanings_vi": ["vào/tại (an + dem)"], "meanings_en": ["at the", "on the"]},
    "aus": {"level": "A1", "pos": "prep", "meanings_vi": ["từ, ra khỏi"], "meanings_en": ["from", "out of"]},
    "bei": {"level": "A1", "pos": "prep", "meanings_vi": ["tại, gần, khi"], "meanings_en": ["at", "near", "with"]},
    "beim": {"level": "A1", "pos": "prep", "meanings_vi": ["tại (bei + dem)"], "meanings_en": ["at the"]},
    "für": {"level": "A1", "pos": "prep", "meanings_vi": ["cho, vì"], "meanings_en": ["for"]},
    "mit": {"level": "A1", "pos": "prep", "meanings_vi": ["với, bằng"], "meanings_en": ["with"]},
    "nach": {"level": "A1", "pos": "prep", "meanings_vi": ["sau, đến, theo"], "meanings_en": ["after", "to", "according to"]},
    "von": {"level": "A1", "pos": "prep", "meanings_vi": ["của, từ"], "meanings_en": ["from", "of"]},
    "vom": {"level": "A1", "pos": "prep", "meanings_vi": ["từ (von + dem)"], "meanings_en": ["from the"]},
    "vor": {"level": "A1", "pos": "prep", "meanings_vi": ["trước"], "meanings_en": ["before", "in front of"]},
    "zu": {"level": "A1", "pos": "prep", "meanings_vi": ["đến, quá"], "meanings_en": ["to", "too"]},
    "zum": {"level": "A1", "pos": "prep", "meanings_vi": ["đến (zu + dem)"], "meanings_en": ["to the"]},
    "zur": {"level": "A1", "pos": "prep", "meanings_vi": ["đến (zu + der)"], "meanings_en": ["to the"]},
    "über": {"level": "A1", "pos": "prep", "meanings_vi": ["về, trên, hơn"], "meanings_en": ["over", "about"]},
    "unter": {"level": "A1", "pos": "prep", "meanings_vi": ["dưới, giữa"], "meanings_en": ["under", "among"]},
    "zwischen": {"level": "A2", "pos": "prep", "meanings_vi": ["giữa"], "meanings_en": ["between"]},
    "durch": {"level": "A2", "pos": "prep", "meanings_vi": ["qua, bởi"], "meanings_en": ["through", "by"]},
    "gegen": {"level": "A2", "pos": "prep", "meanings_vi": ["chống lại, khoảng"], "meanings_en": ["against", "around"]},
    "ohne": {"level": "A1", "pos": "prep", "meanings_vi": ["không có, mà không"], "meanings_en": ["without"]},
    "um": {"level": "A1", "pos": "prep", "meanings_vi": ["lúc, xung quanh, để"], "meanings_en": ["at", "around", "in order to"]},
    "seit": {"level": "A2", "pos": "prep", "meanings_vi": ["từ khi, đã được"], "meanings_en": ["since", "for"]},
    "bis": {"level": "A1", "pos": "prep", "meanings_vi": ["cho đến"], "meanings_en": ["until", "up to"]},
    "wegen": {"level": "B1", "pos": "prep", "meanings_vi": ["vì, do"], "meanings_en": ["because of"]},
    "trotz": {"level": "B1", "pos": "prep", "meanings_vi": ["mặc dù, bất chấp"], "meanings_en": ["despite"]},
    "während": {"level": "B1", "pos": "conjunction", "meanings_vi": ["trong khi, trong suốt"], "meanings_en": ["while", "during"]},
    "und": {"level": "A1", "pos": "conjunction", "meanings_vi": ["và"], "meanings_en": ["and"]},
    "oder": {"level": "A1", "pos": "conjunction", "meanings_vi": ["hoặc"], "meanings_en": ["or"]},
    "aber": {"level": "A1", "pos": "conjunction", "meanings_vi": ["nhưng"], "meanings_en": ["but"]},
    "denn": {"level": "A1", "pos": "conjunction", "meanings_vi": ["vì, bởi vì"], "meanings_en": ["because", "for"]},
    "dass": {"level": "A2", "pos": "conjunction", "meanings_vi": ["rằng"], "meanings_en": ["that"]},
    "weil": {"level": "A2", "pos": "conjunction", "meanings_vi": ["bởi vì"], "meanings_en": ["because"]},
    "wenn": {"level": "A2", "pos": "conjunction", "meanings_vi": ["nếu, khi"], "meanings_en": ["if", "when"]},
    "als": {"level": "A2", "pos": "conjunction", "meanings_vi": ["khi (quá khứ), hơn"], "meanings_en": ["when", "than", "as"]},
    "ob": {"level": "B1", "pos": "conjunction", "meanings_vi": ["liệu có"], "meanings_en": ["whether", "if"]},
    "obwohl": {"level": "B1", "pos": "conjunction", "meanings_vi": ["mặc dù"], "meanings_en": ["although"]},
    "damit": {"level": "B1", "pos": "conjunction", "meanings_vi": ["để cho"], "meanings_en": ["so that"]},
    "sondern": {"level": "A2", "pos": "conjunction", "meanings_vi": ["mà là"], "meanings_en": ["but rather"]},
    "wie": {"level": "A1", "pos": "adverb", "meanings_vi": ["như thế nào, như"], "meanings_en": ["how", "like", "as"]},
    "was": {"level": "A1", "pos": "pronoun", "meanings_vi": ["cái gì"], "meanings_en": ["what"]},
    "wer": {"level": "A1", "pos": "pronoun", "meanings_vi": ["ai"], "meanings_en": ["who"]},
    "wo": {"level": "A1", "pos": "adverb", "meanings_vi": ["ở đâu"], "meanings_en": ["where"]},
    "wann": {"level": "A1", "pos": "adverb", "meanings_vi": ["khi nào"], "meanings_en": ["when"]},
    "warum": {"level": "A1", "pos": "adverb", "meanings_vi": ["tại sao"], "meanings_en": ["why"]},
    # Adverbs & particles
    "nicht": {"level": "A1", "pos": "adverb", "meanings_vi": ["không"], "meanings_en": ["not"]},
    "auch": {"level": "A1", "pos": "adverb", "meanings_vi": ["cũng"], "meanings_en": ["also", "too"]},
    "noch": {"level": "A1", "pos": "adverb", "meanings_vi": ["vẫn, còn"], "meanings_en": ["still", "yet"]},
    "schon": {"level": "A1", "pos": "adverb", "meanings_vi": ["đã, rồi"], "meanings_en": ["already"]},
    "nur": {"level": "A1", "pos": "adverb", "meanings_vi": ["chỉ"], "meanings_en": ["only"]},
    "sehr": {"level": "A1", "pos": "adverb", "meanings_vi": ["rất"], "meanings_en": ["very"]},
    "immer": {"level": "A1", "pos": "adverb", "meanings_vi": ["luôn luôn"], "meanings_en": ["always"]},
    "oft": {"level": "A1", "pos": "adverb", "meanings_vi": ["thường xuyên"], "meanings_en": ["often"]},
    "heute": {"level": "A1", "pos": "adverb", "meanings_vi": ["hôm nay"], "meanings_en": ["today"]},
    "gestern": {"level": "A1", "pos": "adverb", "meanings_vi": ["hôm qua"], "meanings_en": ["yesterday"]},
    "morgen": {"level": "A1", "pos": "adverb", "meanings_vi": ["ngày mai"], "meanings_en": ["tomorrow"]},
    "jetzt": {"level": "A1", "pos": "adverb", "meanings_vi": ["bây giờ"], "meanings_en": ["now"]},
    "hier": {"level": "A1", "pos": "adverb", "meanings_vi": ["ở đây"], "meanings_en": ["here"]},
    "dort": {"level": "A1", "pos": "adverb", "meanings_vi": ["ở kia"], "meanings_en": ["there"]},
    "dann": {"level": "A1", "pos": "adverb", "meanings_vi": ["sau đó, thì"], "meanings_en": ["then"]},
    "so": {"level": "A1", "pos": "adverb", "meanings_vi": ["như vậy, rất"], "meanings_en": ["so", "thus"]},
    "deshalb": {"level": "A2", "pos": "adverb", "meanings_vi": ["vì vậy"], "meanings_en": ["therefore"]},
    "trotzdem": {"level": "B1", "pos": "adverb", "meanings_vi": ["mặc dù vậy"], "meanings_en": ["nevertheless"]},
    "wieder": {"level": "A1", "pos": "adverb", "meanings_vi": ["lại, một lần nữa"], "meanings_en": ["again"]},
    "zusammen": {"level": "A1", "pos": "adverb", "meanings_vi": ["cùng nhau"], "meanings_en": ["together"]},
    "bald": {"level": "A1", "pos": "adverb", "meanings_vi": ["sớm, chẳng bao lâu"], "meanings_en": ["soon"]},
    "vielleicht": {"level": "A1", "pos": "adverb", "meanings_vi": ["có lẽ"], "meanings_en": ["maybe", "perhaps"]},
    "besonders": {"level": "A2", "pos": "adverb", "meanings_vi": ["đặc biệt là"], "meanings_en": ["especially"]},
    "eigentlich": {"level": "A2", "pos": "adverb", "meanings_vi": ["thực ra"], "meanings_en": ["actually"]},
    "etwa": {"level": "A2", "pos": "adverb", "meanings_vi": ["khoảng chừng"], "meanings_en": ["approximately", "about"]},
    "fast": {"level": "A2", "pos": "adverb", "meanings_vi": ["gần như"], "meanings_en": ["almost"]},
    "ganz": {"level": "A1", "pos": "adverb", "meanings_vi": ["hoàn toàn, khá"], "meanings_en": ["quite", "completely"]},
    "bereits": {"level": "B1", "pos": "adverb", "meanings_vi": ["đã, sớm đã"], "meanings_en": ["already"]},
    # Core verbs (A1-B1)
    "sein": {"level": "A1", "pos": "verb", "meanings_vi": ["là, thì, ở"], "meanings_en": ["to be"]},
    "haben": {"level": "A1", "pos": "verb", "meanings_vi": ["có"], "meanings_en": ["to have"]},
    "werden": {"level": "A2", "pos": "verb", "meanings_vi": ["trở thành, sẽ (trợ động từ)"], "meanings_en": ["to become", "will"]},
    "können": {"level": "A1", "pos": "verb", "meanings_vi": ["có thể"], "meanings_en": ["can", "to be able to"]},
    "müssen": {"level": "A1", "pos": "verb", "meanings_vi": ["phải"], "meanings_en": ["must", "to have to"]},
    "wollen": {"level": "A1", "pos": "verb", "meanings_vi": ["muốn"], "meanings_en": ["to want to"]},
    "dürfen": {"level": "A1", "pos": "verb", "meanings_vi": ["được phép"], "meanings_en": ["may", "to be allowed to"]},
    "sollen": {"level": "A1", "pos": "verb", "meanings_vi": ["nên, được bảo là"], "meanings_en": ["should", "to be supposed to"]},
    "mögen": {"level": "A1", "pos": "verb", "meanings_vi": ["thích"], "meanings_en": ["to like"]},
    "machen": {"level": "A1", "pos": "verb", "meanings_vi": ["làm"], "meanings_en": ["to make", "to do"]},
    "gehen": {"level": "A1", "pos": "verb", "meanings_vi": ["đi"], "meanings_en": ["to go"]},
    "kommen": {"level": "A1", "pos": "verb", "meanings_vi": ["đến"], "meanings_en": ["to come"]},
    "sagen": {"level": "A1", "pos": "verb", "meanings_vi": ["nói"], "meanings_en": ["to say"]},
    "geben": {"level": "A1", "pos": "verb", "meanings_vi": ["cho, có (es gibt)"], "meanings_en": ["to give"]},
    "sehen": {"level": "A1", "pos": "verb", "meanings_vi": ["thấy, nhìn"], "meanings_en": ["to see"]},
    "wissen": {"level": "A1", "pos": "verb", "meanings_vi": ["biết"], "meanings_en": ["to know"]},
    "kennen": {"level": "A1", "pos": "verb", "meanings_vi": ["quen biết"], "meanings_en": ["to know (person/place)"]},
    "finden": {"level": "A1", "pos": "verb", "meanings_vi": ["tìm thấy, thấy rằng"], "meanings_en": ["to find"]},
    "stehen": {"level": "A1", "pos": "verb", "meanings_vi": ["đứng"], "meanings_en": ["to stand"]},
    "liegen": {"level": "A1", "pos": "verb", "meanings_vi": ["nằm"], "meanings_en": ["to lie", "to be located"]},
    "bleiben": {"level": "A1", "pos": "verb", "meanings_vi": ["ở lại"], "meanings_en": ["to stay", "to remain"]},
    "fahren": {"level": "A1", "pos": "verb", "meanings_vi": ["lái xe, đi (bằng xe)"], "meanings_en": ["to drive", "to go (by vehicle)"]},
    "nehmen": {"level": "A1", "pos": "verb", "meanings_vi": ["lấy"], "meanings_en": ["to take"]},
    "sprechen": {"level": "A1", "pos": "verb", "meanings_vi": ["nói chuyện"], "meanings_en": ["to speak"]},
    "helfen": {"level": "A1", "pos": "verb", "meanings_vi": ["giúp đỡ"], "meanings_en": ["to help"]},
    "arbeiten": {"level": "A1", "pos": "verb", "meanings_vi": ["làm việc"], "meanings_en": ["to work"]},
    "lernen": {"level": "A1", "pos": "verb", "meanings_vi": ["học"], "meanings_en": ["to learn"]},
    "lesen": {"level": "A1", "pos": "verb", "meanings_vi": ["đọc"], "meanings_en": ["to read"]},
    "schreiben": {"level": "A1", "pos": "verb", "meanings_vi": ["viết"], "meanings_en": ["to write"]},
    "hören": {"level": "A1", "pos": "verb", "meanings_vi": ["nghe"], "meanings_en": ["to hear", "to listen"]},
    "leben": {"level": "A1", "pos": "verb", "meanings_vi": ["sống"], "meanings_en": ["to live"]},
    "wohnen": {"level": "A1", "pos": "verb", "meanings_vi": ["cư trú, sống ở"], "meanings_en": ["to reside", "to live"]},
    "essen": {"level": "A1", "pos": "verb", "meanings_vi": ["ăn"], "meanings_en": ["to eat"]},
    "trinken": {"level": "A1", "pos": "verb", "meanings_vi": ["uống"], "meanings_en": ["to drink"]},
    "schlafen": {"level": "A1", "pos": "verb", "meanings_vi": ["ngủ"], "meanings_en": ["to sleep"]},
    "kaufen": {"level": "A1", "pos": "verb", "meanings_vi": ["mua"], "meanings_en": ["to buy"]},
    "zahlen": {"level": "A1", "pos": "verb", "meanings_vi": ["trả tiền"], "meanings_en": ["to pay"]},
    "bezahlen": {"level": "A1", "pos": "verb", "meanings_vi": ["thanh toán"], "meanings_en": ["to pay"]},
    "suchen": {"level": "A1", "pos": "verb", "meanings_vi": ["tìm kiếm"], "meanings_en": ["to search", "to look for"]},
    "fragen": {"level": "A1", "pos": "verb", "meanings_vi": ["hỏi"], "meanings_en": ["to ask"]},
    "antworten": {"level": "A1", "pos": "verb", "meanings_vi": ["trả lời"], "meanings_en": ["to answer"]},
    "brauchen": {"level": "A1", "pos": "verb", "meanings_vi": ["cần"], "meanings_en": ["to need"]},
    "glauben": {"level": "A1", "pos": "verb", "meanings_vi": ["tin rằng"], "meanings_en": ["to believe"]},
    "denken": {"level": "A2", "pos": "verb", "meanings_vi": ["nghĩ"], "meanings_en": ["to think"]},
    "beginnen": {"level": "A1", "pos": "verb", "meanings_vi": ["bắt đầu"], "meanings_en": ["to begin"]},
    "spielen": {"level": "A1", "pos": "verb", "meanings_vi": ["chơi"], "meanings_en": ["to play"]},
    "zeigen": {"level": "A2", "pos": "verb", "meanings_vi": ["cho thấy, chỉ ra"], "meanings_en": ["to show"]},
    "bringen": {"level": "A1", "pos": "verb", "meanings_vi": ["mang đến"], "meanings_en": ["to bring"]},
    "halten": {"level": "A2", "pos": "verb", "meanings_vi": ["giữ, dừng, cho là"], "meanings_en": ["to hold", "to stop"]},
    "treffen": {"level": "A1", "pos": "verb", "meanings_vi": ["gặp"], "meanings_en": ["to meet"]},
    "lassen": {"level": "A2", "pos": "verb", "meanings_vi": ["để cho, nhờ"], "meanings_en": ["to let", "to leave"]},
    "laufen": {"level": "A1", "pos": "verb", "meanings_vi": ["chạy, đi bộ"], "meanings_en": ["to run", "to walk"]},
    "heißen": {"level": "A1", "pos": "verb", "meanings_vi": ["tên là, có nghĩa là"], "meanings_en": ["to be called", "to mean"]},
    "bekommen": {"level": "A1", "pos": "verb", "meanings_vi": ["nhận được"], "meanings_en": ["to get", "to receive"]},
    "verstehen": {"level": "A1", "pos": "verb", "meanings_vi": ["hiểu"], "meanings_en": ["to understand"]},
    "bauen": {"level": "A2", "pos": "verb", "meanings_vi": ["xây dựng"], "meanings_en": ["to build"]},
    "planen": {"level": "A2", "pos": "verb", "meanings_vi": ["lên kế hoạch"], "meanings_en": ["to plan"]},
    "steigen": {"level": "B1", "pos": "verb", "meanings_vi": ["tăng lên, leo lên"], "meanings_en": ["to rise", "to climb"]},
    "sinken": {"level": "B1", "pos": "verb", "meanings_vi": ["giảm xuống, chìm"], "meanings_en": ["to sink", "to fall"]},
    "gewinnen": {"level": "A2", "pos": "verb", "meanings_vi": ["thắng, đạt được"], "meanings_en": ["to win"]},
    "verlieren": {"level": "A2", "pos": "verb", "meanings_vi": ["thua, đánh mất"], "meanings_en": ["to lose"]},
    "schließen": {"level": "A2", "pos": "verb", "meanings_vi": ["đóng lại"], "meanings_en": ["to close"]},
    "öffnen": {"level": "A1", "pos": "verb", "meanings_vi": ["mở ra"], "meanings_en": ["to open"]},
    "entscheiden": {"level": "B1", "pos": "verb", "meanings_vi": ["quyết định"], "meanings_en": ["to decide"]},
    "erklären": {"level": "A2", "pos": "verb", "meanings_vi": ["giải thích"], "meanings_en": ["to explain"]},
    "passieren": {"level": "A2", "pos": "verb", "meanings_vi": ["xảy ra"], "meanings_en": ["to happen"]},
    "warten": {"level": "A1", "pos": "verb", "meanings_vi": ["chờ đợi"], "meanings_en": ["to wait"]},
    "erhalten": {"level": "B1", "pos": "verb", "meanings_vi": ["nhận được, duy trì"], "meanings_en": ["to receive", "to maintain"]},
    "schützen": {"level": "B1", "pos": "verb", "meanings_vi": ["bảo vệ"], "meanings_en": ["to protect"]},
    "ändern": {"level": "A2", "pos": "verb", "meanings_vi": ["thay đổi"], "meanings_en": ["to change"]},
    "kosten": {"level": "A1", "pos": "verb", "meanings_vi": ["có giá"], "meanings_en": ["to cost"]},
    "fehlen": {"level": "A2", "pos": "verb", "meanings_vi": ["thiếu, vắng"], "meanings_en": ["to be missing"]},
    "versuchen": {"level": "A2", "pos": "verb", "meanings_vi": ["thử, cố gắng"], "meanings_en": ["to try"]},
    "berichten": {"level": "B1", "pos": "verb", "meanings_vi": ["đưa tin, báo cáo"], "meanings_en": ["to report"]},
    "wählen": {"level": "B1", "pos": "verb", "meanings_vi": ["chọn, bầu cử"], "meanings_en": ["to choose", "to vote"]},
    "demonstrieren": {"level": "B1", "pos": "verb", "meanings_vi": ["biểu tình, minh họa"], "meanings_en": ["to demonstrate", "to protest"]},
    # Core nouns (with gender article in meanings_vi/pos hint)
    "Deutschland": {"level": "A1", "pos": "noun", "meanings_vi": ["nước Đức (das)"], "meanings_en": ["Germany"]},
    "Europa": {"level": "A1", "pos": "noun", "meanings_vi": ["châu Âu"], "meanings_en": ["Europe"]},
    "Welt": {"level": "A1", "pos": "noun", "meanings_vi": ["thế giới (die Welt)"], "meanings_en": ["world"]},
    "Land": {"level": "A1", "pos": "noun", "meanings_vi": ["đất nước, vùng quê (das Land)"], "meanings_en": ["country", "land"]},
    "Stadt": {"level": "A1", "pos": "noun", "meanings_vi": ["thành phố (die Stadt)"], "meanings_en": ["city"]},
    "Mensch": {"level": "A1", "pos": "noun", "meanings_vi": ["con người (der Mensch)"], "meanings_en": ["human", "person"]},
    "Leute": {"level": "A1", "pos": "noun", "meanings_vi": ["mọi người (die Leute, pl.)"], "meanings_en": ["people"]},
    "Mann": {"level": "A1", "pos": "noun", "meanings_vi": ["đàn ông (der Mann)"], "meanings_en": ["man"]},
    "Frau": {"level": "A1", "pos": "noun", "meanings_vi": ["phụ nữ, bà (die Frau)"], "meanings_en": ["woman", "Mrs."]},
    "Kind": {"level": "A1", "pos": "noun", "meanings_vi": ["trẻ em (das Kind)"], "meanings_en": ["child"]},
    "Familie": {"level": "A1", "pos": "noun", "meanings_vi": ["gia đình (die Familie)"], "meanings_en": ["family"]},
    "Eltern": {"level": "A1", "pos": "noun", "meanings_vi": ["cha mẹ (die Eltern, pl.)"], "meanings_en": ["parents"]},
    "Freund": {"level": "A1", "pos": "noun", "meanings_vi": ["bạn bè (der Freund)"], "meanings_en": ["friend"]},
    "Regierung": {"level": "B1", "pos": "noun", "meanings_vi": ["chính phủ (die Regierung)"], "meanings_en": ["government"]},
    "Politik": {"level": "B1", "pos": "noun", "meanings_vi": ["chính trị (die Politik)"], "meanings_en": ["politics"]},
    "Politiker": {"level": "B1", "pos": "noun", "meanings_vi": ["chính trị gia (der Politiker)"], "meanings_en": ["politician"]},
    "Partei": {"level": "B1", "pos": "noun", "meanings_vi": ["đảng phái (die Partei)"], "meanings_en": ["political party"]},
    "Wahl": {"level": "B1", "pos": "noun", "meanings_vi": ["cuộc bầu cử, sự lựa chọn (die Wahl)"], "meanings_en": ["election", "choice"]},
    "Gesetz": {"level": "B1", "pos": "noun", "meanings_vi": ["luật pháp (das Gesetz)"], "meanings_en": ["law"]},
    "Polizei": {"level": "A1", "pos": "noun", "meanings_vi": ["cảnh sát (die Polizei)"], "meanings_en": ["police"]},
    "Nachricht": {"level": "A2", "pos": "noun", "meanings_vi": ["tin tức, bản tin (die Nachricht)"], "meanings_en": ["news item", "message"]},
    "Zeitung": {"level": "A1", "pos": "noun", "meanings_vi": ["tờ báo (die Zeitung)"], "meanings_en": ["newspaper"]},
    "Wetter": {"level": "A1", "pos": "noun", "meanings_vi": ["thời tiết (das Wetter)"], "meanings_en": ["weather"]},
    "Klima": {"level": "B1", "pos": "noun", "meanings_vi": ["khí hậu (das Klima)"], "meanings_en": ["climate"]},
    "Umwelt": {"level": "B1", "pos": "noun", "meanings_vi": ["môi trường (die Umwelt)"], "meanings_en": ["environment"]},
    "Energie": {"level": "B1", "pos": "noun", "meanings_vi": ["năng lượng (die Energie)"], "meanings_en": ["energy"]},
    "Strom": {"level": "A2", "pos": "noun", "meanings_vi": ["điện năng (der Strom)"], "meanings_en": ["electricity"]},
    "Schule": {"level": "A1", "pos": "noun", "meanings_vi": ["trường học (die Schule)"], "meanings_en": ["school"]},
    "Lehrer": {"level": "A1", "pos": "noun", "meanings_vi": ["giáo viên (der Lehrer)"], "meanings_en": ["teacher"]},
    "Schüler": {"level": "A1", "pos": "noun", "meanings_vi": ["học sinh (der Schüler)"], "meanings_en": ["pupil", "student"]},
    "Universität": {"level": "A1", "pos": "noun", "meanings_vi": ["trường đại học (die Universität)"], "meanings_en": ["university"]},
    "Arbeit": {"level": "A1", "pos": "noun", "meanings_vi": ["công việc (die Arbeit)"], "meanings_en": ["work", "job"]},
    "Wirtschaft": {"level": "B1", "pos": "noun", "meanings_vi": ["kinh tế (die Wirtschaft)"], "meanings_en": ["economy"]},
    "Unternehmen": {"level": "B1", "pos": "noun", "meanings_vi": ["doanh nghiệp (das Unternehmen)"], "meanings_en": ["company", "enterprise"]},
    "Firma": {"level": "A1", "pos": "noun", "meanings_vi": ["công ty (die Firma)"], "meanings_en": ["company", "firm"]},
    "Geld": {"level": "A1", "pos": "noun", "meanings_vi": ["tiền (das Geld)"], "meanings_en": ["money"]},
    "Euro": {"level": "A1", "pos": "noun", "meanings_vi": ["đồng Euro (der Euro)"], "meanings_en": ["euro"]},
    "Preis": {"level": "A1", "pos": "noun", "meanings_vi": ["giá cả, giải thưởng (der Preis)"], "meanings_en": ["price", "prize"]},
    "Kosten": {"level": "A2", "pos": "noun", "meanings_vi": ["chi phí (die Kosten, pl.)"], "meanings_en": ["costs"]},
    "Zeit": {"level": "A1", "pos": "noun", "meanings_vi": ["thời gian (die Zeit)"], "meanings_en": ["time"]},
    "Jahr": {"level": "A1", "pos": "noun", "meanings_vi": ["năm (das Jahr)"], "meanings_en": ["year"]},
    "Monat": {"level": "A1", "pos": "noun", "meanings_vi": ["tháng (der Monat)"], "meanings_en": ["month"]},
    "Woche": {"level": "A1", "pos": "noun", "meanings_vi": ["tuần (die Woche)"], "meanings_en": ["week"]},
    "Tag": {"level": "A1", "pos": "noun", "meanings_vi": ["ngày (der Tag)"], "meanings_en": ["day"]},
    "Stunde": {"level": "A1", "pos": "noun", "meanings_vi": ["giờ đồng hồ (die Stunde)"], "meanings_en": ["hour"]},
    "Minute": {"level": "A1", "pos": "noun", "meanings_vi": ["phút (die Minute)"], "meanings_en": ["minute"]},
    "Nacht": {"level": "A1", "pos": "noun", "meanings_vi": ["đêm (die Nacht)"], "meanings_en": ["night"]},
    "Haus": {"level": "A1", "pos": "noun", "meanings_vi": ["ngôi nhà (das Haus)"], "meanings_en": ["house"]},
    "Wohnung": {"level": "A1", "pos": "noun", "meanings_vi": ["căn hộ (die Wohnung)"], "meanings_en": ["apartment"]},
    "Straße": {"level": "A1", "pos": "noun", "meanings_vi": ["đường phố (die Straße)"], "meanings_en": ["street"]},
    "Auto": {"level": "A1", "pos": "noun", "meanings_vi": ["ô tô (das Auto)"], "meanings_en": ["car"]},
    "Zug": {"level": "A1", "pos": "noun", "meanings_vi": ["tàu hỏa (der Zug)"], "meanings_en": ["train"]},
    "Bahn": {"level": "A1", "pos": "noun", "meanings_vi": ["đường sắt, tàu điện (die Bahn)"], "meanings_en": ["rail", "train"]},
    "Bus": {"level": "A1", "pos": "noun", "meanings_vi": ["xe buýt (der Bus)"], "meanings_en": ["bus"]},
    "Flughafen": {"level": "A1", "pos": "noun", "meanings_vi": ["sân bay (der Flughafen)"], "meanings_en": ["airport"]},
    "Wasser": {"level": "A1", "pos": "noun", "meanings_vi": ["nước (das Wasser)"], "meanings_en": ["water"]},
    "Essen": {"level": "A1", "pos": "noun", "meanings_vi": ["đồ ăn, bữa ăn (das Essen)"], "meanings_en": ["food", "meal"]},
    "Buch": {"level": "A1", "pos": "noun", "meanings_vi": ["quyển sách (das Buch)"], "meanings_en": ["book"]},
    "Sprache": {"level": "A1", "pos": "noun", "meanings_vi": ["ngôn ngữ (die Sprache)"], "meanings_en": ["language"]},
    "Wort": {"level": "A1", "pos": "noun", "meanings_vi": ["từ vựng (das Wort)"], "meanings_en": ["word"]},
    "Frage": {"level": "A1", "pos": "noun", "meanings_vi": ["câu hỏi (die Frage)"], "meanings_en": ["question"]},
    "Antwort": {"level": "A1", "pos": "noun", "meanings_vi": ["câu trả lời (die Antwort)"], "meanings_en": ["answer"]},
    "Problem": {"level": "A1", "pos": "noun", "meanings_vi": ["vấn đề (das Problem)"], "meanings_en": ["problem"]},
    "Hilfe": {"level": "A1", "pos": "noun", "meanings_vi": ["sự giúp đỡ (die Hilfe)"], "meanings_en": ["help"]},
    "Arzt": {"level": "A1", "pos": "noun", "meanings_vi": ["bác sĩ (der Arzt)"], "meanings_en": ["doctor"]},
    "Krankenhaus": {"level": "A2", "pos": "noun", "meanings_vi": ["bệnh viện (das Krankenhaus)"], "meanings_en": ["hospital"]},
    "Gesundheit": {"level": "A2", "pos": "noun", "meanings_vi": ["sức khỏe (die Gesundheit)"], "meanings_en": ["health"]},
    "Leben": {"level": "A1", "pos": "noun", "meanings_vi": ["cuộc sống (das Leben)"], "meanings_en": ["life"]},
    "Weg": {"level": "A2", "pos": "noun", "meanings_vi": ["con đường, cách thức (der Weg)"], "meanings_en": ["way", "path"]},
    "Ort": {"level": "A1", "pos": "noun", "meanings_vi": ["nơi chốn, địa điểm (der Ort)"], "meanings_en": ["place"]},
    "Teil": {"level": "A1", "pos": "noun", "meanings_vi": ["phần (der Teil)"], "meanings_en": ["part"]},
    "Grund": {"level": "A2", "pos": "noun", "meanings_vi": ["lý do (der Grund)"], "meanings_en": ["reason"]},
    "Ziel": {"level": "A2", "pos": "noun", "meanings_vi": ["mục tiêu (das Ziel)"], "meanings_en": ["goal", "destination"]},
    "Plan": {"level": "A2", "pos": "noun", "meanings_vi": ["kế hoạch (der Plan)"], "meanings_en": ["plan"]},
    "Krieg": {"level": "B1", "pos": "noun", "meanings_vi": ["chiến tranh (der Krieg)"], "meanings_en": ["war"]},
    "Frieden": {"level": "B1", "pos": "noun", "meanings_vi": ["hòa bình (der Frieden)"], "meanings_en": ["peace"]},
    "Sicherheit": {"level": "B1", "pos": "noun", "meanings_vi": ["an toàn, an ninh (die Sicherheit)"], "meanings_en": ["safety", "security"]},
    "Gefahr": {"level": "B1", "pos": "noun", "meanings_vi": ["nguy hiểm (die Gefahr)"], "meanings_en": ["danger"]},
    "Internet": {"level": "A1", "pos": "noun", "meanings_vi": ["mạng Internet (das Internet)"], "meanings_en": ["internet"]},
    "Computer": {"level": "A1", "pos": "noun", "meanings_vi": ["máy tính (der Computer)"], "meanings_en": ["computer"]},
    "Programm": {"level": "A2", "pos": "noun", "meanings_vi": ["chương trình (das Programm)"], "meanings_en": ["program"]},
    "Information": {"level": "A1", "pos": "noun", "meanings_vi": ["thông tin (die Information)"], "meanings_en": ["information"]},
    "Sport": {"level": "A1", "pos": "noun", "meanings_vi": ["thể thao (der Sport)"], "meanings_en": ["sport"]},
    "Fußball": {"level": "A1", "pos": "noun", "meanings_vi": ["bóng đá (der Fußball)"], "meanings_en": ["football", "soccer"]},
    "Regen": {"level": "A1", "pos": "noun", "meanings_vi": ["cơn mưa (der Regen)"], "meanings_en": ["rain"]},
    "Sonne": {"level": "A1", "pos": "noun", "meanings_vi": ["mặt trời (die Sonne)"], "meanings_en": ["sun"]},
    "Tier": {"level": "A2", "pos": "noun", "meanings_vi": ["động vật (das Tier)"], "meanings_en": ["animal"]},
    "Baum": {"level": "A2", "pos": "noun", "meanings_vi": ["cái cây (der Baum)"], "meanings_en": ["tree"]},
    "Prozent": {"level": "A2", "pos": "noun", "meanings_vi": ["phần trăm (das Prozent)"], "meanings_en": ["percent"]},
    "Beispiel": {"level": "A1", "pos": "noun", "meanings_vi": ["ví dụ (das Beispiel)"], "meanings_en": ["example"]},
    "Möglichkeit": {"level": "B1", "pos": "noun", "meanings_vi": ["khả năng, cơ hội (die Möglichkeit)"], "meanings_en": ["possibility", "opportunity"]},
    # Core adjectives (A1-B1)
    "neu": {"level": "A1", "pos": "adj", "meanings_vi": ["mới"], "meanings_en": ["new"]},
    "alt": {"level": "A1", "pos": "adj", "meanings_vi": ["cũ, già"], "meanings_en": ["old"]},
    "groß": {"level": "A1", "pos": "adj", "meanings_vi": ["lớn, to, cao"], "meanings_en": ["big", "large", "tall"]},
    "klein": {"level": "A1", "pos": "adj", "meanings_vi": ["nhỏ, bé"], "meanings_en": ["small", "little"]},
    "gut": {"level": "A1", "pos": "adj", "meanings_vi": ["tốt, giỏi"], "meanings_en": ["good", "well"]},
    "schlecht": {"level": "A1", "pos": "adj", "meanings_vi": ["xấu, tệ"], "meanings_en": ["bad"]},
    "hoch": {"level": "A1", "pos": "adj", "meanings_vi": ["cao"], "meanings_en": ["high"]},
    "niedrig": {"level": "A2", "pos": "adj", "meanings_vi": ["thấp"], "meanings_en": ["low"]},
    "schnell": {"level": "A1", "pos": "adj", "meanings_vi": ["nhanh"], "meanings_en": ["fast", "quick"]},
    "langsam": {"level": "A1", "pos": "adj", "meanings_vi": ["chậm"], "meanings_en": ["slow"]},
    "lang": {"level": "A1", "pos": "adj", "meanings_vi": ["dài"], "meanings_en": ["long"]},
    "kurz": {"level": "A1", "pos": "adj", "meanings_vi": ["ngắn"], "meanings_en": ["short"]},
    "wichtig": {"level": "A1", "pos": "adj", "meanings_vi": ["quan trọng"], "meanings_en": ["important"]},
    "leicht": {"level": "A1", "pos": "adj", "meanings_vi": ["dễ, nhẹ"], "meanings_en": ["easy", "light"]},
    "einfach": {"level": "A1", "pos": "adj", "meanings_vi": ["đơn giản, dễ"], "meanings_en": ["simple", "easy"]},
    "schwer": {"level": "A1", "pos": "adj", "meanings_vi": ["khó, nặng"], "meanings_en": ["difficult", "heavy"]},
    "teuer": {"level": "A1", "pos": "adj", "meanings_vi": ["đắt"], "meanings_en": ["expensive"]},
    "billig": {"level": "A1", "pos": "adj", "meanings_vi": ["rẻ"], "meanings_en": ["cheap"]},
    "jung": {"level": "A1", "pos": "adj", "meanings_vi": ["trẻ"], "meanings_en": ["young"]},
    "schön": {"level": "A1", "pos": "adj", "meanings_vi": ["đẹp"], "meanings_en": ["beautiful", "nice"]},
    "warm": {"level": "A1", "pos": "adj", "meanings_vi": ["ấm"], "meanings_en": ["warm"]},
    "kalt": {"level": "A1", "pos": "adj", "meanings_vi": ["lạnh"], "meanings_en": ["cold"]},
    "stark": {"level": "A2", "pos": "adj", "meanings_vi": ["mạnh"], "meanings_en": ["strong"]},
    "schwach": {"level": "A2", "pos": "adj", "meanings_vi": ["yếu"], "meanings_en": ["weak"]},
    "sicher": {"level": "A2", "pos": "adj", "meanings_vi": ["an toàn, chắc chắn"], "meanings_en": ["safe", "sure"]},
    "gefährlich": {"level": "A2", "pos": "adj", "meanings_vi": ["nguy hiểm"], "meanings_en": ["dangerous"]},
    "möglich": {"level": "A2", "pos": "adj", "meanings_vi": ["có thể"], "meanings_en": ["possible"]},
    "richtig": {"level": "A1", "pos": "adj", "meanings_vi": ["đúng"], "meanings_en": ["right", "correct"]},
    "falsch": {"level": "A1", "pos": "adj", "meanings_vi": ["sai"], "meanings_en": ["wrong", "false"]},
    "deutsch": {"level": "A1", "pos": "adj", "meanings_vi": ["thuộc nước Đức"], "meanings_en": ["German"]},
    "international": {"level": "A2", "pos": "adj", "meanings_vi": ["quốc tế"], "meanings_en": ["international"]},
    "gesund": {"level": "A1", "pos": "adj", "meanings_vi": ["khỏe mạnh"], "meanings_en": ["healthy"]},
    "krank": {"level": "A1", "pos": "adj", "meanings_vi": ["bị ốm"], "meanings_en": ["sick", "ill"]},
    "frei": {"level": "A1", "pos": "adj", "meanings_vi": ["tự do, rảnh, miễn phí"], "meanings_en": ["free"]},
    "voll": {"level": "A1", "pos": "adj", "meanings_vi": ["đầy"], "meanings_en": ["full"]},
    "erste": {"level": "A1", "pos": "adj", "meanings_vi": ["đầu tiên"], "meanings_en": ["first"]},
    "letzte": {"level": "A1", "pos": "adj", "meanings_vi": ["cuối cùng, vừa rồi"], "meanings_en": ["last"]},
    "nächste": {"level": "A1", "pos": "adj", "meanings_vi": ["tiếp theo, tới"], "meanings_en": ["next"]},
    "mehrere": {"level": "B1", "pos": "adj", "meanings_vi": ["nhiều, một vài"], "meanings_en": ["several"]},
    "politisch": {"level": "B1", "pos": "adj", "meanings_vi": ["thuộc chính trị"], "meanings_en": ["political"]},
}
# Build lowercase lookup index once for case-insensitive fallback on BUILTIN_DE
_BUILTIN_DE_LOWER: Dict[str, tuple[str, Dict[str, Any]]] = {}
for _de_k, _de_v in BUILTIN_DE.items():
    _BUILTIN_DE_LOWER.setdefault(_de_k.lower(), (_de_k, _de_v))


def _load_json_if_exists(path: Path) -> Dict[str, Any]:
    if not path.exists():
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception as exc:
        logger.warning("Failed to load dict cache %s: %s", path, exc)
        return {}


_HSK_RANK = {
    "HSK1": 1,
    "HSK2": 2,
    "HSK3": 3,
    "HSK4": 4,
    "HSK5": 5,
    "HSK6": 6,
    "HSK7-9": 7,
}
_ZH_NUM_OR_DET_PREFIXES = set("一二两三四五六七八九十百千万几多这那每某第")
_ZH_VERB_COMPLEMENT_SUFFIXES = set("了着过上下来去出进起开掉到成住完")
_PURE_ASCII_NUM_RE = re.compile(r"^[0-9A-Za-z._%+/:,\-\s]+$")


def _harder_hsk(a: Optional[str], b: Optional[str]) -> Optional[str]:
    if not a:
        return b
    if not b:
        return a
    return a if _HSK_RANK.get(a, 0) >= _HSK_RANK.get(b, 0) else b


class DictionaryLookup:
    """Unified offline lookup for Japanese (JMdict + JLPT) and Chinese (CC-CEDICT + HSK 3.0) + Hán-Việt."""

    def __init__(self, cache_dir: Optional[Path] = None) -> None:
        self.cache_dir = cache_dir or DICT_CACHE_DIR
        self.hanviet = HanVietLookup(self.cache_dir / "hanviet.json")
        self._jmdict: Dict[str, Dict[str, Any]] = _load_json_if_exists(self.cache_dir / "jmdict.json")
        self._jlpt: Dict[str, str] = _load_json_if_exists(self.cache_dir / "jlpt.json")
        self._cedict: Dict[str, Dict[str, Any]] = _load_json_if_exists(self.cache_dir / "cedict.json")
        self._hsk30: Dict[str, str] = _load_json_if_exists(self.cache_dir / "hsk30.json")
        self._de_dict: Dict[str, Dict[str, Any]] = _load_json_if_exists(self.cache_dir / "de_dict.json")
        self._de_cefr: Dict[str, str] = _load_json_if_exists(self.cache_dir / "de_cefr.json")
        self._de_dict_lower: Dict[str, Dict[str, Any]] = {
            k.lower(): v for k, v in self._de_dict.items()
        }
        self._de_cefr_lower: Dict[str, str] = {
            k.lower(): v for k, v in self._de_cefr.items()
        }

    def resolve_zh_level(self, simplified: str) -> Optional[str]:
        """Look up HSK 3.0 level with reduplication and jieba numeral/complement fallbacks."""
        s = (simplified or "").strip()
        if not s or _PURE_ASCII_NUM_RE.match(s):
            return None

        direct = self._hsk30.get(s) or (BUILTIN_ZH.get(s, {}).get("level"))
        if direct:
            return direct

        # Reduplications: AA -> A, AABB -> AB, A一A -> A
        if len(s) == 2 and s[0] == s[1]:
            lv = self._hsk30.get(s[0]) or BUILTIN_ZH.get(s[0], {}).get("level")
            if lv:
                return lv
        if len(s) == 4 and s[0] == s[1] and s[2] == s[3]:
            stem = s[0] + s[2]
            lv = self._hsk30.get(stem) or BUILTIN_ZH.get(stem, {}).get("level")
            if lv:
                return lv
        if len(s) == 3 and s[1] == "一" and s[0] == s[2]:
            lv = self._hsk30.get(s[0]) or BUILTIN_ZH.get(s[0], {}).get("level")
            if lv:
                return lv

        # Single glued numeral/demonstrative prefix (e.g. 一个, 一张, 一年, 那个, 多个)
        if len(s) >= 2 and s[0] in _ZH_NUM_OR_DET_PREFIXES:
            prefix, stem = s[0], s[1:]
            stem_lv = self._hsk30.get(stem) or BUILTIN_ZH.get(stem, {}).get("level")
            if stem_lv:
                pref_lv = self._hsk30.get(prefix) or BUILTIN_ZH.get(prefix, {}).get("level")
                return _harder_hsk(pref_lv, stem_lv)

        # Single verb + aspect/result complement suffix (e.g. 过得 -> no, 做成, 配上, 登上, 拍下)
        if len(s) >= 2 and s[-1] in _ZH_VERB_COMPLEMENT_SUFFIXES:
            stem, suffix = s[:-1], s[-1]
            stem_lv = self._hsk30.get(stem) or BUILTIN_ZH.get(stem, {}).get("level")
            if stem_lv:
                suf_lv = self._hsk30.get(suffix) or BUILTIN_ZH.get(suffix, {}).get("level")
                return _harder_hsk(stem_lv, suf_lv)

        return None

    def resolve_ja_level(self, lemma: str, surface: str = "") -> Optional[str]:
        """Look up JLPT level across lemma, unidic hyphen-stripped lemma, and surface."""
        candidates: List[str] = []
        for raw in (lemma, surface):
            cleaned = (raw or "").strip()
            if not cleaned or _PURE_ASCII_NUM_RE.match(cleaned):
                continue
            if cleaned not in candidates:
                candidates.append(cleaned)
            if "-" in cleaned:
                base = cleaned.split("-", 1)[0].strip()
                if base and base not in candidates:
                    candidates.append(base)
        for cand in candidates:
            lv = self._jlpt.get(cand) or BUILTIN_JA.get(cand, {}).get("level")
            if lv:
                return lv
        return None

    def lookup_ja(self, lemma: str, surface: str = "", default_reading: str = "", default_pos: str = "other") -> Dict[str, Any]:
        """Build a vocab record dict for a Japanese lemma."""
        base_lemma = lemma.split("-", 1)[0].strip() if "-" in lemma else lemma
        builtin = (
            BUILTIN_JA.get(lemma)
            or BUILTIN_JA.get(base_lemma)
            or (BUILTIN_JA.get(surface) if surface else None)
        )
        jmd = (
            self._jmdict.get(lemma)
            or self._jmdict.get(base_lemma)
            or (self._jmdict.get(surface) if surface else None)
        )
        level = self.resolve_ja_level(lemma, surface=surface)

        reading = default_reading or (jmd.get("reading") if jmd else "") or (builtin.get("reading") if builtin else "")
        pos = (builtin.get("pos") if builtin else None) or (jmd.get("pos") if jmd else None) or default_pos
        meanings_vi: List[str] = list(builtin.get("meanings_vi", [])) if builtin else []
        meanings_en: List[str] = []
        if builtin:
            meanings_en = list(builtin.get("meanings_en", []))
        elif jmd:
            meanings_en = list(jmd.get("meanings_en", []))

        han_viet = self.hanviet.lookup(lemma) or (self.hanviet.lookup(surface) if surface else None)

        return {
            "lemma": lemma,
            "language": "ja",
            "reading": reading or "",
            "simplified": None,
            "traditional": None,
            "han_viet": han_viet,
            "level": level,
            "pos": pos or "other",
            "meanings_vi": meanings_vi,
            "meanings_en": meanings_en,
        }

    def lookup_zh(
        self,
        simplified: str,
        traditional: str,
        reading: str = "",
        default_pos: str = "other",
    ) -> Dict[str, Any]:
        """Build a vocab record dict for a Chinese canonical simplified lemma."""
        builtin = BUILTIN_ZH.get(simplified)
        ced = self._cedict.get(simplified)
        level = self.resolve_zh_level(simplified)

        trad_out = (
            (builtin.get("traditional") if builtin else None)
            or (ced.get("traditional") if ced else None)
            or traditional
            or simplified
        )
        pos = (builtin.get("pos") if builtin else None) or default_pos
        meanings_vi: List[str] = list(builtin.get("meanings_vi", [])) if builtin else []
        meanings_en: List[str] = []
        if builtin:
            meanings_en = list(builtin.get("meanings_en", []))
        elif ced:
            meanings_en = list(ced.get("meanings_en", []))

        han_viet = self.hanviet.lookup(trad_out) or self.hanviet.lookup(simplified)

        return {
            "lemma": simplified,
            "language": "zh",
            "reading": reading or "",
            "simplified": simplified,
            "traditional": trad_out,
            "han_viet": han_viet,
            "level": level,
            "pos": pos or "other",
            "meanings_vi": meanings_vi,
            "meanings_en": meanings_en,
        }

    def _de_candidates(self, lemma_or_surface: str) -> List[str]:
        """Generate ordered fallback candidates for German lookup.

        Order: exact -> lowercase -> stripped Mediopunkt ('·') -> simple inflection/plural stripping.
        """
        raw = (lemma_or_surface or "").strip()
        if not raw:
            return []
        candidates: List[str] = []

        def _add(c: str) -> None:
            if c and c not in candidates:
                candidates.append(c)

        stripped = raw.replace("·", "")
        for base in (raw, stripped):
            _add(base)
            _add(base.lower())
            # Also try capitalized noun form when input is lowercase
            if base and base[0].islower():
                _add(base[0].upper() + base[1:])

        # Simple plural / inflection stripping on the Mediopunkt-free form
        for suf in ("en", "e", "n", "s", "t"):
            if len(stripped) > len(suf) + 2 and stripped.lower().endswith(suf):
                stem = stripped[: -len(suf)]
                _add(stem)
                _add(stem.lower())
                if stem[0].islower():
                    _add(stem[0].upper() + stem[1:])
                # Common verb infinitive recovery: macht -> machen, kauft -> kaufen
                if suf == "t":
                    _add(stem.lower() + "en")
        return candidates

    def resolve_de_level(self, lemma_or_surface: str) -> Optional[str]:
        """Look up German CEFR level (A1..C2) across built-in and optional de_cefr.json."""
        for cand in self._de_candidates(lemma_or_surface):
            if cand in self._de_cefr:
                return self._de_cefr[cand]
            low = cand.lower()
            if low in self._de_cefr_lower:
                return self._de_cefr_lower[low]
            if cand in BUILTIN_DE:
                return BUILTIN_DE[cand].get("level")
            if low in _BUILTIN_DE_LOWER:
                return _BUILTIN_DE_LOWER[low][1].get("level")
        return None

    def lookup_de(self, lemma_or_surface: str, default_pos: str = "other") -> Dict[str, Any]:
        """Build a vocab record dict for a German lemma or surface form."""
        raw = (lemma_or_surface or "").strip()
        clean_lemma = raw.replace("·", "") or raw
        builtin: Optional[Dict[str, Any]] = None
        ext_entry: Optional[Dict[str, Any]] = None
        canonical_lemma = clean_lemma

        for cand in self._de_candidates(raw):
            if builtin is None:
                if cand in BUILTIN_DE:
                    builtin = BUILTIN_DE[cand]
                    canonical_lemma = cand
                elif cand.lower() in _BUILTIN_DE_LOWER:
                    canonical_lemma, builtin = _BUILTIN_DE_LOWER[cand.lower()]
            if ext_entry is None:
                if cand in self._de_dict:
                    ext_entry = self._de_dict[cand]
                elif cand.lower() in self._de_dict_lower:
                    ext_entry = self._de_dict_lower[cand.lower()]
            if builtin is not None and ext_entry is not None:
                break

        level = self.resolve_de_level(raw)
        if level is None and builtin is not None:
            level = builtin.get("level")

        pos = (
            (builtin.get("pos") if builtin else None)
            or (ext_entry.get("pos") if ext_entry else None)
            or default_pos
            or "other"
        )
        meanings_vi: List[str] = list(builtin.get("meanings_vi", [])) if builtin else []
        meanings_en: List[str] = []
        if builtin:
            meanings_en = list(builtin.get("meanings_en", []))
        elif ext_entry:
            meanings_en = list(ext_entry.get("meanings_en", []))

        return {
            "lemma": canonical_lemma,
            "language": "de",
            "reading": "",
            "simplified": None,
            "traditional": None,
            "han_viet": None,
            "level": level,
            "pos": pos,
            "meanings_vi": meanings_vi,
            "meanings_en": meanings_en,
        }
