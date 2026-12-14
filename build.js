// 發布時由 Netlify 自動執行：把 content/ 的內容直接寫進網頁，產生文章頁與 SEO 相關檔案。
// 不需要安裝任何套件。本機也可以執行：node build.js
const fs = require('fs');
const path = require('path');
const R = require('./render.js');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'dist');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
// 依檔案內容加上版本號，改了 CSS/JS 後瀏覽器一定會抓新檔，不會出現格式跑掉
const VER = {};
for (const f of ['style.css', 'render.js', 'ui.js', 'analytics.js']) VER[f] = require('crypto').createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 10);
const bust = h => h.replace(/(style\.css|render\.js|ui\.js|analytics\.js)(\?v=[^"]*)?"/g, (m, f) => `${f}?v=${VER[f]}"`);
const esc = R.esc;

// ---------- 讀取內容 ----------
const data = {};
for (const n of R.NAMES) {
  if (n === 'posts' || n === 'projects') continue;
  try { data[n] = JSON.parse(read(`content/${n}.json`)); } catch (e) { data[n] = {}; }
}
const postDir = path.join(ROOT, 'content/posts');
const fullPosts = (fs.existsSync(postDir) ? fs.readdirSync(postDir) : [])
  .filter(f => f.endsWith('.json'))
  .map(f => { try { return JSON.parse(fs.readFileSync(path.join(postDir, f), 'utf8')); } catch (e) { console.warn('文章格式錯誤：', f); return null; } })
  .filter(p => p && p.title && /^[a-z0-9-]+$/.test(p.slug || ''));
data.posts = fullPosts.map(({ body, ...rest }) => rest);
// 服務專頁（content/pages/*.json，後台「服務專頁」）
const pageDir = path.join(ROOT, 'content/pages');
const fullPages = (fs.existsSync(pageDir) ? fs.readdirSync(pageDir) : [])
  .filter(f => f.endsWith('.json'))
  .map(f => { try { return JSON.parse(fs.readFileSync(path.join(pageDir, f), 'utf8')); } catch (e) { console.warn('服務專頁格式錯誤：', f); return null; } })
  .filter(p => p && p.title && /^[a-z0-9-]+$/.test(p.slug || '') && !['articles', 'privacy', 'admin', 'images', 'content'].includes(p.slug));
data.pages = fullPages.map(({ slug, title, nav_label, service, order, draft, kind }) => ({ slug, title, nav_label, service, order, draft, kind }));
// 專案作品（content/projects/*.json，後台「專案作品」）
const projDir = path.join(ROOT, 'content/projects');
data.projects = (fs.existsSync(projDir) ? fs.readdirSync(projDir) : [])
  .filter(f => f.endsWith('.json'))
  .map(f => { try { return JSON.parse(fs.readFileSync(path.join(projDir, f), 'utf8')); } catch (e) { console.warn('專案作品格式錯誤：', f); return null; } })
  .filter(Boolean);
const livePages = R.pages(data);
const livePosts = R.posts(data);
const site = data.site, ct = data.contact;
// 發布版圖片走 Cloudflare 圖片縮圖（/cdn-cgi/image/）；預覽分支的 workers.dev 網址沒有縮圖功能，改用原圖
data.__cdn = !process.env.WORKERS_CI_BRANCH || process.env.WORKERS_CI_BRANCH === 'main';
data.__built = true; // 文章連結使用 /articles/網址代稱/

// 正式網址：後台填的「正式網址」
const base = String(site.site_url || process.env.URL || '').trim().replace(/\/+$/, '');
const abs = u => (!u ? '' : /^https:\/\//.test(u) ? u : base ? base + '/' + String(u).replace(/^\/+/, '') : '');
const siteName = site.brand_sub || site.brand_name || '';
// Google 搜尋結果的主標：品牌名稱一律放最前面
const brand = site.seo_brand || [site.brand_name, site.brand_sub].filter(Boolean).join(' ');
const T = s => (s ? `${brand}｜${s}` : brand);
// 後台填的完整搜尋標題：已含品牌名（SANSÉ）就照填，否則自動在前面加品牌
const TT = (custom, fallback) => { const c = String(custom || '').trim(); return c ? (/SANSÉ/.test(c) ? c : T(c)) : T(fallback); };
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');
let privacy = {};
try { privacy = JSON.parse(read('content/privacy.json')); } catch (e) {}

// ---------- 共用工具 ----------
function fill(html, sec) {
  for (const id in sec) {
    const re = new RegExp(`(<([a-z0-9]+)\\b[^>]*\\bid="${id}"[^>]*>)(</\\2>)`);
    if (!re.test(html)) { console.warn('找不到區塊：', id); continue; }
    html = html.replace(re, (m, open, tag, close) => open + sec[id] + close);
  }
  return html.replace('<html lang="zh-Hant-TW">', `<html lang="zh-Hant-TW" data-built${data.__cdn ? ' data-cdn' : ''}>`);
}
function headTags({ title, desc, url, image, type, ld, home }) {
  const h = [];
  if (url) h.push(`<link rel="canonical" href="${esc(url)}">`, `<meta property="og:url" content="${esc(url)}">`);
  h.push(
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:locale" content="zh_TW">`,
    `<meta property="og:site_name" content="${esc(brand)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    `<meta name="robots" content="index,follow,max-image-preview:large">`
  );
  if (image) {
    h.push(`<meta property="og:image" content="${esc(image)}">`, `<meta property="og:image:alt" content="${esc(title)}">`, `<meta name="twitter:image" content="${esc(image)}">`);
    if (/\/images\/share\.jpg$/.test(image)) h.push(`<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`);
  }
  if (home) {
    const gsc = String(site.google_verification || '').replace(/.*content="([^"]+)".*/, '$1').trim();
    if (gsc) h.push(`<meta name="google-site-verification" content="${esc(gsc)}">`);
  }
  const ga = String(site.ga4_id || '').trim().toUpperCase();
  // GA4：實際載入與事件追蹤在 analytics.js（含 Cookie 告知與拒絕選項）
  if (/^G-[A-Z0-9]+$/.test(ga)) h.push(`<link rel="preconnect" href="https://www.googletagmanager.com">`,
    `<script>window.SANSE_GA=${json(ga)};window.SANSE_PRIVACY=${json({ url: '/privacy/', text: privacy.banner_text, link: privacy.banner_link, accept: privacy.banner_accept, decline: privacy.banner_decline })};</script>`);
  if (ld && ld.length) h.push(`<script type="application/ld+json">${json(ld)}</script>`);
  return h.join('\n');
}
const setTitle = (html, title, desc) => html
  .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
  .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`);

const works = R.works(data);
const shareImg = abs(R.safeImg(site.share_image) || (works.find(w => w.imgs.length) || { imgs: [] }).imgs[0]);
const logoUrl = abs(R.safeImg(site.logo) || 'images/logo.png');
// 結構化資料：同一個商家節點（@id）在每頁共用
const orgId = base ? base + '/#organization' : undefined;
const siteId = base ? base + '/#website' : undefined;
const areaServed = [{ '@type': 'City', name: '台北市' }, { '@type': 'City', name: '新北市' }, { '@type': 'Country', name: '台灣' }];
const orgRef = { '@type': 'ProfessionalService', '@id': orgId, name: siteName, url: base ? base + '/' : undefined, logo: logoUrl || undefined, image: logoUrl || undefined };
const crumbs = list => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: list.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item: item || undefined })) });

