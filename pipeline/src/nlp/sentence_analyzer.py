"""Offline syntactic clause breakdown and JLPT/HSK grammar pattern analyzer (0 AI quota)."""
from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

# Punctuation rules for Chinese pinyin spacing
_NO_SPACE_BEFORE = set("，。、；：？！…—–-）)】》〉」』”’.,;:!?)]}\"'")
_NO_SPACE_AFTER = set("，。、；：？！（(【《〈「『“‘[{\"'-—–")

# Curated offline Japanese JLPT N5-N1 grammar patterns (>= 45 patterns)
# Tuple: (pattern_label, compiled_regex, explanation_vi, jlpt_level)
JA_GRAMMAR_PATTERNS: List[Tuple[str, re.Pattern[str], str, str]] = [
    ("Aにも、Bにも〜", re.compile(r"にも.+?にも"), "Nhấn mạnh cả trong A lẫn trong B đều có chung trạng thái hoặc tính chất.", "N4"),
    ("〜の中(に/で/も)", re.compile(r"の中(?:に|で|も|から|へ)?"), "Chỉ phạm vi hoặc vị trí bên trong một không gian, tập hợp hay hoàn cảnh.", "N5"),
    ("〜の上(に/で)", re.compile(r"の上(?:に|で|も)?"), "Chỉ vị trí ở bên trên bề mặt; ngoài ra có thể mang nghĩa 'hơn nữa'.", "N5"),
    ("〜ている / 〜ていた", re.compile(r"(?:て|で)(?:い(?:る|た|ます|ました|ない|なかった)|る|た(?=[。、！？」』]|$))"), "Diễn tả hành động đang diễn ra hoặc trạng thái còn tiếp diễn (quá khứ: 〜ていた).", "N5"),
    ("〜ことになる", re.compile(r"ことに(?:な(?:る|った|ります|りました|っている|っていた))"), "Đi đến kết luận/quyết định do hoàn cảnh hoặc quy định khách quan.", "N3"),
    ("〜ことにする", re.compile(r"ことに(?:す(?:る|ます)|し(?:た|ました|ている|ていた|よう))"), "Tự bản thân quyết định làm (hoặc không làm) điều gì đó.", "N3"),
    ("〜ように", re.compile(r"ように(?:な|し|言|思|見)?"), "Để cho / sao cho (chỉ mục đích trạng thái), hoặc giống như.", "N4"),
    ("〜ために", re.compile(r"ために|ための"), "Chỉ mục đích ('để làm gì') hoặc nguyên nhân khách quan ('vì, do').", "N4"),
    ("〜ながら", re.compile(r"ながら(?:も)?"), "Vừa làm hành động A vừa làm B đồng thời; hoặc mang nghĩa tương phản 'tuy... nhưng'.", "N4"),
    ("〜てしまう", re.compile(r"(?:て|で)(?:しま(?:う|った|います|いました|えば)|ちゃう|じゃう|ちゃった|じゃった)"), "Hoàn thành triệt để hành động hoặc diễn tả sự tiếc nuối, lỡ làm điều gì.", "N4"),
    ("〜かもしれない", re.compile(r"かもしれ(?:ない|ません|なかった)"), "Diễn tả phỏng đoán không chắc chắn: 'có lẽ, có thể là'.", "N4"),
    ("〜わけではない", re.compile(r"わけでは(?:ない|ありません)|わけじゃない"), "Phủ định một phần: 'không phải là... (chỉ là...)'", "N3"),
    ("〜だけでなく", re.compile(r"だけでなく|だけじゃなく|ばかりでなく"), "Không chỉ A mà còn B.", "N3"),
    ("〜によって", re.compile(r"によって|により|による"), "Chỉ tác nhân (trong câu bị động), phương tiện, nguyên nhân hoặc tùy theo.", "N3"),
    ("〜に対して", re.compile(r"に対して|に対し|に対する|に対しては"), "Đối với (hướng hành động/thái độ đến đối tượng) hoặc tương phản với.", "N3"),
    ("〜について", re.compile(r"について|につき|についての|については"), "Về, liên quan đến (chủ đề bàn luận/suy nghĩ).", "N4"),
    ("〜にとって", re.compile(r"にとって|にとっては|にとっても|にとっての"), "Đối với (đánh giá, nhận định từ góc nhìn của một đối tượng).", "N3"),
    ("〜てみる", re.compile(r"(?:て|で)み(?:る|た|ます|ました|よう|たい|て)"), "Thử làm gì đó xem sao.", "N4"),
    ("〜ておく", re.compile(r"(?:て|で)(?:おく|おいた|おきます|おきました|おいて|とく|といた)"), "Làm sẵn, chuẩn bị trước hoặc giữ nguyên trạng thái.", "N4"),
    ("〜てくる / ていく", re.compile(r"(?:て|で)(?:くる|きた|きます|きました|いく|いった|いきます|いきました)"), "Diễn tả sự biến đổi/di chuyển tiến lại gần (〜てくる) hoặc ra xa/tiếp tục về tương lai (〜ていく).", "N4"),
    ("〜ばかり", re.compile(r"ばかり(?:だ|で|に|の)?"), "Chỉ toàn là / vừa mới làm xong.", "N3"),
    ("〜ようだ / みたいだ", re.compile(r"(?:よう(?:だ|です|な|に|だった)|みたい(?:だ|です|な|に|だった))"), "Có vẻ như, dường như (suy đoán dựa trên giác quan) hoặc giống như.", "N4"),
    ("〜そうだ", re.compile(r"(?:そう(?:だ|です|だった|な|に))"), "Nghe nói là (truyền đạt) hoặc trông có vẻ sắp (phỏng đoán từ ngoại hình).", "N4"),
    ("〜らしい", re.compile(r"らし(?:い|く|かった|ければ)"), "Nghe nói là, có vẻ như (phỏng đoán có cơ sở khách quan) hoặc đúng chất.", "N4"),
    ("〜はずだ", re.compile(r"はず(?:だ|です|だった|がない|はない|もない)"), "Chắc hẳn là, theo lý thuyết thì phải là.", "N4"),
    ("〜べきだ", re.compile(r"べき(?:だ|です|ではない|じゃない|だった)"), "Nên, phải làm (khuyên nhủ theo đạo lý, chuẩn mực).", "N3"),
    ("〜のに", re.compile(r"のに(?=[、。！？」』\s]|.+[るた])"), "Mặc dù... vậy mà vẫn... (thể hiện sự bất ngờ, không hài lòng).", "N4"),
    ("〜ので", re.compile(r"ので"), "Vì, do (giải thích nguyên nhân mang tính khách quan, nhẹ nhàng).", "N4"),
    ("〜ても / でも", re.compile(r"(?:て|で)も(?=.+)"), "Dù cho... đi nữa thì vẫn...", "N4"),
    ("〜たら", re.compile(r"[た|だ]ら(?=.+)"), "Nếu / sau khi (điều kiện giả định hoặc trình tự thời gian).", "N5"),
    ("〜ば", re.compile(r"[えけせてねへめれげぜでべぺ]ば"), "Nếu (câu điều kiện thể ば).", "N4"),
    ("〜なら", re.compile(r"なら(?:ば)?(?=.+)"), "Nếu mà / về phía chủ đề đó thì...", "N4"),
    ("〜しか〜ない", re.compile(r"しか.{0,16}(?:ない|ません|なかった|ぬ)"), "Chỉ có... (nhấn mạnh số lượng ít ỏi, đi với phủ định).", "N4"),
    ("〜ほど", re.compile(r"ほど(?:の|だ|に|ない)?"), "Đến mức / càng... càng... / khoảng chừng.", "N3"),
    ("〜まま", re.compile(r"まま(?:で|に|だ|だった|の)?"), "Giữ nguyên trạng thái đó không thay đổi.", "N4"),
    ("〜うちに", re.compile(r"うちに|うちは"), "Trong lúc (trạng thái còn chưa đổi).", "N3"),
    ("〜たびに", re.compile(r"たびに|たび"), "Mỗi lần... là lại...", "N3"),
    ("〜かわりに", re.compile(r"(?:かわりに|代わりに)"), "Thay vì / bù lại / đổi lại.", "N3"),
    ("〜にもかかわらず", re.compile(r"にもかかわらず|にも関わらず|にも拘わらず"), "Mặc dù, bất chấp (văn viết trang trọng).", "N2"),
    ("〜をもとに", re.compile(r"をもとに(?:して|した)?|を基に(?:して|した)?"), "Dựa trên cơ sở, lấy... làm nền tảng.", "N2"),
    ("〜をはじめ", re.compile(r"をはじめ(?:として|とする)?|を始め(?:として|とする)?"), "Trước hết là, tiêu biểu là...", "N2"),
    ("〜において", re.compile(r"において|における|においては"), "Tại, trong, về mặt (dạng văn viết của で).", "N2"),
    ("〜を通じて", re.compile(r"を通じて|を通じ|を通して"), "Thông qua / suốt cả khoảng thời gian.", "N2"),
    ("〜ざるを得ない", re.compile(r"ざるを得ない|ざるをえない"), "Buộc phải, không thể không làm (vì hoàn cảnh bắt buộc).", "N1"),
    ("〜に違いない", re.compile(r"に違いない|にちがいない|に違いありません"), "Chắc chắn là, không thể sai được.", "N3"),
    ("〜とは限らない", re.compile(r"とは限らない|とはかぎらない"), "Không hẳn là, chưa chắc lúc nào cũng...", "N3"),
    ("〜わけにはいかない", re.compile(r"わけにはいかない"), "Không thể (vì lý do đạo lý, hoàn cảnh).", "N2"),
    ("〜にすぎない", re.compile(r"にすぎない|に過ぎない"), "Chỉ là... mà thôi.", "N2"),
    ("〜からには", re.compile(r"からには|からは"), "Một khi đã... thì đương nhiên phải...", "N2"),
    ("〜としても", re.compile(r"としても|としたって"), "Cho dù giả sử là...", "N2"),
    ("〜ずにはいられない", re.compile(r"ずにはいられない|ないではいられない"), "Không thể kiềm chế nổi, buộc phải làm.", "N1"),
    ("〜ならではの", re.compile(r"ならでは(?:の|だ)"), "Chỉ có ở... mới có (mang nét đặc trưng riêng).", "N1"),
    ("〜ものの", re.compile(r"ものの"), "Tuy rằng... nhưng thực tế thì...", "N2"),
    ("〜ようにする", re.compile(r"ように(?:して|する|した|します)"), "Cố gắng tạo thói quen làm hoặc không làm gì.", "N4"),
]

