import { AppError } from '../lib/app-error.js';

/** Draws text as a 512 by 512 picture, which the sticker maker then turns into a sticker. */

const SIZE = 512;
const MAX_TEXT = 200;

const escape = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function wrapLines(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    while (rest.length > width) {
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${rest}`.length <= width) {
      lines[lines.length - 1] = `${last} ${rest}`;
    } else if (rest) lines.push(rest);
  }
  return lines;
}

function plainSvg(text: string): string {
  // Fewer characters per line for short text, so it fills the sticker.
  const width = Math.min(18, Math.max(6, Math.ceil(Math.sqrt(text.length * 2.2))));
  const lines = wrapLines(text, width).slice(0, 10);
  const font = Math.min(120, Math.floor(820 / width), Math.floor(460 / (lines.length * 1.2)));
  const top = SIZE / 2 - ((lines.length - 1) * font * 1.2) / 2 + font * 0.35;
  const rows = lines
    .map((line, i) => `<tspan x="256" y="${top + i * font * 1.2}">${escape(line)}</tspan>`)
    .join('');
  return `<text font-family="DejaVu Sans, sans-serif" font-weight="bold" font-size="${font}" text-anchor="middle" fill="#ffffff" stroke="#111111" stroke-width="${font / 9}" paint-order="stroke">${rows}</text>`;
}

function quoteSvg(text: string, name: string): string {
  const lines = wrapLines(text, 24).slice(0, 9);
  const height = 96 + lines.length * 40;
  const top = (SIZE - height) / 2;
  const rows = lines
    .map((line, i) => `<tspan x="44" y="${top + 108 + i * 40}">${escape(line)}</tspan>`)
    .join('');
  return `<rect x="16" y="${top}" width="480" height="${height}" rx="28" fill="#ffffff"/>
<g font-family="DejaVu Sans, sans-serif" font-size="30">
<text x="44" y="${top + 56}" font-weight="bold" fill="#1a5fb4">${escape(name.slice(0, 26))}</text>
<text fill="#111111">${rows}</text></g>`;
}

export async function textPicture(
  text: string,
  style: 'plain' | 'quote',
  name: string,
): Promise<Buffer> {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  if (!clean) {
    throw new AppError('sticker_failed', { message: 'There is no text to put on the sticker.' });
  }
  const body = style === 'quote' ? quoteSvg(clean, name || 'Someone') : plainSvg(clean);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">${body}</svg>`;
  const { default: sharp } = await import('sharp');
  return sharp(Buffer.from(svg)).png().toBuffer();
}
