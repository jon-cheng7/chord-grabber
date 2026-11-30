// Groove: the held chord as a looping pattern, in tempo, until the next tap. The beat keeps running, and a tap
// lands the next chord on the nearest beat

import {
    clock,
    holdChord,
    padNote,
    pluck,
    stopHeld,
    voice,
    type Voice,
} from './audio.ts';
import { transposeChord } from './music/theory.ts';

export type Meter = '4/4' | '3/4' | '6/8' | '12/8';

/** a tempo counts beats: quarters, or dotted quarters in 6/8 and 12/8 */
export const METERS: Record<
    Meter,
    { beats: number; per: number; feel: 'four' | 'three' | 'compound' }
> = {
    '4/4': { beats: 4, per: 4, feel: 'four' },
    '3/4': { beats: 3, per: 4, feel: 'three' },
    '6/8': { beats: 2, per: 3, feel: 'compound' },
    '12/8': { beats: 4, per: 3, feel: 'compound' },
};

// one token per step: 16ths in 4/4 and 3/4, 8ths in 6/8 and 12/8; a short bar repeats to fill
//   B bass root   F its fifth   O its octave   1–9 the chord's notes upwards, past the top an octave up
//   C the whole chord   P the chord held on a pad until the next   . rest
export const PATTERNS = {
    hold: { label: 'Hold', about: 'rings', bars: null },
    up: {
        label: 'Up',
        about: 'rising arps',
        bars: {
            four: 'B . 1 . 2 . 3 . 4 . 5 . 6 . 7 .',
            three: 'B . 1 . 2 . 3 . 4 . 5 .',
            compound: 'B 1 2 3 4 5',
        },
    },
    down: {
        label: 'Down',
        about: 'falling arps',
        bars: {
            four: 'B . 7 . 6 . 5 . 4 . 3 . 2 . 1 .',
            three: 'B . 6 . 5 . 4 . 3 . 2 .',
            compound: 'B 6 5 4 3 2',
        },
    },
    updown: {
        label: 'Up and down',
        about: 'rolling 16ths',
        bars: {
            four: 'B 1 2 3 4 5 4 3 F 1 2 3 4 5 4 3',
            three: 'B 1 2 3 4 3 F 1 2 3 4 3',
            compound: 'B 1 2 3 2 1',
        },
    },
    pulse: {
        label: 'Pad pulse',
        about: 'pad and 8ths',
        bars: {
            four: 'PBO . O . O . O . O . O . O . O .',
            three: 'PBO . O . O . O . O . O .',
            compound: 'PBO O O O O O',
        },
    },
    pick: {
        label: 'Fingerpick',
        about: 'finger plucked style',
        // strings: each note rings on till it's picked again or the chord changes
        strings: true,
        bars: {
            four: 'B4 . 2 . F3 . 2 . B5 . 2 . F3 . 2 .',
            three: 'B4 . 2 . F3 . 2 . F3 . 2 .',
            compound: 'B4 2 3 F3 2 3',
        },
    },
    drive: {
        label: 'Drive',
        about: 'upbeat stabs',
        // the chord on 3 + 3 + 2, the bass under the first of each
        bars: {
            four: 'BC . . C . . OC . B . . C . . C .',
            three: 'BC . . C . . OC . C . C .',
            compound: 'BC . C OC C C',
        },
    },
    ballad: {
        label: 'Piano ballad',
        about: 'two hands',
        bars: {
            four: 'BC . F . O . 3 . FC . O . 2 . 3 .',
            three: 'BC . F . O . 3 . 2 . 1 .',
            compound: 'BC F O 3 O F',
        },
    },
} as const;

export type Pattern = keyof typeof PATTERNS;

export interface Groove {
    pattern: Pattern;
    meter: Meter;
    bpm: number;
}

export const GROOVE: Groove = { pattern: 'hold', meter: '4/4', bpm: 72 };
export const BPM_MIN = 40;
export const BPM_MAX = 220;

/** a groove from a file or storage, checked field by field */
export function readGroove(v: unknown): Groove | undefined {
    if (!v || typeof v !== 'object') return undefined;
    const o = v as Record<string, unknown>;
    if (typeof o.pattern !== 'string' || !(o.pattern in PATTERNS)) return undefined;
    if (typeof o.meter !== 'string' || !(o.meter in METERS)) return undefined;
    if (typeof o.bpm !== 'number') return undefined;
    return {
        pattern: o.pattern as Pattern,
        meter: o.meter as Meter,
        bpm: Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(o.bpm))),
    };
}

let groove: Groove = GROOVE;
let notes: number[] = [];
let prev: number[] | null = null;
/** what's been played and not yet let go: from at, ringing until */
let ringing: { v: Voice; n: number; at: number; until: number; upper: boolean }[] = [];
let pad: { v: Voice; at: number }[] = [];
let padded = false;
let timer = 0;
let nextAt = 0;
let pos = 0;
/** the ending under way: its step in the bar, and the chord it comes home to */
let ending: { i: number; home: string; then: string } | null = null;
/** the latest beat scheduled: the grid the next chord lands on */
let beatAt = 0;
/** a sample's end: the loop stops there and lets its last notes ring a moment; 0 when it isn't one */
let sampleEnd = 0;
/** a Hold sample's let-go, waiting */
let held = 0;

