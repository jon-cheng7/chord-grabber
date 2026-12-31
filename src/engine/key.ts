// Key from the chords: what's played, where sections start and land, what resolves

import { parseChord } from '../music/chord.ts';
import { chordNotes, minor, mod, pitch, shiftKey } from '../music/theory.ts';
import type { Slot } from './types.ts';

/** all key-finding needs from a slot */
export type KeySlot = Pick<Slot, 'chord' | 'section' | 'starts'>;

type Kind = 'maj' | 'min' | 'dim' | 'open';

interface Heard {
    root: number;
    kind: Kind;
    weight: number;
}

// how strongly a chord on each step says "this key"; anything else counts against
const MAJOR_FIT: Record<number, Partial<Record<Kind, number>>> = {
    0: { maj: 4 },
    2: { min: 1.2, maj: 0.2 },
    4: { min: 0.8, maj: 0.3 },
    5: { maj: 2, min: 0.4 },
    7: { maj: 2.5 },
    8: { maj: 0.3 },
    9: { min: 1.2 },
    10: { maj: 0.4 },
    11: { dim: 0.5 },
};
const MINOR_FIT: Record<number, Partial<Record<Kind, number>>> = {
    0: { min: 4 },
    2: { dim: 0.5 },
    3: { maj: 1.2 },
    5: { min: 1.8, maj: 0.3 },
    7: { maj: 2, min: 1.5 },
    8: { maj: 1.2 },
    10: { maj: 1.2 },
    11: { dim: 0.5 },
};
const OFF = -1;
// a neighbouring key this close to the top is still in the running
const CLOSE = 0.6;

function kindOf(quality: string): Kind {
    if (/^(?:dim|°|m7b5|ø)/.test(quality)) return 'dim';
    if (minor(quality)) return 'min';
    // sus and power chords have no third to take sides
    if (/^(?:sus|5$)/.test(quality)) return 'open';
    return 'maj';
}

/** chords weighted by where they fall: phrase and section edges, resolutions */
function heard(slots: readonly KeySlot[]): Heard[] {
    const all: Heard[] = [];
    let section: Heard[] = [];
    let at: string | null = null;
    const close = (): void => {
        if (!section.length) return;
        section[0]!.weight += 1;
        section[section.length - 1]!.weight += 1;
        all.push(...section);
        section = [];
    };
    for (const s of slots) {
        if (s.section !== at) {
            close();
            at = s.section;
        }
        const c = parseChord(s.chord);
        if (!c) continue;
        // phrases tend to start at home
        const weight = s.starts ? 1.5 : 1;
        section.push({ root: pitch(c.root), kind: kindOf(c.quality), weight });
    }
    close();
    if (!all.length) return all;
    all[0]!.weight += 1;
    // sheets often stop mid-loop, so the very end only counts a little more
    all[all.length - 1]!.weight += 1;
    // up a fourth from a major chord: V → I, the strongest pull home
    for (let i = 1; i < all.length; i++) {
        const a = all[i - 1]!;
        const b = all[i]!;
        if (a.kind === 'maj' && mod(b.root - a.root) === 5) b.weight += 1;
    }
    return all;
}

function fit(c: Heard, tonic: number, minorKey: boolean): number {
    const step = (minorKey ? MINOR_FIT : MAJOR_FIT)[mod(c.root - tonic)];
    if (!step) return OFF;
    const value =
        c.kind === 'open' ? Math.max(...Object.values(step)) : step[c.kind];
    return value ?? OFF;
}

/** all 24 keys, best first */
export function rankKeys(
    slots: readonly KeySlot[],
): { key: string; score: number }[] {
    const chords = heard(slots);
    if (!chords.length) return [];
    const keys = Array.from({ length: 24 }, (_, i) => {
        const minorKey = i >= 12;
        const tonic = i % 12;
        const score = chords.reduce(
            (sum, c) => sum + c.weight * fit(c, tonic, minorKey),
            0,
        );
        return { key: shiftKey(minorKey ? 'Cm' : 'C', tonic), score };
    });
    return settle(keys.sort((a, b) => b.score - a.score), slots);
}

/** how often a key's home chord opens a phrase or a section */
function homeAt(slots: readonly KeySlot[], tonic: number, minorKey: boolean): number {
    let n = 0;
    let at: string | null = null;
    for (const s of slots) {
        const first = s.section !== at;
        at = s.section;
        if (!s.starts && !first) continue;
        const c = parseChord(s.chord);
        if (!c || pitch(c.root) !== tonic) continue;
        const k = kindOf(c.quality);
        if (k === (minorKey ? 'min' : 'maj') || k === 'open') n++;
    }
    return n;
}

/**
 * keys a fourth apart share all but one note: C has B, F has B♭. Chords with neither
 * (C Dm Am F) fit both, so where phrases set out from decides, not where they rest
 */
function settle(
    ranked: { key: string; score: number }[],
    slots: readonly KeySlot[],
): { key: string; score: number }[] {
    const top = ranked[0];
    if (!top || top.score <= 0) return ranked;
    const notes = new Set(
        slots.flatMap((s) => {
            const n = chordNotes(s.chord);
            return [...n.tones, n.bass];
        }),
    );
    const t = parseChord(top.key)!;
    const minorKey = minor(t.quality);
    const tonic = pitch(t.root);
    for (const by of [5, 7]) {
        const other = shiftKey(top.key, by);
        const rival = ranked.find((r) => signature(r.key) === signature(other) && minor(parseChord(r.key)!.quality) === minorKey);
        if (!rival || rival.score < top.score * CLOSE) continue;
        // the lower key's seventh and the upper key's fourth
        const low = signature(by === 5 ? top.key : other);
        if (notes.has(mod(low + 11)) || notes.has(mod(low + 10))) continue;
        if (homeAt(slots, mod(tonic + by), minorKey) > homeAt(slots, tonic, minorKey))
            return [rival, ...ranked.filter((r) => r !== rival)];
    }
    return ranked;
}

/** the major key with the same notes: G for Em */
function signature(key: string): number {
    const c = parseChord(key)!;
    return mod(pitch(c.root) + (minor(c.quality) ? 3 : 0));
}

/**
 * the key the chords are written in, always: the chords decide. The page only
 * settles what chords can't, major or its relative minor. Its key may be as heard
 * with its capo (Bb, capo 3: G shapes) or the shapes themselves, so either reading
 */
export function songKey(
    said: string | null,
    slots: readonly KeySlot[],
    capo: number | null = null,
): string | null {
    const top = rankKeys(slots)[0]?.key ?? null;
    if (!said || !parseChord(said)) return top;
    const readings = capo ? [shiftKey(said, -capo), said] : [said];
    if (!top) return readings[0]!;
    return readings.find((k) => signature(k) === signature(top)) ?? top;
}
