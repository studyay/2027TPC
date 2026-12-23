/**
 * 2027TPC v9 — Native LINE Official Account chat delivery.
 * POST /api/line-card:
 *  - application/octet-stream with allowed Origin: upload the original+preview.
 *  - application/json with x-line-signature: verified LINE webhook; reply with image.
 * Standalone Vercel Node.js Web API function (package.json already type: module).
 * Required production env: LINE_OFFICIAL_ACCOUNT_ID, LINE_CHANNEL_SECRET,
 * LINE_CHANNEL_ACCESS_TOKEN, existing BLOB_READ_WRITE_TOKEN.
 */
import { put } from '@vercel/blob';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ORIGIN = 'https://studyay.github.io';
const BLOB_SUFFIX = '.public.blob.vercel-storage.com';
const MAX_ORIGINAL = 3_200_000;
const MAX_PREVIEW = 800_000;
const MAX_PACKET = 4 + MAX_ORIGINAL + MAX_PREVIEW;
const MAX_WEBHOOK = 512_000;
const PNG_MAGIC = Buffer.from([137,80,78,71,13,10,26,10]);
const CODE_RE = /^TPC9\.([A-Za-z0-9-]{1,128})\.([0-9]{13}-[a-f0-9]{24})\.([A-Za-z0-9_-]{43})$/;
const LIFETIME = 23 * 60 * 60 * 1000;

