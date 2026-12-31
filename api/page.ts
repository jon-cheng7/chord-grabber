// A chord page fetched for a phone: Android's share sends only the page's address, and a browser can't read
// another site's page. GET ?url=https://… gives its HTML. Only Charts' own pages may ask, only for public https pages

// a chord page is a few hundred kilobytes; nothing near this
const MOST = 3 * 1024 * 1024;

const text = (body: string, status: number): Response =>
    new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

/** a public web address: https, a named host, not an address inside a network */
function publicUrl(raw: string): URL | null {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || host.endsWith('.local') || host.endsWith('.internal'))
        return null;
    return url;
}

export async function GET(request: Request): Promise<Response> {
    // a browser says where the ask came from; only Charts itself
    if (request.headers.get('sec-fetch-site') !== 'same-origin') return text('not from Charts', 403);
    const url = publicUrl(new URL(request.url).searchParams.get('url') ?? '');
    if (!url) return text('not a public page', 400);
    let res: Response;
    try {
        res = await fetch(url, {
            redirect: 'follow',
            signal: AbortSignal.timeout(10_000),
            headers: {
                // as a phone's browser asks, which chord sites expect
                'user-agent':
                    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
                accept: 'text/html,application/xhtml+xml',
                'accept-language': 'en',
            },
        });
    } catch {
        return text('couldn’t reach the page', 502);
    }
    if (!res.ok) return text(`the page said ${res.status}`, 502);
    if (!(res.headers.get('content-type') ?? '').includes('html')) return text('not a web page', 415);
    const body = await res.text();
    if (body.length > MOST) return text('too big', 413);
    return new Response(body, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'x-page-url': res.url, 'cache-control': 'no-store' },
    });
}