// ---------- 首頁 ----------
{
  data.__base = '';
  let html = bust(fill(read('index.html'), R.sections(data)));
  // 首頁第一張大圖是最大內容（LCP），在 <head> 預先載入
  {
    const m = html.match(/<div class="slides" id="heroSlides"[^>]*>\s*<img src="([^"]+)"(?: srcset="([^"]+)")?/);
    if (m) html = html.replace('</head>', `<link rel="preload" as="image" href="${m[1]}"${m[2] ? ` imagesrcset="${m[2]}" imagesizes="100vw"` : ''} fetchpriority="high">\n</head>`);
  }
  const title = site.page_title || brand;
  const desc = site.description || '';
  html = setTitle(html, title, desc);
  const price = p => { const n = String(p || '').replace(/[^\d.]/g, ''); return n ? Number(n) : null; };
  const items = data.services.items || [];
  const org = {
    '@context': 'https://schema.org', '@type': 'ProfessionalService', '@id': orgId,
    name: brand,
    alternateName: [site.brand_sub, site.brand_name].filter(Boolean),
    description: desc || undefined,
    url: base ? base + '/' : undefined,
    image: shareImg || undefined,
    logo: logoUrl || undefined,
    email: ct.email || undefined,
    address: site.city ? { '@type': 'PostalAddress', addressLocality: site.city, addressCountry: 'TW' } : undefined,
    areaServed,
    foundingDate: (data.home.facts || []).map(f => String(f.value || '')).find(v => /^(19|20)\d\d$/.test(v)) || undefined,
    openingHours: site.opening_hours || undefined,
    priceRange: (() => { const v = items.map(s => price(s.price)).filter(Boolean); return v.length ? `NT$${Math.min(...v).toLocaleString('en-US')} 起` : undefined; })(),
    knowsAbout: items.map(s => s.name),
    sameAs: [ct.facebook].filter(u => u && /^https:\/\//.test(u)),
    hasOfferCatalog: {
      '@type': 'OfferCatalog', name: '設計服務',
      itemListElement: items.map(s => {
        const o = { '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name, description: s.desc || undefined } };
        const v = price(s.price);
        if (v) o.priceSpecification = { '@type': 'PriceSpecification', priceCurrency: 'TWD', [/起/.test(s.suffix || '') ? 'minPrice' : 'price']: v };
        return o;
      })
    }
  };
  if (!org.sameAs.length) delete org.sameAs;
  const webSite = { '@context': 'https://schema.org', '@type': 'WebSite', '@id': siteId, publisher: { '@id': orgId }, name: brand, alternateName: [site.brand_sub, site.brand_name].filter(Boolean), url: base ? base + '/' : undefined, inLanguage: 'zh-Hant-TW' };
  const ld = [webSite, org];
  const faq = (data.faq.items || []).filter(q => q.q && q.a);
  if (faq.length) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(q => ({ '@type': 'Question', name: q.q, acceptedAnswer: { '@type': 'Answer', text: q.a } })) });
  html = html.replace('<!--SEO-->', headTags({ title, desc, url: base ? base + '/' : '', image: shareImg, type: 'website', ld, home: true }));
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'index.html'), html);
}

