import { open } from "node:fs/promises";
import path from "node:path";
import WordExtractor from "word-extractor";
import type PdfParse from "pdf-parse";

// The package's root entry runs a debug fixture when bundled; use its library directly.
const parsePdf: typeof PdfParse = (buffer, options) => {
  const parse = require("pdf-parse/lib/pdf-parse.js");
  // This PDF.js release reads these globals, not per-document options.
  const config: { isEvalSupported: boolean; disableFontFace: boolean } =
    require("pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js").PDFJS;
  config.isEvalSupported = false;
  config.disableFontFace = true;
  // PDF.js expects TypedArray.slice() to copy; Buffer.slice() aliases its input.
  return parse(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength), { ...options, version: "v1.10.100" });
};
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARS = 20_000;
const TEXT_FORMATS: Record<string, true> = { ".txt": true, ".text": true, ".json": true, ".csv": true, ".md": true, ".markdown": true, ".html": true, ".htm": true };

type PdfTextItem = { str: string; transform: number[] };
type PdfPage = {
  getTextContent(options: { normalizeWhitespace: boolean; disableCombineTextItems: boolean }): Promise<{ items: PdfTextItem[] }>;
};

async function readBoundedFile(file: string): Promise<Buffer> {
  const handle = await open(file, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error("Artifact must be a regular file.");
    if (stat.size > MAX_FILE_BYTES) throw new Error("Artifact exceeds the 10 MiB file-size limit.");
    const buffer = Buffer.allocUnsafe(stat.size + 1);
    let total = 0;
    while (total < buffer.length) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, null);
      if (!bytesRead) break;
      total += bytesRead;
    }
    if (total > MAX_FILE_BYTES) throw new Error("Artifact exceeds the 10 MiB file-size limit.");
    if (total > stat.size) throw new Error("Artifact changed while being read; wait for the download to finish.");
    return buffer.subarray(0, total);
  } finally {
    await handle.close();
  }
}

function decodeText(buffer: Buffer): string {
  let encoding = "utf-8";
  if (buffer[0] === 0xff && buffer[1] === 0xfe) encoding = "utf-16le";
  if (buffer[0] === 0xfe && buffer[1] === 0xff) encoding = "utf-16be";
  const text = new TextDecoder(encoding, { fatal: true }).decode(buffer);
  if (/[\u0000-\u0008\u000b\u000e-\u001f]/u.test(text)) {
    throw new Error("Binary control bytes are not supported as text.");
  }
  return text;
}

async function extractPdf(buffer: Buffer): Promise<string> {
  let pagesVisited = 0;
  let extractedChars = 0;
  let pageFailure: unknown;
  const result = await parsePdf(buffer, {
    pagerender: async (page: PdfPage) => {
      pagesVisited += 1;
      if (extractedChars > MAX_TEXT_CHARS) return "";
      try {
        const content = await page.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false });
        const parts: string[] = [];
        let lastY: number | undefined;
        for (const item of content.items) {
          const separator = lastY !== undefined && lastY !== item.transform[5] ? "\n" : "";
          const text = separator + item.str;
          const remaining = MAX_TEXT_CHARS + 1 - extractedChars;
          parts.push(text.slice(0, remaining));
          extractedChars += Math.min(text.length, remaining);
          lastY = item.transform[5];
          if (extractedChars > MAX_TEXT_CHARS) break;
        }
        return parts.join("");
      } catch (error) {
        // pdf-parse 1.x otherwise silently swallows page extraction failures.
        pageFailure = error;
        throw error;
      }
    },
  });
  if (pageFailure || pagesVisited !== result.numpages) {
    throw new Error("Could not extract every PDF page; partial output is not reliable.");
  }
  return result.text;
}

/** Inspect one caller-authorized file. The caller must enforce fixture/download root containment. */
export async function readArtifact(file: string): Promise<string> {
  const filename = JSON.stringify(path.basename(file));
  const extension = path.extname(file).toLowerCase();
  if (extension !== ".docx" && extension !== ".pdf" && !Object.hasOwn(TEXT_FORMATS, extension)) {
    throw new Error(`Unsupported artifact format ${extension || "(none)"}. Supported: DOCX, PDF, TXT, JSON, CSV, MD, HTML.`);
  }

  let buffer: Buffer;
  try {
    buffer = await readBoundedFile(file);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "File read failed.";
    throw new Error(`Cannot inspect artifact ${filename}: ${reason}`);
  }

  let text: string;
  try {
    if (extension === ".docx") {
      if (!buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
        throw new Error("Missing DOCX ZIP header.");
      }
      const document = await new WordExtractor().extract(buffer);
      const sections: [string, string][] = [
        ["DOCX headers", document.getHeaders({ includeFooters: false })],
        ["DOCX footers", document.getFooters()],
        ["DOCX textboxes", document.getTextboxes()],
        ["DOCX footnotes", document.getFootnotes()],
        ["DOCX endnotes", document.getEndnotes()],
        ["DOCX comments (not body content)", document.getAnnotations()],
      ];
      text = document.getBody();
      for (const [label, value] of sections) {
        if (value.trim()) text += `\n[${label}]\n${value}`;
      }
    } else if (extension === ".pdf") {
      if (!buffer.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new Error("Missing PDF header.");
      text = await extractPdf(buffer);
    } else {
      text = decodeText(buffer);
      if (extension === ".json") JSON.parse(text);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Content extraction failed.";
    throw new Error(`Malformed or unreadable ${extension.slice(1).toUpperCase()} artifact ${filename}: ${reason}`);
  }

  const truncated = text.length > MAX_TEXT_CHARS;
  const body = text.slice(0, MAX_TEXT_CHARS);
  const label = extension === ".html" || extension === ".htm" ? "HTML source (not rendered or executed)" : "Extracted text";
  return [
    `Filename: ${filename}`,
    `${label}:`,
    body || "[No extractable text found. OCR is not supported for scanned/image-only PDFs.]",
    ...(truncated ? [`[Truncated: showing the first ${MAX_TEXT_CHARS.toLocaleString("en-US")} characters; remaining content was omitted.]`] : []),
  ].join("\n");
}
