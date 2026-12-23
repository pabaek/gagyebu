// 화면 색: 자동 / 밝게 / 어둡게. 브라우저가 밝은 화면을 강제로 어둡게 바꾸면 그래프 글씨가 뭉개지므로, 알아챌 수 있으면 우리 어두운 색을 쓴다
(() => {
  const R = document.documentElement, KEY = 'gb-theme', mq = matchMedia('(prefers-color-scheme: dark)');
  // 삼성 인터넷은 강제로 바꾸면서도 '밝은 화면'이라고 알려 줘서 알 수 없다. 대신 글씨 테두리와 작은 흰 칸을 쓰지 않는다 (app.css의 .gb-forced)
  R.classList.toggle('gb-forced', /SamsungBrowser/i.test(navigator.userAgent) && !mq.matches);
  const forced = () => { const d = document.createElement('div'); d.style.cssText = 'display:none;background-color:canvas;color-scheme:light'; R.appendChild(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c !== 'rgb(255, 255, 255)'; };
  const get = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  const apply = () => {
    const v = get(), dark = v === 'dark' || (v !== 'light' && (mq.matches || forced())); R.dataset.theme = dark ? 'dark' : 'light'; R.classList.toggle('gb-only', v === 'light');
    document.querySelectorAll('meta[name=theme-color]').forEach((m) => { m.content = dark ? '#0b0b0b' : '#f9f9f9'; }); window.dash?.paint?.();
  };
  mq.addEventListener('change', apply); apply();
  window.GBTheme = { get, set: (v) => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch {} apply(); } };
})();