// ---------- 文章頁 ----------
const tpl = bust(read('article.html')).replace(/(href|src)="(style\.css|render\.js|ui\.js|analytics\.js|favicon\.svg|apple-touch-icon\.png)/g, '$1="/$2');
data.__base = '/';
for (const p of fullPosts.filter(p => !p.draft)) {
  const sec = R.article(data, p);
  let html = fill(tpl, sec);
  if (!sec.aCover) html = html.replace(/\s*<figure class="acover" id="aCover"><\/figure>/, '');
  html = html.replace('<a class="brand" id="brand" href="index.html"', '<a class="brand" id="brand" href="/"');
  const title = TT(p.seo_title, p.title);
  const desc = p.description || '';
  const url = base ? `${base}/articles/${p.slug}/` : '';
  const image = abs(R.safeImg(p.cover)) || shareImg;
  const ld = [
    {
      '@context': 'https://schema.org', '@type': 'BlogPosting',
      headline: p.title, description: desc || undefined, image: image || undefined,
      datePublished: p.date || undefined, dateModified: p.date || undefined,
      inLanguage: 'zh-Hant-TW', author: orgRef, publisher: orgRef,
      mainEntityOfPage: url || undefined
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: '首頁', item: base ? base + '/' : undefined },
        { '@type': 'ListItem', position: 2, name: R.L(site, 'articles_label', '文章專欄'), item: base ? base + '/articles/' : undefined },
        { '@type': 'ListItem', position: 3, name: p.title, item: url || undefined }
      ]
    }
  ];
  html = setTitle(html, title, desc).replace('<!--SEO-->', headTags({ title, desc, url, image, type: 'article', ld }));
  const dir = path.join(OUT, 'articles', p.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

// ---------- 服務專頁 ----------
for (const pg of fullPages.filter(p => !p.draft)) {
  const sec = R.svcPage(data, pg);
  let html = fill(tpl, sec)
    .replace(/\s*<p class="adate"><time id="aDate"><\/time><\/p>/, '')
    .replace('<a class="brand" id="brand" href="index.html"', '<a class="brand" id="brand" href="/"');
  if (!sec.aCover) html = html.replace(/\s*<figure class="acover" id="aCover"><\/figure>/, '');
  else html = html.replace('<figure class="acover" id="aCover">', '<figure class="acover sgalw" id="aCover">');
  const title = TT(pg.seo_title && pg.seo_title.startsWith(brand + '｜') ? pg.seo_title.slice(brand.length + 1) : pg.seo_title, pg.title);
  const desc = pg.description || '';
  const url = base ? `${base}/${pg.slug}/` : '';
  const svc = ((data.services || {}).items || []).find(s => s.name === pg.service) || {};
  const pics = R.works(data).filter(w => pg.works_category && w.category === pg.works_category).flatMap(w => w.imgs).slice(0, 6).map(abs).filter(Boolean);
  const service = {
    '@context': 'https://schema.org', '@type': 'Service',
    name: pg.title, serviceType: pg.service || pg.title, description: desc || undefined, url: url || undefined,
    provider: orgRef,
    areaServed, image: pics.length ? pics : undefined
  };
  const v = (n => n ? Number(n) : null)(String(svc.price || '').replace(/[^\d.]/g, ''));
  if (v) service.offers = { '@type': 'Offer', priceCurrency: 'TWD', price: v, priceSpecification: { '@type': 'PriceSpecification', priceCurrency: 'TWD', minPrice: v }, url: url || undefined };
  const ld = [service, {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: '首頁', item: base ? base + '/' : undefined },
      { '@type': 'ListItem', position: 2, name: R.L(site, 'services_title', '服務項目'), item: base ? base + '/#services' : undefined },
      { '@type': 'ListItem', position: 3, name: pg.title, item: url || undefined }
    ]
  }];
  const faq = (pg.faq || []).filter(f => f && f.q && f.a);
  if (faq.length) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  html = setTitle(html, title, desc).replace('<!--SEO-->', headTags({ title, desc, url, image: pics[0] || shareImg, type: 'website', ld }));
  fs.mkdirSync(path.join(OUT, pg.slug), { recursive: true });
  fs.writeFileSync(path.join(OUT, pg.slug, 'index.html'), html);
}

