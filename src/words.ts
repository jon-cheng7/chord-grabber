// Words split for their chords, made whole: "w orship" where a chord sat on the o. Two pieces join only when
// together they're a word and at least one of them isn't, so two real words ("a gain", "for ever") never do

import type { Line } from './parse.ts';

// words of worship a common list lacks; add to it by hand
const OWN = `
hosanna hallelujah alleluia emmanuel immanuel yahweh jehovah elohim adonai messiah redeemer saviour savior
calvary zion israel jerusalem bethlehem galilee nazareth jordan lamb lion shepherd glorious glorify glorified
righteous holiness everlasting forevermore evermore unashamed unending unfailing unchanging unshakable
`;

const OWN_WORDS = new Set(OWN.split(/\s+/).filter(Boolean));
let common: Set<string> | null = null;

const bare = (t: string): string => t.toLowerCase().replace(/[^a-z]/g, '');

/** whether a piece of a word stands as a word: a letter alone only when it's a, I or O. Not the song's own words,
 *  which hold the halves too */
const isWord = (w: string): boolean => (w.length === 1 ? 'aio'.includes(w) : (common?.has(w) ?? false) || OWN_WORDS.has(w));

/** the common words, fetched apart from the app; nothing's mended until they come */
export async function loadWords(): Promise<void> {
    if (common) return;
    const { WORDS } = await import('./word-list.ts');
    useWords(WORDS);
}

/** the common words from a list, spaced */
export function useWords(list: string): void {
    common = new Set(list.split(/\s+/).filter(Boolean));
}

/** the song's whole words, every one, for words the common list lacks */
function songWords(lines: readonly Line[]): Set<string> {
    const out = new Set<string>();
    for (const l of lines)
        if (l.kind === 'lyric') for (const u of l.units) for (const w of u.map((p) => p.text).join('').split(/\s+/)) if (bare(w).length > 2) out.add(bare(w));
    return out;
}

/** the song's lyric lines with split words joined: the space between goes, the chords stay where they were */
export function mendSheet(lines: Line[]): Line[] {
    if (!common) return lines;
    const known = songWords(lines);
    return lines.map((line) => {
        if (line.kind !== 'lyric') return line;
        const units = line.units.map((u) => u.map((p) => ({ ...p })));
        for (let k = 0; k + 1 < units.length; ) {
            const a = units[k]!;
            const b = units[k + 1]!;
            const left = bare(a.map((p) => p.text).join(''));
            const right = bare(b.map((p) => p.text).join(''));
            const gap = /^\S+\s+$/.test(a.map((p) => p.text).join(''));
            const whole = left + right;
            const join =
                gap &&
                left &&
                right &&
                // nothing but letters either side of the gap, so "Lord, oh" stays apart
                /[a-z]\s+$/i.test(a[a.length - 1]!.text) &&
                /^[a-z]/i.test(b[0]!.text) &&
                ((common?.has(whole) ?? false) || OWN_WORDS.has(whole) || known.has(whole)) &&
                !(isWord(left) && isWord(right));
            if (!join) {
                k++;
                continue;
            }
            const end = a[a.length - 1]!;
            end.text = end.text.trimEnd();
            units.splice(k, 2, [...a, ...b]);
        }
        return { ...line, units };
    });
}
