/* 把內容檔（content/*.json）轉成網頁 HTML。
   瀏覽器和發布時的 build.js 共用同一份，確保兩邊內容一致。 */
(function (root) {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const safeImg = u => { u = String(u || '').trim(); return /^(https:\/\/|\/(?!\/)|images\/)/.test(u) ? u : ''; };
  // 發布後圖片經 Cloudflare 圖片縮圖（/cdn-cgi/image/）自動縮小並轉成 WebP/AVIF
  const img = (u, w, cdn) => (!cdn || /^https:/.test(u)) ? u : `/cdn-cgi/image/width=${w},quality=78,format=auto/${String(u).replace(/^\/+/, '')}`;
  const srcset = (u, cdn, ws = [400, 800, 1200]) => cdn ? ws.map(w => `${img(u, w, cdn)} ${w}w`).join(', ') : '';
  const HERO_W = [640, 960, 1280, 1600];
  // 首頁大圖統一裁成 16:10：每張輪播圖的像素面積一樣，換圖時瀏覽器不會把下一張當成新的「最大內容」而拖慢 LCP 分數
  const heroImg = (u, w, cdn) => (!cdn || /^https:/.test(u)) ? u : `/cdn-cgi/image/width=${w},height=${Math.round(w * 10 / 16)},fit=cover,quality=78,format=auto/${String(u).replace(/^\/+/, '')}`;
  const SIZES = '(max-width:700px) 50vw, (max-width:1000px) 33vw, 240px'; // 首頁精選作品：手機 2 欄、平板 3 欄、桌機 5 欄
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
          `<ul class="ddList" id="dd${i}"><li><a href="${esc(articlesIndexUrl(built))}">${esc(L(site, 'all_articles', '全部文章'))} →</a></li>${list.map(p => `<li><a href="${esc(postUrl(p.slug, built))}">${esc(p.title)}</a></li>`).join('')}</ul></div>`;
      }
      if (t === 'works_page') return `<a href="${esc(built ? '/works/' : (base || '') + 'article.html?page=works')}">${esc(n.label)}</a>`;
      return `<a href="${esc(base + '#' + t)}">${esc(n.label)}</a>`;
    }).join('');
  }

  // 手機底部固定按鈕：LINE 諮詢／看價格（每頁共用，電腦版不顯示）
  function mbarHtml(d) {
    const site = d.site || {}, id = String((d.contact || {}).line || '').replace(/[^@\w.\-]/g, '');
    return (id ? `<a class="mline" href="https://line.me/R/ti/p/${id}" target="_blank" rel="noopener">${esc(L(site, 'bar_line', 'LINE 諮詢'))}</a>` : '') +
      `<a href="${esc((d.__base || '') + '#services')}">${esc(L(site, 'bar_price', '看價格'))}</a>`;
  }

  function works(d) {
    return ((d.works || {}).items || []).map((w, i) => ({
      title: w.title || '', desc: w.desc || '', category: w.category || '',
      slug: /^[a-z0-9-]+$/.test(w.slug || '') ? w.slug : 'work-' + (i + 1),
      service_page: w.service_page || '', seo_description: w.seo_description || '', seo_title: w.seo_title || '', hide_home: !!w.hide_home,
      alts: (w.images || []).map((g, n) => String((g && typeof g === 'object' && g.alt) || (Array.isArray(w.alts) && w.alts[n]) || '').trim()), related_posts: Array.isArray(w.related_posts) ? w.related_posts : [], body: w.body || '',
      imgs: (w.images || []).map(g => safeImg(typeof g === 'string' ? g : g && g.image)).filter(Boolean)
    }));
  }

  // 服務流程圖（服務地圖）：2026-12 起網站不顯示（使用者覺得太冗長），保留函式與後台資料以便日後恢復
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

  const pageUrl = (slug, built) => built ? `/${slug}/` : `article.html?page=svc&p=${encodeURIComponent(slug)}`;
  const pages = d => (Array.isArray(d.pages) ? d.pages : []).filter(p => p && p.slug && !p.draft).sort((a, b) => (a.order || 99) - (b.order || 99));

  const workUrl = (slug, built) => built ? `/works/${slug}/` : `article.html?page=work&p=${encodeURIComponent(slug)}`;
  const worksIndexUrl = built => built ? '/#works' : 'index.html#works';
  const workAlt = (w, n, site) => (w.alts && w.alts[n]) || `${w.title}作品${w.imgs.length > 1 ? ' ' + (n + 1) : ''}${w.desc ? '：' + w.desc : ''}｜${site.brand_sub || site.brand_name || ''}`;

  // 專案作品（content/projects/*.json，後台「專案作品」）：一個品牌一頁，網址 /works/作品類別代稱/專案代稱/
  const projects = d => (Array.isArray(d.projects) ? d.projects : []).filter(p => p && p.title && /^[a-z0-9-]+$/.test(p.slug || '') && /^[a-z0-9-]+$/.test(p.work || '') && !p.draft)
    .map(p => ({ ...p, imgs: (p.images || []).map(g => safeImg(typeof g === 'string' ? g : g && g.image)).filter(Boolean), alts: Array.isArray(p.alts) ? p.alts : [] }))
    .filter(p => p.imgs.length)
    .sort((a, b) => (a.order || 99) - (b.order || 99) || String(b.date || '').localeCompare(String(a.date || '')));
  const projectUrl = (p, built) => built ? `/works/${p.work}/${p.slug}/` : `article.html?page=project&p=${encodeURIComponent(p.slug)}`;
  const projectOf = (d, u) => projects(d).find(p => p.imgs.includes(u));
  const workTitle = (d, slug) => (works(d).find(w => w.slug === slug) || {}).title || '作品';
  // 建置後的頁面在子目錄（/works/類別/專案/），圖片一律用 / 開頭的絕對路徑
  const bsrc = (u, w, built, cdn) => !built || /^https:/.test(u) ? u : cdn ? img(u, w, true) : '/' + String(u).replace(/^\/+/, '');
  const pDate = s => { const m = String(s || '').match(/^(\d{4})(?:-(\d{2}))?/); return m ? m[1] + (m[2] ? '.' + m[2] : '') : ''; };
  function pcards(d, list, built) {
    const site = d.site || {};
    return list.length ? `<ul class="pcards">${list.map(p => { const ss = srcset(p.imgs[0], built && !!d.__cdn, [400, 600, 800]);
      return `<li><a href="${esc(projectUrl(p, built))}"><span class="pimg"><img src="${esc(bsrc(p.imgs[0], 600, built, !!d.__cdn))}"${ss ? ` srcset="${esc(ss)}" sizes="(max-width:620px) 100vw, (max-width:900px) 50vw, 360px"` : ''} alt="${esc(p.alts[0] || p.title)}" width="600" height="450" loading="lazy" decoding="async"></span>` +
        `<span class="prow"><span class="pt">${esc(p.title)}</span><span class="pc">${esc(workTitle(d, p.work))}</span></span>` +
        `<span class="prow sub"><span>${esc(p.industry || '')}</span><span class="num">${esc(pDate(p.date))}</span></span></a></li>`; }).join('')}</ul>` : '';
  }

  // 專案作品頁
  function projectPage(d, p) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built, cdn = built && !!d.__cdn;
    const wt = workTitle(d, p.work);
    const svcPg = pages(d).find(x => x.slug === p.service_page);
    const indPg = pages(d).find(x => x.slug === p.industry_page);
    const more = projects(d).filter(x => x.slug !== p.slug).sort((a, b) => (a.work === p.work ? 0 : 1) - (b.work === p.work ? 0 : 1)).slice(0, 6);
    const info = [['品牌名稱', p.client || p.title], ['設計項目', p.scope], ['產業', p.industry], ['年份', pDate(p.date)]].filter(r => r[1]);
    const pic = (u, n) => { const ss = srcset(u, cdn, [800, 1200, 1600]);
      return `<figure><img src="${esc(bsrc(u, 1600, built, cdn))}"${ss ? ` srcset="${esc(ss)}" sizes="(max-width:1000px) 100vw, 960px"` : ''} alt="${esc(p.alts[n] || p.title + ' ' + (n + 1))}" width="1600" height="1067" loading="${n < 1 ? 'eager' : 'lazy'}"${n ? '' : ' fetchpriority="high"'} decoding="async"></figure>`; };
    return {
      brand: sections(d).brand, nav: navHtml(d), mbar: mbarHtml(d), fl: esc(site.footer_left), fr: footRight(site, built, pages(d)),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><a href="${esc(worksIndexUrl(built))}">${esc(L(site, 'works_index_label', '作品'))}</a><span aria-hidden="true">／</span><a href="${esc(workUrl(p.work, built))}">${esc(wt)}</a><span aria-hidden="true">／</span><span>${esc(p.title)}</span>`,
      aKicker: esc(wt), aTitle: esc(p.title), aDate: '', aCover: '',
      aBody: `<div class="pinfo"><h2>專案內容</h2><dl>${info.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>` +
        (p.story ? `<h2>品牌由來</h2>${md(p.story, built)}` : '') +
        (p.concept ? `<h2>${esc(p.concept_title || '設計理念')}</h2>${md(p.concept, built)}` : '') +
        `<div class="pgal">${p.imgs.map(pic).join('')}</div>` +
        (svcPg ? `<p class="slink"><a href="${esc(pageUrl(svcPg.slug, built))}">${esc(svcPg.title)}：服務內容、費用與流程 →</a></p>` : '') +
        (indPg ? `<p class="slink"><a href="${esc(pageUrl(indPg.slug, built))}">${esc(indPg.h1 || indPg.title)} →</a></p>` : '') +
        (more.length ? `<h2 class="pmoreh">更多作品</h2>${pcards(d, more, built)}` : ''),
      aCta: `<h2>${esc(L(site, 'article_cta_title', '想為你的品牌打造專屬視覺？'))}</h2><p>${esc(L(site, 'article_cta_text', ''))}</p><a class="btn solid" href="${esc(base + '#inquiry')}">${esc(L(site, 'article_cta_button', '專案洽詢'))}</a>`,
      aMoreTitle: esc(L(site, 'more_reading', '延伸閱讀')),
      aMore: [svcPg, indPg].filter(Boolean).map(x => `<li><a href="${esc(pageUrl(x.slug, built))}"><time>${x.kind === 'industry' ? '產業' : '服務'}</time><span>${esc(x.h1 || x.title)}</span></a></li>`).join('') +
        `<li><a href="${esc(workUrl(p.work, built))}"><time>作品</time><span>${esc(wt)}</span></a></li>`
    };
  }

  function card(site, f, built, pgs) {
    return `<h3>${esc(f.name)}</h3>` +
      (f.price ? `<div class="big num">${esc(f.price)}<small style="font-size:18px"> ${esc(f.suffix)}</small></div>` : `<div class="big ask">${esc(L(site, 'ask_price', '依需求報價'))}</div>`) +
      (f.desc ? `<p class="desc">${esc(f.desc)}</p>` : '') +
      ((f.rows || []).length ? `<ul>${f.rows.map(r => `<li><span>${esc(r.label)}</span><span>${esc(r.value)}</span></li>`).join('')}</ul>` : '') +
      ((f.extras || []).length ? `<div class="extras"><p class="xtitle">${esc(f.extras_title || '加購與追加')}</p><ul>${f.extras.map(r => `<li><span>${esc(r.label)}</span><span class="num">${esc(r.value)}</span></li>`).join('')}</ul></div>` : '') +
      (f.note ? `<p class="note">${esc(f.note)}</p>` : '') +
      (() => { const pg = (pgs || []).find(p => p.service === f.name); return pg ? `<a class="more" href="${esc(pageUrl(pg.slug, built))}">${esc(L(site, 'service_more', '看完整介紹與作品'))}<span aria-hidden="true"> →</span></a>` : ''; })() +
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
      nav: navHtml(d), mbar: mbarHtml(d),
      hb1: esc(L(site, 'hero_button_1', '預約諮詢')), hb2: esc(L(site, 'hero_button_2', '看作品')),
      // 首頁大圖輪播：後台「首頁大圖輪播」，沒填就用各作品類別的第一張
      heroSlides: (() => {
        const list = ((home.hero_images || []).map(x => typeof x === 'string' ? x : (x && x.image)).filter(Boolean).length
          ? (home.hero_images || []).map(x => typeof x === 'string' ? x : (x && x.image))
          : W.map(w => w.imgs[0])).map(safeImg).filter(Boolean);
        const cdn = !!d.__cdn;
        // 依螢幕寬度載入合適尺寸（手機不必下載 1600px 大圖）；第一張立即載入，其餘輪播到才載入
        return list.map((u, n) => { const ss = cdn ? HERO_W.map(w => `${heroImg(u, w, cdn)} ${w}w`).join(', ') : ''; const a = n ? 'data-' : '';
          return `<img ${a}src="${esc(heroImg(u, 1600, cdn))}"${ss ? ` ${a}srcset="${esc(ss)}" sizes="100vw"` : ''} alt="" ${n ? '' : 'class="on" fetchpriority="high" '}decoding="async">`; }).join('');
      })(),
      heroSub: esc(home.sub), heroTitle: lines(home.hero_title), heroText: paras(home.hero_text),
      facts: (home.facts || []).map(f => `<div><b class="num">${esc(f.value)}</b><span>${esc(f.label)}</span></div>`).join(''),
      svcTitle: esc(L(site, 'services_title', '服務項目與價格')), svcIntro: esc(svc.intro),
      svcListTitle: esc(L(site, 'services_list_title', '全部服務')), svcListHint: esc(L(site, 'services_list_hint', '')),
      price: items[0] ? card(site, items[0], !!d.__built, pages(d)) : '',
      svcItems: items.map((s, k) => `<button type="button" data-k="${k}" aria-pressed="${k === 0}" aria-controls="price"><h3><span>${esc(s.name)}${k === 0 ? '<span class="hot">主打</span>' : ''}</span>${s.price ? `<span class="sp num">${esc(s.price)}${s.suffix ? ' ' + esc(s.suffix) : ''}</span>` : ''}</h3><p class="ds">${esc(s.desc)}</p><p class="cur">目前顯示中</p></button>`).join('') + (svc.ext_title ? `<div class="ext"><h3>${esc(svc.ext_title)}</h3><p>${esc(svc.ext_text)}</p></div>` : ''),
      svcFoot: esc(svc.footnote),
      svcLinks: (svc.links || []).filter(l => l && l.label && /^(\/|#)/.test(l.url || '')).map(l => `<a href="${esc(l.url)}">${esc(l.label)}</a>`).join(''),
      fBudgetHint: esc(ct.budget_hint),
      worksTitle: esc(L(site, 'works_title', '精選作品')), worksIntro: esc(wk.intro),
      grid: W.map((w, wi) => {
        if (w.hide_home) return '';
        const alt = n => esc(workAlt(w, n, site));
        const cdn = !!d.__cdn;
        const at = (u, n) => { const ss = srcset(u, cdn); return n
          ? `data-src="${esc(img(u, 800, cdn))}"${ss ? ` data-srcset="${esc(ss)}" sizes="${SIZES}"` : ''}`
          : `src="${esc(img(u, 800, cdn))}"${ss ? ` srcset="${esc(ss)}" sizes="${SIZES}"` : ''}`; };
        const cv = w.imgs.length
          ? w.imgs.map((u, n) => `<img ${at(u, n)} alt="${alt(n)}" decoding="async"${n ? '' : ' class="on" loading="lazy"'} width="800" height="600">`).join('') +
            (w.imgs.length > 1 ? `<div class="dots" aria-hidden="true">${w.imgs.map((u, n) => `<i class="${n ? '' : 'on'}"></i>`).join('')}</div>` : '')
          : `<div class="ph">${esc(w.title)}</div>`;
        const tag = w.imgs.length ? 'button' : 'div';
        return `<figure class="w"><${tag} class="cv" ${w.imgs.length ? `type="button" data-w="${wi}" aria-label="放大檢視 ${esc(w.title)}（共 ${w.imgs.length} 張）"` : ''}>${cv}</${tag}><figcaption><div class="meta"><h3><a href="${esc(workUrl(w.slug, !!d.__built))}">${esc(w.title)}</a></h3>${w.category ? `<span>${esc(w.category)}</span>` : ''}</div>${w.desc ? `<p>${esc(w.desc)}</p>` : ''}</figcaption></figure>`;
      }).join(''),
      procTitle: esc(L(site, 'process_title', '合作流程')),
      steps: (proc.steps || []).map(s => `<li><h3>${esc(s.title)}</h3><p>${esc(s.desc)}</p></li>`).join(''),
      aboutTitle: esc(about.title), aboutLead: esc(about.lead), aboutText: paras(about.text),
      team: (about.members || []).map(m => { const ph = safeImg(m.photo); const cdn = !!d.__cdn;
        return `<div class="person${ph ? ' hasPhoto' : ''}"><div class="ptext"><div class="role">${esc(m.role)}</div><h3>${esc(m.name)}</h3><div class="bio">${paras(m.bio)}</div>${(m.tags || []).length ? `<p class="tl">${esc(about.tags_label || '專長')}</p><div class="tags">${m.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}</div>` +
          (ph ? `<figure class="pphoto"><img src="${esc(img(ph, 600, cdn))}"${cdn ? ` srcset="${esc(srcset(ph, cdn, [300, 450, 600]))}" sizes="(max-width:700px) 200px, 240px"` : ''} alt="${esc(m.photo_alt || m.name)}" width="600" height="750" loading="lazy" decoding="async"></figure>` : '') + `</div>`; }).join(''),
      faqTitle: esc(L(site, 'faq_title', '常見問題')), faqIntro: esc(faq.intro),
      faq: (faq.items || []).map(q => `<details><summary>${esc(q.q)}</summary><p>${esc(q.a)}</p></details>`).join(''),
      ctTitle: esc(ct.title), ctEn: esc(ct.title_en), ctLead: esc(ct.lead), ctText: esc(ct.text), ctHours: esc(ct.hours), fReply: esc(ct.reply_note),
      fTitle: esc(ct.form_title || '專案洽詢表單'), fTitleEn: esc(ct.form_title_en),
      fIndustry: `<option value="">請選擇產業別</option>` + (ct.industries || []).map(x => `<option>${esc(x)}</option>`).join(''),
      fCallTime: `<option value="">不指定</option>` + (ct.call_times || []).map(x => `<option>${esc(x)}</option>`).join(''),
      fDirection: (ct.directions || []).map(x => `<label><input type="radio" name="direction" value="${esc(x)}"> ${esc(x)}</label>`).join(''),
      fService: `<option value="">請選擇服務項目</option>` + items.map(s => `<option>${esc(s.name)}</option>`).join('') + (svc.ext_title ? `<option>${esc(svc.ext_title)}</option>` : '') + `<option>其他</option>`,
      fBudget: (ct.budgets || []).map(b => `<label><input type="radio" name="budget" value="${esc(b)}"> ${esc(b)}</label>`).join(''),
      ways: contactWays(site, ct).map(w => `<a class="way" href="${esc(w[2])}" target="_blank" rel="noopener"><span><small>${esc(w[0])}</small><b>${esc(w[1])}</b></span><span aria-hidden="true">→</span></a>`).join(''),
      fl: esc(site.footer_left), fr: footRight(site, !!d.__built, pages(d)),
      fPriv: `${esc(L(site, 'form_privacy', '送出即表示您同意本事務所依'))}<a href="${privacyUrl(!!d.__built)}">${esc(L(site, 'privacy_label', '隱私權政策'))}</a>${esc(L(site, 'form_privacy_end', '處理您提供的資料，僅用於回覆洽詢。'))}`
    };
  }

  // 頁尾：只放隱私權政策與 Cookie 設定（服務與產業頁的連結放在各頁內文與延伸閱讀，頁尾保持簡潔）
  const privacyUrl = built => built ? '/privacy/' : 'article.html?page=privacy';
  const footRight = (site, built, pgs) => esc(site.footer_right) +
    `<span class="flinks">${[['Instagram', site.instagram], ['Threads', site.threads]].filter(x => /^https:\/\//.test(x[1] || '')).map(x => `<a href="${esc(x[1])}" target="_blank" rel="noopener me">${x[0]}</a>`).join('')}<a href="${privacyUrl(built)}">${esc(L(site, 'privacy_label', '隱私權政策'))}</a>` +
    `<button type="button" class="ckSet" data-cookie-settings hidden>${esc(L(site, 'cookie_label', 'Cookie 設定'))}</button></span>`;

  // 隱私權政策頁（沿用文章版型）
  function privacyPage(d, pv) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    return {
      brand: sections(d).brand, nav: navHtml(d), mbar: mbarHtml(d), fl: esc(site.footer_left), fr: footRight(site, built, pages(d)),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><span>${esc(pv.title || '隱私權政策')}</span>`,
      aKicker: 'PRIVACY POLICY', aTitle: esc(pv.title || '隱私權政策'),
      aDate: pv.updated ? '最後更新：' + fmtDate(pv.updated) : '',
      aCover: '', aBody: md(pv.body, built), aCta: '', aMoreTitle: '', aMore: ''
    };
  }

  // 服務專頁（LOGO 設計、名片設計…）沿用文章版型
  function svcPage(d, pg) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    const svc = (((d.services || {}).items) || []).find(s => s.name === pg.service) || {};
    const ws = works(d).filter(w => pg.works_category && w.category === pg.works_category);
    const pics = [].concat(...ws.map(w => w.imgs.map((u, n) => [u, workAlt(w, n, site)]))).slice(0, 6);
    const caseLinks = ws.map(w => `<p class="slink"><a href="${esc(workUrl(w.slug, built))}">${esc(L(site, 'see_works', '看完整作品'))}：${esc(w.title)}（${w.imgs.length} 張）→</a></p>`).join('');
    // 產業專頁等可自訂重點資訊（facts），沒填才用對應服務的價格與規格
    const facts = (Array.isArray(pg.facts) && pg.facts.some(f => f && f.label && f.value))
      ? pg.facts.filter(f => f && f.label && f.value).map(f => [f.label, f.value])
      : (svc.price ? [[ '費用', svc.price + (svc.suffix ? ' ' + svc.suffix : '') ]] : [['費用', L(site, 'ask_price', '依需求報價')]]).concat((svc.rows || []).map(r => [r.label, r.value]));
    const faq = (pg.faq || []).filter(f => f && f.q && f.a);
    const others = pages(d).filter(p => p.slug !== pg.slug);
    const rel = (pg.related_posts || []).map(s => posts(d).find(p => p.slug === s)).filter(Boolean);
    return {
      brand: sections(d).brand, nav: navHtml(d), mbar: mbarHtml(d), fl: esc(site.footer_left), fr: footRight(site, built, pages(d)),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><a href="${esc((base || './') + '#services')}">${esc(L(site, 'services_title', '服務項目'))}</a><span aria-hidden="true">／</span><span>${esc(pg.title)}</span>`,
      aKicker: esc(pg.kicker || ''), aTitle: esc(pg.h1 || pg.title), aDate: '',
      // 服務專頁作品圖：依螢幕寬度載入合適尺寸；第一張優先載入（通常是最大內容 LCP）
      aCover: pics.length ? `<div class="sgal">${pics.map(([u, t], i) => { const cdn = built && !!d.__cdn; const ss = srcset(u, cdn, [320, 480, 800]);
        return `<img src="${esc(built ? img(u, 800, cdn) : u)}"${ss ? ` srcset="${esc(ss)}" sizes="(max-width:520px) 50vw, (max-width:760px) 33vw, 250px"` : ''} alt="${esc(t)}" width="800" height="800" loading="${i < 3 ? 'eager' : 'lazy'}"${i ? '' : ' fetchpriority="high"'} decoding="async">`; }).join('')}</div>` : '',
      aBody: (pg.intro ? `<p class="lead">${esc(pg.intro)}</p>` : '') +
        `<dl class="sfacts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` + caseLinks +
        md(pg.body, built) +
        (faq.length ? `<h2>${esc(L(site, 'faq_title', '常見問題'))}</h2><div class="sfaq">${faq.map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div>` : ''),
      aCta: `<h2>${esc(pg.cta_title || L(site, 'article_cta_title', '想為你的品牌打造專屬視覺？'))}</h2><p>${esc(pg.cta_text || L(site, 'article_cta_text', ''))}</p><a class="btn solid" href="${esc(base + '#inquiry')}">${esc(L(site, 'article_cta_button', '專案洽詢'))}</a>`,
      aMoreTitle: esc(L(site, 'more_reading', '延伸閱讀')),
      aMore: others.map(p => `<li><a href="${esc(pageUrl(p.slug, built))}"><time>${p.kind === 'industry' ? '產業' : '服務'}</time><span>${esc(p.title)}</span></a></li>`).join('') +
        ws.map(w => `<li><a href="${esc(workUrl(w.slug, built))}"><time>作品</time><span>${esc(w.title)}</span></a></li>`).join('') +
        rel.map(x => `<li><a href="${esc(postUrl(x.slug, built))}"><time>${fmtDate(x.date)}</time><span>${esc(x.title)}</span></a></li>`).join('')
    };
  }

  // 作品案例頁（/works/網址代稱/）
  function workPage(d, w) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    const W = works(d), i = W.findIndex(x => x.slug === w.slug);
    const svcPg = pages(d).find(p => p.slug === w.service_page);
    const rel = (w.related_posts || []).map(s => posts(d).find(p => p.slug === s)).filter(Boolean);
    const others = W.filter(x => x.slug !== w.slug && x.imgs.length);
    const pic = (u, n) => { const ss = srcset(u, built && !!d.__cdn); return `<figure><img src="${esc(bsrc(u, 800, built, !!d.__cdn))}"${ss ? ` srcset="${esc(ss)}" sizes="(max-width:760px) 100vw, 760px"` : ''} alt="${esc(workAlt(w, n, site))}" width="800" height="600" loading="${n < 2 ? 'eager' : 'lazy'}" decoding="async"></figure>`; };
    return {
      brand: sections(d).brand, nav: navHtml(d), mbar: mbarHtml(d), fl: esc(site.footer_left), fr: footRight(site, built, pages(d)),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><a href="${esc(worksIndexUrl(built))}">${esc(L(site, 'works_index_label', '作品'))}</a><span aria-hidden="true">／</span><span>${esc(w.title)}</span>`,
      aKicker: esc(w.category || 'WORKS'), aTitle: esc(w.title + (/作品/.test(w.title) ? '' : '作品')), aDate: '',
      aCover: '',
      aBody: (w.desc ? `<p class="lead">${esc(w.desc)}</p>` : '') +
        `<p class="wmeta">${esc(site.brand_sub || site.brand_name || '')}・${esc(w.category || w.title)}・共 ${w.imgs.length} 張作品圖</p>` +
        (projects(d).some(p => p.work === w.slug) ? `<h2>專案作品</h2>${pcards(d, projects(d).filter(p => p.work === w.slug), built)}<h2>全部作品圖</h2>` : '') +
        `<div class="wgal">${w.imgs.map(pic).join('')}</div>` +
        md(w.body, built) +
        (svcPg ? `<p class="slink"><a href="${esc(pageUrl(svcPg.slug, built))}">${esc(svcPg.title)}：服務內容、費用與流程 →</a></p>` : `<p class="slink"><a href="${esc((base || './') + '#services')}">${esc(L(site, 'services_title', '服務項目與價格'))} →</a></p>`),
      aCta: `<h2>${esc(L(site, 'article_cta_title', '想為你的品牌打造專屬視覺？'))}</h2><p>${esc(L(site, 'article_cta_text', ''))}</p><a class="btn solid" href="${esc(base + '#inquiry')}">${esc(L(site, 'article_cta_button', '專案洽詢'))}</a>`,
      aMoreTitle: esc(L(site, 'more_reading', '延伸閱讀')),
      aMore: (svcPg ? `<li><a href="${esc(pageUrl(svcPg.slug, built))}"><time>服務</time><span>${esc(svcPg.title)}</span></a></li>` : '') +
        rel.map(x => `<li><a href="${esc(postUrl(x.slug, built))}"><time>${fmtDate(x.date)}</time><span>${esc(x.title)}</span></a></li>`).join('') +
        others.map(x => `<li><a href="${esc(workUrl(x.slug, built))}"><time>作品</time><span>${esc(x.title)}</span></a></li>`).join('')
    };
  }

  // 文章專欄總覽（/articles/）
  const articlesIndexUrl = built => built ? '/articles/' : 'article.html?page=articles';
  function articlesIndex(d) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    return {
      brand: sections(d).brand, nav: navHtml(d), mbar: mbarHtml(d), fl: esc(site.footer_left), fr: footRight(site, built, pages(d)),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><span>${esc(L(site, 'articles_label', '文章專欄'))}</span>`,
      aKicker: 'JOURNAL', aTitle: esc(L(site, 'articles_label', '文章專欄')), aDate: '', aCover: '',
      aBody: `<p class="lead">${esc(L(site, 'articles_intro', 'LOGO 設計、商標、名片與品牌識別的實用知識，幫助你在委託設計前做好準備。'))}</p>` +
        `<ul class="alist">${posts(d).map(p => `<li><a href="${esc(postUrl(p.slug, built))}"><time>${fmtDate(p.date)}</time><span class="at">${esc(p.title)}</span>${p.description ? `<span class="ad">${esc(p.description)}</span>` : ''}</a></li>`).join('')}</ul>`,
      aCta: `<h2>${esc(L(site, 'article_cta_title', '想為你的品牌打造專屬視覺？'))}</h2><p>${esc(L(site, 'article_cta_text', ''))}</p><a class="btn solid" href="${esc(base + '#inquiry')}">${esc(L(site, 'article_cta_button', '專案洽詢'))}</a>`,
      aMoreTitle: esc(L(site, 'services_title', '服務項目')),
      aMore: pages(d).map(p => `<li><a href="${esc(pageUrl(p.slug, built))}"><time>${p.kind === 'industry' ? '產業' : '服務'}</time><span>${esc(p.title)}</span></a></li>`).join('') +
        `<li><a href="${esc(worksIndexUrl(built))}"><time>作品</time><span>${esc(L(site, 'works_index_label', '作品'))}</span></a></li>`
    };
  }

  // 作品集總覽（/works/）
  function worksIndex(d) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    const W = works(d).filter(w => w.imgs.length);
    return {
      brand: sections(d).brand, nav: navHtml(d), mbar: mbarHtml(d), fl: esc(site.footer_left), fr: footRight(site, built, pages(d)),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><span>${esc(L(site, 'works_index_label', '作品'))}</span>`,
      aKicker: 'WORKS', aTitle: esc(L(site, 'works_index_title', '作品集')), aDate: '', aCover: '',
      aBody: ((d.works || {}).intro ? `<p class="lead">${esc(d.works.intro)}</p>` : '') +
        (projects(d).length ? `<h2>專案作品</h2>` + works(d).map(w => { const ps = projects(d).filter(p => p.work === w.slug); return ps.length ? `<h3 class="pgh">${esc(w.title)}</h3>${pcards(d, ps, built)}` : ''; }).join('') + `<h2>作品分類</h2>` : '') +
        `<ul class="wlist">${W.map(w => `<li><a href="${esc(workUrl(w.slug, built))}"><img src="${esc(bsrc(w.imgs[0], 600, built, !!d.__cdn))}" alt="${esc(workAlt(w, 0, site))}" width="600" height="450" loading="lazy" decoding="async"><span class="wt">${esc(w.title)}</span></a></li>`).join('')}</ul>`,
      aCta: `<h2>${esc(L(site, 'article_cta_title', '想為你的品牌打造專屬視覺？'))}</h2><p>${esc(L(site, 'article_cta_text', ''))}</p><a class="btn solid" href="${esc(base + '#inquiry')}">${esc(L(site, 'article_cta_button', '專案洽詢'))}</a>`,
      aMoreTitle: esc(L(site, 'services_title', '服務項目')),
      aMore: pages(d).map(p => `<li><a href="${esc(pageUrl(p.slug, built))}"><time>${p.kind === 'industry' ? '產業' : '服務'}</time><span>${esc(p.title)}</span></a></li>`).join('')
    };
  }

  // 文章頁
  function article(d, p) {
    const site = d.site || {}, base = d.__base || '', built = !!d.__built;
    const others = posts(d).filter(x => x.slug !== p.slug).slice(0, 4);
    const cover = safeImg(p.cover);
    const coverSrc = cover ? (built && !/^(https:|\/)/.test(cover) ? img(cover, 1600, !!d.__cdn) : cover) : '';
    return {
      brand: sections(d).brand, nav: navHtml(d), mbar: mbarHtml(d), fl: esc(site.footer_left), fr: footRight(site, built, pages(d)),
      crumb: `<a href="${esc(base || './')}">首頁</a><span aria-hidden="true">／</span><a href="${esc(articlesIndexUrl(built))}">${esc(L(site, 'articles_label', '文章專欄'))}</a>`,
      aKicker: esc(L(site, 'articles_label', '文章專欄')),
      aTitle: esc(p.title), aDate: fmtDate(p.date),
      aCover: coverSrc ? `<img src="${esc(coverSrc)}" alt="${esc(p.title)}">` : '',
      aBody: md(p.body, built),
      aCta: `<h2>${esc(L(site, 'article_cta_title', '想為你的品牌打造專屬視覺？'))}</h2><p>${esc(L(site, 'article_cta_text', ''))}</p><a class="btn solid" href="${esc(base + '#inquiry')}">${esc(L(site, 'article_cta_button', '專案洽詢'))}</a>`,
      aMoreTitle: esc(L(site, 'more_articles', '更多文章')),
      aMore: others.map(x => `<li><a href="${esc(postUrl(x.slug, built))}"><time>${fmtDate(x.date)}</time><span>${esc(x.title)}</span></a></li>`).join('') +
        pages(d).map(x => `<li><a href="${esc(pageUrl(x.slug, built))}"><time>${x.kind === 'industry' ? '產業' : '服務'}</time><span>${esc(x.title)}</span></a></li>`).join('')
    };
  }

  const api = { projects, projectUrl, projectOf, projectPage, pcards, article, articlesIndex, articlesIndexUrl, privacyPage, privacyUrl, svcPage, pageUrl, pages, workPage, worksIndex, workUrl, workAlt, md, posts, postUrl, fmtDate, navHtml, esc, safeImg, img, L, works, card, sections, NAMES: ['site', 'home', 'services', 'works', 'process', 'about', 'faq', 'contact', 'posts', 'pages', 'projects'] };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.RENDER = api;
})(typeof window !== 'undefined' ? window : globalThis);
