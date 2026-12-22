
export default function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).send('Method not allowed');
  }

  let base64 = '';

  if (req.body && typeof req.body === 'object') {
    base64 = req.body.png;
  } else if (typeof req.body === 'string') {
    base64 = new URLSearchParams(req.body).get('png');
  }

  if (
    typeof base64 !== 'string' ||
    base64.length < 100 ||
    base64.length > 4500000
  ) {
    return res.status(413).send('Invalid PNG payload length');
  }

  base64 = base64.replace(/ /g, '+');

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return res.status(400).send('Invalid PNG base64');
  }

  const bytes = Buffer.from(base64, 'base64');

  const pngMagic = Buffer.from([
    137, 80, 78, 71, 13, 10, 26, 10
  ]);

  if (
    bytes.length < 33 ||
    bytes.length > 3500000 ||
    !bytes.subarray(0, 8).equals(pngMagic) ||
    bytes.subarray(12, 16).toString('ascii') !== 'IHDR'
  ) {
    return res.status(400).send('Not a PNG image');
  }

  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);

  if (
    width < 1 || height < 1 ||
    width > 4096 || height > 4096
  ) {
    return res.status(400).send('Invalid image dimensions');
  }

  res.setHeader('Content-Type', 'image/png');

  res.setHeader(
    'Content-Disposition',
    'attachment; filename="2027_verse_card.png"'
  );

  res.setHeader('Content-Length', String(bytes.length));
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  return res.status(200).end(bytes);
}
