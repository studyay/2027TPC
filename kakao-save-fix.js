/*
 * 2027TPC mobile v6
 * - KakaoTalk: start PNG rendering/upload on initial page load, before card flip.
 * - Threads / Instagram / Facebook: restore front-first flip and original back font.
 * - Keep the working Vercel Blob GET download and leave Chrome/Naver/desktop untouched.
 * Load this script after index.js. Requires window.TPC_UPLOAD_URL.
 */
(() => {
  'use strict';

  const ua = navigator.userAgent || '';
  const referrer = document.referrer || '';
  const isKakao = /KAKAOTALK/i.test(ua);
  const isMeta = /Instagram|Threads|Barcelona|FBAN|FBAV|FB_IAB|FBIOS|FB4A|Facebook|Messenger/i.test(ua) ||
    /https?:\/\/(?:l\.)?(?:instagram\.com|threads\.(?:net|com)|facebook\.com)\//i.test(referrer);
  if (!isKakao && !isMeta) return;

  const endpoint = String(window.TPC_UPLOAD_URL || '').trim();
  const MAX_BYTES = 3_700_000;
  const VERSE_FONT = '"ZEN-SERIF-TTF-Regular", "AppleMyungjo", "Nanum Myeongjo", serif';
  let cached = null;
  let preparing = null;
  let statusNode = null;

  // index.js originally turns off the 3D flip on Instagram/Threads.
  // Remove that override; use a 2D flip that avoids mirrored or tiny WebView text.
  if (isMeta) {
    document.documentElement.classList.remove('is-instagram');
    document.documentElement.classList.add('tpc-social');
    const style = document.createElement('style');
    style.id = 'tpc-social-flip-font-v6';
    style.textContent = `
      .tpc-social, .tpc-social body {
        -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
      }
      .tpc-social .card {
        position: relative; width: min(358px, calc(100vw - 24px)) !important;
        height: auto !important; aspect-ratio: 3 / 4;
        perspective: none !important;
      }
      .tpc-social .card-inner {
        position: relative !important; inset: auto !important;
        width: 100%; height: 100%;
        transform: none !important; transition: none !important;
        transform-style: flat !important;
      }
      .tpc-social .card-face {
        display: block !important; position: absolute; inset: 0;
        backface-visibility: visible !important;
        -webkit-backface-visibility: visible !important;
      }
      .tpc-social .card-front,
      .tpc-social .card-back { transform: none !important; }
      .tpc-social .card:not(.is-flipped) .card-front { visibility: visible; opacity: 1; }
      .tpc-social .card:not(.is-flipped) .card-back { visibility: hidden; opacity: 0; }
      .tpc-social .card.is-flipped .card-front { visibility: hidden; opacity: 0; }
      .tpc-social .card.is-flipped .card-back { visibility: visible; opacity: 1; }
      .tpc-social .card.tpc-flipping {
        animation: tpc-flip-v6 680ms ease-in-out both;
        -webkit-animation: tpc-flip-v6 680ms ease-in-out both;
      }
      @keyframes tpc-flip-v6 {
        0% { transform: scaleX(1); }
        49%, 51% { transform: scaleX(.035); }
        100% { transform: scaleX(1); }
      }
      .tpc-social .back-overlay { padding: 26px 22px !important; }
      .tpc-social #verseText {
        font-family: ${VERSE_FONT} !important;
        font-weight: 700 !important;
        font-size: 22px;
        line-height: 1.48;
        margin: 0 !important;
        white-space: pre-line;
        word-break: keep-all;
        overflow-wrap: anywhere;
        overflow: visible !important;
        max-height: none !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .tpc-social .card.tpc-flipping {
          animation: none !important; -webkit-animation: none !important;
        }
      }
    `;
    document.head.appendChild(style);

    // Match the ORIGINAL bookish font while fitting every verse inside the card.
    // The same rendered text will be used by makeCardBackCanvas() on download.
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
        const cs = getComputedStyle(box);
        const num = value => parseFloat(value) || 0;
        const maxWidth = box.clientWidth - num(cs.paddingLeft) - num(cs.paddingRight) - 4;
        const maxHeight = box.clientHeight - num(cs.paddingTop) - num(cs.paddingBottom) - 4;
        if (maxWidth < 70 || maxHeight < 100) return originalRender();

        let size = 22;
        let lines = [];
        for (; size >= 9; size--) {
          ctx.font = `700 ${size}px ${VERSE_FONT}`;
          lines = wrapTextKoreanSafe(ctx, currentVerse, maxWidth);
          if (lines.length * size * 1.48 <= maxHeight &&
              lines.every(line => ctx.measureText(line).width <= maxWidth + 1)) break;
        }
        size = Math.max(9, size);
        el.style.fontFamily = VERSE_FONT;
        el.style.fontWeight = '700';
        el.style.fontSize = `${size}px`;
        el.style.lineHeight = '1.48';
        el.style.margin = '0';
        el.textContent = lines.join('\n');
        if (typeof currentVerseLines !== 'undefined') currentVerseLines = lines;
      };
    }
  }

  function status(message) {
    const button = document.getElementById('downloadBtn');
    if (!button) return;
    if (!statusNode) {
      statusNode = document.createElement('div');
      statusNode.id = 'tpc-download-status';
      statusNode.setAttribute('role', 'status');
      statusNode.style.cssText =
        'font:12px/1.5 system-ui,sans-serif;color:#fff;text-align:center;' +
        'max-width:300px;margin:4px 0 0;';
      button.insertAdjacentElement('afterend', statusNode);
    }
    statusNode.textContent = message;
  }

  function signature() {
    const back = document.getElementById('cardBack');
    const verse = typeof currentVerse === 'string' ? currentVerse : '';
    return `${verse}|${back?.clientWidth || 0}x${back?.clientHeight || 0}`;
  }

  function pngBlob(canvas) {
    return new Promise((resolve, reject) => {
      try {
        canvas.toBlob(blob => blob?.size
          ? resolve(blob)
          : reject(new Error('PNG 생성 실패')), 'image/png');
      } catch (error) { reject(error); }
    });
  }

  async function renderPngBlob() {
    const image = document.querySelector('#cardBack .postcard-background');
    if (!image) throw new Error('카드 뒷면 이미지를 찾지 못했습니다.');
    if (!image.complete || !image.naturalWidth) {
      await new Promise((resolve, reject) => {
        image.addEventListener('load', resolve, {once:true});
        image.addEventListener('error', reject, {once:true});
      });
    }
    if (isMeta && typeof renderCurrentVerse === 'function') renderCurrentVerse();
    if (typeof makeCardBackCanvas !== 'function') {
      throw new Error('index.js가 먼저 로드되어야 합니다.');
    }

    // No 750ms font wait on every download: pre-load in the background instead.
    let canvas = makeCardBackCanvas(image);
    let blob = await pngBlob(canvas);
    for (const width of [900, 750, 600]) {
      if (blob.size <= MAX_BYTES) break;
      const resized = document.createElement('canvas');
      resized.width = width;
      resized.height = Math.round(width * 4 / 3);
      resized.getContext('2d').drawImage(canvas, 0, 0, resized.width, resized.height);
      canvas = resized;
      blob = await pngBlob(canvas);
    }
    if (blob.size > MAX_BYTES) throw new Error('PNG 파일 크기가 제한을 초과했습니다.');
    return blob;
  }

  async function prepareDownload() {
    const key = signature();
    if (!key.split('|')[0]) throw new Error('말씀을 준비 중입니다.');
    if (cached?.key === key && cached.url) return cached.url;
    if (preparing?.key === key) return preparing.promise;

    const promise = (async () => {
      const destination = new URL(endpoint);
      if (destination.protocol !== 'https:' || !destination.pathname.endsWith('/api/upload')) {
        throw new Error('Vercel 업로드 API 주소가 올바르지 않습니다.');
      }
      const blob = await renderPngBlob();
      const response = await fetch(destination.href, {
        method: 'POST', mode: 'cors',
        headers: {'Content-Type':'image/png'},
        body: blob,
        cache: 'no-store'
      });
      if (!response.ok) throw new Error('이미지 업로드 HTTP ' + response.status);
      const data = await response.json();
      const url = new URL(data.downloadUrl);
      if (url.protocol !== 'https:' ||
          !url.hostname.endsWith('.public.blob.vercel-storage.com') ||
          url.searchParams.get('download') !== '1') {
        throw new Error('다운로드 주소가 올바르지 않습니다.');
      }
      cached = {key, url:url.href};
      return url.href;
    })();
    preparing = {key, promise};
    try { return await promise; }
    finally { if (preparing?.key === key) preparing = null; }
  }

  function launchDownload(url) {
    const link = document.createElement('a');
    link.href = url;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  // Button is always a download action; no copied links or long modal.
  document.addEventListener('click', event => {
    if (!event.target?.closest?.('#downloadBtn')) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (cached?.key === signature() && cached.url) {
      status('');
      launchDownload(cached.url);
      return;
    }
    status('이미지 준비 중...');
    prepareDownload().then(url => {
      status('');
      launchDownload(url);
    }).catch(error => {
      console.error('2027TPC mobile PNG download:', error);
      status('다운로드를 준비하지 못했습니다. 다시 눌러 주세요.');
    });
  }, true);

  // Start the upload as soon as the image + verse are ready, BEFORE any card flip.
  // When background upload has finished, the Download click follows a direct GET URL.
  function warmUp() {
    if (!endpoint || !signature().split('|')[0]) return;
    prepareDownload().catch(error => console.warn('PNG background preparation:', error));
  }

  document.addEventListener('DOMContentLoaded', () => {
    const card = document.getElementById('postcard');
    const image = document.querySelector('#cardBack .postcard-background');

    if (isMeta && card) {
      card.classList.remove('is-flipped');
      // Capture this card click BEFORE index.js and stage a 2D flip to avoid
      // the WebView 3D text rendering issue. Keyboard click also works.
      let flipping = false;
      card.addEventListener('click', event => {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (flipping) return;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          card.classList.toggle('is-flipped');
          return;
        }
        flipping = true;
        card.classList.add('tpc-flipping');
        setTimeout(() => card.classList.toggle('is-flipped'), 340);
        setTimeout(() => {
          card.classList.remove('tpc-flipping');
          flipping = false;
        }, 690);
      }, true);
    }

    const startWarmUp = () => {
      const start = () => {
        if (isMeta && typeof renderCurrentVerse === 'function') renderCurrentVerse();
        requestAnimationFrame(() => requestAnimationFrame(warmUp));
      };
      // Kakao starts right away. Meta first allows the original font a brief
      // chance to load so the pre-rendered PNG uses the intended typeface.
      if (isMeta && document.fonts?.ready) {
        Promise.race([
          document.fonts.ready.catch(() => {}),
          new Promise(resolve => setTimeout(resolve, 550))
        ]).then(start, start);
      } else {
        start();
      }
    };
    if (image?.complete && image.naturalWidth) startWarmUp();
    else image?.addEventListener('load', startWarmUp, {once:true});

    if (isMeta && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (typeof renderCurrentVerse === 'function') renderCurrentVerse();
      }).catch(() => {});
    }
    if (isMeta) {
      window.addEventListener('resize', () => {
        cached = null;
        if (typeof renderCurrentVerse === 'function') renderCurrentVerse();
        // Do not immediately upload another image on every resize event.
      });
    }
  });

  window.__TPC_SAVE_FIX = 'mobile-v6-fast-prep-flip-font';
})();
