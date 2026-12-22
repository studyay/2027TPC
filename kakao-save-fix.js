/* 2027TPC unified mobile download patch, 2026-12-22.
 * Load directly AFTER index.js. Keep the 575-verse data unchanged.
 * This patch never invokes navigator.share(), never opens a save modal,
 * and never disables the download button while waiting for fonts/fetch.
 * For Kakao Android reliable downloads, set TPC_HTTP_DOWNLOAD_URL to your
 * OWN deployed Content-Disposition endpoint. GitHub Pages cannot host it.
 */
(() => {
  'use strict';

  const ua = navigator.userAgent || '';
  const isKakao = /KAKAOTALK/i.test(ua);
  const isThreads = /Threads|Instagram/i.test(ua);
  const isNaver = /NAVER/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isAffected = isKakao || isThreads || isNaver;
  const FILENAME = '2027_말씀카드_뒷면.png';
  const HTTP_ENDPOINT = String(window.TPC_HTTP_DOWNLOAD_URL || '').trim();

  // Make the Threads scripture text larger WITHOUT breaking the original
  // dynamic font-fit logic. CSS loads before index.js's DOMContentLoaded.
  if (isThreads) {
    document.documentElement.classList.add('tpc-threads');
    const css = document.createElement('style');
    css.textContent = `
      .tpc-threads .card {
        width: min(358px, calc(100vw - 24px));
        height: auto;
        aspect-ratio: 3 / 4;
        position: relative;
      }
      .tpc-threads .card-inner { position: absolute; inset: 0; }
      .tpc-threads .back-overlay { padding: 30px 30px; }
      .tpc-threads .p-message {
        font-family: -apple-system, BlinkMacSystemFont,
          'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif;
        font-size: 21px;
        line-height: 1.55;
        margin-bottom: 10px;
      }
    `;
    document.head.appendChild(css);
  }

  // Chrome/desktop already worked. Do not override them.
  if (!isAffected) return;

  let cached = null;
  let objectURL = null;
  let statusNode = null;

  function showShortStatus(message) {
    const button = document.getElementById('downloadBtn');
    if (!button) return;
    if (!statusNode) {
      statusNode = document.createElement('p');
      statusNode.id = 'tpc-download-status';
      statusNode.setAttribute('role', 'status');
      statusNode.style.cssText =
        'margin:6px 0 0;color:#fff;text-align:center;' +
        'font:12px/1.5 system-ui,sans-serif;max-width:290px';
      const parent = button.parentNode;
      parent.insertBefore(statusNode, button.nextSibling);
    }
    statusNode.textContent = message;
  }

  function fromDataURL(url) {
    const bin = atob(url.split(',')[1]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], {type: 'image/png'});
  }

  function backImageReady() {
    const img = document.querySelector('#cardBack .postcard-background');
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }

  // The on-screen card's img is already same-origin. Do not fetch it again
  // and do not await remote fonts. The original renderer handles text fitting.
  function prepareSynchronously() {
    const img = backImageReady();
    if (!img) return null;
    if (typeof makeCardBackCanvas !== 'function') return null;
    const verse = typeof currentVerse !== 'undefined' ? currentVerse : '';
    const back = document.getElementById('cardBack');
    const signature = verse + '|' + back?.clientWidth + 'x' + back?.clientHeight;
    if (cached && cached.signature === signature) return cached;

    const canvas = makeCardBackCanvas(img);
    const dataURL = canvas.toDataURL('image/png');
    if (!dataURL.startsWith('data:image/png;base64,')) {
      throw new Error('PNG 인코딩에 실패했습니다.');
    }
    cached = {signature, dataURL, blob: null};
    return cached;
  }

  function getBlob(prepared) {
    if (!prepared.blob) prepared.blob = fromDataURL(prepared.dataURL);
    return prepared.blob;
  }

  function openDownload(url) {
    const a = document.createElement('a');
    a.download = FILENAME;
    a.href = url;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Reliable Android Kakao requires an actual HTTP response with
  // Content-Disposition: attachment. The endpoint is optional and must
  // belong to the site operator (see api/download.js in the package).
  function submitHttpDownload(prepared) {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = HTTP_ENDPOINT;
    form.target = '_self';
    form.style.display = 'none';
    const data = document.createElement('input');
    data.type = 'hidden';
    data.name = 'png';
    data.value = prepared.dataURL.split(',')[1];
    form.appendChild(data);
    document.body.appendChild(form);
    form.submit();
    setTimeout(() => form.remove(), 1000);
  }

  function directDownload(prepared) {
    if (isKakao && isAndroid && /^https:\/\//i.test(HTTP_ENDPOINT)) {
      submitHttpDownload(prepared);
      return;
    }

    // Kakao iOS officially supports data URL. Other iOS in-app browsers
    // can ignore blob/download; data URL is the first reasonable attempt.
    if (isIOS) {
      openDownload(prepared.dataURL);
      return;
    }

    // Android Naver/Threads: direct anchor download, not navigator.share().
    // Android Kakao may reject temporary blob URLs; use HTTP endpoint above
    // when reliable Kakao Android support is required.
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = URL.createObjectURL(getBlob(prepared));
    openDownload(objectURL);
  }

  // Capture before index.js's own download listener to prevent its popup
  // and its navigator.share() path. A single button tap triggers download.
  document.addEventListener('click', event => {
    if (!event.target?.closest?.('#downloadBtn')) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    try {
      const ready = prepareSynchronously();
      if (ready) {
        if (statusNode) statusNode.textContent = '';
        directDownload(ready);
      } else {
        // Image not loaded yet; do not trap users in a spinner or a modal.
        showShortStatus('카드 이미지 로딩 중입니다. 잠시 후 다시 눌러 주세요.');
      }
    } catch (error) {
      console.error('2027TPC save:', error);
      showShortStatus('이미지를 저장할 수 없습니다.');
    }
  }, true);

  // Prepare silently, and only after the already displayed card image loads.
  // This avoids long external font loading and duplicate fetch requests.
  const warmUp = () => {
    if (!backImageReady()) return;
    const run = () => {
      try { prepareSynchronously(); }
      catch (err) { console.warn('card prepare:', err); }
    };
    if (window.requestIdleCallback) requestIdleCallback(run, {timeout: 400});
    else setTimeout(run, 0);
  };

  document.addEventListener('DOMContentLoaded', () => {
    const img = document.querySelector('#cardBack .postcard-background');
    if (img?.complete) warmUp();
    else img?.addEventListener('load', warmUp, {once: true});
  });
  window.addEventListener('pagehide', () => {
    if (objectURL) URL.revokeObjectURL(objectURL);
  });
  window.__TPC_SAVE_FIX = 'mobile-unified-v3';
})();