# Deduplicate pattern labels while keeping order
_SEEN_JA_LABELS = set()
_UNIQUE_JA_PATTERNS: List[Tuple[str, re.Pattern[str], str, str]] = []
for _lbl, _rx, _exp, _lv in JA_GRAMMAR_PATTERNS:
    if _lbl not in _SEEN_JA_LABELS:
        _SEEN_JA_LABELS.add(_lbl)
        _UNIQUE_JA_PATTERNS.append((_lbl, _rx, _exp, _lv))
JA_GRAMMAR_PATTERNS = _UNIQUE_JA_PATTERNS

# Curated offline Chinese HSK 3.0 grammar patterns (>= 45 patterns)
ZH_GRAMMAR_PATTERNS: List[Tuple[str, re.Pattern[str], str, str]] = [
    ("虽然…但是…", re.compile(r"虽然.+?(?:但是|可是|不过|却)"), "Cấu trúc nhượng bộ - tương phản: 'Tuy rằng... nhưng...'.", "HSK2"),
    ("因为…所以…", re.compile(r"因为.+?所以"), "Cấu trúc nhân quả: 'Vì... cho nên...'.", "HSK2"),
    ("不但/不仅…而且/还…", re.compile(r"(?:不但|不仅|不光).+?(?:而且|还|也|甚至)"), "Cấu trúc tăng tiến: 'Không những... mà còn...'.", "HSK3"),
    ("如果/要是…就…", re.compile(r"(?:如果|要是|假如).+?(?:就|便|那)"), "Cấu trúc giả định: 'Nếu... thì...'.", "HSK3"),
    ("把 + Tân ngữ + Động từ", re.compile(r"把[^，。；！？]{1,20}"), "Câu chữ 把: nhấn mạnh việc tác động, xử lý đối tượng dẫn đến kết quả/thay đổi.", "HSK3"),
    ("被 + Tác nhân + Động từ", re.compile(r"被[^，。；！？]{1,20}"), "Câu bị động chữ 被: biểu thị chủ ngữ chịu tác động từ ai/cái gì.", "HSK3"),
    ("在…上/里/中/下", re.compile(r"在[^，。；！？]{1,15}[上里中下内外]"), "Cụm giới từ định vị: ở trên / trong / giữa / dưới một không gian hoặc lĩnh vực.", "HSK1"),
    ("连…都/也…", re.compile(r"连[^，。；！？]{1,12}(?:都|也)"), "Nhấn mạnh cực đoan: 'Ngay cả... cũng...'.", "HSK4"),
    ("一边…一边…", re.compile(r"一边.+?一边"), "Diễn tả hai hành động xảy ra song song: 'Vừa... vừa...'.", "HSK3"),
    ("越来越… / 越…越…", re.compile(r"越来越|越[^，。；！？]{1,6}越"), "Diễn tả mức độ tăng tiến theo thời gian: 'Ngày càng...' / 'Càng... càng...'.", "HSK3"),
    ("除了…以外…", re.compile(r"除了.+?(?:以外|之外)"), "Bao gồm hoặc loại trừ: 'Ngoài... ra (còn / đều không)...'.", "HSK3"),
    ("即使/就算…也…", re.compile(r"(?:即使|就算|哪怕).+?也"), "Giả thiết nhượng bộ: 'Cho dù... cũng...'.", "HSK4"),
    ("只要…就…", re.compile(r"只要.+?就"), "Điều kiện đủ: 'Chỉ cần... thì...'.", "HSK4"),
    ("只有…才…", re.compile(r"只有.+?才"), "Điều kiện cần: 'Chỉ có... mới...'.", "HSK4"),
    ("既…又…", re.compile(r"既[^，。；]{1,10}(?:又|也)"), "Vừa có tính chất A vừa có B (song song).", "HSK4"),
    ("不是…而是…", re.compile(r"不是.+?而是"), "Phủ định vế trước, khẳng định vế sau: 'Không phải... mà là...'.", "HSK4"),
    ("一…就…", re.compile(r"一[^，。；！？]{1,10}就"), "Hai hành động xảy ra nối tiếp ngay lập tức: 'Hễ... là... / Vừa... liền...'.", "HSK3"),
    ("对…来说", re.compile(r"对.+?来说"), "Đưa ra đánh giá theo góc nhìn: 'Đối với... mà nói'.", "HSK4"),
    ("由于…", re.compile(r"由于"), "Nêu nguyên nhân khách quan trang trọng: 'Do, bởi vì...'.", "HSK4"),
    ("随着…", re.compile(r"随着"), "Diễn tả sự biến đổi kéo theo: 'Cùng với sự..., theo...'.", "HSK4"),
    ("尽管…还是…", re.compile(r"尽管.+?(?:还是|但是|却|仍然)"), "Mặc dù thực tế là vậy nhưng vẫn...", "HSK4"),
    ("无论/不管…都…", re.compile(r"(?:无论|不管|不论).+?(?:都|也)"), "Bất kể điều kiện nào đều cho kết quả như nhau.", "HSK4"),
    ("与其…不如…", re.compile(r"与其.+?不如"), "So sánh lựa chọn: 'Thà... còn hơn là...'.", "HSK5"),
    ("不仅如此", re.compile(r"不仅如此"), "Liên từ chuyển ý văn viết: 'Không chỉ dừng lại ở đó...'.", "HSK5"),
    ("以…为…", re.compile(r"以[^，。；！？]{1,12}为"), "Lấy... làm... (chuẩn mực, mục tiêu, nền tảng).", "HSK5"),
    ("从…到…", re.compile(r"从[^，。；！？]{1,12}到"), "Chỉ phạm vi không gian, thời gian hoặc đối tượng: 'Từ... đến...'.", "HSK2"),
    ("把…当作…", re.compile(r"把.+?(?:当作|当成|看作|看成)"), "Coi / xem... như là...", "HSK4"),
    ("正在…着/呢", re.compile(r"正在[^，。；！？]{1,16}|着呢"), "Nhấn mạnh hành động đang diễn ra ở hiện tại.", "HSK2"),
    ("…得 + Bổ ngữ", re.compile(r"[\u4e00-\u9fff]得[^\s，。；！？]{1,8}"), "Bổ ngữ trình độ/khả năng đi sau chữ 得.", "HSK2"),
    ("…了 (hoàn thành / biến đổi)", re.compile(r"了(?=[，。；！？]|$)"), "Trợ từ động thái/ngữ khí biểu thị sự hoàn thành hoặc thay đổi trạng thái.", "HSK1"),
    ("…过 (trải nghiệm)", re.compile(r"[\u4e00-\u9fff]过"), "Trợ từ động thái biểu thị kinh nghiệm đã từng trải qua.", "HSK2"),
    ("比… (so sánh hơn)", re.compile(r"比[^，。；！？]{1,12}(?:更|还|多|大|小|好|高|低|快|慢|冷|热)?"), "Câu so sánh hơn dùng chữ 比.", "HSK2"),
    ("跟/和…一样", re.compile(r"(?:跟|和|与).+?一样"), "So sánh ngang bằng: 'Giống như...'.", "HSK3"),
    ("刚…就…", re.compile(r"刚.+?就"), "Vừa mới làm xong việc này liền xảy ra việc khác.", "HSK3"),
    ("快要…了", re.compile(r"(?:快要|快|就要|即将).+?了"), "Diễn tả hành động sắp sửa xảy ra.", "HSK2"),
    ("差不多", re.compile(r"差不多"), "Gần như, xấp xỉ nhau.", "HSK3"),
    ("难道…吗", re.compile(r"难道.+?吗?"), "Câu hỏi tu từ nhấn mạnh sự ngạc nhiên hoặc phản bác: 'Lẽ nào... sao?'", "HSK5"),
    ("何必…", re.compile(r"何必"), "Hỏi tu từ: 'Việc gì phải..., cần gì phải...'." , "HSK6"),
    ("竟然/居然…", re.compile(r"(?:竟然|居然)"), "Biểu thị sự bất ngờ ngoài dự đoán: 'Vậy mà lại, không ngờ lại...'.", "HSK5"),
    ("甚至…", re.compile(r"甚至"), "Nhấn mạnh mức độ cao/khác thường: 'Thậm chí...'.", "HSK4"),
    ("于是…", re.compile(r"于是"), "Liên từ chỉ hệ quả nối tiếp: 'Thế là, do đó...'.", "HSK4"),
    ("还是… (lựa chọn / vẫn)", re.compile(r"还是"), "Dùng để lựa chọn ('hay là') hoặc biểu thị trạng thái tiếp diễn ('vẫn').", "HSK2"),
    ("为了…", re.compile(r"为了"), "Giới từ chỉ mục đích: 'Để vì...'.", "HSK3"),
    ("通过…", re.compile(r"通过"), "Thông qua phương tiện, cách thức nào đó.", "HSK3"),
    ("关于…", re.compile(r"关于"), "Về, liên quan đến (chủ đề).", "HSK3"),
    ("根据…", re.compile(r"根据"), "Căn cứ vào, theo nguồn tin/quy định.", "HSK4"),
    ("其实…", re.compile(r"其实"), "Thực ra là (đính chính hoặc làm rõ).", "HSK3"),
    ("虽然…", re.compile(r"虽然"), "Tuy rằng (dẫn mệnh đề nhượng bộ).", "HSK2"),
    ("已经…了", re.compile(r"已经.+?了"), "Đã... rồi (hành động hoặc trạng thái đã thành sự thật).", "HSK2"),
]

