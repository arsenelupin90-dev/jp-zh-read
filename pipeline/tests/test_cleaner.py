"""Tests for HTML cleaning, chrome/ad stripping, and paywall/truncation detection."""
from pipeline.src.scrapers.cleaner import (
    detect_paywall_or_truncation,
    extract_clean_article,
)


def test_strip_chrome_ads_captions_and_related_links():
    html = """
    <html>
      <head><title>日本政府が新計画を発表 - 朝日新聞デジタル</title></head>
      <body>
        <header><nav>トップ | 政治 | 経済 | 会員登録</nav></header>
        <main>
          <article>
            <h1>日本政府が新計画を発表</h1>
            <div class="ad-box"><p>スポンサー広告：今すぐ申し込もう！</p></div>
            <figure>
              <img src="photo.jpg" />
              <figcaption>会見する首相＝東京都千代田区、山田太郎撮影</figcaption>
            </figure>
            <p>日本政府は今日、国際会議で新しい環境技術の研究開発計画を発表した。企業による投資を拡大し、経済の安定した成長を目指す方針だという。</p>
            <div class="related-articles"><p>あわせて読みたい：別のニュースはこちら</p></div>
            <p>専門家によると、エネルギー対策は今後の社会にとって最も重要な課題の一つであり、学校や大学での教育と国際協力が必要だと強調している。</p>
            <p>写真・図版：編集部提供</p>
            <p>関連記事：詳しくはこちら</p>
            <aside><p>おすすめ記事一覧</p></aside>
          </article>
        </main>
        <footer><p>Copyright © Example News. All Rights Reserved.</p></footer>
      </body>
    </html>
    """
    title, paras, skip = extract_clean_article(
        html=html,
        content_selectors=["article"],
        title_selectors=["h1"],
        language="ja",
        min_chars=80,
        min_paragraphs=2,
    )
    assert skip is None
    assert title == "日本政府が新計画を発表"
    assert len(paras) == 2
    joined = "\n".join(paras)
    assert "スポンサー広告" not in joined
    assert "撮影" not in joined
    assert "あわせて読みたい" not in joined
    assert "関連記事" not in joined
    assert "おすすめ記事" not in joined
    assert "Copyright" not in joined
    assert "日本政府は今日" in paras[0]
    assert "エネルギー対策" in paras[1]


def test_detect_paywall_japanese_asahi():
    html = """
    <html><body>
      <article>
        <h1>重要経済ニュース</h1>
        <p>政府は今日、新しい経済政策を発表しました。これにより国内市場に大きな変化が起きる可能性があります。</p>
        <p>この記事は有料会員記事です。有料会員になると続きをお読みいただけます。残り1245文字。</p>
      </article>
    </body></html>
    """
    _, _, skip = extract_clean_article(html, language="ja", min_chars=50, min_paragraphs=1)
    assert skip is not None
    assert "paywall" in skip or "remaining-char" in skip


def test_detect_paywall_chinese_zaobao_and_infzm():
    html_infzm = """
    <html><body>
      <article>
        <h1>深度调查报道</h1>
        <p>今年以来，多家企业持续加大人工智能研发投入，推动产业链快速升级转型。</p>
        <div class="nfzm-content__paywall">成为南方周末会员，订阅后阅读全文。</div>
      </article>
    </body></html>
    """
    _, _, skip = extract_clean_article(
        html_infzm,
        language="zh",
        paywall_markers=["成为南方周末会员"],
        min_chars=40,
        min_paragraphs=1,
    )
    assert skip is not None

    html_udn = """
    <html><body>
      <script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":false}</script>
      <article>
        <h1>會員限定分析</h1>
        <p>這是一篇關於全球供應鏈變化的深度分析報導，專家指出台灣半導體產業將面臨全新挑戰。</p>
        <p>未來幾年內，企業必須持續加強技術創新與國際合作，才能維持市場領先優勢與穩定成長。</p>
      </article>
    </body></html>
    """
    blocked, reason = detect_paywall_or_truncation(html_udn, ["長段落一" * 30, "長段落二" * 30], min_chars=50, min_paragraphs=2)
    assert blocked is True
    assert "isAccessibleForFree" in (reason or "")


