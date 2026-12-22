
/*
 * 2027TPC 카카오톡 원클릭 PNG 저장
 * 기존 index.js는 수정하지 않습니다.
 * 반드시 index.js 다음에 불러오세요.
 */

(() => {
  'use strict';

  const FILENAME = '2027_말씀카드_뒷면.png';
  const ua = navigator.userAgent || '';
  const isKakao = /KAKAOTALK/i.test(ua);
  const isThreads = /Threads|Instagram/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' &&
     navigator.maxTouchPoints > 1);

  let prepared = null;
  let downloadObjectUrl = null;
  let rendering = null;

  // 저장이 제한된 기기에서만 보여줄 간단한 미리보기
  const style = document.createElement('style');

  style.textContent = `
    #tpc-save-simple {
      position: fixed;
      inset: 0;
      z-index: 2147483640;
      background: rgba(0,0,0,.8);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      overflow: auto;
    }

    #tpc-save-simple .tpc-box {
      width: min(100%,350px);
      background: #fff;
      border-radius: 14px;
      padding: 18px;
      text-align: center;
      color: #233042;
    }

    #tpc-save-simple p {
      font: 500 14px/1.5 system-ui,sans-serif;
      margin: 0 0 12px;
    }

    #tpc-save-simple img {
      display: block;
      width: auto;
      max-width: 100%;
      max-height: 62vh;
      object-fit: contain;
      margin: 0 auto 12px;
      -webkit-user-select: auto;
      user-select: auto;
      -webkit-touch-callout: default;
      pointer-events: auto;
    }

    #tpc-save-simple button {
      border: 0;
      border-radius: 8px;
      padding: 10px 24px;
      background: #233042;
      color: #fff;
      font: 14px system-ui,sans-serif;
      cursor: pointer;
    }
  `;

  document.head.appendChild(style);

  function showSimplePreview() {
    document.getElementById('tpc-save-simple')?.remove();

    const panel = document.createElement('div');
    panel.id = 'tpc-save-simple';

    const box = document.createElement('div');
    box.className = 'tpc-box';

    const hint = document.createElement('p');
    hint.textContent = '이미지를 길게 눌러 저장하세요.';

    const img = document.createElement('img');
    img.alt = '내가 뽑은 말씀 카드';
    img.src = prepared.canvas.toDataURL('image/png');

    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '닫기';
    close.addEventListener('click', () => panel.remove());

    panel.addEventListener('click', event => {
      if (event.target === panel) panel.remove();
    });

    box.append(hint, img, close);
    panel.appendChild(box);
    document.body.appendChild(panel);
  }

  async function preparePng() {
    if (prepared) return prepared;
    if (rendering) return rendering;

    rendering = (async () => {
      if (
        typeof getSafeExportBackground !== 'function' ||
        typeof makeCardBackCanvas !== 'function' ||
        typeof canvasToPngBlob !== 'function'
      ) {
        throw new Error(
          'index.js 다음에 kakao-save-fix.js를 불러와야 합니다.'
        );
      }

      const background = await getSafeExportBackground();

      if (document.fonts?.ready) {
        await Promise.race([
          document.fonts.ready.catch(() => {}),
          new Promise(resolve => setTimeout(resolve, 1200))
        ]);
      }

      const canvas = makeCardBackCanvas(background);
      const blob = await canvasToPngBlob(canvas);

      if (!blob || !blob.size) {
        throw new Error('PNG 이미지 생성 실패');
      }

      prepared = { canvas, blob };
      return prepared;
    })().finally(() => {
      rendering = null;
    });

    return rendering;
  }

  
function saveForThreads() {
  const file = new File(
    [prepared.blob],
    FILENAME,
    { type: 'image/png' }
  );

  if (
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      navigator.share({
        files: [file],
        title: '2027 말씀카드'
      }).catch(error => {
        if (error.name !== 'AbortError') {
          showSimplePreview();
        }
      });
      return;
    } catch (error) {
      console.warn(error);
    }
  }

  showSimplePreview();
}


  function clickDownload() {
    const a = document.createElement('a');
    a.download = FILENAME;
    a.style.display = 'none';

    if (isKakao && isIOS) {
      // 아이폰 카카오톡: PNG Data URL
      a.href = prepared.canvas.toDataURL('image/png');
    } else {
      // 안드로이드 카카오톡 및 일반 브라우저
      if (downloadObjectUrl) {
        URL.revokeObjectURL(downloadObjectUrl);
      }

      downloadObjectUrl = URL.createObjectURL(prepared.blob);
      a.href = downloadObjectUrl;
    }

    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // 기존 index.js의 다운로드 이벤트보다 먼저 실행
  document.addEventListener('click', event => {
    if (!event.target?.closest?.('#downloadBtn')) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (!prepared) {
      const btn = document.getElementById('downloadBtn');

      if (btn) {
        btn.disabled = true;
        btn.textContent = '이미지 준비 중...';
      }

      void preparePng().then(() => {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '다운로드';
        }
      }).catch(error => {
        console.error('PNG preparation:', error);

        if (btn) {
          btn.disabled = false;
          btn.textContent = '다운로드';
        }

        alert('이미지를 준비하지 못했습니다.');
      });

      return;
    }

    try {
  if (isThreads) {
    saveForThreads();
  } else {
    clickDownload();
  }
} catch (error) {
  console.warn('이미지 저장 오류:', error);
  showSimplePreview();
}
 catch (error) {
      console.warn('Direct download failed:', error);
      showSimplePreview();
    }
  }, true);

  // 페이지 진입 시 미리 PNG 생성
  window.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('downloadBtn');

    if (btn) {
      btn.disabled = true;
      btn.textContent = '이미지 준비 중...';
    }

    void preparePng().then(() => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '다운로드';
      }
    }).catch(error => {
      console.warn('PNG preloading:', error);

      if (btn) {
        btn.disabled = false;
        btn.textContent = '다운로드';
      }
    });
  });

  window.addEventListener('pagehide', () => {
    if (downloadObjectUrl) {
      URL.revokeObjectURL(downloadObjectUrl);
    }
  });

  window.__TPC_SAVE_FIX = 'one-tap-kakao-platform-specific';
})();
