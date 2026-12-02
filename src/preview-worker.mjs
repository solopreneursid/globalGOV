const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Robots-Tag': 'noindex, nofollow',
});

function acceptsGzip(header) {
  let gzip, wildcard;
  for (const item of (header || '').split(',')) {
    const [coding, ...parameters] = item.trim().toLowerCase().split(';');
    let quality = 1;
    for (const parameter of parameters) {
      const match = /^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/.exec(parameter);
      if (match) quality = Number(match[1]);
      else if (/^\s*q\s*=/.test(parameter)) quality = 0;
    }
    if (coding === 'gzip') gzip = quality;
    if (coding === '*') wildcard = quality;
  }
  return (gzip ?? wildcard ?? 0) > 0;
}

function decodeBase64(value) {
  const raw = atob(value);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function createPreviewHandler(assets) {
  if (!assets || typeof assets !== 'object' || Array.isArray(assets)) throw new TypeError('Invalid preview asset map.');
  return {
    async fetch(request) {
      const headers = new Headers(SECURITY_HEADERS);
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        headers.set('Allow','GET, HEAD');
        return new Response('Method not allowed.',{status:405,headers});
      }
      const pathname = new URL(request.url).pathname;
      const path = pathname === '/' ? '/index.html' : pathname;
      if (!Object.hasOwn(assets,path)) return new Response('Not found.',{status:404,headers});
      const asset = assets[path];
      headers.set('Content-Type',asset.type);
      headers.set('Cache-Control',/^\/details\/[a-f0-9]{64}\.json$/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
      headers.set('ETag',`W/\"${asset.hash}\"`);
      headers.set('Vary','Accept-Encoding');
      if (request.headers.get('If-None-Match') === headers.get('ETag')) return new Response(null,{status:304,headers});
      if (typeof asset.body === 'string') {
        return new Response(request.method === 'HEAD' ? null : asset.body, { status:200, headers });
      }
      const gzip = acceptsGzip(request.headers.get('Accept-Encoding'));
      const bytes = decodeBase64(asset.gzip);
      if (gzip) {
        headers.set('Content-Encoding','gzip');
        headers.set('Content-Length',String(bytes.byteLength));
      }
      if (request.method === 'HEAD') return new Response(null,{status:200,headers});
      const body = gzip ? bytes : new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(body,{status:200,headers,encodeBody:'manual'});
    },
  };
}
