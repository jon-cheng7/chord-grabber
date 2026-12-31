// A slideshow as a PowerPoint file, written by hand: one slide a slide, in the theme and layout chosen. Google
// Slides opens it too

import { TIMES, type ShowSlide } from './slides.ts';
import type { Look } from './store.ts';
import { faint, fontOf, mix, themeOf } from './themes.ts';
import { zip } from './zip.ts';

// 16:9 in EMU: 13.333 by 7.5 inches
const W = 12192000;
const H = 6858000;
const NS =
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const FONT = 'Arial';

/** the words' size in hundredths of a point, as the screen's */
const SIZE: Record<Look['size'], number> = { small: 3300, medium: 4000, large: 4600 };
const ALIGN: Record<Look['align'], string> = { left: 'l', centre: 'ctr', right: 'r' };

const esc = (s: string): string =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex = (c: string): string => c.replace('#', '').toUpperCase();

const rels = (list: [string, string][]): string =>
    `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
        .map(([type, to], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${to}"/>`)
        .join('')}</Relationships>`;

const TREE =
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

/** a text box: its lines as paragraphs */
function box(
    id: number,
    name: string,
    at: { x: number; y: number; w: number; h: number },
    anchor: 't' | 'ctr' | 'b',
    paras: { text: string; size: number; colour: string }[],
    align: string,
    font: string,
): string {
    const ps = paras
        .map(
            (p) =>
                `<a:p><a:pPr algn="${align}"/><a:r><a:rPr lang="en-GB" sz="${p.size}" dirty="0"><a:solidFill><a:srgbClr val="${hex(p.colour)}"/></a:solidFill><a:latin typeface="${esc(font)}"/></a:rPr><a:t>${esc(p.text)}</a:t></a:r></a:p>`,
        )
        .join('');
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${at.x}" y="${at.y}"/><a:ext cx="${at.w}" cy="${at.h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${ps}</p:txBody></p:sp>`;
}

function slideXml(s: ShowSlide, look: Look): string {
    const t = themeOf(look.theme);
    // a Google font opens as itself in Google Slides; PowerPoint without it puts in one it has
    const face = fontOf(look.font).name;
    const side = Math.round(W * 0.06);
    const shapes: string[] = [];
    if (s.lines.length) {
        shapes.push(
            box(
                2,
                'Words',
                { x: side, y: Math.round(H * 0.14), w: W - side * 2, h: Math.round(H * 0.68) },
                'ctr',
                s.lines.map((text) =>
                    TIMES.test(text) ? { text, size: Math.round(SIZE[look.size] * 0.6), colour: mix(t.accent, t.bg, 0.25) } : { text, size: SIZE[look.size], colour: t.text },
                ),
                ALIGN[look.align],
                face,
            ),
        );
        if (look.credits !== 'hidden') {
            const h = look.credits.replace('bottom-', '') as 'left' | 'centre' | 'right';
            const paras = [{ text: s.title, size: 1500, colour: t.accent }];
            if (s.credit) paras.push({ text: s.credit, size: 1100, colour: faint(t) });
            const tall = Math.round(H * 0.1);
            const edge = Math.round(H * 0.04);
            shapes.push(
                box(
                    3,
                    'Credits',
                    { x: side, y: H - edge - tall, w: W - side * 2, h: tall },
                    'b',
                    paras,
                    ALIGN[h],
                    face,
                ),
            );
        }
    }
    return `${HEAD}<p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${hex(t.bg)}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${TREE}${shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

const THEME_XML = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Charts"><a:themeElements><a:clrScheme name="Charts"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F1F1F"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Charts"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Charts"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

const MASTER = `${HEAD}<p:sldMaster ${NS}><p:cSld><p:spTree>${TREE}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;

const LAYOUT = `${HEAD}<p:sldLayout ${NS} preserve="1"><p:cSld name="Blank"><p:spTree>${TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

/** the whole show as a .pptx */
export function pptx(slides: readonly ShowSlide[], look: Look): Blob {
    const type = 'application/vnd.openxmlformats-officedocument';
    const list = slides.length ? slides : [{ lines: [], at: 0, title: '', credit: null, part: null }];
    const files: [string, string][] = [
        [
            '[Content_Types].xml',
            `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="${type}.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${type}.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${type}.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="${type}.theme+xml"/>${list
                .map(
                    (_, i) =>
                        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="${type}.presentationml.slide+xml"/>`,
                )
                .join('')}</Types>`,
        ],
        ['_rels/.rels', rels([['officeDocument', 'ppt/presentation.xml']])],
        [
            'ppt/presentation.xml',
            `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${list
                .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`)
                .join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="${W}"/></p:presentation>`,
        ],
        [
            'ppt/_rels/presentation.xml.rels',
            rels([
                ['slideMaster', 'slideMasters/slideMaster1.xml'],
                ['theme', 'theme/theme1.xml'],
                ...list.map((_, i): [string, string] => ['slide', `slides/slide${i + 1}.xml`]),
            ]),
        ],
        ['ppt/slideMasters/slideMaster1.xml', MASTER],
        [
            'ppt/slideMasters/_rels/slideMaster1.xml.rels',
            rels([
                ['slideLayout', '../slideLayouts/slideLayout1.xml'],
                ['theme', '../theme/theme1.xml'],
            ]),
        ],
        ['ppt/slideLayouts/slideLayout1.xml', LAYOUT],
        ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['slideMaster', '../slideMasters/slideMaster1.xml']])],
        ['ppt/theme/theme1.xml', THEME_XML],
        ...list.flatMap((s, i): [string, string][] => [
            [`ppt/slides/slide${i + 1}.xml`, slideXml(s, look)],
            [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['slideLayout', '../slideLayouts/slideLayout1.xml']])],
        ]),
    ];
    return new Blob([zip(files)], { type: `${type}.presentationml.presentation` });
}
