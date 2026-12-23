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
