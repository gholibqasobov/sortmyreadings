import { GlobalWorkerOptions, getDocument, type PDFDocumentLoadingTask } from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Item } from '@smr/core';
import { blobCache } from '../lib/persistence';
import { useStore } from '../lib/store';

GlobalWorkerOptions.workerSrc = workerSrc;
const ASSETS = `${import.meta.env.BASE_URL}pdfjs/`;

/** A PDF stored with the item (dropped in by the user) lives here in the data repo. */
export const STORED_PDF = 'assets/paper.pdf';

export interface PdfSource {
  /** Where the bytes come from: a URL (arXiv etc.) or the item's stored copy in the repo. */
  kind: 'url' | 'stored';
  key: string;
  url?: string;
}

/** Best PDF for an item: a stored copy first, then the item's PDF link. */
export function pdfSourceFor(item: Item, assets: string[] | undefined): PdfSource | undefined {
  if (assets?.includes(STORED_PDF))
    return { kind: 'stored', key: `repo:items/${item.id}/${STORED_PDF}` };
  const url =
    item.pdf ??
    item.links.find((l) => l.type === 'pdf')?.url ??
    (item.ids.arxiv ? `https://arxiv.org/pdf/${item.ids.arxiv}` : undefined);
  return url ? { kind: 'url', key: `pdf:${url}`, url } : undefined;
}

export class PdfFetchError extends Error {
  constructor(
    message: string,
    /** The site doesn't allow other pages to download it (no CORS) — the user can drop the file. */
    readonly blocked: boolean,
  ) {
    super(message);
  }
}

/** Download (or read from cache) the PDF bytes, reporting progress 0..1 when the size is known. */
export async function loadPdfBytes(
  item: Item,
  src: PdfSource,
  onProgress?: (p: number | undefined) => void,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const cached = await blobCache.get(src.key);
  if (cached) return cached;
  let bytes: Uint8Array;
  if (src.kind === 'stored') {
    const engine = useStore.getState().engine;
    if (!engine) throw new PdfFetchError('Not connected', false);
    onProgress?.(undefined);
    bytes = await engine.readBinary(`items/${item.id}/${STORED_PDF}`);
  } else {
    let res: Response;
    try {
      res = await fetch(src.url!, signal ? { signal } : {});
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new PdfFetchError(
        `${new URL(src.url!).host} doesn’t let other sites download this PDF.`,
        true,
      );
    }
    if (!res.ok)
      throw new PdfFetchError(`Could not download the PDF (${res.status}).`, res.status === 403);
    const total = Number(res.headers.get('content-length')) || 0;
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress?.(total ? got / total : undefined);
    }
    bytes = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) {
      bytes.set(c, o);
      o += c.length;
    }
    if (!isPdf(bytes)) throw new PdfFetchError('That link didn’t return a PDF.', false);
  }
  await blobCache.put(src.key, bytes);
  return bytes;
}

export function isPdf(b: Uint8Array) {
  return b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
}

/** Start opening a PDF; destroy the returned task to free the worker. */
export function openPdf(bytes: Uint8Array): PDFDocumentLoadingTask {
  return getDocument({
    data: bytes.slice(), // pdf.js takes ownership of the buffer
    cMapUrl: `${ASSETS}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
  });
}

export { toBase64, uid } from './util';
