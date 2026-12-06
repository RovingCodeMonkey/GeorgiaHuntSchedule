import { PDFDocument, StandardFonts } from 'pdf-lib';

/**
 * A small bear harvest summary PDF for tests (the API's and the e2e upload), laid out like DNR's: a county table (9 columns) and a WMA table (5), each
 * with its SubTotal row, numbers right-aligned on their columns, and a zone chart on page 2.
 */
export async function summaryPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([792, 612]);
  const text = (str: string, x: number, y: number): void => {
    page.drawText(str, { x, y, size: 8, font });
  };
  const cell = (value: number | null, edge: number, y: number): void => {
    if (value !== null) text(String(value), edge - font.widthOfTextAtSize(String(value), 8), y);
  };
  type Cell = number | null;
  const countyEdges = [150, 180, 210, 240, 270, 300, 330, 360, 390];
  const wmaEdges = [520, 550, 580, 610, 640];
  text('2026 NORTH GEORGIA BLACK BEAR HARVEST SUMMARY', 200, 580);
  text('County', 20, 520);
  text('WMA', 440, 520);
  const counties: [string, Cell[]][] = [
    ['Union', [2, 3, null, null, 5, null, 1, null, 6]],
    ['Dekalb', [null, null, null, null, 0, null, null, null, 0]],
    ['Dawson', [4, 4, null, null, 9, null, null, null, 9]], // the illegal female's 1 is lost from the text
  ];
  counties.forEach(([name, cells], row) => {
    const y = 500 - row * 12;
    text(name, 10, y);
    cells.forEach((c, i) => {
      cell(c, countyEdges[i] ?? 0, y);
    });
  });
  const wmas: [string[], Cell[]][] = [
    [['Cohutta'], [3, 4, null, null, 7]],
    [
      ["Coosawattee - Carter's", 'Lake'],
      [null, 1, null, null, 1],
    ],
  ];
  let y = 500;
  for (const [names, cells] of wmas) {
    for (const [i, name] of names.entries()) {
      text(name, 410, y);
      if (i < names.length - 1) y -= 12;
    }
    cells.forEach((c, i) => {
      cell(c, wmaEdges[i] ?? 0, y);
    });
    y -= 12;
  }
  text('County SubTotal', 20, 300);
  [6, 7, 1, 0, 14, 0, 1, 0, 15].forEach((n, i) => {
    cell(n, countyEdges[i] ?? 0, 300);
  });
  text('WMA SubTotal', 430, 300);
  [3, 5, 0, 0, 8].forEach((n, i) => {
    cell(n, wmaEdges[i] ?? 0, 300);
  });

  const chart = doc.addPage([792, 612]);
  chart.drawText('Georgia Bear Harvest (2024-2026)', { x: 300, y: 560, size: 10, font });
  const series: [string, number[]][] = [
    ['North', [497, 326, 401]],
    ['Central', [5, 7, 3]],
    ['South', [95, 157, 120]],
    ['Statewide', [597, 490, 524]],
  ];
  series.forEach(([name, values], row) => {
    chart.drawText(name, { x: 40, y: 200 - row * 12, size: 8, font });
    values.forEach((v, i) => {
      chart.drawText(String(v), { x: 100 + i * 20, y: 200 - row * 12, size: 8, font });
    });
  });
  return doc.save();
}
