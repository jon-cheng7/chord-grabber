// Slideshow themes: a background, the words, and an accent for the title, the credit a fainter shade of it. And
// its fonts, from Google Fonts, which Google Slides has too

export interface Theme {
    id: string;
    name: string;
    bg: string;
    text: string;
    accent: string;
}

export const THEMES: readonly Theme[] = [
    { id: 'charts', name: 'Charts', bg: '#111214', text: '#f2f2f2', accent: '#c5fb45' },
    { id: 'midnight', name: 'Midnight', bg: '#14213d', text: '#f4ecd8', accent: '#e0b45e' },
    { id: 'forest', name: 'Forest', bg: '#1e3a2f', text: '#eef2e6', accent: '#9cc3a4' },
    { id: 'plum', name: 'Plum', bg: '#3a1d2e', text: '#fbeee6', accent: '#f0a36b' },
    { id: 'slate', name: 'Slate', bg: '#2b3442', text: '#ffffff', accent: '#7fb2e5' },
    { id: 'paper', name: 'Paper', bg: '#f3ede2', text: '#2a2622', accent: '#a0603a' },
];

export const themeOf = (id: string): Theme => THEMES.find((t) => t.id === id) ?? THEMES[0]!;

/** a colour part of the way towards another: the credit, the accent sunk into the background */
export function mix(from: string, to: string, part: number): string {
    const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const a = rgb(from);
    const b = rgb(to);
    return `#${a.map((v, i) => Math.round(v + ((b[i] ?? 0) - v) * part).toString(16).padStart(2, '0')).join('')}`;
}

/** how far apart two colours read, 1 to 21, as WCAG counts it */
function contrast(a: string, b: string): number {
    const lum = (hex: string): number => {
        const [r, g, bl] = [1, 3, 5].map((i) => {
            const v = parseInt(hex.slice(i, i + 2), 16) / 255;
            return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
    };
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
}

/** the credit line's colour: the words' colour faded toward the background, as far as still reads (4.5 to 1) */
export function faint(t: Theme): string {
    for (let part = 0.6; part > 0; part -= 0.05) {
        const c = mix(t.text, t.bg, part);
        if (contrast(c, t.bg) >= 4.5) return c;
    }
    return t.text;
}

export interface Font {
    id: string;
    name: string;
    /** the CSS family, a fallback after it */
    css: string;
    /** its family on Google Fonts; none for one every computer has */
    google?: string;
}

export const FONTS: readonly Font[] = [
    { id: 'geist', name: 'Geist', css: "'Geist', system-ui, sans-serif", google: 'Geist' },
    { id: 'montserrat', name: 'Montserrat', css: "'Montserrat', sans-serif", google: 'Montserrat' },
    { id: 'nunito', name: 'Nunito', css: "'Nunito', sans-serif", google: 'Nunito' },
    { id: 'oswald', name: 'Oswald', css: "'Oswald', sans-serif", google: 'Oswald' },
    { id: 'lora', name: 'Lora', css: "'Lora', Georgia, serif", google: 'Lora' },
    { id: 'arial', name: 'Arial', css: 'Arial, Helvetica, sans-serif' },
];

export const fontOf = (id: string): Font => FONTS.find((f) => f.id === id) ?? FONTS[0]!;

let loaded = false;

/** the slideshow's fonts, fetched the first time it opens */
export function loadFonts(): void {
    if (loaded) return;
    loaded = true;
    const families = FONTS.flatMap((f) => (f.google ? [`family=${f.google.replace(/ /g, '+')}:wght@400;500;600`] : []));
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`;
    document.head.append(link);
}