// ---------- 文章專欄總覽 ----------
{
  const sec = R.articlesIndex(data);
  let html = fill(tpl, sec)
    .replace(/\s*<p class="adate"><time id="aDate"><\/time><\/p>/, '')
    .replace(/\s*<figure class="acover" id="aCover"><\/figure>/, '')
    .replace('<a class="brand" id="brand" href="index.html"', '<a class="brand" id="brand" href="/"');
  const label = R.L(site, 'articles_label', '文章專欄');
  const title = T(`${label}｜LOGO 設計、商標與品牌識別知識`);
  const desc = `${siteName}${label}：LOGO 設計費用、商標註冊、名片紙材與品牌識別等實用文章，共 ${livePosts.length} 篇，幫助你在委託設計前做好準備。`;
  const url = base ? base + '/articles/' : '';
  const ld = [{ '@context': 'https://schema.org', '@type': 'Blog', name: label, description: desc, url: url || undefined, inLanguage: 'zh-Hant-TW', publisher: orgRef,
    blogPost: livePosts.map(p => ({ '@type': 'BlogPosting', headline: p.title, url: base ? `${base}/articles/${p.slug}/` : undefined, datePublished: p.date || undefined })) },
    crumbs([['首頁', base ? base + '/' : ''], [label, url]])];
  html = setTitle(html, title, desc).replace('<!--SEO-->', headTags({ title, desc, url, image: shareImg, type: 'website', ld }));
  fs.mkdirSync(path.join(OUT, 'articles'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'articles', 'index.html'), html);
}

