const origin = 'https://run-api.watsonzhu.cn';
const turns =
  /^\/api\/v1\/conversations\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/turns$/;

export async function forwardChat(request) {
  const { pathname } = new URL(request.url);
  if (
    request.method !== 'POST' ||
    (pathname !== '/api/v1/chat' && !turns.test(pathname))
  )
    return new Response(null, { status: 404 });

  // External rewrites can drop Vercel's geographic headers. Only forward the country hint.
  const headers = new Headers();
  for (const key of ['accept', 'content-type', 'authorization']) {
    const value = request.headers.get(key);
    if (value !== null) headers.set(key, value);
  }
  const country = request.headers.get('x-vercel-ip-country');
  if (country && /^[a-z]{2}$/i.test(country))
    headers.set('x-vercel-ip-country', country.toUpperCase());

  const timeout = AbortSignal.timeout(40000);
  try {
    const response = await fetch(origin + pathname, {
      method: 'POST',
      headers,
      body: request.body,
      duplex: 'half',
      redirect: 'error',
      signal: AbortSignal.any([request.signal, timeout]),
    });
    const outgoing = new Headers({ 'cache-control': 'no-store' });
    for (const key of ['content-type', 'x-request-id', 'vary', 'retry-after']) {
      const value = response.headers.get(key);
      if (value !== null) outgoing.set(key, value);
    }
    return new Response(response.body, {
      status: response.status,
      headers: outgoing,
    });
  } catch {
    return new Response(null, {
      status: timeout.aborted ? 504 : 502,
      headers: { 'cache-control': 'no-store' },
    });
  }
}
