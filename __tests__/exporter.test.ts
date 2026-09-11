import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFStream, decodePDFRawStream, degrees } from 'pdf-lib';
import { exportAnnotatedPdf, hexToRgb, pageGeometry } from '@/pdf/exporter';
import type { Annotation, SavedSignature } from '@/types';

async function makePdf(rotation = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  page.setRotation(degrees(rotation));
  page.drawText('Hello', { x: 50, y: 700 });
  doc.addPage([600, 800]);
  return doc.save({ useObjectStreams: false });
}

function contentOf(pdf: PDFDocument, pageIndex: number): string {
  const page = pdf.getPage(pageIndex);
  const contents = page.node.Contents();
  if (!contents) return '';
  const refs = 'asArray' in contents ? (contents as any).asArray() : [contents];
  return refs
    .map((ref: any) => {
      const stream = pdf.context.lookup(ref) as PDFStream;
      if (stream instanceof PDFRawStream) {
        return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
      }
      return Buffer.from(stream.getContents()).toString('latin1');
    })
    .join('\n');
}

const signature: SavedSignature = {
  id: 'sig1',
  name: 'Mine',
  createdAt: 0,
  color: '#0000ff',
  width: 200,
  height: 100,
  strokes: [
    { width: 4, points: [{ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 200, y: 100 }] },
    { width: 4, points: [{ x: 10, y: 90 }] },
  ],
};

describe('hexToRgb', () => {
  it('parses long and short hex colours', () => {
    expect(hexToRgb('#ff0000')).toEqual({ r: 1, g: 0, b: 0 });
    expect(hexToRgb('#0f0')).toEqual({ r: 0, g: 1, b: 0 });
  });
});

describe('exportAnnotatedPdf', () => {
  it('returns a loadable PDF with the same page count when there are no annotations', async () => {
    const bytes = await makePdf();
    const out = await exportAnnotatedPdf({ pdfBytes: bytes, annotations: [], signatures: {} });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(2);
  });

  it('writes pen strokes as vector paths with the right colour and width', async () => {
    const bytes = await makePdf();
    const annotations: Annotation[] = [
      {
        id: 'a',
        type: 'ink',
        page: 0,
        tool: 'pen',
        color: '#ff0000',
        opacity: 1,
        width: 3,
        points: [{ x: 10, y: 20 }, { x: 30, y: 20 }],
      },
    ];
    const out = await exportAnnotatedPdf({ pdfBytes: bytes, annotations, signatures: {} });
    const doc = await PDFDocument.load(out);
    const content = contentOf(doc, 0);
    expect(content).toContain('1 0 0 RG');
    expect(content).toContain('3 w');
    // display (10,20) on an 800pt-high page => user space (10, 780)
    expect(content).toContain('10 780 m');
    expect(content).toContain('30 780 l');
    expect(content).toContain('S');
    // second page untouched
    expect(contentOf(doc, 1)).not.toContain('RG');
  });

  it('gives highlighter strokes a multiply blend mode and opacity', async () => {
    const bytes = await makePdf();
    const annotations: Annotation[] = [
      {
        id: 'h',
        type: 'ink',
        page: 0,
        tool: 'highlighter',
        color: '#ffff00',
        opacity: 0.4,
        width: 14,
        points: [{ x: 10, y: 20 }, { x: 30, y: 20 }, { x: 60, y: 22 }],
      },
    ];
    const out = await exportAnnotatedPdf({ pdfBytes: bytes, annotations, signatures: {} });
    const doc = await PDFDocument.load(out);
    const content = contentOf(doc, 0);
    expect(content).toMatch(/\/GSpdfsigner\d+ gs/);
    const extGStates = doc.getPage(0).node.Resources()?.lookup(PDFName.of('ExtGState'), PDFDict);
    const [, gsRef] = extGStates!.entries()[0];
    const gs = String(doc.context.lookup(gsRef));
    expect(gs).toContain('/BM /Multiply');
    expect(gs).toContain('/ca 0.4');
    // three points => one bezier curve
    expect(content).toMatch(/ c\n/);
  });

  it('places a signature scaled into its rectangle, accounting for page rotation', async () => {
    const bytes = await makePdf(90); // displayed as 800 wide x 600 high
    const annotations: Annotation[] = [
      {
        id: 's',
        type: 'signature',
        page: 0,
        signatureId: 'sig1',
        rect: { x: 100, y: 100, width: 100, height: 50 }, // scale 0.5
      },
    ];
    const out = await exportAnnotatedPdf({ pdfBytes: bytes, annotations, signatures: { sig1: signature } });
    const doc = await PDFDocument.load(out);
    const content = contentOf(doc, 0);
    expect(content).toContain('0 0 1 RG');
    expect(content).toContain('2 w'); // 4 * 0.5
    // first stroke starts at display (100,100) => rotation 90 => user (y, x) = (100, 100)
    expect(content).toContain('100 100 m');
    // last point display (200,150) => user (150, 200)
    expect(content).toContain('150 200 l');
  });

  it('ignores annotations for missing pages or signatures', async () => {
    const bytes = await makePdf();
    const annotations: Annotation[] = [
      { id: 'x', type: 'signature', page: 7, signatureId: 'sig1', rect: { x: 0, y: 0, width: 10, height: 5 } },
      { id: 'y', type: 'signature', page: 0, signatureId: 'nope', rect: { x: 0, y: 0, width: 10, height: 5 } },
    ];
    const out = await exportAnnotatedPdf({ pdfBytes: bytes, annotations, signatures: { sig1: signature } });
    const doc = await PDFDocument.load(out);
    expect(contentOf(doc, 0)).not.toContain('RG');
  });

  it('reads page geometry from pdf-lib', async () => {
    const doc = await PDFDocument.load(await makePdf(-90));
    expect(pageGeometry(doc, 0)).toEqual({ rotation: 270, cropBox: { x: 0, y: 0, width: 600, height: 800 } });
  });
});
