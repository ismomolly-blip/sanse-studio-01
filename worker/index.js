// SANSÉ 山色設計事務所｜Cloudflare Worker
// 1. www 轉到主網域
// 2. /api/inquiry：專案洽詢表單 → 寄 Email 通知
// 3. /oauth/auth、/oauth/callback：後台（Decap CMS）用 GitHub 帳號登入
// 其他請求一律交給 dist/ 的靜態網頁

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === 'www.' + env.SITE_HOST) {
      url.hostname = env.SITE_HOST;
      return Response.redirect(url.toString(), 301);
    }

    // 圖片縮圖網址（/cdn-cgi/image/參數/圖片路徑）通常由 Cloudflare 直接處理；
    // 若縮圖功能沒開啟（例如測試網址），就改給原圖，網站不會缺圖
    const cdn = url.pathname.match(/^\/cdn-cgi\/image\/[^/]+\/(.+)$/);
    if (cdn) return env.ASSETS.fetch(new Request(new URL('/' + cdn[1], url), request));

    if (url.pathname === '/api/inquiry') return inquiry(request, env, url);
    if (url.pathname === '/oauth/auth') return oauthStart(env, url);
    if (url.pathname === '/oauth/callback') return oauthCallback(request, env, url);

    return env.ASSETS.fetch(request);
  },
};

// ---------- 專案洽詢表單 ----------
const LIMITS = { name: 100, contact_method: 10, email: 200, line: 100, phone: 40, call_time: 50, service: 100, industry: 100, budget: 100, direction: 100, message: 5000 };
const WAYS = ['Email', 'LINE', '電話'];

async function inquiry(request, env, url) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && new URL(origin).host !== url.host) return json({ ok: false, error: 'origin' }, 403);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  // 防機器人 1：同一個 IP 一分鐘最多送 3 次（Cloudflare 速率限制）
  if (env.INQUIRY_LIMIT) {
    const { success } = await env.INQUIRY_LIMIT.limit({ key: ip });
    if (!success) return json({ ok: false, error: 'rate' }, 429);
  }

  let form;
  try { form = await request.formData(); } catch { return json({ ok: false, error: 'format' }, 400); }
  const f = {};
  for (const k of Object.keys(LIMITS)) f[k] = String(form.get(k) || '').trim().slice(0, LIMITS[k]);

  // 防機器人 2：隱藏欄位（真人看不到）被填了、或打開頁面不到 3 秒就送出 → 假裝成功，但不寄信
  const trap = String(form.get('bot-field') || '').trim() || String(form.get('website') || '').trim();
  const elapsed = Number(form.get('elapsed'));
  if (trap || !(elapsed >= 3000)) {
    console.log('inquiry blocked: honeypot/timing', { ip, trap: !!trap, elapsed });
    return json({ ok: true });
  }

  // 防機器人 3：Cloudflare Turnstile 真人驗證（設定了 TURNSTILE_SECRET 才啟用）
  if (env.TURNSTILE_SECRET) {
    const token = String(form.get('cf-turnstile-response') || '');
    if (!token) return json({ ok: false, error: 'captcha' }, 403);
    const body = new FormData();
    body.append('secret', env.TURNSTILE_SECRET);
    body.append('response', token);
    body.append('remoteip', ip);
    const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body })
      .then(r => r.json()).catch(() => ({ success: false, 'error-codes': ['network'] }));
    if (!v.success) {
      console.log('inquiry blocked: turnstile', { ip, codes: v['error-codes'] });
      return json({ ok: false, error: 'captcha' }, 403);
    }
  }

  // 防機器人 4：同一個 IP 一小時最多 5 筆；同樣內容 10 分鐘內重複送出只寄一次
  const cache = caches.default;
  const hourKey = new Request(`https://${url.host}/__rate/inquiry/${encodeURIComponent(ip)}`);
  const hourHit = await cache.match(hourKey);
  const hourCount = hourHit ? Number(await hourHit.text()) || 0 : 0;
  if (hourCount >= 5) return json({ ok: false, error: 'rate' }, 429);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode([f.name, f.email, f.line, f.phone, f.message].join('|')));
  const dupKey = new Request(`https://${url.host}/__rate/dup/${[...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')}`);
  if (await cache.match(dupKey)) return json({ ok: true });

  // 必填：姓名、聯絡方式（與對應的 Email／LINE ID／手機）、設計需求、需求說明
  const way = WAYS.includes(f.contact_method) ? f.contact_method : 'Email';
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email);
  const wayOk = way === 'Email' ? emailOk : way === 'LINE' ? !!f.line : f.phone.replace(/\D/g, '').length >= 8;
  if (!f.name || !f.message || !f.service || !wayOk) return json({ ok: false, error: 'fields' }, 400);

  const time = new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
  const contactLine = way === 'Email' ? `Email：${f.email}` : way === 'LINE' ? `LINE ID：${f.line}` : `手機：${f.phone}${f.call_time ? `（方便聯絡：${f.call_time}）` : ''}`;
  const text = [
    '官網收到一筆新的專案洽詢：',
    '',
    `姓名／品牌：${f.name}`,
    `希望聯絡方式：${way}`,
    contactLine,
    ...(way !== 'Email' && emailOk ? [`Email：${f.email}`] : []),
    `設計需求：${f.service}`,
    `產業別：${f.industry || '未填'}`,
    `預算範圍：${f.budget || '未填'}`,
    `諮詢方向：${f.direction || '未填'}`,
    `送出時間：${time}`,
    '',
    '需求說明：',
    f.message,
    '',
    way === 'Email' ? '— 直接回覆這封信，就會寄給客戶。' : `— 客戶希望用 ${way} 聯絡，請依上方資料回覆。`,
  ].join('\n');

  // 收件者可以有好幾個（FORM_TO 用逗號分隔），分開寄，其中一個失敗不影響其他人
  const to = String(env.FORM_TO || '').split(',').map(x => x.trim()).filter(Boolean);
  const results = await Promise.allSettled(to.map(addr => env.EMAIL.send({
    from: { email: env.FORM_FROM, name: 'SANSÉ 官網洽詢' },
    to: addr,
    ...(emailOk ? { replyTo: { email: f.email, name: f.name } } : {}),
    subject: `【官網洽詢】${f.name}｜${f.service}｜${way}回覆`,
    text,
  })));
  results.forEach((r, i) => { if (r.status === 'rejected') console.error('inquiry email failed', to[i], r.reason && r.reason.code, r.reason && r.reason.message); });
  if (!results.some(r => r.status === 'fulfilled')) return json({ ok: false, error: 'send' }, 502);
  await Promise.all([
    cache.put(hourKey, new Response(String(hourCount + 1), { headers: { 'Cache-Control': 'max-age=3600' } })),
    cache.put(dupKey, new Response('1', { headers: { 'Cache-Control': 'max-age=600' } })),
  ]).catch(() => {});
  return json({ ok: true });
}

