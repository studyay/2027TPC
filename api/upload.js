/* Temporary PNG upload for GET-based in-app downloads.
 * Setup: Vercel Storage > Blob (PUBLIC) connected to this project.
 * npm dependency: @vercel/blob ^3.0.0. New files expire in one day.
 * IMPORTANT: Origin check alone is NOT abuse protection. Configure Vercel
 * Firewall rate limits and monitor public traffic / storage usage.
 */
import { put } from '@vercel/blob';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';

const ALLOWED_ORIGIN = 'https://studyay.github.io';
const MAX_SIZE = 3_800_000;
const PNG_MAGIC = Buffer.from([137,80,78,71,13,10,26,10]);

// Only allow actual files created by this upload handler. The HMAC also
// prevents arbitrary URLs from being supplied to the server-side fetch.
function getBlobUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !url.hostname.endsWith('.public.blob.vercel-storage.com') ||
      !/^\/verse-cards\/[0-9]+-[a-f0-9]{16}(?:-[A-Za-z0-9_-]+)?\.png$/.test(url.pathname)) {
    throw new Error('Invalid blob URL');
  }
  url.search = '';
  url.hash = '';
  return url.href;
}

function sign(payload, secret) {
  return createHmac('sha256', secret).update('2027TPC-line-v8:').update(payload).digest('base64url');
}

function makeLineUrl(uploaded) {
  // This is the existing server-only Blob credential, not a new variable.
  const secret = process.env.BLOB_READ_WRITE_TOKEN;
  if (!secret) return null;
  const url = getBlobUrl(uploaded.url || uploaded.downloadUrl);
  const payload = Buffer.from(JSON.stringify({url, exp: Date.now() + 23 * 60 * 60 * 1000})).toString('base64url');
  const ticket = payload + '.' + sign(payload, secret);
  return '/api/upload?lineFile=' + encodeURIComponent(ticket);
}

function verifyLineTicket(ticket) {
  const secret = process.env.BLOB_READ_WRITE_TOKEN;
  if (!secret || typeof ticket !== 'string' || ticket.length > 1500 ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(ticket)) {
    throw new Error('Invalid download ticket');
  }
  const [payload, signature] = ticket.split('.');
  const expected = Buffer.from(sign(payload, secret));
  const supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    throw new Error('Invalid signature');
  }
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (!Number.isSafeInteger(data.exp) || data.exp <= Date.now()) {
    throw new Error('Expired download ticket');
  }
  return getBlobUrl(data.url);
}

async function serveLineFile(req, res, ticket) {
  let url;
  try {
    url = verifyLineTicket(ticket);
  } catch {
    return res.status(403).send('Download link expired or invalid');
  }
  try {
    // No redirect to the raw PNG: LINE must receive the file itself as an
    // attachment. Do not follow upstream redirects to other hosts.
    const upstream = await fetch(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    if (!upstream.ok || !upstream.body) {
      if (upstream.body) await upstream.body.cancel();
      return res.status(502).send('Image unavailable');
    }
    if (Number(upstream.headers.get('content-length') || '0') > MAX_SIZE) {
      await upstream.body.cancel();
      return res.status(413).send('Image too large');
    }
    const reader = upstream.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_SIZE) {
        await reader.cancel();
        return res.status(413).send('Image too large');
      }
      chunks.push(Buffer.from(value));
    }
    const bytes = Buffer.concat(chunks, total);
    if (bytes.length < 33 || !bytes.subarray(0,8).equals(PNG_MAGIC) ||
        bytes.subarray(12,16).toString('ascii') !== 'IHDR') {
      return res.status(502).send('Invalid image');
    }
    // A binary MIME type discourages the in-app image gallery; .png remains
    // the true filename, and the untouched body is a valid PNG.
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="2027_verse_card.png"');
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return res.status(200).end(req.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    console.error('2027TPC LINE download error:', error?.message);
    return res.status(502).send('Unable to download file');
  }
}

export default async function handler(req, res) {
  const origin = String(req.headers.origin || '');
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'GET' || req.method === 'HEAD') {
    const ticket = new URL(req.url || '/api/upload', 'https://2027tpc-download.vercel.app').searchParams.get('lineFile');
    if (!ticket) return res.status(400).send('Download link required');
    return serveLineFile(req, res, ticket);
  }
  if (req.method === 'OPTIONS') return res.status(origin === ALLOWED_ORIGIN ? 204 : 403).end();
  if (origin !== ALLOWED_ORIGIN) return res.status(403).json({error:'Invalid origin'});
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, GET, HEAD, OPTIONS');
    return res.status(405).json({error:'POST required'});
  }
  if (!/^image\/png(?:;|$)/i.test(String(req.headers['content-type'] || ''))) {
    return res.status(415).json({error:'PNG only'});
  }
  const length = Number(req.headers['content-length'] || '0');
  if (length > MAX_SIZE) return res.status(413).json({error:'PNG too large'});
  try {
    let bytes;
    if (Buffer.isBuffer(req.body)) bytes = req.body;
    else if (req.body instanceof Uint8Array) bytes = Buffer.from(req.body);
    else {
      const chunks = [];
      let total = 0;
      for await (const part of req) {
        total += part.length;
        if (total > MAX_SIZE) return res.status(413).json({error:'PNG too large'});
        chunks.push(part);
      }
      bytes = Buffer.concat(chunks);
    }
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (bytes.length < 33 || bytes.length > MAX_SIZE ||
        !bytes.subarray(0,8).equals(png) ||
        bytes.subarray(12,16).toString('ascii') !== 'IHDR') {
      return res.status(400).json({error:'Invalid PNG'});
    }
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    if (width < 1 || height < 1 || width > 2500 || height > 2500) {
      return res.status(400).json({error:'Invalid image dimensions'});
    }
    const path = `verse-cards/${Date.now()}-${randomBytes(8).toString('hex')}.png`;
    const uploaded = await put(path, bytes, {
      access: 'public',
      contentType: 'image/png',
      ttlDays: 1,
      cacheControlMaxAge: 60,
    });
    // The original downloadUrl is untouched, so Kakao/Threads keep the
    // successful v7 path. LINE ticket creation cannot fail their uploads.
    let lineDownloadUrl = null;
    try { lineDownloadUrl = makeLineUrl(uploaded); }
    catch (error) { console.warn('LINE ticket unavailable:', error?.message); }
    res.status(200).json({downloadUrl:uploaded.downloadUrl, lineDownloadUrl});
  } catch (error) {
    console.error('2027TPC Blob upload error:', error);
    res.status(500).json({error:'PNG storage failed'});
  }
}