def test_detect_truncated_short_ellipsis():
    html = """
    <html><body>
      <article>
        <h1>短讯</h1>
        <p>今天下午，央行发布了最新的季度货币政策执行报告，对今年经济增长做出了初步评估，并提出一系列…</p>
        <p>更多详细内容请查看后续报道…</p>
      </article>
    </body></html>
    """
    _, _, skip = extract_clean_article(html, language="zh", min_chars=40, min_paragraphs=2)
    assert skip is not None
    assert "truncated" in skip or "short" in skip


def test_strip_thepaper_icp_license_and_app_footer_chrome():
    html = """
    <html><body>
      <article>
        <h1>高校毕业生就业趋势分析</h1>
        <p>2026年12月22日，多所高校公布了最新年度毕业生就业质量报告，数据显示越来越多青年学子前往重点行业和基层地区就业。</p>
        <p>专家指出，实体经济、制造业和新能源相关岗位的需求持续上升，推动人才流动格局呈现多元化趋势。</p>
        <p>Android版</p>
        <p>沪ICP备14003370号</p>
        <p>沪公网安备31010602008124号</p>
        <p>互联网新闻信息服务许可证：31120170006</p>
        <p>增值电信业务经营许可证：沪B2-2017116</p>
      </article>
    </body></html>
    """
    title, paras, skip = extract_clean_article(html, language="zh", min_chars=80, min_paragraphs=2)
    assert skip is None
    assert title == "高校毕业生就业趋势分析"
    assert len(paras) == 2
    joined = "\n".join(paras)
    assert "Android版" not in joined
    assert "ICP备" not in joined
    assert "公网安备" not in joined
    assert "许可证" not in joined


def test_detect_infzm_unauth_paywall_and_mid_sentence_cutoff():
    # Case 1: unauth jumbotron paywall container
    html_dom = """
    <html><body>
      <div class="nfzm-content__fulltext">
        <h1>深度报道</h1>
        <p>当地农村依托老年协会开展互助养老，低龄老人上门帮扶同村高龄老人，为留守群体提供日常照料与陪伴服务。</p>
        <p>这项创新机制在多地取得显著成效，但仍面临资金与志愿者招募等现实难题，需要长期制度保障。</p>
      </div>
      <div class="nfzm-article-jumbotron nfzm-article-jumbotron--unauth"></div>
    </body></html>
    """
    _, _, skip = extract_clean_article(html_dom, language="zh", min_chars=60, min_paragraphs=2)
    assert skip is not None
    assert "paywall" in skip

    # Case 2: mid-sentence cutoff without ellipsis or DOM marker (longer preview body)
    html_cutoff = """
    <html><body>
      <article>
        <h1>留学生账户冻结调查</h1>
        <p>当地时间去年底，多名在海外留学的学生表示，在收到家人汇出的生活费后，银行账户突然遭到系统风控冻结，引发广泛关注。</p>
        <p>一些受访者指出，为了尽快解冻账户，他们不得不反复提交居留证件、汇款凭证和学费证明，整个过程耗时数周且沟通困难。</p>
        <p>监管部门也提醒公众，通过正规持牌机构办理跨境汇款可以有效降低账户被误伤的概率，避免陷入不必要的法律纠纷。</p>
        <p>除了提供换汇服务，一些工作室</p>
      </article>
    </body></html>
    """
    _, _, skip2 = extract_clean_article(html_cutoff, language="zh", min_chars=80, min_paragraphs=2)
    assert skip2 is not None
    assert "truncated mid-sentence" in skip2


