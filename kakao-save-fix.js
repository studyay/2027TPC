/*
 * 2027TPC mobile v9
 * - KakaoTalk: preload and strictly await the original webfont before PNG generation.
 * - LINE / Threads / Instagram / Facebook: same front-first flip and readable original font.
 * - LINE receives the selected card in a private native Official Account chat.
 * - Keep Kakao/Meta Blob GET unchanged.
 * - LINE/Meta flip: perspective rotateY in two phases, flat at rest.
 * Load this script after index.js. Requires window.TPC_UPLOAD_URL.
 */
(() => {
  'use strict';

  const ua = navigator.userAgent || '';
  const referrer = document.referrer || '';
  const isKakao = /KAKAOTALK/i.test(ua);
  const isMeta = /Instagram|Threads|Barcelona|FBAN|FBAV|FB_IAB|FBIOS|FB4A|Facebook|Messenger/i.test(ua) ||
    /https?:\/\/(?:l\.)?(?:instagram\.com|threads\.(?:net|com)|facebook\.com)\//i.test(referrer);
  const isLine = /\bLine(?:\/|\s|$)|\bLIFF\b/i.test(ua) ||
    /^https?:\/\/(?:[^/]+\.)?(?:line\.me|line-apps\.com)(?:[:/]|$)/i.test(referrer);
  const isNaver = !isKakao && !isMeta && !isLine && (/NAVER|NaverBlog|com\.nhn\.android\.blog/i.test(ua) || /^https?:\/\/(?:[^/]+\.)?(?:naver\.com|naver\.me)(?:[:/]|$)/i.test(referrer));
  const isNaverBlog = isNaver && /NaverBlog|NAVER[ _/-]?BLOG|com\.nhn\.android\.blog/i.test(ua);
  const isSocial = isMeta || isLine || isNaver;
  if (!isKakao && !isSocial) return;

  const endpoint = String(window.TPC_UPLOAD_URL || '').trim();
  const MAX_BYTES = 3_700_000;
  const FONT_NAME = 'ZEN-SERIF-TTF-Regular';
  const FONT_URL = 'https://cdn.noonnu.cc/fonts/ZEN-SERIF-TTF-Regular.ttf';
  const FONT_RETRY_NAME = 'TPC-ZEN-SERIF-Retry';
  const VERSE_FONT = '"TPC-ZEN-SERIF-Retry", "ZEN-SERIF-TTF-Regular", "AppleMyungjo", "Nanum Myeongjo", serif';
  let fontReady = false;
  let fontPromise = null;
  let fontAttempts = 0;
  let cached = null;
  let preparing = null;
  let statusNode = null;
  let downloadPending = false;
  let naverImage = null;

  // index.js originally turns off the 3D flip on Instagram/Threads.
  // Remove that override; use a staged perspective flip, without persistent 3D text layers.
  if (isSocial) {
    document.documentElement.classList.remove('is-instagram');
    document.documentElement.classList.add('tpc-social');
    const style = document.createElement('style');
    style.id = 'tpc-social-flip-font-v8';
    style.textContent = `
      .tpc-social, .tpc-social body {
        -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
      }
      .tpc-social .card {
        position: relative; width: min(358px, calc(100vw - 24px)) !important;
        height: auto !important; aspect-ratio: 3 / 4;
        perspective: 1200px !important;
        -webkit-perspective: 1200px !important;
        perspective-origin: center center;
      }
      .tpc-social .card-inner {
        position: relative !important; inset: auto !important;
        width: 100%; height: 100%;
        transform: none; transition: none !important;
        transform-style: flat !important;
      }
      .tpc-social .card.is-flipped .card-inner { transform: none; }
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
      /* Genuine 3D perspective during rotation, but never keep text on a
         permanently rotated backface. Swap the visible face at the edge. */
      .tpc-social .card.tpc-turn-out .card-inner {
        animation: tpc-turn-out-v8 450ms cubic-bezier(.4,0,.6,1) both;
        will-change: transform;
      }
      .tpc-social .card.tpc-turn-in .card-inner {
        animation: tpc-turn-in-v8 450ms cubic-bezier(.4,0,.6,1) both;
        will-change: transform;
      }
      .tpc-social .card { --tpc-away: 90deg; --tpc-enter: -90deg; }
      .tpc-social .card.tpc-reverse { --tpc-away: -90deg; --tpc-enter: 90deg; }
      @keyframes tpc-turn-out-v8 {
        from { transform: rotateY(0deg); }
        to { transform: rotateY(var(--tpc-away)); }
      }
      @keyframes tpc-turn-in-v8 {
        from { transform: rotateY(var(--tpc-enter)); }
        to { transform: rotateY(0deg); }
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
        .tpc-social .card.tpc-turn-out .card-inner,
        .tpc-social .card.tpc-turn-in .card-inner {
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

  // Apply the same exact source font to Kakao as well, including a retry face.
  // Use an explicit font load, not fonts.ready (which can resolve before the
  // verse is revealed), and NEVER export a PNG using a fallback font.
  const fontStyle = document.createElement('style');
  fontStyle.textContent = `#verseText { font-family: ${VERSE_FONT} !important; }`;
  document.head.appendChild(fontStyle);

  function withTimeout(promise, ms, message) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })
    ]).finally(() => clearTimeout(timer));
  }

  function ensureVerseFont() {
    if (fontReady) return Promise.resolve();
    if (fontPromise) return fontPromise;
    const attempt = ++fontAttempts;
    fontPromise = (async () => {
      if (!document.fonts || typeof document.fonts.load !== 'function') {
        throw new Error('웹폰트 확인 기능을 사용할 수 없습니다.');
      }
      if (attempt === 1) {
        const faces = await withTimeout(
          document.fonts.load(`700 22px "${FONT_NAME}"`, '하나님의 말씀 은혜와 평강 (시편 23:1)'),
          15000, '폰트 로딩 시간이 초과되었습니다.'
        );
        if (!faces.length || !faces.every(face => face.status === 'loaded')) {
          throw new Error('지정된 한글 폰트가 로딩되지 않았습니다.');
        }
      } else {
        // A failed CSS FontFace cannot always be reloaded. Retry the same
        // actual font as a new face under an alias, not a substitute typeface.
        if (typeof FontFace !== 'function') throw new Error('폰트를 다시 로딩할 수 없습니다.');
        const face = new FontFace(FONT_RETRY_NAME,
          `url("${FONT_URL}?tpc-retry=${attempt}") format("truetype")`,
          {weight:'400', style:'normal'});
        await withTimeout(face.load(), 15000, '폰트 로딩 시간이 초과되었습니다.');
        if (face.status !== 'loaded') throw new Error('지정된 한글 폰트가 로딩되지 않았습니다.');
        document.fonts.add(face);
      }
      fontReady = true;
      if (typeof renderCurrentVerse === 'function') renderCurrentVerse();
    })().catch(error => {
      fontPromise = null;
      throw error;
    });
    return fontPromise;
  }

  // Start font loading as soon as the deferred script executes.
  ensureVerseFont().catch(error => console.warn('PNG font preload:', error));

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
    const imageReady = image.complete
      ? (image.naturalWidth ? Promise.resolve() : Promise.reject(new Error('카드 뒷면 이미지 로딩 실패')))
      : new Promise((resolve, reject) => {
        image.addEventListener('load', resolve, {once:true});
        image.addEventListener('error', () => reject(new Error('카드 뒷면 이미지 로딩 실패')), {once:true});
      });
    // Load the image in parallel with the font; do not measure or rasterize
    // the verse until both resources are actually available.
    await Promise.all([imageReady, ensureVerseFont()]);
    if (typeof renderCurrentVerse === 'function') renderCurrentVerse();
    if (typeof makeCardBackCanvas !== 'function') {
      throw new Error('index.js가 먼저 로드되어야 합니다.');
    }

    // Font has been loaded and the layout recalculated; never rasterize fallback text.
    let canvas = makeCardBackCanvas(image);
    const maxBytes = isLine ? 3_200_000 : MAX_BYTES;
    let blob = await pngBlob(canvas);
    for (const width of [900, 750, 600]) {
      if (blob.size <= maxBytes) break;
      const resized = document.createElement('canvas');
      resized.width = width;
      resized.height = Math.round(width * 4 / 3);
      resized.getContext('2d').drawImage(canvas, 0, 0, resized.width, resized.height);
      canvas = resized;
      blob = await pngBlob(canvas);
    }
    if (blob.size > maxBytes) throw new Error('PNG 파일 크기가 제한을 초과했습니다.');
    if (!isLine) return blob;
    // LINE image messages require a full image and a <=1 MB preview.
    // Keep the full-resolution card; make a separate thumbnail.
    let preview;
    for (const width of [480, 400, 320, 240]) {
      const resized = document.createElement('canvas');
      resized.width = Math.min(width, canvas.width);
      resized.height = Math.round(resized.width * canvas.height / canvas.width);
      resized.getContext('2d').drawImage(canvas, 0, 0, resized.width, resized.height);
      preview = await pngBlob(resized);
      if (preview.size <= 800_000) break;
    }
    if (!preview || preview.size > 800_000) throw new Error('미리보기 이미지 크기 제한을 초과했습니다.');
    const length = new ArrayBuffer(4);
    new DataView(length).setUint32(0, blob.size);
    return new Blob([length, blob, preview], {type:'application/octet-stream'});
  }

  async function prepareDownload() {
    const key = signature();
    if (!key.split('|')[0]) throw new Error('말씀을 준비 중입니다.');
    if (fontReady && cached?.key === key && cached.url) return cached.url;
    if (preparing?.key === key) return preparing.promise;

    const promise = (async () => {
      const destination = new URL(endpoint);
      if (destination.protocol !== 'https:' || !destination.pathname.endsWith('/api/upload')) {
        throw new Error('Vercel 업로드 API 주소가 올바르지 않습니다.');
      }
      const blob = await renderPngBlob();
      // Separate LINE endpoint: existing /api/upload remains completely unchanged.
      const uploadUrl = isLine ? new URL('/api/line-card', destination.href).href : destination.href;
      const response = await fetch(uploadUrl, {
        method: 'POST', mode: 'cors',
        headers: {'Content-Type':isLine ? 'application/octet-stream' : 'image/png'},
        body: blob,
        cache: 'no-store'
      });
      if (!response.ok) throw new Error('이미지 업로드 HTTP ' + response.status);
      const data = await response.json();
      let url;
      if (isLine) {
        // Only allow an Official Account chat deep link, never an external browser URL.
        url = new URL(data.chatUrl);
        if (url.origin !== 'https://line.me' ||
            !/^\/R\/oaMessage\/%40[A-Za-z0-9._-]+\/$/i.test(url.pathname) ||
            !url.search || url.searchParams.has('openExternalBrowser')) {
          throw new Error('LINE 채팅 주소가 올바르지 않습니다.');
        }
      } else {
        url = new URL(data.downloadUrl);
        if (url.protocol !== 'https:' ||
            !url.hostname.endsWith('.public.blob.vercel-storage.com') ||
            url.searchParams.get('download') !== '1') {
          throw new Error('다운로드 주소가 올바르지 않습니다.');
        }
      }
      let attachmentUrl = null;
      if (isNaver && data.lineDownloadUrl) {
        const attachment = new URL(data.lineDownloadUrl, destination.href);
        if (attachment.origin === destination.origin && attachment.pathname === destination.pathname &&
            /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(attachment.searchParams.get('lineFile') || '')) {
          attachmentUrl = attachment.href;
        }
      }
      cached = {key, url:url.href, attachmentUrl};
      if (isLine && signature() === key) installLineDownloadLink(url.href);
      return url.href;
    })();
    preparing = {key, promise};
    try { return await promise; }
    finally { if (preparing?.key === key) preparing = null; }
  }

  // LINE: a native click that opens the private Official Account chat with a prefilled request.
  function installLineDownloadLink(url) {
    const button = document.getElementById('downloadBtn');
    if (!button) return;
    if (button.tagName === 'A') {
      button.href = url;
      return;
    }
    const link = document.createElement('a');
    link.id = button.id;
    link.className = button.className;
    link.textContent = 'LINE으로 받기';
    link.href = url;
    link.rel = 'noopener';
    button.replaceWith(link);
  }

  function launchDownload(url) {
    if (isLine) {
      window.location.assign(url);
      return;
    }
    const link = document.createElement('a');
    link.href = url;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  // NAVER Blog: share the actual PNG on a fresh user gesture.
  async function prepareNaverImage() {
    const key = signature();
    if (naverImage?.key === key) return naverImage;
    const blob = await renderPngBlob();
    if (signature() !== key) throw new Error('카드 크기가 변경되었습니다. 다시 눌러 주세요.');
    naverImage = {key, blob};
    return naverImage;
  }
  function warmNaver() {
    prepareNaverImage().catch(() => {});
    warmUp();
  }
  async function downloadNaverAttachment() {
    try {
      if (cached?.key !== signature() || !cached.attachmentUrl) {
        status('이미지 준비 중...');
        await prepareDownload();
      }
      if (cached?.key !== signature() || !cached.attachmentUrl) {
        throw new Error('Attachment unavailable');
      }
      status('');
      window.location.assign(cached.attachmentUrl);
    } catch (error) {
      console.warn('NAVER attachment:', error);
      status('다운로드를 준비하지 못했습니다. 다시 눌러 주세요.');
    }
  }
  async function shareNaver() {
    if (isNaverBlog) return downloadNaverAttachment();
    const key = signature();
    const image = naverImage?.key === key ? naverImage : null;
    const original = cached?.key === key ? new URL(cached.url) : null;
    if (original) original.searchParams.delete('download');
    try {
      if (image && navigator.share) {
        const file = new File([image.blob], '2027_card.png', {type:'image/png'});
        if (!navigator.canShare || navigator.canShare({files:[file]})) {
          await navigator.share({files:[file]});
          return;
        }
      }
      if (original && navigator.share) {
        await navigator.share({url:original.href});
        return;
      }
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
    return downloadNaverAttachment();
  }

  // Button is always a download action; no copied links or long modal.
  document.addEventListener('click', event => {
    const button = event.target?.closest?.('#downloadBtn');
    if (!button) return;
    // Do not cancel LINE's native anchor click once the file is ready.
    if (isLine && button.tagName === 'A' && fontReady &&
        cached?.key === signature() && button.href === cached.url) {
      status('');
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (isNaver) {
      if (downloadPending) return;
      downloadPending = true;
      status('');
      shareNaver().finally(() => { downloadPending = false; });
      return;
    }
    if (fontReady && cached?.key === signature() && cached.url) {
      status('');
      launchDownload(cached.url);
      return;
    }
    if (downloadPending) return;
    downloadPending = true;
    status('이미지 준비 중...');
    (async () => {
      let url = await prepareDownload();
      // A rotation/resize while uploading must not serve an old layout.
      if (cached?.key !== signature()) url = await prepareDownload();
      return url;
    })().then(url => {
      status(isLine ? '채팅방에서 전송 후 저장해 주세요.' : '');
      launchDownload(url);
    }).catch(error => {
      console.error('2027TPC mobile PNG download:', error);
      status(fontReady ? (isLine ? 'LINE 카드 전송 준비 실패. 다시 눌러 주세요.' : '다운로드를 준비하지 못했습니다. 다시 눌러 주세요.') : '폰트를 불러오지 못했습니다. 다시 눌러 주세요.');
    }).finally(() => { downloadPending = false; });
  }, true);

  // Start the upload as soon as the image + verse are ready, BEFORE any card flip.
  // When background upload has finished, the Download click follows a direct GET URL.
  function warmUp() {
    if (!endpoint || !signature().split('|')[0]) return;
    prepareDownload().catch(error => console.warn('PNG background preparation:', error));
  }

  window.addEventListener('DOMContentLoaded', () => {
    // index.js registers its window listener first and sets currentVerse.
    const card = document.getElementById('postcard');

    if (isSocial && card) {
      card.classList.remove('is-flipped');
      // Capture the original flip click while keeping all text layout flat
      // at rest. Each half uses actual perspective rotation of the inner card.
      const inner = card.querySelector('.card-inner');
      let flipping = false;
      function runHalf(className, animationName, complete) {
        let finished = false;
        let fallback;
        function finish(event) {
          if (event && (event.target !== inner || event.animationName !== animationName)) return;
          if (finished) return;
          finished = true;
          clearTimeout(fallback);
          inner.removeEventListener('animationend', finish);
          card.classList.remove(className);
          complete();
        }
        inner.addEventListener('animationend', finish);
        card.classList.add(className);
        // A throttled or older app WebView might omit animationend.
        fallback = setTimeout(finish, 520);
      }
      card.addEventListener('click', event => {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (flipping) return;
        if (!inner || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          card.classList.toggle('is-flipped');
          return;
        }
        flipping = true;
        card.classList.toggle('tpc-reverse', card.classList.contains('is-flipped'));
        runHalf('tpc-turn-out', 'tpc-turn-out-v8', () => {
          card.classList.toggle('is-flipped');
          runHalf('tpc-turn-in', 'tpc-turn-in-v8', () => {
            card.classList.remove('tpc-reverse');
            flipping = false;
          });
        });
      }, true);
    }

    if (isNaver) {
      const button = document.getElementById('downloadBtn');
      if (button) button.textContent = '다운로드';
    }
    if (isLine) {
      const button = document.getElementById('downloadBtn');
      if (button) button.textContent = 'LINE으로 받기';
    }

    // Start background upload immediately, even before the front is flipped.
    // The preparation promise also gates early taps on the download button.
    if (isNaver) warmNaver();
    else warmUp();

    if (isSocial) {
      window.addEventListener('resize', () => {
        cached = null;
        if (typeof renderCurrentVerse === 'function') renderCurrentVerse();
        if (isNaver) { clearTimeout(window.__tpcNaverResize); window.__tpcNaverResize = setTimeout(warmNaver, 300); }
      });
    }
  });

  window.__TPC_SAVE_FIX = 'mobile-v12-naver-attachment';
})();
