/* 山色設計事務所｜Google Analytics 4 流量追蹤與 Cookie 告知
 * - 評估 ID 在後台「網站設定 → Google Analytics GA4 評估 ID」填寫，留空就完全不追蹤
 * - 用於流量統計與搜尋廣告轉換衡量：不開啟再行銷、個人化廣告與 Google 信號
 * - 訪客可在頁尾「Cookie 設定」隨時拒絕或重新同意
 * - 網址加 ?internal=1 可把這台裝置標記為「內部流量」（自己瀏覽不計入統計，需在 GA4 啟用內部流量篩選器）
 * - 網址加 ?debug_ga=1 可在 GA4「DebugView」即時看到事件，用來檢查是否正常
 */
(function () {
  var ID = String(window.SANSE_GA || '').trim().toUpperCase();
  var P = window.SANSE_PRIVACY || {};
  var KEY = 'sanse_analytics', INT = 'sanse_internal';
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var q = location.search;
  if (/[?&]internal=1\b/.test(q)) store.set(INT, '1');
  if (/[?&]internal=0\b/.test(q)) store.del(INT);
  var debug = /[?&]debug_ga=1\b/.test(q);
  var on = /^G-[A-Z0-9]+$/.test(ID);
  var loaded = false;

  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { dataLayer.push(arguments); };

  function load() {
    if (!on || loaded) return;
    loaded = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.appendChild(s);
    gtag('js', new Date());
    var cfg = { allow_google_signals: false, allow_ad_personalization_signals: false };
    if (store.get(INT) === '1') cfg.traffic_type = 'internal';
    if (debug) cfg.debug_mode = true;
    gtag('config', ID, cfg);
  }

  var pref = store.get(KEY); // 'granted' | 'denied' | null（尚未選擇）
  if (on) {
    gtag('consent', 'default', {
      analytics_storage: pref === 'denied' ? 'denied' : 'granted',
      // 搜尋廣告轉換衡量：同意時允許廣告點擊 Cookie（_gcl）與轉換資料；個人化廣告一律關閉
      ad_storage: pref === 'denied' ? 'denied' : 'granted',
      ad_user_data: pref === 'denied' ? 'denied' : 'granted',
      ad_personalization: 'denied'
    });
    if (pref !== 'denied') load();
  }

  // 給網頁其他地方呼叫：sanseTrack('事件名稱', {參數})
  window.sanseTrack = function (name, params) {
    if (!on || !loaded) return;
    try {
      params = params || {};
      if (debug) params.debug_mode = true;
      gtag('event', name, params);
    } catch (e) {}
  };
  var track = window.sanseTrack;

  function clearCookies() {
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (/^_ga|^_gcl/.test(n)) {
        var host = location.hostname.split('.');
        for (var i = 0; i < host.length; i++) {
          var dom = host.slice(i).join('.');
          document.cookie = n + '=; Max-Age=0; path=/; domain=' + dom;
        }
        document.cookie = n + '=; Max-Age=0; path=/';
      }
    });
  }

  // ---------- 點擊追蹤：LINE、Email、專案洽詢 ----------
  function where(el) {
    if (el.closest('#price')) return 'service_card';
    if (el.closest('.hero')) return 'hero';
    if (el.closest('header, #nav')) return 'nav';
    if (el.closest('#aCta')) return 'article_cta';
    if (el.closest('.ways, #contact')) return 'contact_section';
    if (el.closest('footer')) return 'footer';
    if (el.closest('.art')) return 'article_body';
    return 'page';
  }
  function currentService() {
    var b = document.querySelector('#svcItems [aria-pressed="true"]');
    var h = b && b.querySelector('h3, b, strong');
    return ((h || b || {}).textContent || '').trim().slice(0, 80);
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var href = a.getAttribute('href') || '';
    var loc = where(a);
    if (/line\.me\//i.test(href)) track('contact_click', { method: 'line', link_location: loc });
    else if (/^mailto:|mail\.google\.com/i.test(href)) track('contact_click', { method: 'email', link_location: loc });
    else if (/instagram\.com|threads\.(com|net)/i.test(href)) track('social_click', { method: /instagram/i.test(href) ? 'instagram' : 'threads', link_location: loc });
    else if (/facebook\.com/i.test(href)) track('contact_click', { method: 'facebook', link_location: loc });
    else if (/#inquiry$/.test(href)) {
      var p = { link_location: loc };
      if (loc === 'service_card') p.service_name = currentService();
      track('inquiry_click', p);
    }
  }, true);

  // ---------- 區塊瀏覽：看到作品集、服務等區塊各記一次 ----------
  var NAMES = { services: '服務項目', works: '作品集', process: '合作流程', about: '關於我們', qa: '常見問題', contact: '聯絡', inquiry: '專案洽詢表單' };
  var watching = false;
  function watchSections() {
    if (watching || !('IntersectionObserver' in window)) return;
    watching = true;
    var seen = {};
    var io = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        var id = en.target.id;
        if (en.isIntersecting && !seen[id]) { seen[id] = 1; track('section_view', { section_name: NAMES[id] || id }); io.unobserve(en.target); }
      });
    }, { threshold: 0.35 });
    Object.keys(NAMES).forEach(function (id) { var el = document.getElementById(id); if (el) io.observe(el); });
  }

  // ---------- Cookie 告知列 ----------
  var bar = null;
  function hideBar() { if (bar) { bar.remove(); bar = null; } }
  function choose(v) {
    store.set(KEY, v);
    if (v === 'granted') { gtag('consent', 'update', { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted' }); load(); if (loaded) watchSections(); }
    else { gtag('consent', 'update', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied' }); clearCookies(); }
    hideBar();
  }
  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function showBar() {
    if (bar || !on) return;
    bar = document.createElement('div');
    bar.className = 'ckBar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Cookie 使用告知');
    var url = P.url || '/privacy/';
    bar.innerHTML = '<p>' + esc(P.text || '本網站使用 Google Analytics Cookie 統計瀏覽情況與搜尋廣告成效，以改善網站內容；不用於再行銷或個人化廣告。') +
      ' <a href="' + esc(url) + '">' + esc(P.link || '隱私權政策') + '</a></p>' +
      '<div class="ckBtns"><button type="button" class="ckNo">' + esc(P.decline || '不同意') + '</button>' +
      '<button type="button" class="ckOk">' + esc(P.accept || '同意') + '</button></div>';
    bar.querySelector('.ckOk').addEventListener('click', function () { choose('granted'); });
    bar.querySelector('.ckNo').addEventListener('click', function () { choose('denied'); });
    document.body.appendChild(bar);
  }

  function ready() {
    // 頁尾「Cookie 設定」：有啟用 GA 才顯示
    document.querySelectorAll('[data-cookie-settings]').forEach(function (b) {
      if (!on) return;
      b.hidden = false;
      b.addEventListener('click', function () { hideBar(); showBar(); });
    });
    if (on && !store.get(KEY)) showBar();
    if (loaded) watchSections();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