# Curated offline German CEFR (A1-B2) grammar patterns (>= 25 patterns)
DE_GRAMMAR_RULES: List[Tuple[str, re.Pattern[str], str, str]] = [
    (
        "um ... zu + Infinitiv",
        re.compile(r"\bum\b.+?\bzu\s+[a-zäöüß]+(?:en|n)\b", re.IGNORECASE),
        "Mệnh đề chỉ mục đích: 'để làm gì' (in order to + verb).",
        "B1",
    ),
    (
        "ohne ... zu + Infinitiv",
        re.compile(r"\bohne\b.+?\bzu\s+[a-zäöüß]+(?:en|n)\b", re.IGNORECASE),
        "Chỉ cách thức phủ định: 'mà không làm gì' (without doing something).",
        "B1",
    ),
    (
        "statt / anstatt ... zu",
        re.compile(r"\b(?:an)?statt\b.+?\bzu\s+[a-zäöüß]+(?:en|n)\b", re.IGNORECASE),
        "Thay vì làm gì (instead of doing something).",
        "B2",
    ),
    (
        "zu + Infinitiv",
        re.compile(r"\bzu\s+[a-zäöüß]+(?:en|n)\b", re.IGNORECASE),
        "Cấu trúc động từ nguyên mẫu có 'zu' (to + infinitive).",
        "A2",
    ),
    (
        "weil + Nebensatz",
        re.compile(r"\bweil\b", re.IGNORECASE),
        "Mệnh đề phụ chỉ nguyên nhân ('bởi vì'), động từ chia đứng cuối mệnh đề (because).",
        "A2",
    ),
    (
        "dass + Nebensatz",
        re.compile(r"\bdass\b", re.IGNORECASE),
        "Mệnh đề phụ danh từ ('rằng'), động từ chia đứng cuối mệnh đề (that-clause).",
        "A2",
    ),
    (
        "wenn + Nebensatz",
        re.compile(r"\bwenn\b", re.IGNORECASE),
        "Mệnh đề điều kiện hoặc thời gian ('nếu / khi'), động từ chia đứng cuối (if / when).",
        "A2",
    ),
    (
        "obwohl + Nebensatz",
        re.compile(r"\bobwohl\b", re.IGNORECASE),
        "Mệnh đề phụ nhượng bộ ('mặc dù'), động từ chia đứng cuối (although).",
        "B1",
    ),
    (
        "als + Nebensatz",
        re.compile(r"\bals\b\s+(?:ich|du|er|sie|es|wir|ihr|man|der|die|das|ein|eine)\b", re.IGNORECASE),
        "Mệnh đề thời gian chỉ một sự việc đã xảy ra một lần trong quá khứ ('khi') (when, past).",
        "A2",
    ),
    (
        "ob + Nebensatz",
        re.compile(r"\bob\b\s+(?:ich|du|er|sie|es|wir|ihr|man|der|die|das|ein|eine)\b", re.IGNORECASE),
        "Mệnh đề hỏi gián tiếp: 'liệu... có... không' (whether / if).",
        "B1",
    ),
    (
        "damit + Nebensatz",
        re.compile(r"\bdamit\b", re.IGNORECASE),
        "Mệnh đề chỉ mục đích khác chủ ngữ: 'để cho' (so that).",
        "B1",
    ),
    (
        "Perfekt (haben/sein + Partizip II)",
        re.compile(r"\b(?:habe|hast|hat|haben|habt|bin|bist|ist|sind|seid)\b.+?\bge[a-zäöüß]+(?:t|en)\b", re.IGNORECASE),
        "Thì quá khứ hoàn thành giao tiếp (Perfekt): haben/sein + phân từ II (present perfect).",
        "A1",
    ),
    (
        "Modalverb (können/müssen/wollen/...)",
        re.compile(
            r"\b(?:kann|kannst|können|könnt|konnte|konnten|muss|musst|müssen|müsst|musste|mussten|"
            r"will|willst|wollen|wollt|wollte|wollten|darf|darfst|dürfen|dürft|durfte|durften|"
            r"soll|sollst|sollen|sollt|sollte|sollten|mag|magst|mögen|mögt|möchte|möchtest|möchten)\b",
            re.IGNORECASE,
        ),
        "Động từ khuyết thiếu (có thể / phải / muốn / được phép / nên), động từ chính nguyên mẫu đứng cuối câu (modal verb).",
        "A1",
    ),
    (
        "werden (Futur I / Passiv)",
        re.compile(r"\b(?:werde|wirst|wird|werden|werdet|wurde|wurdest|wurden|wurdet)\b", re.IGNORECASE),
        "Cấu trúc với 'werden': chỉ tương lai (werden + Infinitiv), bị động (werden + Partizip II), hoặc 'trở thành' (future / passive / become).",
        "A2",
    ),
    (
        "nicht (phủ định động từ/tính từ)",
        re.compile(r"\bnicht\b", re.IGNORECASE),
        "Trợ từ phủ định động từ, tính từ hoặc cả câu ('không') (negation).",
        "A1",
    ),
    (
        "kein / keine (phủ định danh từ)",
        re.compile(r"\bkein(?:e|en|em|er|es)?\b", re.IGNORECASE),
        "Mạo từ phủ định danh từ không xác định ('không có') (no / not a).",
        "A1",
    ),
    (
        "es gibt (có / tồn tại)",
        re.compile(r"\bes\s+gibt\b|\bgibt\s+es\b|\bes\s+gab\b", re.IGNORECASE),
        "Cấu trúc chỉ sự tồn tại: 'có...' + Akkusativ (there is / there are).",
        "A1",
    ),
    (
        "am + Superlativ",
        re.compile(r"\bam\s+[a-zäöüß]+(?:sten|esten)\b", re.IGNORECASE),
        "Dạng so sánh nhất làm vị ngữ hoặc trạng từ: 'nhất' (superlative).",
        "A2",
    ),
    (
        "seit + Dativ (từ khi / đã được)",
        re.compile(r"\bseit\b", re.IGNORECASE),
        "Chỉ khoảng thời gian hoặc mốc bắt đầu kéo dài đến hiện tại ('kể từ / đã được') (since / for).",
        "A2",
    ),
    (
        "trotz + Genitiv/Dativ",
        re.compile(r"\btrotz\b", re.IGNORECASE),
        "Giới từ chỉ sự tương phản: 'mặc dù / bất chấp' (despite / in spite of).",
        "B1",
    ),
    (
        "wegen + Genitiv/Dativ",
        re.compile(r"\bwegen\b", re.IGNORECASE),
        "Giới từ chỉ nguyên nhân: 'vì / do' (because of).",
        "B1",
    ),
    (
        "während (trong khi / trong suốt)",
        re.compile(r"\bwährend\b", re.IGNORECASE),
        "Trong suốt (giới từ) hoặc trong khi (liên từ phụ) (during / while).",
        "B1",
    ),
    (
        "sich + Verb (phản thân)",
        re.compile(r"\bsich\b", re.IGNORECASE),
        "Đại từ phản thân đi kèm động từ phản thân (reflexive pronoun).",
        "A2",
    ),
    (
        "Komparativ mit als",
        re.compile(r"\b[a-zäöüß]+er\s+als\b|\bmehr\s+als\b|\bbesser\s+als\b", re.IGNORECASE),
        "Cấu trúc so sánh hơn dùng 'als' ('hơn...') (comparative with than).",
        "A2",
    ),
    (
        "sowohl ... als auch",
        re.compile(r"\bsowohl\b.+?\bals\s+auch\b", re.IGNORECASE),
        "Cặp liên từ song song: 'cả A lẫn B' (both ... and).",
        "B1",
    ),
    (
        "entweder ... oder",
        re.compile(r"\bentweder\b.+?\boder\b", re.IGNORECASE),
        "Cặp liên từ lựa chọn: 'hoặc A hoặc B' (either ... or).",
        "B1",
    ),
    (
        "trennbares Verb (tiền tố tách)",
        re.compile(r"\s+(?:ab|an|auf|aus|ein|mit|nach|vor|weg|zu|zurück)[.!?\"'”’»)]*$"),
        "Gợi ý động từ tách (trennbares Verb): tiền tố tách đứng cuối câu khẳng định (separable prefix hint).",
        "A2",
    ),
    (
        "Konjunktiv II (würde / hätte / wäre / könnte)",
        re.compile(r"\b(?:würde|würden|hätte|hätten|wäre|wären|könnte|könnten|müsste|müssten|sollte|sollten)\b", re.IGNORECASE),
        "Thể giả định lịch sự hoặc điều kiện không có thật (polite request / conditional).",
        "B1",
    ),
]

