// The slideshow remote's go-between: a room per slideshow, the laptop showing it and one phone driving it. The
// show's last word is kept, so a phone that joins late knows where things are; once the show ends it, the room shuts

import { DurableObject } from 'cloudflare:workers';

interface Env {
    ROOMS: DurableObjectNamespace<Room>;
}

/** a room's name: six letters and digits, nothing that reads alike */
const CODE = /^[a-z2-9]{6}$/;

export default {
    async fetch(req: Request, env: Env): Promise<Response> {
        const { pathname, searchParams } = new URL(req.url);
        const code = /^\/room\/([^/]+)$/.exec(pathname)?.[1];
        const as = searchParams.get('as');
        if (!code || !CODE.test(code) || (as !== 'show' && as !== 'remote')) return new Response('Not found', { status: 404 });
        if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a websocket', { status: 426 });
        return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    },
};

/** what the room says itself: a phone came or went, the show is over, or another phone has it */
type Word = { kind: 'phone'; on: boolean } | { kind: 'end' } | { kind: 'taken' };
const say = (ws: WebSocket, word: Word): void => ws.send(JSON.stringify(word));

export class Room extends DurableObject<Env> {
    override async fetch(req: Request): Promise<Response> {
        const q = new URL(req.url).searchParams;
        const as = q.get('as')!;
        // a phone names itself, so coming back from sleep it takes its own place again
        const id = `phone:${(q.get('id') ?? '').slice(0, 40)}`;
        const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
        const others = as === 'remote' ? this.ctx.getWebSockets('remote').filter((w) => !this.ctx.getTags(w).includes(id)) : [];
        // one phone at a time; a show that's over lets none in
        const turned = (await this.ctx.storage.get<boolean>('ended')) ? 'end' : others.length ? 'taken' : null;
        if (turned) {
            server.accept();
            say(server, { kind: turned });
            server.close(4000, turned);
            return new Response(null, { status: 101, webSocket: client });
        }
        if (as === 'remote') for (const old of this.ctx.getWebSockets(id)) old.close(4001, 'replaced');
        const phones = this.ctx.getWebSockets('remote').filter((w) => !this.ctx.getTags(w).includes(id));
        this.ctx.acceptWebSocket(server, as === 'remote' ? [as, id] : [as]);
        if (as === 'remote') {
            const last = await this.ctx.storage.get<string>('show');
            if (last) server.send(last);
            for (const show of this.ctx.getWebSockets('show')) say(show, { kind: 'phone', on: true });
        } else say(server, { kind: 'phone', on: phones.length > 0 });
        return new Response(null, { status: 101, webSocket: client });
    }

    override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
        if (typeof message !== 'string' || message.length > 64_000) return;
        const from = this.ctx.getTags(ws)[0];
        // the show tells the phone where it is, or that it's over; a phone tells the show where to go
        if (from === 'show') {
            if (message === '{"kind":"end"}') {
                await this.ctx.storage.put('ended', true);
                await this.ctx.storage.delete('show');
                for (const phone of this.ctx.getWebSockets('remote')) {
                    say(phone, { kind: 'end' });
                    phone.close(4000, 'end');
                }
                return;
            }
            await this.ctx.storage.put('show', message);
            for (const phone of this.ctx.getWebSockets('remote')) phone.send(message);
        } else {
            for (const show of this.ctx.getWebSockets('show')) show.send(message);
        }
    }

    override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
        ws.close(code === 1005 ? 1000 : code);
        const left = this.ctx.getWebSockets().filter((w) => w !== ws);
        if (this.ctx.getTags(ws)[0] === 'remote' && !left.some((w) => this.ctx.getTags(w)[0] === 'remote'))
            for (const show of left) say(show, { kind: 'phone', on: false });
        // an empty room forgets everything after a day
        if (!left.length) await this.ctx.storage.setAlarm(Date.now() + 86_400_000);
    }

    override async alarm(): Promise<void> {
        if (!this.ctx.getWebSockets().length) await this.ctx.storage.deleteAll();
    }
}