// scheduled this far ahead, checked this often
const AHEAD = 0.12;
const EVERY = 25;
// upper notes left ringing at once; older ones let go as new ones come
const RING = 4;

/** seconds per step */
const step = (): number => 60 / groove.bpm / METERS[groove.meter].per;

/** the bar's tokens, one per step */
function bar(): string[] {
    const m = METERS[groove.meter];
    const bars = PATTERNS[groove.pattern].bars;
    if (!bars) return [];
    const tokens = bars[m.feel].split(/\s+/);
    return Array.from(
        { length: m.beats * m.per },
        (_, i) => tokens[i % tokens.length] ?? '.',
    );
}

/** the nth of the chord's upper notes, past the top an octave up */
const upper = (n: number): number | null => {
    const tones = notes.slice(1);
    if (!tones.length) return null;
    const k = n - 1;
    return tones[k % tones.length]! + 12 * Math.floor(k / tones.length);
};

/** on strings, a note rings till the same one's picked again; the chord changing quiets the lot */
const strung = (): boolean => 'strings' in PATTERNS[groove.pattern];

function ring(n: number, at: number, level: number, high: boolean, len: number): void {
    if (high && strung()) {
        for (const r of ringing)
            if (r.upper && r.n === n && r.until > at) {
                r.v.stop(at);
                r.until = at;
            }
        len = Math.max(len, (60 / groove.bpm) * 8);
    } else if (high) {
        // the oldest upper notes give way, so a fast pattern never piles up
        const up = ringing.filter((r) => r.upper && r.until > at);
        for (const r of up.slice(0, Math.max(0, up.length - RING + 1))) {
            r.v.stop(at);
            r.until = at;
        }
    }
    const v = pluck(n, at, level, high);
    v.stop(at + len);
    ringing.push({ v, n, at, until: at + len, upper: high });
}

function play(token: string, at: number, first: boolean): void {
    const bass = notes[0];
    if (bass === undefined) return;
    const beat = 60 / groove.bpm;
    const accent = first ? 1.2 : 1;
    for (const ch of token) {
        if (ch === 'P' && !padded) {
            padded = true;
            pad = notes.slice(1).map((n) => ({ v: padNote(n, at, 0.1), at }));
        } else if (ch === 'B' || ch === 'F' || ch === 'O') {
            const n = bass + (ch === 'F' ? 7 : ch === 'O' ? 12 : 0);
            ring(n, at, (ch === 'O' ? 0.11 : 0.18) * accent, false, beat * 2);
        } else if (ch === 'C') {
            for (const n of notes.slice(1)) ring(n, at, 0.08 * accent, true, beat * 1.5);
        } else if (ch >= '1' && ch <= '9') {
            const n = upper(Number(ch));
            if (n !== null) ring(n, at, 0.12 * accent, true, Math.min(beat * 1.5, step() * 6));
        }
    }
}

function tick(): void {
    const now = clock();
    const tokens = bar();
    if (!tokens.length) return;
    ringing = ringing.filter((r) => r.until > now);
    const per = METERS[groove.meter].per;
    while (nextAt < now + AHEAD) {
        if (sampleEnd && nextAt >= sampleEnd - 0.001) {
            window.clearInterval(timer);
            timer = 0;
            sampleEnd = 0;
            quiet(nextAt + 0.8);
            return;
        }
        if (ending) {
            const len = tokens.length;
            if (ending.i >= len) {
                finish(nextAt, ending.home);
                return;
            }
            // halfway: the second chord of the two
            if (ending.i === Math.floor(len / 2)) chord(ending.then, nextAt);
            play(tokens[ending.i]!, nextAt, ending.i === 0);
            // easing off into the last chord: each step a little longer than the one before
            nextAt += step() * (1 + 0.6 * (ending.i / len) ** 2);
            ending.i++;
            continue;
        }
        if (pos % per === 0) beatAt = nextAt;
        play(tokens[pos]!, nextAt, pos === 0);
        nextAt += step();
        pos = (pos + 1) % tokens.length;
    }
}