_CC_T2S = None
_CC_T2S_LOADED = False


def _to_simplified_for_match(text: str) -> str:
    global _CC_T2S, _CC_T2S_LOADED
    if not _CC_T2S_LOADED:
        _CC_T2S_LOADED = True
        try:
            from opencc import OpenCC  # type: ignore

            _CC_T2S = OpenCC("t2s")
        except Exception:
            _CC_T2S = None
    if _CC_T2S is not None:
        return _CC_T2S.convert(text)
    return text


def _build_reading_full(sentence_text: str, tokens: List[Dict[str, Any]], language: str) -> str:
    if not tokens:
        return sentence_text

    if language == "ja":
        parts: List[str] = []
        for tok in tokens:
            if tok.get("p"):
                parts.append(tok.get("s", ""))
            else:
                parts.append(tok.get("r") or tok.get("s", ""))
        return "".join(parts)

    if language == "de":
        return sentence_text.strip()

    # Chinese: space-separated pinyin syllables without stray spaces before closing punct
    out: List[str] = []
    for tok in tokens:
        piece = tok.get("s", "") if tok.get("p") else (tok.get("r") or tok.get("s", ""))
        piece = piece.strip()
        if not piece:
            continue
        if not out:
            out.append(piece)
            continue
        prev = out[-1]
        if piece[0] in _NO_SPACE_BEFORE or prev[-1] in _NO_SPACE_AFTER:
            out.append(piece)
        else:
            out.append(" " + piece)
    return "".join(out)


