// Safe website reading for the server: public addresses only, and the connection is pinned to the address we checked.
const dns = require('dns').promises;
const net = require('net');
const https = require('https');
const http = require('http');

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const x = ip.toLowerCase();
  if (x.startsWith('::ffff:') && net.isIPv4(x.slice(7))) return privateIp(x.slice(7));
  return x === '::1' || x === '::' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff');
}
const looksLikeSite = t => !/\s/.test(t) && /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(t);
// Resolve the address ourselves, refuse private networks, and pin the connection to the checked address.
async function checked(u) {
  let x;
  try { x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); } catch (e) { return null; }
  if (!['http:', 'https:'].includes(x.protocol) || x.username || x.password) return null;
  if (x.port && !['80', '443'].includes(x.port)) return null;
  let ips;
  if (net.isIP(x.hostname)) ips = [x.hostname];
  else { try { ips = (await dns.lookup(x.hostname, { all: true })).map(r => r.address); } catch (e) { return null; } }
  if (!ips.length || ips.some(privateIp)) return null;
  return { url: x, ip: ips[0] };
}
function getOnce({ url, ip }) {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request({
      hostname: url.hostname, port: url.port || undefined, path: url.pathname + url.search, method: 'GET', timeout: 5000,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; AIAppAdviceBot/1.0)', accept: 'text/html,text/plain' },
      lookup: (h, o, cb) => (o && o.all ? cb(null, [{ address: ip, family: net.isIPv6(ip) ? 6 : 4 }]) : cb(null, ip, net.isIPv6(ip) ? 6 : 4)),
    }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.resume(); return resolve({ redirect: new URL(r.headers.location, url).toString() }); }
      if (r.statusCode !== 200 || !/html|text/i.test(r.headers['content-type'] || '')) { r.resume(); return resolve(null); }
      const parts = []; let n = 0;
      r.on('data', d => { n += d.length; if (n <= 400000) parts.push(d); else r.destroy(); });
      r.on('end', () => resolve({ html: Buffer.concat(parts).toString('utf8') }));
      r.on('close', () => resolve({ html: Buffer.concat(parts).toString('utf8') }));
      r.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}
async function fetchPage(u) {
  let cur = await checked(u);
  for (let i = 0; i < 4 && cur; i++) {
    let r; try { r = await getOnce(cur); } catch (e) { return null; }
    if (!r) return null;
    if (r.html !== undefined) return r.html;
    cur = await checked(r.redirect);
  }
  return null;
}
module.exports = { fetchPage, checked, privateIp, looksLikeSite };
