/**
 * Draws the pictures shared links show, with `@napi-rs/canvas` (already here for the booklet pages, and prebuilt for the
 * Docker image) and Liberation Sans, which comes with `pdfjs-dist`: the server's image has no fonts of its own. The
 * drawing is under a millisecond; making the PNG is the work, and `encode` does it on Node's own threads.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import { SHARE_PICTURE_SIZE, type SharePictures } from '../domain/share-picture.js';

const BOLD = 'Share Bold';
const REGULAR = 'Share Regular';
/** The site's green (the default accent, `Web/src/app/themes.ts`). */
const GREEN = '#357a40';
const MARGIN = 72;
const MAX_TITLE_LINES = 3;

export function canvasSharePictures(): SharePictures {
  const fonts = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts');
  for (const [file, name] of [
    ['LiberationSans-Bold.ttf', BOLD],
    ['LiberationSans-Regular.ttf', REGULAR],
  ] as const) {
    // Text in a missing font is drawn as nothing at all: better to fail at start-up, where CI's image check sees it.
    if (!GlobalFonts.registerFromPath(join(fonts, file), name)) throw new Error(`Font not loaded: ${file}`);
  }
  return {
    async draw({ title, lines }) {
      const { width, height } = SHARE_PICTURE_SIZE;
      const canvas = createCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = GREEN;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#ffffff';

      ctx.textBaseline = 'top';
      const { size, rows } = fitTitle(ctx, title, width - 2 * MARGIN);
      rows.forEach((row, i) => {
        ctx.fillText(row, MARGIN, MARGIN + i * size * 1.15);
      });

      ctx.textBaseline = 'alphabetic';
      ctx.font = `46px "${REGULAR}"`;
      lines.forEach((line, i) => {
        ctx.fillText(line, MARGIN, height - MARGIN - (lines.length - 1 - i) * 62, width - 2 * MARGIN);
      });
      return Buffer.from(await canvas.encode('png'));
    },
  };
}

/** The largest size at which the title fits its lines; at the smallest one, what is left over is cut. */
function fitTitle(ctx: SKRSContext2D, title: string, width: number): { size: number; rows: string[] } {
  for (let size = 96; ; size -= 8) {
    ctx.font = `${String(size)}px "${BOLD}"`;
    const rows = wrap(ctx, title, width);
    const fits = rows.length <= MAX_TITLE_LINES && rows.every((row) => ctx.measureText(row).width <= width);
    if (fits || size <= 48) return { size, rows: rows.slice(0, MAX_TITLE_LINES) };
  }
}

function wrap(ctx: SKRSContext2D, text: string, width: number): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(/\s+/)) {
    const longer = row === '' ? word : `${row} ${word}`;
    if (row !== '' && ctx.measureText(longer).width > width) {
      rows.push(row);
      row = word;
    } else row = longer;
  }
  return [...rows, row];
}