// ---------- 作品案例頁與作品集 ----------
const liveWorks = works.filter(w => w.imgs.length);
for (const w of liveWorks) {
  const sec = R.workPage(data, w);
  let html = fill(tpl, sec)
    .replace(/\s*<p class="adate"><time id="aDate"><\/time><\/p>/, '')
    .replace(/\s*<figure class="acover" id="aCover"><\/figure>/, '')
    .replace('<a class="brand" id="brand" href="index.html"', '<a class="brand" id="brand" href="/"');
  const name = w.title + (/作品/.test(w.title) ? '' : '作品');
  const title = TT(w.seo_title, name);
  const desc = w.seo_description || `${siteName}的${w.title}作品${w.desc ? '：' + w.desc : ''}，共 ${w.imgs.length} 張。台北設計工作室，提供原創、客製化的${w.title.replace(/設計$/, '')}設計。`;
  const url = base ? `${base}/works/${w.slug}/` : '';
  const ld = [{
    '@context': 'https://schema.org', '@type': 'CollectionPage', name, description: desc, url: url || undefined,
    inLanguage: 'zh-Hant-TW', isPartOf: siteId ? { '@id': siteId } : undefined, about: w.category || undefined,
    creator: orgRef,
    mainEntity: { '@type': 'ImageGallery', name, image: w.imgs.map((u, n) => ({ '@type': 'ImageObject', contentUrl: abs(u), name: R.workAlt(w, n, site), creator: { '@type': 'Organization', '@id': orgId, name: brand }, creditText: brand, copyrightNotice: `© ${brand}` })) }
  }, crumbs([['首頁', base ? base + '/' : ''], [R.L(site, 'works_index_label', '作品集'), base ? base + '/works/' : ''], [w.title, url]])];
  html = setTitle(html, title, desc).replace('<!--SEO-->', headTags({ title, desc, url, image: abs(w.imgs[0]), type: 'website', ld }));
  fs.mkdirSync(path.join(OUT, 'works', w.slug), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'works', w.slug, 'index.html'), html);
}
{
  const sec = R.worksIndex(data);
  let html = fill(tpl, sec)
    .replace(/\s*<p class="adate"><time id="aDate"><\/time><\/p>/, '')
    .replace(/\s*<figure class="acover" id="aCover"><\/figure>/, '')
    .replace('<a class="brand" id="brand" href="index.html"', '<a class="brand" id="brand" href="/"');
  const title = T('作品集｜LOGO、名片、海報與書籍設計作品');
  const desc = `${siteName}作品集：${liveWorks.filter(w => !w.hide_home).map(w => w.title).join('、')}。台北設計工作室，每件作品皆為原創客製設計。`;
  const url = base ? base + '/works/' : '';
  const ld = [{
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: '作品集', description: desc, url: url || undefined, inLanguage: 'zh-Hant-TW',
    isPartOf: siteId ? { '@id': siteId } : undefined, creator: orgRef,
    hasPart: liveWorks.map(w => ({ '@type': 'CollectionPage', name: w.title, url: base ? `${base}/works/${w.slug}/` : undefined }))
  }, crumbs([['首頁', base ? base + '/' : ''], ['作品集', url]])];
  html = setTitle(html, title, desc).replace('<!--SEO-->', headTags({ title, desc, url, image: shareImg, type: 'website', ld }));
  fs.mkdirSync(path.join(OUT, 'works'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'works', 'index.html'), html);
}