function config() {
  const id = (process.env.LINE_OFFICIAL_ACCOUNT_ID || '').trim();
  const secret = process.env.LINE_CHANNEL_SECRET || '';
  const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN || '';
  if (!/^@[A-Za-z0-9._-]{1,80}$/.test(id) || !secret || !accessToken || !blobToken) {
    throw new Error('LINE server configuration is incomplete');
  }
  return {id, secret, accessToken, blobToken};
}
function output(data, status = 200, cors = false) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff',
      ...(cors ? {
        'Access-Control-Allow-Origin':ORIGIN,
        'Vary':'Origin'
      } : {})
    }
  });
}
function verifiedEqual(expected, supplied) {
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBounded(request, max) {
  if (Number(request.headers.get('content-length') || '0') > max || !request.body) {
    throw new Error('Body too large or missing');
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new Error('Body too large');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total);
}

function checkPng(bytes, maximum) {
  if (bytes.length < 33 || bytes.length > maximum ||
      !bytes.subarray(0,8).equals(PNG_MAGIC) ||
      bytes.subarray(12,16).toString('ascii') !== 'IHDR') return false;
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
  return w > 0 && h > 0 && w <= 2500 && h <= 2500;
}
function cardPaths(id) {
  return {original: '/line-cards/' + id + '.png', preview: '/line-cards/' + id + '-preview.png'};
}
function makeCode(label, id, blobToken) {
  const payload = 'TPC9.' + label + '.' + id;
  const digest = createHmac('sha256', blobToken).update('2027TPC-line-card:').update(payload).digest('base64url');
  return payload + '.' + digest;
}
function readCode(text, blobToken) {
  const match = CODE_RE.exec(text);
  if (!match) throw new Error('Invalid code');
  const [, label, id] = match;
  if (!verifiedEqual(makeCode(label, id, blobToken), text)) throw new Error('Invalid signature');
  const when = Number(id.slice(0,13));
  const age = Date.now() - when;
  if (!Number.isSafeInteger(when) || age < -60_000 || age >= LIFETIME) throw new Error('Expired');
  const host = 'https://' + label + BLOB_SUFFIX;
  const paths = cardPaths(id);
  return {originalContentUrl:host + paths.original, previewImageUrl:host + paths.preview};
}

async function uploadCard(request, settings) {
  let bytes;
  try { bytes = await readBounded(request, MAX_PACKET); }
  catch { return output({error:'Invalid upload size'}, 413, true); }
  if (bytes.length < 70) return output({error:'Invalid image packet'}, 400, true);
  const originalLength = bytes.readUInt32BE(0);
  if (originalLength < 33 || originalLength > MAX_ORIGINAL || originalLength + 4 >= bytes.length) {
    return output({error:'Invalid original length'}, 400, true);
  }
  const original = bytes.subarray(4, 4 + originalLength);
  const preview = bytes.subarray(4 + originalLength);
  if (!checkPng(original, MAX_ORIGINAL) || !checkPng(preview, MAX_PREVIEW)) {
    return output({error:'Invalid PNG packet'}, 400, true);
  }
  const id = Date.now() + '-' + randomBytes(12).toString('hex');
  const paths = cardPaths(id);
  const options = {
    access:'public',
    contentType:'image/png',
    addRandomSuffix:false,
    ttlDays:1,
    cacheControlMaxAge:60
  };
  const [originalResult, previewResult] = await Promise.all([
    put(paths.original.slice(1), original, options),
    put(paths.preview.slice(1), preview, options)
  ]);
  const a = new URL(originalResult.url), b = new URL(previewResult.url);
  const label = a.hostname.endsWith(BLOB_SUFFIX) ? a.hostname.slice(0, -BLOB_SUFFIX.length) : '';
  if (!/^[A-Za-z0-9-]{1,128}$/.test(label) ||
      a.protocol !== 'https:' || b.origin !== a.origin ||
      a.username || a.password || a.port || b.username || b.password ||
      a.pathname !== paths.original || b.pathname !== paths.preview) {
    throw new Error('Unexpected Blob URL');
  }
  // Native LINE chat opens with a short signed reference — not an image URL
  // or a user ID. The user must choose to send the prefilled request.
  const code = makeCode(label, id, settings.blobToken);
  const text = '말씀카드 받기\n' + code;
  const chatUrl = 'https://line.me/R/oaMessage/' + encodeURIComponent(settings.id) + '/?' + encodeURIComponent(text);
  return output({chatUrl}, 200, true);
}

async function reply(replyToken, message, settings) {
  const response = await fetch('https://api.line.me/v2/bot/message/reply', {
    method:'POST',
    headers:{
      'Authorization':'Bearer ' + settings.accessToken,
      'Content-Type':'application/json'
    },
    body:JSON.stringify({replyToken, messages:[message]}),
    signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) {
    // Never log the channel secret, token, raw webhook, or user identifier.
    console.warn('LINE reply API status', response.status);
    throw new Error('LINE reply failed');
  }
}

async function receiveWebhook(request, settings) {
  let raw;
  try { raw = await readBounded(request, MAX_WEBHOOK); }
  catch { return output({error:'Invalid webhook body'}, 413); }
  const signature = request.headers.get('x-line-signature') || '';
  const expected = createHmac('sha256', settings.secret).update(raw).digest('base64');
  if (!signature || !verifiedEqual(expected, signature)) {
    return output({error:'Invalid signature'}, 401);
  }
  let data;
  try { data = JSON.parse(raw.toString('utf8')); }
  catch { return output({error:'Invalid JSON'}, 400); }
  if (!Array.isArray(data?.events)) return output({error:'Invalid event'}, 400);
  // Reply only to the actual sender in a one-to-one Official Account chat.
  // Do not send to a group, another user, unsolicited recipients or other chats.
  const jobs = data.events.map(async event => {
    if (event.type !== 'message' || event.source?.type !== 'user' ||
        event.mode === 'standby' || event.message?.type !== 'text' ||
        typeof event.replyToken !== 'string' || !event.replyToken) return;
    const text = String(event.message.text || '').trim();
    const match = /^말씀카드 받기\s+(TPC9\.[^\s]+)$/.exec(text);
    if (!match) return;  // unrelated chat messages are untouched
    let image;
    try { image = readCode(match[1], settings.blobToken); }
    catch {
      await reply(event.replyToken, {
        type:'text', text:'말씀카드 요청이 만료되었어요. 말씀카드에서 다시 받아 주세요.'
      }, settings);
      return;
    }
    await reply(event.replyToken, {type:'image', ...image}, settings);
  });
  const results = await Promise.allSettled(jobs);
  return results.some(x => x.status === 'rejected')
    ? output({error:'Reply processing failed'}, 502)
    : output({ok:true}, 200); // also accepts LINE Console's empty Verify event
}

export function OPTIONS(request) {
  if (request.headers.get('origin') !== ORIGIN) return new Response(null,{status:403});
  return new Response(null,{status:204,headers:{
    'Access-Control-Allow-Origin':ORIGIN,
    'Access-Control-Allow-Methods':'POST, OPTIONS',
    'Access-Control-Allow-Headers':'Content-Type',
    'Access-Control-Max-Age':'600',
    'Vary':'Origin'
  }});
}

export function GET() {
  try { config(); return output({ready:true}); }
  catch { return output({ready:false}, 503); }
}

export async function POST(request) {
  const type = (request.headers.get('content-type') || '').split(';')[0].toLowerCase().trim();
  const isUpload = type === 'application/octet-stream';
  if (isUpload && request.headers.get('origin') !== ORIGIN) return output({error:'Invalid origin'},403);
  if (!isUpload && type !== 'application/json') return output({error:'Unsupported content type'},415);
  try {
    const settings = config();
    if (isUpload) return await uploadCard(request, settings);
    return await receiveWebhook(request, settings);
  } catch (error) {
    console.error('LINE card endpoint failed:', error?.message || 'Unknown error');
    return output({error:'LINE card processing unavailable'},503,isUpload);
  }
}
