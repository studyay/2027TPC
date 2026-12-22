/*
 * 2027TPC mobile v5: GET attachment downloads via Vercel Blob.
 * Preserve existing index.js (575 verses) and normal Chrome/Naver behavior.
 * Requires: Vercel Blob public store + api/upload.js, TPC_UPLOAD_URL in index.html.
 */
(() => {
  'use strict';

  const ua = navigator.userAgent || '';
  const referrer = document.referrer || '';
  const isKakao = /KAKAOTALK/i.test(ua);
  const isMeta = /Instagram|Threads|Barcelona|FBAN|FBAV|FB_IAB|FBIOS|FB4A|Facebook|Messenger/i.test(ua) ||
    /https?:\/\/(?:l\.)?(?:instagram\.com|threads\.net|facebook\.com)\//i.test(referrer);
  const needsFix = isKakao || isMeta;
  if (!needsFix) return; // Chrome, Naver and desktop retain working index.js.

  const endpoint = String(window.TPC_UPLOAD_URL || '').trim();
  const MAX_BYTES = 3_700_000;
  let cached = null;
  let preparing = null;
  let statusNode = null;

  // Threads app often uses "Barcelona" instead of "Threads" in its user agent.
  // Use a native Korean font rather than the remote, differently-measured web font.
  if (isMeta) {
    document.documentElement.classList.add('tpc-social', 'is-instagram');
    const css = document.createElement('style');
    css.id = 'tpc-social-font-v5';
    css.textContent = `
      .tpc-social, .tpc-social body {
        -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
      }
      .tpc-social .card {
        width: min(358px, calc(100vw - 24px)) !important;
        height: auto !important; aspect-ratio: 3 / 4;
        position: relative;
      }
      .tpc-social .card-inner {
        position: absolute; inset: 0; transform: none !important;
      }
      .tpc-social .card-front { display: none !important; }
      .tpc-social .card-back {
        transform: none !important; backface-visibility: visible !important;
      }
      .tpc-social .back-overlay { padding: 28px 24px !important; }
      .tpc-social #verseText {
        font-family: "Apple SD Gothic Neo", "Malgun Gothic", sans-serif !important;
        font-size: 23px; font-weight: 600;
        line-height: 1.45; margin: 0;
        white-space: pre-line; overflow-wrap: anywhere;
      }
    `;
    document.head.appendChild(css);

    if (typeof renderCurrentVerse === 'function' &&
        typeof wrapTextKoreanSafe === 'function') {
      const originalRender = renderCurrentVerse;
      renderCurrentVerse = function () {
        const el = document.getElementById('verseText');
        const box = el?.closest('.back-overlay');
        if (!el || !box || typeof currentVerse === 'undefined' || !currentVerse) {
          return originalRender();
        }
        const ctx = document.createElement('canvas').getContext('2d');
        if (!ctx) return originalRender();
        const style = getComputedStyle(box);
        const px = x => parseFloat(x) || 0;
        const maxWidth = box.clientWidth - px(style.paddingLeft) - px(style.paddingRight) - 4;
        const maxHeight = box.clientHeight - px(style.paddingTop) - px(style.paddingBottom) - 4;
        if (maxWidth < 60 || maxHeight < 80) return originalRender();

        const family = '"Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
        let bestSize = 13;
        let lines = [];
        for (let size = 23; size >= 13; size--) {
          ctx.font = `600 ${size}px ${family}`;
          const candidate = wrapTextKoreanSafe(ctx, currentVerse, maxWidth);
          if (candidate.length * size * 1.45 <= maxHeight &&
              candidate.every(s => ctx.measureText(s).width <= maxWidth + 2)) {
            bestSize = size;
            lines = candidate;
            break;
          }
          lines = candidate;
        }
        // At the 13px floor, prioritize legibility. Extra-long text is scrollable
        // on screen rather than silently shrinking to 9px.
        el.style.fontFamily = family;
        el.style.fontWeight = '600';
        el.style.fontSize = `${bestSize}px`;
        el.style.lineHeight = '1.45';
        el.style.margin = '0';
        el.textContent = lines.join('\n');
        el.style.maxHeight = '100%';
        el.style.overflowY = 'auto';
        if (typeof currentVerseLines !== 'undefined') currentVerseLines = lines;
      };
    }
  }

  function showStatus(message) {
    const button = document.getElementById('downloadBtn');
    if (!button) return;
    if (!statusNode) {
      statusNode = document.createElement('div');
      statusNode.id = 'tpc-download-status';
      statusNode.setAttribute('role', 'status');
      statusNode.style.cssText =
        'font:12px/1.5 system-ui,sans-serif;color:white;max-width:300px;' +
        'text-align:center;margin:4px 0 0;';
      button.insertAdjacentElement('afterend', statusNode);
    }
    statusNode.textContent = message;
  }

  async function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      try {
        canvas.toBlob(blob => blob?.size ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png');
      } catch (e) { reject(e); }
    });
  }

  async function renderPngBlob() {
    const image = document.querySelector('#cardBack .postcard-background');
    if (!image) throw new Error('Background not found');
    if (!image.complete || !image.naturalWidth) {
      await new Promise((resolve, reject) => {
        image.addEventListener('load', resolve, {once: true});
        image.addEventListener('error', reject, {once: true});
      });
    }
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready.catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 750))]);
    }
    if (isMeta && typeof renderCurrentVerse === 'function') renderCurrentVerse();
    if (typeof makeCardBackCanvas !== 'function') {
      throw new Error('index.js must be loaded first');
    }
    let canvas = makeCardBackCanvas(image);
    let blob = await canvasToBlob(canvas);
    // Keep below the Vercel Function request size limit (4.5 MB).
    for (const width of [900, 750, 600]) {
      if (blob.size <= MAX_BYTES) break;
      const smaller = document.createElement('canvas');
      smaller.width = width;
      smaller.height = Math.round(width * 4 / 3);
      smaller.getContext('2d').drawImage(canvas, 0, 0, smaller.width, smaller.height);
      canvas = smaller;
      blob = await canvasToBlob(canvas);
    }
    if (blob.size > MAX_BYTES) throw new Error('Image exceeds upload limit');
    return blob;
  }

  function signature() {
    const back = document.getElementById('cardBack');
    const verse = typeof currentVerse === 'string' ? currentVerse : '';
    return `${verse}|${back?.clientWidth || 0}x${back?.clientHeight || 0}`;
  }

  async function prepareDownload() {
    const key = signature();
    if (!key.split('|')[0]) throw new Error('Verse is not ready');
    if (cached?.key === key && cached.url) return cached.url;
    if (preparing?.key === key) return preparing.promise;
    const promise = (async () => {
      const dest = new URL(endpoint);
      if (dest.protocol !== 'https:' || !dest.pathname.endsWith('/api/upload')) {
        throw new Error('Invalid Vercel upload API URL');
      }
      const blob = await renderPngBlob();
      const response = await fetch(dest.href, {
        method: 'POST', mode: 'cors',
        headers: {'Content-Type': 'image/png'},
        body: blob, cache: 'no-store'
      });
      if (!response.ok) throw new Error(`Upload failed: HTTP ${response.status}`);
      const data = await response.json();
      const link = new URL(data.downloadUrl);
      if (link.protocol !== 'https:' || !link.hostname.endsWith('.public.blob.vercel-storage.com') ||
          link.searchParams.get('download') !== '1') {
        throw new Error('Invalid download URL');
      }
      cached = {key, url: link.href};
      return link.href;
    })();
    preparing = {key, promise};
    try { return await promise; }
    finally { if (preparing?.key === key) preparing = null; }
  }

  // The download is a GET of a real PNG file, not a POST body / blob: / data: URL.
  function launchDownload(url) {
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  document.addEventListener('click', event => {
    if (!event.target?.closest?.('#downloadBtn')) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (cached?.key === signature() && cached.url) {
      showStatus('');
      launchDownload(cached.url);
      return;
    }
    showStatus('이미지 준비 중...');
    prepareDownload().then(url => {
      showStatus('');
      launchDownload(url);
    }).catch(error => {
      console.error('2027TPC in-app PNG:', error);
      showStatus('다운로드 서버 연결을 확인해 주세요.');
    });
  }, true);

  window.addEventListener('DOMContentLoaded', () => {
    const image = document.querySelector('#cardBack .postcard-background');
    const card = document.getElementById('postcard');
    const warm = () => {
      if (!endpoint || !image?.complete || !image.naturalWidth) return;
      prepareDownload().catch(e => console.warn('PNG pre-upload:', e.message));
    };
    if (isMeta) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (typeof renderCurrentVerse === 'function') renderCurrentVerse();
        if (image?.complete) warm();
        else image?.addEventListener('load', warm, {once:true});
      }));
    } else {
      card?.addEventListener('click', () => setTimeout(warm, 100), {once:true});
    }
    if (isMeta) {
      window.addEventListener('resize', () => {
        cached = null;
        if (typeof renderCurrentVerse === 'function') renderCurrentVerse();
      });
    }
  });
  window.__TPC_SAVE_FIX = 'mobile-v5-blob-get';
})();
