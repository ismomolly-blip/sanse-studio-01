/* 把內容檔（content/*.json）轉成網頁 HTML。
   瀏覽器和發布時的 build.js 共用同一份，確保兩邊內容一致。 */
(function (root) {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const safeImg = u => { u = String(u || '').trim(); return /^(https:\/\/|\/(?!\/)|images\/)/.test(u) ? u : ''; };
  // 發布到 Netlify 後，圖片經 Netlify Image CDN 自動縮小並轉成 WebP/AVIF
  const img = (u, w, cdn) => (!cdn || /^https:/.test(u)) ? u : `/.netlify/images?url=${encodeURIComponent('/' + String(u).replace(/^\/+/, ''))}&w=${w}&q=78`;
  const srcset = (u, cdn) => cdn ? [480, 800, 1200].map(w => `${img(u, w, cdn)} ${w}w`).join(', ') : '';
  const SIZES = '(max-width:560px) 100vw, (max-width:900px) 50vw, 380px';
  const L = (site, k, d) => (site.labels && site.labels[k]) || d;
  const lines = t => String(t || '').split('\n').map(esc).join('<br>');
  const paras = t => String(t || '').split(/\n\s*\n/).filter(Boolean).map(p => `<p>${lines(p)}</p>`).join('');

  // 簡易 Markdown 轉 HTML（標題、段落、清單、引言、粗體、斜體、連結、圖片）
  function md(text, built) {
    const fixSrc = u => { const s = safeImg(u); return built && s && !/^(https:|\/)/.test(s) ? '/' + s : s; };
    const inline = s => esc(s)
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, u) => { const v = fixSrc(u.replace(/&amp;/g, '&')); return v ? `<img src="${esc(v)}" alt="${alt}" loading="lazy">` : ''; })
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => { u = u.replace(/&amp;/g, '&'); return /^(https:\/\/|\/|#|mailto:)/.test(u) ? `<a href="${esc(u)}"${/^https:/.test(u) ? ' target="_blank" rel="noopener"' : ''}>${t}</a>` : t; })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    const out = []; let list = null, para = [];
    const flushP = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
    const flushL = () => { if (list) { out.push(`<${list.t}>${list.items.map(i => `<li>${inline(i)}</li>`).join('')}</${list.t}>`); list = null; } };
    for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
      const line = raw.trimEnd();
      let m;
      if (!line.trim()) { flushP(); flushL(); continue; }
      if ((m = line.match(/^(#{2,4})\s+(.*)$/))) { flushP(); flushL(); const n = m[1].length; out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
      if ((m = line.match(/^\s*[-*]\s+(.*)$/))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); continue; }
      if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); continue; }
      if ((m = line.match(/^>\s?(.*)$/))) { flushP(); flushL(); out.push(`<blockquote><p>${inline(m[1])}</p></blockquote>`); continue; }
      flushL(); para.push(line.trim());
    }
    flushP(); flushL();
    return out.join('\n');
  }

  // 文章清單（新到舊，草稿不顯示）
  const posts = d => (d.posts || []).filter(p => p && p.slug && !p.draft).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const postUrl = (slug, built) => built ? `/articles/${encodeURIComponent(slug)}/` : `article.html?p=${encodeURIComponent(slug)}`;
  const fmtDate = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}.${m[2]}.${m[3]}` : ''; };

  function navHtml(d) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    return (site.nav || []).map((n, i) => {
      const t = String(n.target || '').replace(/[^\w-]/g, '');
      if (t === 'articles') {
        const list = posts(d);
        return `<div class="dd"><button type="button" class="ddBtn" aria-expanded="false" aria-controls="dd${i}">${esc(n.label)}<span aria-hidden="true" class="caret"></span></button>` +
          `<ul class="ddList" id="dd${i}">${list.map(p => `<li><a href="${esc(postUrl(p.slug, built))}">${esc(p.title)}</a></li>`).join('')}</ul></div>`;
      }
      return `<a href="${esc(base + '#' + t)}">${esc(n.label)}</a>`;
    }).join('');
  }

  function works(d) {
    return ((d.works || {}).items || []).map(w => ({
      title: w.title || '', desc: w.desc || '', category: w.category || '',
      imgs: (w.images || []).map(g => safeImg(typeof g === 'string' ? g : g && g.image)).filter(Boolean)
    }));
  }

  // 服務流程圖（服務地圖）
  function flow(fl) {
    if (!fl || !((fl.start || []).length || (fl.accept || []).length || (fl.decline || []).length)) return '';
    const box = s => `<div class="fbox${s.highlight ? ' hl' : ''}">${s.label ? `<small>${esc(s.label)}</small>` : ''}<b>${esc(s.title)}</b>${s.desc ? `<span>${lines(s.desc)}</span>` : ''}</div>`;
    // 有小標（例：方案 A／B／C）的連續步驟是並列選項，中間不加箭頭
    const seq = a => (a || []).map((s, i, arr) => (i ? (s.label && arr[i - 1].label ? '<i class="fgap" aria-hidden="true"></i>' : '<i class="farr" aria-hidden="true"></i>') : '') + box(s)).join('');
    const branch = (t, a, cls) => (a || []).length ? `<div class="fcol ${cls}"><p class="fhead">${esc(t)}</p>${seq(a)}</div>` : '';
    const two = (fl.accept || []).length && (fl.decline || []).length;
    return `<div class="flow"><p class="ftitle">${esc(fl.title || '服務流程')}</p>${seq(fl.start)}` +
      (two || (fl.accept || []).length || (fl.decline || []).length ? `<i class="farr" aria-hidden="true"></i>${two ? '<div class="fsplit" aria-hidden="true"></div>' : ''}<div class="fcols">${branch(fl.accept_title || '滿意初稿', fl.accept, 'yes')}${branch(fl.decline_title || '不滿意初稿', fl.decline, 'no')}</div>` : '') +
      (fl.note ? `<p class="fnote">${esc(fl.note)}</p>` : '') + `</div>`;
  }

  function card(site, f) {
    return `<h3>${esc(f.name)}</h3>` +
      (f.price ? `<div class="big num">${esc(f.price)}<small style="font-size:18px"> ${esc(f.suffix)}</small></div>` : `<div class="big ask">${esc(L(site, 'ask_price', '依需求報價'))}</div>`) +
      (f.desc ? `<p class="desc">${esc(f.desc)}</p>` : '') +
      ((f.rows || []).length ? `<ul>${f.rows.map(r => `<li><span>${esc(r.label)}</span><span>${esc(r.value)}</span></li>`).join('')}</ul>` : '') +
      ((f.extras || []).length ? `<div class="extras"><p class="xtitle">${esc(f.extras_title || '加購與追加')}</p><ul>${f.extras.map(r => `<li><span>${esc(r.label)}</span><span class="num">${esc(r.value)}</span></li>`).join('')}</ul></div>` : '') +
      (f.note ? `<p class="note">${esc(f.note)}</p>` : '') +
      flow(f.flow) +
      `<a class="btn go" href="#inquiry">${esc(L(site, 'ask_button', '詢問這項服務'))}</a>`;
  }

  function contactWays(site, ct) {
    const ways = [];
    if (ct.line) { const id = String(ct.line).replace(/[^@\w.\-]/g, ''); ways.push([L(site, 'line_label', 'LINE'), ct.line, 'https://line.me/R/ti/p/' + id]); }
    if (ct.email) ways.push([L(site, 'email_label', 'Email'), ct.email, 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(String(ct.email).replace(/[^\w@.+\-]/g, '')) + '&su=' + encodeURIComponent(L(site, 'email_subject', ''))]);
    if (ct.facebook && /^https:\/\//.test(ct.facebook)) ways.push([L(site, 'facebook_label', 'Facebook'), ct.facebook.replace(/^https:\/\/(www\.)?/, ''), ct.facebook]);
    return ways;
  }

  // 回傳 { 元素 id: 內容 HTML }
  function sections(d) {
    const site = d.site || {}, home = d.home || {}, svc = d.services || {}, wk = d.works || {}, proc = d.process || {},
      about = d.about || {}, faq = d.faq || {}, ct = d.contact || {};
    const logo = safeImg(site.logo);
    const items = svc.items || [];
    const W = works(d);
    return {
      brand: (logo ? `<img src="${esc(logo)}" alt="${esc(site.brand_name)}">` : `<span class="wm">${esc(site.brand_name)}</span>`) + (site.brand_sub ? `<small>${esc(site.brand_sub)}</small>` : ''),
      nav: navHtml(d),
      hb1: esc(L(site, 'hero_button_1', '預約諮詢')), hb2: esc(L(site, 'hero_button_2', '看作品')),
      heroSub: esc(home.sub), heroTitle: lines(home.hero_title), heroText: paras(home.hero_text),
      facts: (home.facts || []).map(f => `<div><b class="num">${esc(f.value)}</b><span>${esc(f.label)}</span></div>`).join(''),
      svcTitle: esc(L(site, 'services_title', '服務項目與價格')), svcIntro: esc(svc.intro),
      svcListTitle: esc(L(site, 'services_list_title', '全部服務')), svcListHint: esc(L(site, 'services_list_hint', '')),
      price: items[0] ? card(site, items[0]) : '',
      svcItems: items.map((s, k) => `<button type="button" data-k="${k}" aria-pressed="${k === 0}" aria-controls="price"><h3>${esc(s.name)}</h3><p>${esc(s.desc)}</p></button>`).join(''),
      svcFoot: esc(svc.footnote),
      worksTitle: esc(L(site, 'works_title', '精選作品')), worksIntro: esc(wk.intro),
      grid: W.map((w, wi) => {
        const alt = n => esc(w.title + (w.desc ? '｜' + w.desc : '') + (w.imgs.length > 1 ? '（第 ' + (n + 1) + ' 張）' : ''));
        const cdn = !!d.__cdn;
        const at = (u, n) => { const ss = srcset(u, cdn); return n
          ? `data-src="${esc(img(u, 800, cdn))}"${ss ? ` data-srcset="${esc(ss)}" sizes="${SIZES}"` : ''}`
          : `src="${esc(img(u, 800, cdn))}"${ss ? ` srcset="${esc(ss)}" sizes="${SIZES}"` : ''}`; };
        const cv = w.imgs.length
          ? w.imgs.map((u, n) => `<img ${at(u, n)} alt="${alt(n)}" decoding="async"${n ? '' : ' class="on"'}${!n && wi > 2 ? ' loading="lazy"' : ''} width="800" height="600">`).join('') +
            (w.imgs.length > 1 ? `<div class="dots" aria-hidden="true">${w.imgs.map((u, n) => `<i class="${n ? '' : 'on'}"></i>`).join('')}</div>` : '')
          : `<div class="ph">${esc(w.title)}</div>`;
        const tag = w.imgs.length ? 'button' : 'div';
        return `<figure class="w"><${tag} class="cv" ${w.imgs.length ? `type="button" data-w="${wi}" aria-label="放大檢視 ${esc(w.title)}（共 ${w.imgs.length} 張）"` : ''}>${cv}</${tag}><figcaption><div class="meta"><h3>${esc(w.title)}</h3>${w.category ? `<span>${esc(w.category)}</span>` : ''}</div>${w.desc ? `<p>${esc(w.desc)}</p>` : ''}</figcaption></figure>`;
      }).join(''),
      procTitle: esc(L(site, 'process_title', '合作流程')),
      steps: (proc.steps || []).map(s => `<li><h3>${esc(s.title)}</h3><p>${esc(s.desc)}</p></li>`).join(''),
      aboutTitle: esc(about.title), aboutLead: esc(about.lead), aboutText: paras(about.text),
      team: (about.members || []).map(m => `<div class="person"><div class="role">${esc(m.role)}</div><h3>${esc(m.name)}</h3><div class="bio">${paras(m.bio)}</div>${(m.tags || []).length ? `<p class="tl">${esc(about.tags_label || '專長')}</p><div class="tags">${m.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}</div>`).join(''),
      faqTitle: esc(L(site, 'faq_title', '常見問題')), faqIntro: esc(faq.intro),
      faq: (faq.items || []).map(q => `<details><summary>${esc(q.q)}</summary><p>${esc(q.a)}</p></details>`).join(''),
      ctTitle: esc(ct.title), ctEn: esc(ct.title_en), ctLead: esc(ct.lead), ctText: esc(ct.text), ctHours: esc(ct.hours),
      fTitle: esc(ct.form_title || '專案洽詢表單'), fTitleEn: esc(ct.form_title_en),
      fService: `<option value="">請選擇服務項目</option>` + items.map(s => `<option>${esc(s.name)}</option>`).join('') + `<option>其他</option>`,
      fBudget: (ct.budgets || []).map(b => `<label><input type="radio" name="budget" value="${esc(b)}"> ${esc(b)}</label>`).join(''),
      ways: contactWays(site, ct).map(w => `<a class="way" href="${esc(w[2])}" target="_blank" rel="noopener"><span><small>${esc(w[0])}</small><b>${esc(w[1])}</b></span><span aria-hidden="true">→</span></a>`).join(''),
      fl: esc(site.footer_left), fr: footRight(site, !!d.__built),
      fPriv: `${esc(L(site, 'form_privacy', '送出即表示您同意本事務所依'))}<a href="${privacyUrl(!!d.__built)}">${esc(L(site, 'privacy_label', '隱私權政策'))}</a>${esc(L(site, 'form_privacy_end', '處理您提供的資料，僅用於回覆洽詢。'))}`
    };
  }

  // 頁尾：隱私權政策連結與 Cookie 設定
  const privacyUrl = built => built ? '/privacy/' : 'article.html?page=privacy';
  const footRight = (site, built) => esc(site.footer_right) +
    `<span class="flinks"><a href="${privacyUrl(built)}">${esc(L(site, 'privacy_label', '隱私權政策'))}</a>` +
    `<button type="button" class="ckSet" data-cookie-settings hidden>${esc(L(site, 'cookie_label', 'Cookie 設定'))}</button></span>`;

  // 隱私權政策頁（沿用文章版型）
  function privacyPage(d, pv) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    return {
      brand: sections(d).brand, nav: navHtml(d), fl: esc(site.footer_left), fr: footRight(site, built),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><span>${esc(pv.title || '隱私權政策')}</span>`,
      aKicker: 'PRIVACY POLICY', aTitle: esc(pv.title || '隱私權政策'),
      aDate: pv.updated ? '最後更新：' + fmtDate(pv.updated) : '',
      aCover: '', aBody: md(pv.body, built), aCta: '', aMoreTitle: '', aMore: ''
    };
  }

  // 文章頁
  function article(d, p) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    const others = posts(d).filter(x => x.slug !== p.slug).slice(0, 4);
    const cover = safeImg(p.cover);
    const coverSrc = cover ? (built && !/^(https:|\/)/.test(cover) ? img(cover, 1600, true) : cover) : '';
    return {
      brand: sections(d).brand, nav: navHtml(d), fl: esc(site.footer_left), fr: footRight(site, built),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><span>${esc(L(site, 'articles_label', '文章專欄'))}</span>`,
      aKicker: esc(L(site, 'articles_label', '文章專欄')),
      aTitle: esc(p.title), aDate: fmtDate(p.date),
      aCover: coverSrc ? `<img src="${esc(coverSrc)}" alt="${esc(p.title)}">` : '',
      aBody: md(p.body, built),
      aCta: `<h2>${esc(L(site, 'article_cta_title', '想為你的品牌打造專屬視覺？'))}</h2><p>${esc(L(site, 'article_cta_text', ''))}</p><a class="btn solid" href="${esc(base + '#inquiry')}">${esc(L(site, 'article_cta_button', '專案洽詢'))}</a>`,
      aMoreTitle: esc(L(site, 'more_articles', '更多文章')),
      aMore: others.map(x => `<li><a href="${esc(postUrl(x.slug, built))}"><time>${fmtDate(x.date)}</time><span>${esc(x.title)}</span></a></li>`).join('')
    };
  }

  const api = { article, privacyPage, privacyUrl, md, posts, postUrl, fmtDate, navHtml, esc, safeImg, img, L, works, card, sections, NAMES: ['site', 'home', 'services', 'works', 'process', 'about', 'faq', 'contact', 'posts'] };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.RENDER = api;
})(typeof window !== 'undefined' ? window : globalThis);