// ---------- 後台 GitHub 登入 ----------
function oauthStart(env, url) {
  if (!env.GITHUB_CLIENT_ID) return new Response('後台登入尚未設定（缺 GITHUB_CLIENT_ID）', { status: 500 });
  const state = crypto.randomUUID();
  const gh = new URL('https://github.com/login/oauth/authorize');
  gh.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  gh.searchParams.set('redirect_uri', `${url.origin}/oauth/callback`);
  gh.searchParams.set('scope', 'repo,user');
  gh.searchParams.set('state', state);
  return new Response(null, {
    status: 302,
    headers: {
      Location: gh.toString(),
      'Set-Cookie': `oauth_state=${state}; Path=/oauth; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    },
  });
}

async function oauthCallback(request, env, url) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookie = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)oauth_state=([^;]+)/);
  if (!code || !state || !cookie || cookie[1] !== state) return oauthPage(url, 'error', { message: '登入逾時或驗證失敗，請重新登入。' });

  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'sanse-studio-cms' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${url.origin}/oauth/callback`,
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!data.access_token) return oauthPage(url, 'error', { message: data.error_description || 'GitHub 登入失敗。' });
  return oauthPage(url, 'success', { token: data.access_token, provider: 'github' });
}

// Decap CMS 的登入視窗協定：把結果用 postMessage 傳回後台頁面（只傳給本站）
function oauthPage(url, status, content) {
  const msg = `authorization:github:${status}:${JSON.stringify(content)}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>登入中…</title></head><body><p>登入中…</p><script>
(function () {
  var origin = ${JSON.stringify(url.origin)};
  function receive(e) {
    if (e.origin !== origin) return;
    window.opener.postMessage(${JSON.stringify(msg)}, origin);
    window.removeEventListener('message', receive);
  }
  window.addEventListener('message', receive, false);
  window.opener && window.opener.postMessage('authorizing:github', origin);
})();
</script></body></html>`;
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': 'oauth_state=; Path=/oauth; Max-Age=0' },
  });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
