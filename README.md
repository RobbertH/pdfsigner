# Paraf

A small, fast PDF reader for iOS and Android that lets you **draw**, **highlight**
and, most importantly, **sign** PDFs. Signatures are drawn once, saved, and can
be dropped onto any PDF, moved anywhere and resized. The result is exported as a
regular PDF you can share or save.

Built with Expo / React Native and a tiny native module for page rendering.

## Features

- Open PDFs from the file picker, from other apps ("Open with…") or from the
  Android share sheet. Documents live in an in-app library.
- Continuous scrolling, and pinch-to-zoom that follows your fingers and stays
  where you leave it. Two fingers zoom and pan in every tool, also while
  drawing. Pages are rendered natively (Core Graphics on iOS, `PdfRenderer` on
  Android) and re-rendered at the zoomed resolution once the view is at rest.
- **Draw** with a pen (4 colours, 3 widths).
- **Highlight** with a translucent marker that multiplies with the text, like a
  real highlighter.
- **Erase** individual strokes or signatures by rubbing over them.
- **Sign**: draw your signature on a pad, name it, and it is saved for every
  future document. Place it on the current page, drag it anywhere, and pull its
  corner handle to make it as large as you like. Keep as many signatures as
  you want (full signature, initials, …).
- Undo / redo, and every document remembers its annotations until you export.
- **Export**: share the signed PDF with any app, save it to a folder / Files,
  or keep a flattened copy in the library. Drawings and signatures are written
  as vector graphics, so they stay crisp and the file stays small.

## Project layout

```
app/                     expo-router screens
  index.tsx              library (list of imported PDFs)
  viewer/[id].tsx        reader + annotation tools
  signatures/            saved signatures, signature pad
src/
  components/            viewer, page, sticker, toolbars, signature pad…
  geometry/              stroke smoothing, hit testing, zoom and pan maths, page ↔ PDF coordinate transforms
  pdf/                   native renderer wrapper, render queue, pdf-lib exporter, export/share helpers
  storage/               documents, annotations and signatures on disk (expo-file-system)
  hooks/                 annotation history (undo/redo), signatures context
modules/pdf-renderer/    local Expo module: Swift (Core Graphics) + Kotlin (PdfRenderer)
__tests__/               tests for geometry, the PDF exporter and the viewer's gestures
fastlane/, .github/      build & release pipeline, see docs/RELEASING.md
```

### How the viewer zooms

The pages are laid out once, at zoom 1, on a single canvas. Scrolling and
zooming only change the scale and translation of that canvas
(`src/components/PdfViewer.tsx`, maths in `src/geometry/viewport.ts`), and both
are kept within bounds on every frame, so what is on screen while the fingers
are down is already the final state: nothing is re-laid out or corrected when
they lift. Sharper page bitmaps for the new zoom are swapped in afterwards
without moving anything.

Gesture callbacks are compiled to worklets, which get their own copy of every
outer variable they read. State shared between callbacks therefore lives in
refs or shared values, never in plain variables.

### How annotations are stored

Annotation coordinates are kept in *page points* on the page as displayed
(rotation applied, origin top-left). When exporting, `src/geometry/pageTransform.ts`
maps them back into PDF user space, taking the page's `/Rotate` and crop box
into account, and `src/pdf/exporter.ts` writes them as content-stream vector
paths with `pdf-lib`. The exporter runs in plain Node too, which is how it is
unit tested.

## Development

Requirements: Node 22, and Xcode (iOS) and/or Android Studio + an SDK (Android).
The app contains native code, so it does not run in Expo Go; build a dev client:

```sh
npm install
npm run ios       # or: npm run android
```

Useful scripts:

```sh
npm run typecheck   # tsc
npm test            # jest
npm run check       # both
```

## Releasing

See [docs/RELEASING.md](docs/RELEASING.md) for the fastlane lanes, the GitHub
Actions workflows and the secrets they need.

## Known limitations / ideas

- Highlighting is free-hand (a marker), not text-selection based; the app does
  not extract text from PDFs.
- Password-protected PDFs are rejected with a message.
- Annotations are flattened on export (they become part of the page, not
  editable PDF annotation objects).
- Typed and image-based signatures are not supported yet, only drawn ones.
- A page is rendered as one bitmap within a memory budget (12 megapixels), so
  text gets softer beyond roughly 3× zoom on a phone. Rendering the visible
  part in tiles would lift that.
