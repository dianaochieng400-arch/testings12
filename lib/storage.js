// Signed upload addresses for outside storage. The browser then sends the video straight to the bucket.
//  - Yandex Object Storage speaks the S3 protocol: AWS Signature V4 (query string).
//  - Alibaba Cloud OSS: its own signature, version 1 (HMAC-SHA1).
const crypto = require('crypto');
const hmac = (k, d, enc) => crypto.createHmac('sha256', k).update(d).digest(enc);
const sha = d => crypto.createHash('sha256').update(d).digest('hex');
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = p => p.split('/').map(enc).join('/');

function sigv4Presign({ method, host, path, region, service = 's3', accessKey, secret, expires = 900, signedHeaders = {}, now = new Date() }) {
  const amz = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''), date = amz.slice(0, 8), scope = date + '/' + region + '/' + service + '/aws4_request';
  const hdrs = { host, ...signedHeaders }, names = Object.keys(hdrs).map(x => x.toLowerCase()).sort();
  const q = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': accessKey + '/' + scope, 'X-Amz-Date': amz, 'X-Amz-Expires': String(expires), 'X-Amz-SignedHeaders': names.join(';') };
  const qs = Object.keys(q).sort().map(k => enc(k) + '=' + enc(q[k])).join('&');
  const lower = Object.fromEntries(Object.entries(hdrs).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const canonical = [method, path, qs, names.map(n => n + ':' + lower[n]).join('\n') + '\n', names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + secret, date), region), service), 'aws4_request');
  return qs + '&X-Amz-Signature=' + hmac(key, ['AWS4-HMAC-SHA256', amz, scope, sha(canonical)].join('\n'), 'hex');
}

function ossSign(stringToSign, secret) { return crypto.createHmac('sha1', secret).update(stringToSign).digest('base64'); }

// Returns { url, headers, publicUrl } for a PUT of one object.
function presignPut(provider, cfg, key, contentType, size) {
  const safeKey = encPath(key);
  if (provider === 'yandex') {
    const host = 'storage.yandexcloud.net', path = '/' + enc(cfg.bucket) + '/' + safeKey;
    const query = sigv4Presign({ method: 'PUT', host, path, region: 'ru-central1', accessKey: cfg.keyId, secret: cfg.secret, signedHeaders: { 'content-length': size } });
    return { url: 'https://' + host + path + '?' + query, headers: { 'Content-Type': contentType }, publicUrl: cfg.publicBase ? cfg.publicBase.replace(/\/$/, '') + '/' + safeKey : 'https://' + host + path };
  }
  if (provider === 'alibaba') {
    const expires = Math.floor(Date.now() / 1000) + 900, host = cfg.bucket + '.' + cfg.endpoint;
    const sig = ossSign(['PUT', '', contentType, String(expires), '/' + cfg.bucket + '/' + key].join('\n'), cfg.secret);
    return { url: 'https://' + host + '/' + safeKey + '?OSSAccessKeyId=' + enc(cfg.keyId) + '&Expires=' + expires + '&Signature=' + enc(sig), headers: { 'Content-Type': contentType }, publicUrl: cfg.publicBase ? cfg.publicBase.replace(/\/$/, '') + '/' + safeKey : 'https://' + host + '/' + safeKey };
  }
  throw new Error('Unknown storage provider.');
}
module.exports = { sigv4Presign, ossSign, presignPut };
