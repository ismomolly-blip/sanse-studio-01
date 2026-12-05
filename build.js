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
  if (n === 'posts') continue;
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
data.pages = fullPages.map(({ slug, title, nav_label, service, order, draft }) => ({ slug, title, nav_label, service, order, draft }));
const livePages = R.pages(data);
const livePosts = R.posts(data);
const site = data.site, ct = data.contact;
data.__cdn = true;   // 發布版圖片走 Netlify Image CDN
data.__built = true; // 文章連結使用 /articles/網址代稱/

// 正式網址：後台有填就用後台的，否則用 Netlify 提供的網址
const base = String(site.site_url || process.env.URL || '').trim().replace(/\/+$/, '');
const abs = u => (!u ? '' : /^https:\/\//.test(u) ? u : base ? base + '/' + String(u).replace(/^\/+/, '') : '');
const siteName = site.brand_sub || site.brand_name || '';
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
  return html.replace('<html lang="zh-Hant-TW">', '<html lang="zh-Hant-TW" data-built>');
}
function headTags({ title, desc, url, image, type, ld, home }) {
  const h = [];
  if (url) h.push(`<link rel="canonical" href="${esc(url)}">`, `<meta property="og:url" content="${esc(url)}">`);
  h.push(
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:locale" content="zh_TW">`,
    `<meta property="og:site_name" content="${esc(siteName)}">`,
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
const orgRef = { '@type': 'Organization', name: siteName, url: base ? base + '/' : undefined, logo: logoUrl || undefined };

// ---------- 首頁 ----------
{
  data.__base = '';
  let html = bust(fill(read('index.html'), R.sections(data)));
  const title = site.page_title || site.brand_name || '';
  const desc = site.description || '';
  html = setTitle(html, title, desc);
  const price = p => { const n = String(p || '').replace(/[^\d.]/g, ''); return n ? Number(n) : null; };
  const items = data.services.items || [];
  const org = {
    '@context': 'https://schema.org', '@type': 'ProfessionalService',
    name: [site.brand_sub, site.brand_name].filter(Boolean).join(' '),
    alternateName: site.brand_name || undefined,
    description: desc || undefined,
    url: base ? base + '/' : undefined,
    image: shareImg || undefined,
    logo: logoUrl || undefined,
    email: ct.email || undefined,
    address: site.city ? { '@type': 'PostalAddress', addressLocality: site.city, addressCountry: 'TW' } : undefined,
    areaServed: { '@type': 'Country', name: '台灣' },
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
  const webSite = { '@context': 'https://schema.org', '@type': 'WebSite', name: siteName, alternateName: site.brand_name || undefined, url: base ? base + '/' : undefined, inLanguage: 'zh-Hant-TW' };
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
  const title = `${p.title}｜${siteName}`;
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
        { '@type': 'ListItem', position: 2, name: R.L(site, 'articles_label', '文章專欄') },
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
  const title = pg.seo_title || `${pg.title}｜${siteName}`;
  const desc = pg.description || '';
  const url = base ? `${base}/${pg.slug}/` : '';
  const svc = ((data.services || {}).items || []).find(s => s.name === pg.service) || {};
  const pics = R.works(data).filter(w => pg.works_category && w.category === pg.works_category).flatMap(w => w.imgs).slice(0, 6).map(abs).filter(Boolean);
  const service = {
    '@context': 'https://schema.org', '@type': 'Service',
    name: pg.title, serviceType: pg.service || pg.title, description: desc || undefined, url: url || undefined,
    provider: { ...orgRef, '@type': 'ProfessionalService', address: site.city ? { '@type': 'PostalAddress', addressLocality: site.city, addressCountry: 'TW' } : undefined },
    areaServed: { '@type': 'Country', name: '台灣' }, image: pics.length ? pics : undefined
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

// ---------- 隱私權政策頁 ----------
{
  const sec = R.privacyPage(data, privacy);
  let html = fill(tpl, sec)
    .replace(/\s*<figure class="acover" id="aCover"><\/figure>/, '')
    .replace(/\s*<aside class="acta" id="aCta"><\/aside>/, '')
    .replace(/\s*<section class="amore">[\s\S]*?<\/section>/, '')
    .replace('<a class="brand" id="brand" href="index.html"', '<a class="brand" id="brand" href="/"');
  const title = `${privacy.title || '隱私權政策'}｜${siteName}`;
  const desc = `${siteName}如何蒐集、使用與保護您的個人資料，以及 Cookie 與 Google Analytics 流量統計的說明。`;
  html = setTitle(html, title, desc).replace('<!--SEO-->', headTags({ title, desc, url: base ? base + '/privacy/' : '', image: shareImg, type: 'website' }));
  fs.mkdirSync(path.join(OUT, 'privacy'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'privacy', 'index.html'), html);
}

// ---------- 其他檔案 ----------
for (const f of ['style.css', 'render.js', 'ui.js', 'analytics.js', 'article.html', 'favicon.svg', 'apple-touch-icon.png']) {
  if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
}
for (const d of ['content', 'images', 'admin']) {
  if (fs.existsSync(path.join(ROOT, d))) fs.cpSync(path.join(ROOT, d), path.join(OUT, d), { recursive: true });
}
// Google Search Console 驗證檔（googleXXXX.html）放在根目錄即可自動帶上
for (const f of fs.readdirSync(ROOT)) {
  if (/^google[a-z0-9]+\.html$/i.test(f)) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
}
fs.writeFileSync(path.join(OUT, 'content/posts.json'), JSON.stringify(data.posts, null, 2));
fs.writeFileSync(path.join(OUT, 'content/pages.json'), JSON.stringify(data.pages, null, 2));

// 404 頁面
fs.writeFileSync(path.join(OUT, '404.html'), `<!DOCTYPE html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>找不到頁面｜${esc(siteName)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F3F0EA;color:#282B26;font:16px/1.7 "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif;text-align:center;padding:24px}h1{font-weight:400;font-size:28px;letter-spacing:.08em;margin:0 0 8px}p{color:#6e6f66;margin:0 0 24px}a{display:inline-block;padding:12px 26px;border:1px solid #282B26;color:#282B26;text-decoration:none;letter-spacing:.12em}a:hover{background:#282B26;color:#fff}</style></head><body><main><h1>找不到這個頁面</h1><p>頁面可能已移除或網址有誤。</p><a href="/">回到首頁</a></main></body></html>`);

// robots.txt 和網站地圖
const today = new Date().toISOString().slice(0, 10);
const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
fs.writeFileSync(path.join(OUT, 'robots.txt'), `# 最後發布：${stamp}\nUser-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /article.html\n${base ? `Sitemap: ${base}/sitemap.xml\n` : ''}`);
if (base) {
  const imgs = works.flatMap(w => w.imgs.map(u => `<image:image><image:loc>${esc(abs(u))}</image:loc></image:image>`)).join('');
  const svcs = livePages.map(p => `<url><loc>${esc(`${base}/${p.slug}/`)}</loc><lastmod>${today}</lastmod></url>`).join('');
  const arts = svcs + `<url><loc>${esc(base)}/privacy/</loc>${/^\d{4}-\d{2}-\d{2}/.test(privacy.updated || '') ? `<lastmod>${privacy.updated.slice(0, 10)}</lastmod>` : ''}</url>` + livePosts.map(p => `<url><loc>${esc(`${base}/articles/${p.slug}/`)}</loc>${/^\d{4}-\d{2}-\d{2}/.test(p.date || '') ? `<lastmod>${p.date.slice(0, 10)}</lastmod>` : ''}</url>`).join('');
  fs.writeFileSync(path.join(OUT, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"><url><loc>${esc(base)}/</loc><lastmod>${today}</lastmod>${imgs}</url>${arts}</urlset>\n`);
}
console.log(`完成：dist/（首頁＋${livePages.length} 個服務專頁＋${livePosts.length} 篇文章）`, base ? `網址 ${base}` : '（未設定網址，略過網站地圖與 canonical）');
