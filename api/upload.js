/* Temporary PNG upload for GET-based in-app downloads.
 * Setup: Vercel Storage > Blob (PUBLIC) connected to this project.
 * npm dependency: @vercel/blob ^3.0.0. New files expire in one day.
 * IMPORTANT: Origin check alone is NOT abuse protection. Configure Vercel
 * Firewall rate limits and monitor public traffic / storage usage.
 */
import { put } from '@vercel/blob';
import { randomBytes } from 'node:crypto';

const ALLOWED_ORIGIN = 'https://studyay.github.io';
const MAX_SIZE = 3_800_000;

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
  if (req.method === 'OPTIONS') return res.status(origin === ALLOWED_ORIGIN ? 204 : 403).end();
  if (origin !== ALLOWED_ORIGIN) return res.status(403).json({error:'Invalid origin'});
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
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
    res.status(200).json({downloadUrl:uploaded.downloadUrl});
  } catch (error) {
    console.error('2027TPC Blob upload error:', error);
    res.status(500).json({error:'PNG storage failed'});
  }
}
