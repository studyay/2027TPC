/*
 * 2027TPC / v4 - mobile in-app download and Meta text patch
 * Load AFTER index.js. Do not add a second copy of this script.
 * IMPORTANT: KakaoTalk requires a real HTTP attachment response for reliable
 * one-tap downloads. Set window.TPC_HTTP_DOWNLOAD_URL after deploying api/download.js.
 */
(() => {
  'use strict';

  const ua = navigator.userAgent || '';
  const isKakao = /KAKAOTALK/i.test(ua);
  const isNaver = /NAVER/i.test(ua);
  const isMeta = /Instagram|Threads|FBAN|FBAV|FB_IAB|FBIOS|FB4A|Facebook|Messenger/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAffected = isKakao || isNaver || isMeta;
  const FILENAME = '2027_verse_card.png';

  let httpEndpoint = '';
  try {
    const raw = String(window.TPC_HTTP_DOWNLOAD_URL || '').trim();
    if (raw) {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:') httpEndpoint = parsed.href;
    }
  } catch (error) {
    console.warn('Invalid TPC_HTTP_DOWNLOAD_URL:', error);
  }

  /*
   * Social WebViews sometimes measure text with different font metrics or
   * shrink the existing script's 17px font to 9px. Make the card larger,
   * reduce internal padding, and fit text with the actual native font.
   * This does not alter the source verse or Chrome/Naver layouts.
   */
  if (isMeta) {
    document.documentElement.classList.add('tpc-social', 'is-instagram');
    const css = document.createElement('style');
    css.textContent = `
      .tpc-social, .tpc-social body {
        -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
      }
      .tpc-social .card {
        position: relative; width: min(358px, calc(100vw - 24px)) !important;
        height: auto !important; aspect-ratio: 3 / 4;
      }
      .tpc-social .card-inner { position: absolute; inset: 0; }
      .tpc-social .card-front { display: none !important; }
      .tpc-social .card-back {
        transform: none !important; backface-visibility: visible !important;
      }
      .tpc-social .back-overlay { padding: 28px 24px !important; }
      .tpc-social #verseText {
        font-family: "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif;
        font-size: 23px; font-weight: 600;
        line-height: 1.42; margin: 0;
        white-space: pre-line; overflow-wrap: anywhere;
      }
    `;
    document.head.appendChild(css);

    if (typeof renderCurrentVerse === 'function' &&
        typeof wrapTextKoreanSafe === 'function') {
      const originalRenderVerse = renderCurrentVerse;
      renderCurrentVerse = function () {
        const el = document.getElementById('verseText');
        const overlay = el?.closest('.back-overlay');
        if (!el || !overlay || typeof currentVerse === 'undefined' || !currentVerse) {
          return originalRenderVerse();
        }
        const ctx = document.createElement('canvas').getContext('2d');
        if (!ctx) return originalRenderVerse();
        const cs = getComputedStyle(overlay);
        const px = value => parseFloat(value) || 0;
        const width = overlay.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight);
        const height = overlay.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom);
        if (width < 100 || height < 100) return originalRenderVerse();

        const family = '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
        let finalLines = [];
        let size = 23;
        const maxWidth = width * 0.97;
        const maxHeight = height * 0.96;
        for (size = 23; size >= 9; size--) {
          ctx.font = `600 ${size}px ${family}`;
          finalLines = wrapTextKoreanSafe(ctx, currentVerse, maxWidth);
          const lineHeight = size * 1.42;
          if (finalLines.length * lineHeight <= maxHeight &&
              finalLines.every(line => ctx.measureText(line).width <= maxWidth + 2)) {
            break;
          }
        }
        size = Math.max(9, size);
        el.style.fontFamily = family;
        el.style.fontWeight = '600';
        el.style.fontSize = `${size}px`;
        el.style.lineHeight = '1.42';
        el.style.margin = '0';
        el.textContent = finalLines.join('\n');
        if (typeof currentVerseLines !== 'undefined') currentVerseLines = finalLines;
      };
    }
  }

  // The existing index.js works in regular Chrome/desktop; do not intercept it.
  if (!isAffected) return;

  let cached = null;
  let objectUrl = null;
  let statusNode = null;

  function status(message) {
    const button = document.getElementById('downloadBtn');
    if (!button) return;
    if (!statusNode) {
      statusNode = document.createElement('p');
      statusNode.id = 'tpc-download-status';
      statusNode.setAttribute('role', 'status');
      statusNode.style.cssText =
        'margin:4px 0 0;color:#fff;text-align:center;' +
        'font:12px/1.5 system-ui,sans-serif;max-width:300px';
      button.insertAdjacentElement('afterend', statusNode);
    }
    statusNode.textContent = message;
  }

  function getPrepared() {
    const back = document.getElementById('cardBack');
    const image = back?.querySelector('.postcard-background');
    if (!image || !image.complete || image.naturalWidth < 1) return null;
    if (typeof makeCardBackCanvas !== 'function') return null;
    const verse = typeof currentVerse !== 'undefined' ? currentVerse : '';
    if (!verse) return null;
    const signature = verse + '|' + back.clientWidth + 'x' + back.clientHeight;
    if (cached?.signature === signature) return cached;

    // Draw from the already loaded same-origin image. No extra network fetch,
    // async font wait, or Blob URL navigation in Kakao.
    const canvas = makeCardBackCanvas(image);
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl.startsWith('data:image/png;base64,')) {
      throw new Error('PNG 인코딩 실패');
    }
    cached = { signature, canvas, dataUrl, blob: null, file: null };
    return cached;
  }

  function getBlob(prepared) {
    if (prepared.blob) return prepared.blob;
    const encoded = prepared.dataUrl.split(',')[1];
    const bytes = atob(encoded);
    const buffer = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
    prepared.blob = new Blob([buffer], { type: 'image/png' });
    return prepared.blob;
  }

  function getFile(prepared) {
    if (!prepared.file) {
      prepared.file = new File([getBlob(prepared)], FILENAME, { type: 'image/png' });
    }
    return prepared.file;
  }

  function canShareFile(prepared) {
    if (!navigator.share || !navigator.canShare || typeof File === 'undefined') {
      return false;
    }
    try { return navigator.canShare({ files: [getFile(prepared)] }); }
    catch { return false; }
  }

  // Call navigator.share() directly inside the physical click handler.
  function shareFile(prepared) {
    try {
      const p = navigator.share({ files: [getFile(prepared)], title: '2027 말씀카드' });
      Promise.resolve(p).catch(error => {
        if (error?.name !== 'AbortError') showPreview(prepared);
      });
    } catch (error) {
      console.warn('Native sharing blocked:', error);
      showPreview(prepared);
    }
  }

  function directAnchor(prepared) {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(getBlob(prepared));
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = FILENAME;
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // True HTTP attachment. The receiving API must send image/png bytes and
  // Content-Disposition: attachment, NOT base64/HTML. Works without CORS:
  // this is a plain browser form POST navigation, not an Ajax request.
  function downloadViaHTTP(prepared) {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = httpEndpoint;
    form.target = '_self';
    form.style.display = 'none';
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = 'png';
    field.value = prepared.dataUrl.split(',')[1];
    form.appendChild(field);
    document.body.appendChild(form);
    form.submit();
    setTimeout(() => form.remove(), 1500);
  }

  function showPreview(prepared) {
    document.getElementById('tpc-preview')?.remove();
    const panel = document.createElement('div');
    panel.id = 'tpc-preview';
    panel.style.cssText =
      'position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,.85);' +
      'display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;padding:20px;gap:12px';
    const img = document.createElement('img');
    img.src = prepared.dataUrl;
    img.alt = '선택한 말씀 카드 뒷면';
    img.style.cssText =
      'max-width:100%;max-height:75vh;object-fit:contain;' +
      '-webkit-touch-callout:default;-webkit-user-select:auto;user-select:auto';
    const text = document.createElement('p');
    text.textContent = '이미지를 길게 눌러 저장하세요.';
    text.style.cssText = 'color:white;font:14px system-ui,sans-serif;margin:0';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '닫기';
    close.style.cssText =
      'border:0;border-radius:8px;padding:10px 26px;background:#fff;color:#233042';
    close.onclick = () => panel.remove();
    panel.append(img, text, close);
    document.body.appendChild(panel);
  }

  document.addEventListener('click', event => {
    if (!event.target?.closest?.('#downloadBtn')) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    try {
      const prepared = getPrepared();
      if (!prepared) {
        status('카드 이미지를 불러오는 중입니다. 다시 눌러 주세요.');
        return;
      }
      status('');
      if (httpEndpoint && (isKakao || isMeta)) {
        downloadViaHTTP(prepared);
      } else if (isKakao) {
        // An in-app blob: / data: download is known to produce invalid files.
        // Prefer OS file share rather than falsely saying download succeeded.
        if (canShareFile(prepared)) shareFile(prepared);
        else status('카카오톡 저장에는 HTTP 다운로드 서버 연결이 필요합니다.');
      } else if (isMeta) {
        if (canShareFile(prepared)) shareFile(prepared);
        else showPreview(prepared);
      } else if (isNaver) {
        // Preserves the Naver direct-download behavior that currently works.
        directAnchor(prepared);
      }
    } catch (error) {
      console.error('2027TPC mobile PNG:', error);
      status('이미지 저장을 실행하지 못했습니다.');
    }
  }, true);

  function warmUp() {
    try { getPrepared(); }
    catch (error) { console.warn('PNG cache:', error); }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const image = document.querySelector('#cardBack .postcard-background');
    const scheduleWarmUp = () => setTimeout(warmUp, 50);
    if (image?.complete) scheduleWarmUp();
    else image?.addEventListener('load', scheduleWarmUp, { once: true });
    if (isMeta && document.fonts?.ready) {
      document.fonts.ready.then(() => { cached = null; warmUp(); }).catch(() => {});
    }
    window.addEventListener('resize', () => { cached = null; if (isMeta) renderCurrentVerse(); });
  });

  window.addEventListener('pagehide', () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  });
  window.__TPC_SAVE_FIX = 'mobile-v4';
})();