def _label_ja_clause_role(text: str, is_last: bool, seen_counts: Dict[str, int]) -> str:
    t = text.rstrip("、，,。！？!?")
    if is_last:
        base = "Vị ngữ chính"
    elif t.endswith(("の中にも", "の中に", "の中で", "の上に", "の上で", "にも", "には", "において", "における", "に", "で", "では", "での", "から", "まで", "への", "からの", "までの")):
        base = "Trạng ngữ vị trí"
    elif t.endswith(("は", "が", "とは")):
        base = "Chủ ngữ chính"
    elif t.endswith("を"):
        base = "Tân ngữ trực tiếp"
    elif t.endswith(("ので", "から", "のに", "けれど", "けど", "ながら", "たら", "なら", "ば", "ても", "でも", "ために", "ように", "て", "で")):
        base = "Mệnh đề phụ"
    else:
        base = "Cụm bổ nghĩa"

    seen_counts[base] = seen_counts.get(base, 0) + 1
    return base


def _finalize_numbered_roles(clauses: List[Dict[str, str]]) -> List[Dict[str, str]]:
    totals: Dict[str, int] = {}
    for c in clauses:
        totals[c["role"]] = totals.get(c["role"], 0) + 1
    running: Dict[str, int] = {}
    for c in clauses:
        role = c["role"]
        if totals[role] > 1:
            running[role] = running.get(role, 0) + 1
            c["role"] = f"{role} {running[role]}"
    return clauses