def test_strip_sankei_maintenance_banner_and_title_suffix():
    html = """
    <html>
      <head><title>日本政府がデジタル経済の新方針を決定 - 産経ニュース</title></head>
      <body>
        <article>
          <div class="article-body">
            <h1>日本政府がデジタル経済の新方針を決定</h1>
            <p>メンテナンスのため、会員のログイン機能を一時停止しています。ご不便をおかけします。</p>
            <p>日本政府は２３日、東京で開かれた会議で、国内企業のデジタル投資を促進するための新しい支援策を正式に決定した。</p>
            <p>関係者によると、来年度以降に研究開発への補助金を拡大し、国際競争力の強化と地方経済の活性化を図る方針だという。</p>
            <div class="related-news"><p>あわせて読みたい：関連経済記事</p></div>
          </div>
        </article>
      </body>
    </html>
    """
    title, paras, skip = extract_clean_article(
        html=html,
        content_selectors=["div.article-body", "article"],
        title_selectors=["h1", "meta[property='og:title']"],
        language="ja",
        min_chars=80,
        min_paragraphs=2,
    )
    assert skip is None
    assert title == "日本政府がデジタル経済の新方針を決定"
    assert len(paras) == 2
    joined = "\n".join(paras)
    assert "メンテナンスのため" not in joined
    assert "ログイン機能を一時停止" not in joined
    assert "あわせて読みたい" not in joined
    assert "デジタル投資" in paras[0]


def test_sankei_nav_link_member_marker_does_not_false_positive():
    html = """
    <html>
      <body>
        <header><nav><ul><li class="nav-link"><a href="/premium">会員限定記事</a></li></ul></nav></header>
        <article>
          <div class="article-body">
            <h1>国内企業の海外投資が過去最高を記録</h1>
            <p>メンテナンスのため、会員のログイン機能を一時停止しています。</p>
            <p>財務省が２３日発表した統計によると、今年度の国内企業による海外直接投資は過去最高水準に達したことが明らかになった。</p>
            <p>円安の影響に加えて、成長市場での事業拡大を狙う動きが強まっており、来年度も高水準の投資が続く見通しだという。</p>
          </div>
        </article>
        <footer><nav><a href="/premium">会員限定記事</a></nav></footer>
      </body>
    </html>
    """
    title, paras, skip = extract_clean_article(
        html=html,
        content_selectors=["div.article-body", "article"],
        title_selectors=["h1"],
        language="ja",
        min_chars=80,
        min_paragraphs=2,
    )
    assert skip is None
    assert title == "国内企業の海外投資が過去最高を記録"
    assert len(paras) == 2
    assert "メンテナンス" not in "\n".join(paras)

    # Confirm an actual in-article 会員限定記事 paywall notice is STILL blocked
    paid_html = """
    <html><body>
      <article>
        <div class="article-body">
          <h1>深層分析レポート</h1>
          <p>ここからは会員限定記事です。有料会員登録して続きをお読みください。</p>
          <p>国内経済の構造転換と国際金融市場の動向について専門家が詳しく解説しています。</p>
        </div>
      </article>
    </body></html>
    """
    _, _, paid_skip = extract_clean_article(paid_html, language="ja", min_chars=40, min_paragraphs=1)
    assert paid_skip is not None
    assert "paywall" in paid_skip


def test_clean_jiji_article_and_title_suffix():
    html = """
    <html>
      <head><title>物価高対策の補正予算案が成立 - 時事ドットコム</title></head>
      <body>
        <main>
          <div class="ArticleText">
            <h1 class="article-title">物価高対策の補正予算案が成立</h1>
            <div class="AdBox"><p>広告コンテンツ</p></div>
            <p>参院本会議は２３日、物価高騰への緊急対策を盛り込んだ補正予算案を与党などの賛成多数で可決、成立させた。</p>
            <p>政府は速やかに自治体向けの交付金配分やエネルギー負担軽減措置を実施し、家計と中小企業の支援を急ぐ構えだ。</p>
            <div class="ArticleRelation"><p>関連記事：経済対策の要点まとめ</p></div>
          </div>
        </main>
        <footer><p>時事通信社 Copyright</p></footer>
      </body>
    </html>
    """
    title, paras, skip = extract_clean_article(
        html=html,
        content_selectors=["div.ArticleText", "div#article-text", "article"],
        title_selectors=["h1.article-title", "h1"],
        remove_selectors=["div.ArticleRelation", "div.AdBox"],
        language="ja",
        min_chars=80,
        min_paragraphs=2,
    )
    assert skip is None
    assert title == "物価高対策の補正予算案が成立"
    assert len(paras) == 2
    joined = "\n".join(paras)
    assert "広告コンテンツ" not in joined
    assert "関連記事" not in joined
    assert "補正予算案" in paras[0]

