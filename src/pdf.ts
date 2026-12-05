// A PDF of whole pages, each one picture: letter paper, written by hand. What a phone prints as it is, every margin
// where it was put

/** a page drawn at print resolution, as JPEG */
export interface Page {
    jpeg: Uint8Array<ArrayBuffer>;
    width: number;
    height: number;
}

// letter, in points
const W = 612;
const H = 792;

export function pdf(pages: readonly Page[]): Blob {
    const enc = new TextEncoder();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    const at: number[] = [];
    const put = (x: string | Uint8Array<ArrayBuffer>): void => {
        const bytes = typeof x === 'string' ? enc.encode(x) : x;
        parts.push(bytes);
        size += bytes.length;
    };
    const obj = (n: number, ...body: (string | Uint8Array<ArrayBuffer>)[]): void => {
        at[n] = size;
        put(`${n} 0 obj\n`);
        body.forEach(put);
        put('\nendobj\n');
    };
    // a binary comment second: readers then know the file isn't text
    put('%PDF-1.4\n%âãÏÓ\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`);
    pages.forEach((p, i) => {
        const page = 3 + 3 * i;
        obj(
            page,
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${page + 2} 0 R >> >> /Contents ${page + 1} 0 R >>`,
        );
        // the picture over the whole page
        const draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
        obj(page + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
        obj(
            page + 2,
            `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
            p.jpeg,
            '\nendstream',
        );
    });
    const xref = size;
    const count = 3 + 3 * pages.length;
    put(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let n = 1; n < count; n++) put(`${String(at[n] ?? 0).padStart(10, '0')} 00000 n \n`);
    put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
}