/** a chord name's root, and whether it's minor */
const root = (name: string): string => /^[A-G][#b]?/.exec(name)?.[0] ?? name;
const minorOf = (name: string): boolean => /^[A-G][#b]?m(?!aj)/.test(name);

/** the pattern carries on over another chord from at: what was ringing lets go there */
function chord(name: string, at: number): void {
    for (const r of ringing) if (r.until > at) r.v.stop(at);
    ringing = ringing.filter((r) => r.until <= at);
    notes = voice(name, prev);
    if (notes.length) prev = notes.slice(1);
}

/** the last chord: home with its ninth, rolled up from the root and fifth, left to ring; then the loop stops */
function finish(at: number, home: string): void {
    window.clearInterval(timer);
    timer = 0;
    ending = null;
    chord(`${root(home)}${minorOf(home) ? 'madd9' : 'add9'}`, at);
    const bass = notes[0];
    if (bass === undefined) return;
    const ring = (60 / groove.bpm) * 8;
    const roll = [bass, bass + 7, bass + 12, ...notes.slice(1)];
    roll.forEach((n, k) => {
        const upper = k > 2;
        const when = at + k * 0.035;
        const v = pluck(n, when, k === 0 ? 0.2 : upper ? 0.1 : 0.12, upper);
        v.stop(when + ring);
        ringing.push({ v, n, at: when, until: when + ring, upper });
    });
    // a pad fades under it
    for (const p of pad) p.v.stop(at + ring * 0.5);
}

/** the two chords of each ending's bar, from home: they take turns, one each time a song ends */
const ENDINGS: ((home: string) => [string, string])[] = [
    // the plagal "amen": IV, then home held up by its fourth
    (home) => [
        `${transposeChord(root(home), 5, false)}${minorOf(home) ? 'madd9' : 'add9'}`,
        `${root(home)}sus4`,
    ],
    // a lift: ♭VI, ♭VII, home
    (home) => [transposeChord(root(home), 8, true), transposeChord(root(home), 10, true)],
];
let turn = 0;

/** the ending, on the nearest beat: a bar of two chords leading home, slowing into home with its ninth.
 *  false when there's no pattern running to end */
export function end(home: string): boolean {
    if (!timer || ending || !PATTERNS[groove.pattern].bars) return false;
    const now = clock();
    const beat = 60 / groove.bpm;
    const target = beatAt + Math.round((now - beatAt) / beat) * beat;
    const at = Math.max(target, now + SOON);
    const [first, then] = ENDINGS[turn++ % ENDINGS.length]!(home);
    chord(first, at);
    ending = { i: 0, home, then };
    nextAt = at;
    tick();
    return true;
}

/** everything from when on lets go; notes queued past it never sound */
const quiet = (when: number): void => {
    for (const r of ringing) if (r.until > when) r.v.stop(when);
    for (const p of pad) p.v.stop(when);
    ringing = [];
    pad = [];
    padded = false;
};

/** how the next chord plays: on Hold it rings, else the pattern loops */
export function setGroove(next: Groove): void {
    groove = next;
}

// how soon a change can still be scheduled: a hair past now
const SOON = 0.015;

/** a chord until the next: rung, or looped in the groove. While it runs, a change lands on the nearest beat:
 *  a tap a little early waits for it, a little late plays straight away and picks the bar up where the grid is */
export function hold(name: string): void {
    sampleEnd = 0;
    window.clearTimeout(held);
    if (!PATTERNS[groove.pattern].bars) {
        stopGroove(false);
        holdChord(name);
        return;
    }
    stopHeld();
    const now = clock();
    const next = voice(name, prev);
    if (next.length) prev = next.slice(1);
    const beat = 60 / groove.bpm;
    if (!timer) {
        quiet(now);
        notes = next;
        nextAt = beatAt = now + 0.03;
        pos = 0;
        ending = null;
        timer = window.setInterval(tick, EVERY);
        tick();
        return;
    }
    const target = beatAt + Math.round((now - beatAt) / beat) * beat;
    const at = Math.max(target, now + SOON);
    quiet(at);
    notes = next;
    beatAt = target;
    ending = null;
    if (target >= now + SOON) {
        nextAt = target;
        pos = 0;
    } else {
        // late: the downbeat now, then the rest of the bar back on the grid
        play(bar()[0] ?? '.', at, true);
        const len = bar().length || 1;
        // the next step after it, unless that's so close the two would flam
        let missed = Math.floor((at - target) / step()) + 1;
        if (target + missed * step() - at < step() * 0.4) missed++;
        nextAt = target + missed * step();
        pos = missed % len;
    }
    tick();
}

/** everything stops; with fresh, the next chord is voiced around middle C again */
export function stopGroove(fresh = true): void {
    window.clearInterval(timer);
    timer = 0;
    sampleEnd = 0;
    ending = null;
    quiet(clock());
    stopHeld();
    if (fresh) prev = null;
}

/** the groove heard briefly over one chord: a bar of the pattern, then it lets go */
export function sample(name: string): void {
    stopGroove();
    hold(name);
    const bar = (60 / groove.bpm) * METERS[groove.meter].beats;
    if (timer) sampleEnd = nextAt + bar;
    // Hold has no loop to end: the chord rings for the bar, then lets go
    else held = window.setTimeout(stopHeld, bar * 1000);
}

let taps: number[] = [];

/** a tap on the beat; from the second on, the tempo the taps keep */
export function tapTempo(): number | null {
    const now = performance.now();
    const last = taps[taps.length - 1];
    if (last !== undefined && now - last > 2000) taps = [];
    taps = [...taps, now].slice(-6);
    if (taps.length < 2) return null;
    const gap = (taps[taps.length - 1]! - taps[0]!) / (taps.length - 1);
    return Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(60000 / gap)));
}