# Longer/compound JA endings checked first
_JA_CLAUSE_END_PARTICLES = (
    "の中にも", "の中に", "の中で", "の上に", "の上で",
    "にも", "には", "では", "での", "への", "からの", "までの",
    "については", "について", "に対して", "にとって", "によって", "として",
    "ながら", "ので", "のに", "ために", "ように",
    "は", "が", "を",
)


def _segment_ja_clauses(sentence_text: str, tokens: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    if not tokens:
        cleaned = sentence_text.strip()
        return [{"text": cleaned, "role": "Vị ngữ chính", "meaning_vi": ""}] if cleaned else []

    raw_chunks: List[str] = []
    buf = ""
    n = len(tokens)
    i = 0

    while i < n:
        tok = tokens[i]
        s = tok.get("s", "")
        is_punct = bool(tok.get("p"))

        buf += s
        if is_punct:
            if s in ("、", "，", "；", ";", "。", "！", "？", "!", "?"):
                chunk = buf.strip()
                if chunk:
                    raw_chunks.append(chunk)
                buf = ""
            i += 1
            continue

        # Check compound locative/particle endings at token boundaries
        next_tok = tokens[i + 1] if i + 1 < n else None
        next_is_punct = bool(next_tok and next_tok.get("p"))
        next_is_particle = bool(next_tok and not next_tok.get("p") and next_tok.get("s") in ("も", "は", "に", "で", "の", "を"))

        # Keep compound sequences like の + 中 + に + も together before splitting
        if not next_is_punct and i + 1 < n:
            if buf.endswith("の中にも") and not next_is_particle:
                chunk = buf.strip()
                if chunk and len(chunk) >= 4:
                    raw_chunks.append(chunk)
                    buf = ""
            elif buf.endswith(("の中に", "の中で", "の上に", "の上で")) and not next_is_particle:
                chunk = buf.strip()
                if chunk and len(chunk) >= 4:
                    raw_chunks.append(chunk)
                    buf = ""
            elif s in ("は", "を") and not next_is_particle and len(buf.strip()) >= 2:
                # Don't split right before final punctuation or tiny trailing verb of length <= 2
                remaining = "".join(t.get("s", "") for t in tokens[i + 1 :]).rstrip("。！？!?")
                if remaining:
                    raw_chunks.append(buf.strip())
                    buf = ""
            elif s == "も" and buf.endswith("にも") and not next_is_particle:
                remaining = "".join(t.get("s", "") for t in tokens[i + 1 :]).rstrip("。！？!?")
                if remaining:
                    raw_chunks.append(buf.strip())
                    buf = ""
            elif s == "で" and buf.endswith("ので") and not next_is_particle:
                raw_chunks.append(buf.strip())
                buf = ""
            elif s == "に" and buf.endswith(("のに", "ために", "ように")) and not next_is_particle:
                raw_chunks.append(buf.strip())
                buf = ""
        i += 1

    if buf.strip():
        raw_chunks.append(buf.strip())

    # Merge any stray punctuation-only chunk into previous
    merged: List[str] = []
    for ch in raw_chunks:
        stripped_p = ch.strip("。、！？!?，；; \t\u3000")
        if not stripped_p:
            if merged:
                merged[-1] += ch
            continue
        merged.append(ch)

    # If a trailing chunk is very short and only 1 char, keep with previous unless it's a clause
    seen_counts: Dict[str, int] = {}
    clauses: List[Dict[str, str]] = []
    for idx, text in enumerate(merged):
        role = _label_ja_clause_role(text, is_last=(idx == len(merged) - 1), seen_counts=seen_counts)
        clauses.append({"text": text, "role": role, "meaning_vi": ""})
    return _finalize_numbered_roles(clauses)


_ZH_SPLIT_CONJ_RE = re.compile(
    r"(?=(?:虽然|尽管|因为|由于|如果|要是|假如|只要|只有|无论|不管|不但|不仅|而且|但是|可是|不过|所以|于是|一边|即使|就算|连|把|被|对|给|向|从|用|为|在[^，。；！？]{1,12}[上里中下]))"
)
_ZH_PUNCT_SPLIT_RE = re.compile(r"([，；：。！？,;:!?]+)")


def _label_zh_clause_role(text: str, is_last: bool) -> str:
    t = _to_simplified_for_match(text.strip())
    if t.startswith(("虽然", "尽管", "即使", "就算", "如果", "要是", "假如", "只要", "只有", "无论", "不管", "因为", "由于", "不但", "不仅", "为了")):
        return "Mệnh đề phụ"
    if t.startswith(("但是", "可是", "不过", "所以", "于是", "而且", "还是")):
        return "Mệnh đề chính"
    if t.startswith("把"):
        return "Cụm chữ 把 (tác động)"
    if t.startswith("被"):
        return "Cụm chữ 被 (bị động)"
    if t.startswith("连"):
        return "Cụm nhấn mạnh 连"
    if t.startswith("在") and re.search(r"[上里中下]", t[:16]):
        return "Trạng ngữ vị trí"
    if t.startswith(("从", "对", "给", "向", "用", "为")):
        return "Cụm giới từ"
    if is_last:
        return "Vị ngữ chính"
    return "Chủ ngữ / Mệnh đề"


def _segment_zh_clauses(sentence_text: str) -> List[Dict[str, str]]:
    text = (sentence_text or "").strip()
    if not text:
        return []

    # First split by punctuation keeping punctuation attached to preceding segment
    parts = _ZH_PUNCT_SPLIT_RE.split(text)
    punct_segments: List[str] = []
    cur = ""
    for p in parts:
        if not p:
            continue
        if _ZH_PUNCT_SPLIT_RE.fullmatch(p):
            cur += p
            if cur.strip():
                punct_segments.append(cur.strip())
            cur = ""
        else:
            if cur.strip():
                punct_segments.append(cur.strip())
            cur = p
    if cur.strip():
        punct_segments.append(cur.strip())

    # Sub-split long segments at key Chinese prepositions/conjunctions (e.g. 把, 被, 在…上)
    refined: List[str] = []
    for seg in punct_segments:
        core = seg.rstrip("，；：。！？,;:!?")
        if len(core) <= 5:
            refined.append(seg)
            continue
        subparts = [sp for sp in _ZH_SPLIT_CONJ_RE.split(seg) if sp and sp.strip()]
        # Merge tiny leading 1-char fragments into previous/next safely
        clean_subs: List[str] = []
        for sp in subparts:
            if clean_subs and len(sp.strip("，；：。！？,;:!?")) <= 1:
                clean_subs[-1] += sp
            else:
                clean_subs.append(sp)
        if len(clean_subs) > 1:
            # Keep first piece only if it has >= 2 meaningful chars
            if len(clean_subs[0].strip("，；：。！？,;:!?")) < 2:
                clean_subs[1] = clean_subs[0] + clean_subs[1]
                clean_subs = clean_subs[1:]
            refined.extend(clean_subs)
        else:
            refined.append(seg)

    clauses: List[Dict[str, str]] = []
    for idx, seg in enumerate(refined):
        role = _label_zh_clause_role(seg, is_last=(idx == len(refined) - 1))
        clauses.append({"text": seg, "role": role, "meaning_vi": ""})
    return _finalize_numbered_roles(clauses)


def _segment_de_clauses(sentence_text: str) -> List[Dict[str, str]]:
    text = (sentence_text or "").strip()
    if not text:
        return []
    parts = [p.strip() for p in re.split(r"(?<=,)\s+|(?<=;)\s+", text) if p.strip()]
    if not parts:
        parts = [text]
    clauses: List[Dict[str, str]] = []
    for idx, seg in enumerate(parts):
        low = seg.lower().lstrip("„\"'(")
        if low.startswith(("weil ", "dass ", "wenn ", "obwohl ", "damit ", "ob ", "als ", "während ")):
            role = "Mệnh đề phụ"
        elif low.startswith(("aber ", "und ", "oder ", "denn ", "sondern ", "deshalb ", "trotzdem ")):
            role = "Mệnh đề nối"
        elif idx == len(parts) - 1:
            role = "Mệnh đề chính"
        else:
            role = "Cụm / Mệnh đề"
        clauses.append({"text": seg, "role": role, "meaning_vi": ""})
    return _finalize_numbered_roles(clauses)


def detect_grammar_points(sentence_text: str, language: str, script: str = "ja") -> List[Dict[str, Any]]:
    """Detect JLPT (JA), HSK 3.0 (ZH), or CEFR (DE) grammar patterns using curated offline rules."""
    text = (sentence_text or "").strip()
    if not text:
        return []

    found: List[Dict[str, Any]] = []
    seen = set()

    if language == "ja":
        for label, rx, explanation, level in JA_GRAMMAR_PATTERNS:
            if label in seen:
                continue
            if rx.search(text):
                seen.add(label)
                found.append({
                    "pattern": label,
                    "explanation": explanation,
                    "level": level,
                })
    elif language == "de":
        for label, rx, explanation, level in DE_GRAMMAR_RULES:
            if label in seen:
                continue
            if label == "zu + Infinitiv" and any(
                prev in seen for prev in ("um ... zu + Infinitiv", "ohne ... zu + Infinitiv", "statt / anstatt ... zu")
            ):
                continue
            if rx.search(text):
                seen.add(label)
                found.append({
                    "pattern": label,
                    "explanation": explanation,
                    "level": level,
                })
    else:
        match_text = _to_simplified_for_match(text) if script == "zh-Hant" else text
        for label, rx, explanation, level in ZH_GRAMMAR_PATTERNS:
            if label in seen:
                continue
            if label == "虽然…" and "虽然…但是…" in seen:
                continue
            if rx.search(match_text):
                seen.add(label)
                found.append({
                    "pattern": label,
                    "explanation": explanation,
                    "level": level,
                })

    return found


def analyze_sentence_offline(
    sentence_text: str,
    tokens: List[Dict[str, Any]],
    language: str,
    translation_vi: str = "",
    translator: Any = None,
    translate_clauses: bool = False,
    script: str = "ja",
) -> Dict[str, Any]:
    """Build a SentenceAnalysis dict 100% offline (0 AI quota)."""
    reading_full = _build_reading_full(sentence_text, tokens, language=language)
    if language == "ja":
        clauses = _segment_ja_clauses(sentence_text, tokens)
    elif language == "de":
        clauses = _segment_de_clauses(sentence_text)
    else:
        clauses = _segment_zh_clauses(sentence_text)

    if translate_clauses and translator is not None and clauses:
        unique_texts = list({c["text"].strip("、，；：。！？,;:!? ") for c in clauses if c["text"].strip("、，；：。！？,;:!? ")})
        if unique_texts:
            try:
                if language == "ja":
                    src_lang = "ja"
                elif language == "de":
                    src_lang = "de"
                else:
                    src_lang = script if script in ("zh-Hans", "zh-Hant") else "zh-Hans"
                tr_map = translator.translate_batch(unique_texts, src_lang=src_lang)
                for c in clauses:
                    key = c["text"].strip("、，；：。！？,;:!? ")
                    c["meaning_vi"] = (tr_map.get(key) or "").strip()
            except Exception as exc:
                logger.warning("Clause translation skipped due to error: %s", exc)

    grammar_points = detect_grammar_points(sentence_text, language=language, script=script)

    return {
        "reading_full": reading_full,
        "translation_vi": translation_vi or "",
        "clauses": clauses,
        "grammar_points": grammar_points,
        "source": "offline",
    }
