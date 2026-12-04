import { extractText, getDocumentProxy } from "unpdf"

export const MAX_PDF_BYTES = 4 * 1024 * 1024 // Vercel caps request bodies at 4.5 MB
export const MAX_PDF_PAGES = 60

export function looksLikePdf(bytes: Uint8Array): boolean {
  // "%PDF-" magic number
  return bytes.length > 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d
}

export class PdfError extends Error {}

/** Plain text of every page, pages separated by a newline. */
export async function extractPdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  if (!looksLikePdf(bytes)) throw new PdfError("That file isn't a PDF.")
  let pdf
  try {
    // unpdf may detach the buffer it is given, so pass a copy.
    pdf = await getDocumentProxy(new Uint8Array(bytes))
  } catch (error) {
    if (error instanceof Error && /password/i.test(error.message)) {
      throw new PdfError("This PDF is password protected. Download an unprotected copy from your bank and try again.")
    }
    throw new PdfError("This PDF couldn't be read. It may be damaged.")
  }
  if (pdf.numPages > MAX_PDF_PAGES) {
    throw new PdfError(`This PDF has ${pdf.numPages} pages; the limit is ${MAX_PDF_PAGES}. Upload one statement at a time.`)
  }
  const { text } = await extractText(pdf, { mergePages: false })
  return { text: text.join("\n"), pages: pdf.numPages }
}
