// Short share links: a song or set, as its long link carries it, kept under an eight-letter code for 90 days in
// Upstash Redis. POST stores and gives the code; GET ?k=code gives it back

/** what a long link carries after #s= (a song) or #set= (a set) */
interface Stored {
    kind: 's' | 'set';
    data: string;
}

const DAYS = 90;
// a big set is tens of kilobytes; nothing near this
const MOST = 64 * 1024;
const CODE = /^[A-Za-z0-9_-]{8}$/;

const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** one Redis command over Upstash's REST API; null when the store isn't set up or answers wrong */
async function redis(command: (string | number)[]): Promise<unknown> {
    const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
    if (!url || !token) return null;
    const res = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(command),
    });
    if (!res.ok) return null;
    const got = (await res.json()) as { result?: unknown };
    return got.result ?? null;
}

/** the same song shared twice gets the same code: the start of its hash */
async function codeFor(s: Stored): Promise<string> {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${s.kind}:${s.data}`)));
    return btoa(String.fromCharCode(...hash))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .slice(0, 8);
}

export async function POST(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as Partial<Stored> | null;
    const kind = body?.kind;
    const data = body?.data;
    if ((kind !== 's' && kind !== 'set') || typeof data !== 'string' || !data || data.length > MOST || !/^[A-Za-z0-9_-]+$/.test(data))
        return json({ error: 'not a share' }, 400);
    const code = await codeFor({ kind, data });
    // shared again: another 90 days
    const ok = await redis(['SET', `share:${code}`, JSON.stringify({ kind, data }), 'EX', DAYS * 24 * 60 * 60]);
    return ok ? json({ code }) : json({ error: 'no store' }, 503);
}

export async function GET(request: Request): Promise<Response> {
    const code = new URL(request.url).searchParams.get('k') ?? '';
    if (!CODE.test(code)) return json({ error: 'not a code' }, 400);
    const got = await redis(['GET', `share:${code}`]);
    if (typeof got !== 'string') return json({ error: 'gone' }, 404);
    return new Response(got, { headers: { 'content-type': 'application/json' } });
}