// ---------- 專案作品頁（/works/類別/專案/） ----------
const liveProjects = R.projects(data).filter(p => works.some(w => w.slug === p.work));
for (const p of liveProjects) {
  const sec = R.projectPage(data, p);
  let html = fill(tpl, sec)
    .replace(/\s*<p class="adate"><time id="aDate"><\/time><\/p>/, '')
    .replace(/\s*<figure class="acover" id="aCover"><\/figure>/, '')
    .replace('<a class="brand" id="brand" href="index.html"', '<a class="brand" id="brand" href="/"');
  const wt = (works.find(w => w.slug === p.work) || {}).title || '作品';
  const title = TT(p.seo_title || `${p.title}｜${wt}作品｜山色設計事務所 SANSÉ`, p.title);
  const desc = p.seo_description || `${p.title}${p.scope ? '：' + p.scope : ''}。${siteName}${wt}作品${p.industry ? '，' + p.industry : ''}，原創客製設計。`;
  const url = base ? `${base}/works/${p.work}/${p.slug}/` : '';
  const ld = [{
    '@context': 'https://schema.org', '@type': 'CreativeWork', name: p.title, headline: p.title, description: desc, url: url || undefined,
    inLanguage: 'zh-Hant-TW', creator: orgRef, about: p.industry || undefined, genre: wt, dateCreated: /^\d{4}/.test(p.date || '') ? String(p.date).slice(0, 10) : undefined,
    image: p.imgs.map((u, n) => ({ '@type': 'ImageObject', contentUrl: abs(u), name: p.alts[n] || p.title, creator: { '@type': 'Organization', '@id': orgId, name: brand }, creditText: brand, copyrightNotice: `© ${brand}` }))
  }, crumbs([['首頁', base ? base + '/' : ''], [R.L(site, 'works_index_label', '作品集'), base ? base + '/works/' : ''], [wt, base ? `${base}/works/${p.work}/` : ''], [p.title, url]])];
  html = setTitle(html, title, desc).replace('<!--SEO-->', headTags({ title, desc, url, image: abs(p.imgs[0]), type: 'article', ld }));
  fs.mkdirSync(path.join(OUT, 'works', p.work, p.slug), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'works', p.work, p.slug, 'index.html'), html);
}

// ---------- 隱私權政策頁 ----------
{
  const sec = R.privacyPage(data, privacy);
  let html = fill(tpl, sec)
    .replace(/\s*<figure class="acover" id="aCover"><\/figure>/, '')
    .replace(/\s*<aside class="acta" id="aCta"><\/aside>/, '')
    .replace(/\s*<section class="amore">[\s\S]*?<\/section>/, '')
    .replace('<a class="brand" id="brand" href="index.html"', '<a class="brand" id="brand" href="/"');
  const title = T(privacy.title || '隱私權政策');
  const desc = `${siteName}如何蒐集、使用與保護您的個人資料，以及 Cookie 與 Google Analytics 流量統計的說明。`;
  html = setTitle(html, title, desc).replace('<!--SEO-->', headTags({ title, desc, url: base ? base + '/privacy/' : '', image: shareImg, type: 'website', ld: [crumbs([['首頁', base ? base + '/' : ''], [privacy.title || '隱私權政策', base ? base + '/privacy/' : '']])] }));
  fs.mkdirSync(path.join(OUT, 'privacy'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'privacy', 'index.html'), html);
}

