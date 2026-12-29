/* 頁首：文章專欄下拉選單、手機選單 */
(function () {
  const top = document.querySelector('.top');
  const btn = document.getElementById('menuBtn');
  const nav = document.getElementById('nav');
  if (!top || !nav) return;
  const closeDD = except => nav.querySelectorAll('.dd.open').forEach(d => { if (d !== except) { d.classList.remove('open'); d.querySelector('.ddBtn').setAttribute('aria-expanded', 'false'); } });
  const setMenu = open => { top.classList.toggle('menu-open', open); if (btn) { btn.setAttribute('aria-expanded', String(open)); btn.querySelector('.mlabel').textContent = open ? '關閉' : '選單'; } };
  if (btn) btn.addEventListener('click', () => setMenu(!top.classList.contains('menu-open')));
  nav.addEventListener('click', e => {
    const b = e.target.closest('.ddBtn');
    if (b) { const dd = b.parentElement, open = !dd.classList.contains('open'); closeDD(dd); dd.classList.toggle('open', open); b.setAttribute('aria-expanded', String(open)); return; }
    if (e.target.closest('a')) { closeDD(); setMenu(false); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('.dd')) closeDD(); if (!e.target.closest('.top')) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const o = nav.querySelector('.dd.open .ddBtn'); closeDD(); setMenu(false); if (o) o.focus(); } });
})();

// 手機底部固定按鈕：看到聯絡區與表單時收起，避免擋住輸入欄位
(function () {
  const bar = document.getElementById('mbar'), ct = document.getElementById('contact');
  if (!bar || !ct || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(es => es.forEach(e => bar.classList.toggle('off', e.isIntersecting)), { rootMargin: '0px 0px -30% 0px' });
  io.observe(ct);
})();
