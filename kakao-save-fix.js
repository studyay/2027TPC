/*
 * 2027TPC Kakao/Instagram mobile image export patch.
 * Load AFTER index.js with <script defer src="kakao-save-fix.js"></script>.
 * Keeps the original 575 scripture entries and the original card layout intact.
 * Avoids unsupported blob: long-press/download loops in Kakao WebView.
 */
(function () {
  'use strict';

  window.__TPC_SAVE_FIX = '2026-12-22-kakao-v2';

  const FILENAME = '2027_말씀카드_뒷면.png';
  const ua = navigator.userAgent || '';
  const isKakao = /KAKAOTALK/i.test(ua);
  const isOtherInApp = /Instagram|Threads|NAVER|Line\//i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isInApp = isKakao || isOtherInApp;

  let prepared = null;
  let preparing = null;
  let preparedObjectUrl = null;

  // A copied link can reopen the EXACT SAME verse in Safari/Chrome, not a random one.
  // Because these are classic (non-module) scripts, messages/currentVerse are available
  // as existing global lexical names declared by index.js.
  if (typeof setNewVerse === 'function' && typeof messages !== 'undefined' &&
      typeof renderCurrentVerse === 'function' && typeof breakBeforeReference === 'function') {
    const originalSetNewVerse = setNewVerse;
    setNewVerse = function () {
      const value = new URLSearchParams(location.search).get('verse');
      if (value !== null && /^\d+$/.test(value)) {
        const index = Number(value);
        if (Number.isSafeInteger(index) && index >= 0 && index < messages.length) {
          currentVerse = breakBeforeReference(messages[index]);
          renderCurrentVerse();
          return;
        }
      }
      originalSetNewVerse();
    };
  }

  const css = `
    #tpc-save-dialog { position:fixed; inset:0; z-index:2147483640;
      background:rgba(5,18,34,.86); display:flex; align-items:flex-start;
      justify-content:center; overflow:auto; padding:16px 12px 26px;
      padding-top:max(16px, env(safe-area-inset-top)); }
    #tpc-save-dialog, #tpc-save-dialog * { box-sizing:border-box; }
    #tpc-save-dialog .tpc-panel { width:min(100%,410px); margin:auto;
      background:#fff; color:#233042; border-radius:16px; padding:18px;
      text-align:center; box-shadow:0 20px 70px rgba(0,0,0,.3); }
    #tpc-save-dialog h2 { font-size:18px; margin:0 0 8px; line-height:1.4;
      font-family:system-ui,-apple-system,'Malgun Gothic',sans-serif; }
    #tpc-save-dialog p { margin:0 0 12px; font-size:13px; line-height:1.65;
      font-family:system-ui,-apple-system,'Malgun Gothic',sans-serif; }
    #tpc-save-dialog .tpc-image { display:block; width:auto; max-width:100%;
      max-height:46vh; object-fit:contain; margin:0 auto 14px;
      border-radius:8px; user-select:auto; -webkit-user-select:auto;
      -webkit-touch-callout:default; pointer-events:auto; }
    #tpc-save-dialog .tpc-action { display:block; width:100%; padding:11px 12px;
      min-height:44px; border:0; border-radius:10px; background:#233042;
      color:white; font:600 14px/1.4 system-ui,-apple-system,'Malgun Gothic',sans-serif;
      cursor:pointer; text-decoration:none; margin:8px 0 0; }
    #tpc-save-dialog .tpc-action.secondary { color:#233042; background:#f0ede5; }
    #tpc-save-dialog .tpc-help { margin-top:14px; padding:12px;
      background:#f5f5f4; border-radius:10px; text-align:left;
      font:13px/1.7 system-ui,-apple-system,'Malgun Gothic',sans-serif; }
    #tpc-save-dialog .tpc-small { display:block; margin-top:8px;
      color:#687181; font:12px/1.5 system-ui,-apple-system,'Malgun Gothic',sans-serif;
      overflow-wrap:anywhere; }
    #tpc-save-dialog .tpc-status { margin:10px 0 0; font:13px/1.5
      system-ui,-apple-system,'Malgun Gothic',sans-serif; color:#9b4226; }
  `;
  const style = document.createElement('style');
  style.id = 'tpc-save-fix-style';
  style.textContent = css;
  document.head.appendChild(style);

  function createPanel(title, description) {
    document.getElementById('tpc-save-dialog')?.remove();
    const backdrop = document.createElement('div');
    backdrop.id = 'tpc-save-dialog';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', title);
    const panel = document.createElement('div');
    panel.className = 'tpc-panel';
    const heading = document.createElement('h2');
    heading.textContent = title;
    panel.appendChild(heading);
    const info = document.createElement('p');
    info.textContent = description;
    panel.appendChild(info);
    backdrop.appendChild(panel);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) backdrop.remove(); });
    const esc = e => { if (e.key === 'Escape') { backdrop.remove(); document.removeEventListener('keydown', esc); } };
    document.addEventListener('keydown', esc);
    document.body.appendChild(backdrop);
    return { backdrop, panel };
  }

  function addButton(panel, label, callback, secondary = false) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tpc-action' + (secondary ? ' secondary' : '');
    btn.textContent = label;
    btn.addEventListener('click', callback);
    panel.appendChild(btn);
    return btn;
  }

  function addStatus(panel) {
    const status = document.createElement('p');
    status.className = 'tpc-status';
    status.setAttribute('role', 'status');
    panel.appendChild(status);
    return status;
  }

  function currentVerseLink() {
    const url = new URL(location.href);
    url.hash = '';
    if (typeof messages !== 'undefined' && typeof currentVerse !== 'undefined' &&
        typeof breakBeforeReference === 'function') {
      const i = messages.findIndex(s => breakBeforeReference(s) === currentVerse);
      if (i !== -1) url.searchParams.set('verse', String(i));
    }
    return url.toString();
  }

  async function copyVerseLink(status) {
    const url = currentVerseLink();
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(url);
      status.textContent = '현재 말씀을 유지하는 주소를 복사했습니다. Safari 또는 Chrome 주소창에 붙여넣어 열어 주세요.';
    } catch {
      // This prompt is a native, selectable fallback even when clipboard is disabled.
      window.prompt('주소를 복사해 Safari 또는 Chrome에서 열어 주세요.', url);
      status.textContent = '주소를 복사해 외부 브라우저에서 열면 같은 말씀 카드가 표시됩니다.';
    }
  }

  function makeNativeFile() {
    return new File([prepared.blob], FILENAME, { type: 'image/png' });
  }

  function canNativeShare() {
    if (!prepared || typeof File === 'undefined' || typeof navigator.share !== 'function') return false;
    try {
      return typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [makeNativeFile()] });
    } catch { return false; }
  }

  function nativeShare(status) {
    // IMPORTANT: call share() directly in this *click handler*, with no await before it.
    let promise;
    try { promise = navigator.share({ files: [makeNativeFile()], title: '2027 말씀카드' }); }
    catch (error) { status.textContent = '카카오톡이 파일 공유를 지원하지 않습니다. 외부 브라우저로 열거나 화면을 캡처해 주세요.'; return; }
    Promise.resolve(promise).then(() => {
      status.textContent = '공유 메뉴에서 사진 저장/이미지 저장을 선택하면 사진 앱에 저장할 수 있습니다.';
    }).catch(error => {
      if (error?.name === 'AbortError') return;
      status.textContent = '이 브라우저에서는 PNG 파일 공유가 차단되어 있습니다. 외부 브라우저에서 열거나 화면을 캡처해 주세요.';
      console.warn('Native image share blocked:', error);
    });
  }

  function toPngBlob(canvas) {
    return new Promise((resolve, reject) => {
      try {
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob(b => b && b.size ? resolve(b) : reject(new Error('PNG 생성 실패')), 'image/png');
        } else {
          const data = canvas.toDataURL('image/png');
          const bytes = atob(data.split(',')[1]);
          const arr = new Uint8Array(bytes.length);
          for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
          resolve(new Blob([arr], {type:'image/png'}));
        }
      } catch (err) { reject(err); }
    });
  }

  async function preparePng() {
    if (prepared) return prepared;
    if (preparing) return preparing;
    preparing = (async () => {
      if (typeof getSafeExportBackground !== 'function' || typeof makeCardBackCanvas !== 'function') {
        throw new Error('원본 index.js보다 kakao-save-fix.js를 나중에 불러와야 합니다.');
      }
      const image = await getSafeExportBackground();
      if (document.fonts?.ready) {
        await Promise.race([
          document.fonts.ready.catch(() => {}),
          new Promise(resolve => setTimeout(resolve, 1600))
        ]);
      }
      const canvas = makeCardBackCanvas(image);
      const blob = await toPngBlob(canvas);
      // Validate PNG file signature so a WebView doesn't get a mislabeled image.
      const header = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      if (header.length !== 8 || ![137,80,78,71,13,10,26,10].every((v, i) => header[i] === v)) {
        throw new Error('PNG 파일 헤더가 올바르지 않습니다.');
      }
      prepared = {blob, canvas};
      return prepared;
    })().catch(err => { preparing = null; throw err; });
    return preparing;
  }

  function previewDataUrl() {
    try { return prepared.canvas.toDataURL('image/png'); }
    catch {
      // Only as a display fallback; never present blob: URLs as an in-app save link.
      if (preparedObjectUrl) URL.revokeObjectURL(preparedObjectUrl);
      preparedObjectUrl = URL.createObjectURL(prepared.blob);
      return preparedObjectUrl;
    }
  }

  function showMobilePanel() {
    const {panel} = createPanel('말씀 카드 이미지',
      isKakao ? '카카오톡 내부에서는 임시 PNG 파일 저장이 차단되는 기기가 있습니다. 아래에서 공유하거나 외부 브라우저를 이용해 주세요.' :
      '모바일 브라우저에서는 공유 메뉴 또는 외부 브라우저를 이용해 이미지를 저장할 수 있습니다.');
    const img = document.createElement('img');
    img.className = 'tpc-image';
    img.alt = '현재 말씀을 포함한 카드 뒷면 이미지';
    img.src = previewDataUrl();
    panel.appendChild(img);
    const status = addStatus(panel);
    if (canNativeShare()) {
      addButton(panel, '공유 메뉴로 이미지 저장', () => nativeShare(status));
    }
    addButton(panel, '현재 말씀 링크 복사', () => copyVerseLink(status), !canNativeShare());
    const help = document.createElement('div');
    help.className = 'tpc-help';
    help.textContent = isIOS ?
      '아이폰: 카카오톡 화면 오른쪽 아래 또는 위의 ··· 메뉴 → Safari로 열기. Safari에서 [다운로드]를 누르세요. 안 되면 현재 미리보기 화면을 캡처할 수 있습니다.' :
      '안드로이드: 카카오톡 화면의 ⋮ 메뉴 → 다른 브라우저에서 열기(Chrome 등). 외부 브라우저에서 [다운로드]를 누르세요. 안 되면 화면 캡처를 이용할 수 있습니다.';
    panel.appendChild(help);
    const url = document.createElement('span');
    url.className = 'tpc-small';
    url.textContent = currentVerseLink();
    panel.appendChild(url);
    addButton(panel, '닫기', () => document.getElementById('tpc-save-dialog')?.remove(), true);
  }

  function doDesktopDownload() {
    if (preparedObjectUrl) URL.revokeObjectURL(preparedObjectUrl);
    preparedObjectUrl = URL.createObjectURL(prepared.blob);
    const anchor = document.createElement('a');
    anchor.href = preparedObjectUrl;
    anchor.download = FILENAME;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  function showError(err) {
    const {panel} = createPanel('이미지 준비가 완료되지 않았습니다',
      '카드 뒷면 PNG를 만드는 동안 문제가 발생했습니다. 아래 오류 정보를 확인해 주세요.');
    const status = addStatus(panel);
    status.textContent = String(err?.message || err);
    addButton(panel, '다시 시도', () => {
      panel.parentElement?.remove();
      prepared = null; preparing = null;
      void startDownload();
    });
    addButton(panel, '닫기', () => panel.parentElement?.remove(), true);
  }

  async function startDownload() {
    const button = document.getElementById('downloadBtn');
    const originalText = button?.textContent || '다운로드';
    if (button) { button.disabled = true; button.textContent = 'PNG 준비 중...'; }
    try {
      await preparePng();
      if (isInApp || isIOS) showMobilePanel();
      else doDesktopDownload();
    } catch(err) {
      console.error('2027TPC save fix:', err);
      showError(err);
    } finally {
      if (button) { button.disabled = false; button.textContent = originalText; }
    }
  }

  // Capture before the original index.js listener: its Kakao fallback loops
  // through an unsupported blob: download and must NOT run.
  document.addEventListener('click', event => {
    const target = event.target;
    if (!target || typeof target.closest !== 'function' || !target.closest('#downloadBtn')) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    void startDownload();
  }, true);

  // Warm up PNG on load. Native share is only called from the direct user click
  // on the modal's share button, preserving the browser's transient activation.
  window.addEventListener('DOMContentLoaded', () => {
    void preparePng().catch(e => console.warn('PNG preloading:', e.message));
  });
  window.addEventListener('pagehide', () => {
    if (preparedObjectUrl) URL.revokeObjectURL(preparedObjectUrl);
  });
})();