// ---------- 其他檔案 ----------
// 預覽用的 article.html 不給搜尋引擎收錄（正式頁面都已產生成靜態網頁）
fs.writeFileSync(path.join(OUT, 'article.html'), read('article.html').replace('<meta name="viewport"', '<meta name="robots" content="noindex,follow">\n<meta name="viewport"'));
for (const f of ['style.css', 'render.js', 'ui.js', 'analytics.js', '_headers', 'favicon.svg', 'apple-touch-icon.png']) {
  if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
}
for (const d of ['content', 'images', 'admin']) {
  if (fs.existsSync(path.join(ROOT, d))) fs.cpSync(path.join(ROOT, d), path.join(OUT, d), { recursive: true });
}
// Google Search Console 驗證檔（googleXXXX.html）放在根目錄即可自動帶上
for (const f of fs.readdirSync(ROOT)) {
  if (/^google[a-z0-9]+\.html$/i.test(f)) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
}
// 轉址規則：Cloudflare 只支援站內路徑，跨網域的轉址（www、舊 netlify.app）由 worker/index.js 處理
if (fs.existsSync(path.join(ROOT, '_redirects'))) {
  fs.writeFileSync(path.join(OUT, '_redirects'), read('_redirects').split('\n').filter(l => !/^\s*https?:\/\//.test(l)).join('\n'));
}
fs.writeFileSync(path.join(OUT, 'content/posts.json'), JSON.stringify(data.posts, null, 2));
fs.writeFileSync(path.join(OUT, 'content/pages.json'), JSON.stringify(data.pages, null, 2));
fs.writeFileSync(path.join(OUT, 'content/projects.json'), JSON.stringify(data.projects.filter(p => !p.draft), null, 2));

// 404 頁面
fs.writeFileSync(path.join(OUT, '404.html'), `<!DOCTYPE html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>找不到頁面｜${esc(siteName)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F3F0EA;color:#282B26;font:16px/1.7 "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif;text-align:center;padding:24px}h1{font-weight:400;font-size:28px;letter-spacing:.08em;margin:0 0 8px}p{color:#5e5f57;margin:0 0 24px}a{display:inline-block;padding:12px 26px;border:1px solid #282B26;color:#282B26;text-decoration:none;letter-spacing:.12em}a:hover{background:#282B26;color:#fff}</style></head><body><main><h1>找不到這個頁面</h1><p>頁面可能已移除或網址有誤。</p><a href="/">回到首頁</a></main></body></html>`);

// robots.txt 和網站地圖
const today = new Date().toISOString().slice(0, 10);
const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
fs.writeFileSync(path.join(OUT, 'robots.txt'), `# Last published: ${stamp}\nUser-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /article.html\n${base ? `Sitemap: ${base}/sitemap.xml\n` : ''}`);
if (base) {
  const imgs = works.flatMap(w => w.imgs.map(u => `<image:image><image:loc>${esc(abs(u))}</image:loc></image:image>`)).join('');
  const svcs = livePages.map(p => `<url><loc>${esc(`${base}/${p.slug}/`)}</loc><lastmod>${today}</lastmod></url>`).join('') +
    `<url><loc>${esc(base)}/works/</loc><lastmod>${today}</lastmod></url><url><loc>${esc(base)}/articles/</loc><lastmod>${today}</lastmod></url>` +
    liveWorks.map(w => `<url><loc>${esc(`${base}/works/${w.slug}/`)}</loc><lastmod>${today}</lastmod>${w.imgs.map(u => `<image:image><image:loc>${esc(abs(u))}</image:loc></image:image>`).join('')}</url>`).join('') +
    liveProjects.map(p => `<url><loc>${esc(`${base}/works/${p.work}/${p.slug}/`)}</loc>${/^\d{4}-\d{2}-\d{2}/.test(p.date || '') ? `<lastmod>${p.date.slice(0, 10)}</lastmod>` : ''}${p.imgs.map(u => `<image:image><image:loc>${esc(abs(u))}</image:loc></image:image>`).join('')}</url>`).join('');
  const arts = svcs + `<url><loc>${esc(base)}/privacy/</loc>${/^\d{4}-\d{2}-\d{2}/.test(privacy.updated || '') ? `<lastmod>${privacy.updated.slice(0, 10)}</lastmod>` : ''}</url>` + livePosts.map(p => `<url><loc>${esc(`${base}/articles/${p.slug}/`)}</loc>${/^\d{4}-\d{2}-\d{2}/.test(p.date || '') ? `<lastmod>${p.date.slice(0, 10)}</lastmod>` : ''}</url>`).join('');
  fs.writeFileSync(path.join(OUT, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"><url><loc>${esc(base)}/</loc><lastmod>${today}</lastmod>${imgs}</url>${arts}</urlset>\n`);
}
console.log(`完成：dist/（首頁＋${livePages.length} 個服務專頁＋${livePosts.length} 篇文章）`, base ? `網址 ${base}` : '（未設定網址，略過網站地圖與 canonical）');
