/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';

/**
 * Isolated document parser worker (CommonJS, Node built-ins only).
 * Executed in a sandboxed child process with stripped env and memory/time limits.
 * Reads JSON { fileType, contentBase64, limits, simulateHangMs?, simulateCrash? } from stdin,
 * writes JSON { ok, pages?, paragraphs?, metadata?, parserVersion, errorCode?, errorMessage? } to stdout.
 */

const zlib = require('zlib');

const PARSER_VERSION = 'p6-parser-v1';

const DEFAULT_LIMITS = {
  maxDecompressedBytes: 10 * 1024 * 1024, // 10 MiB
  maxEntryBytes: 5 * 1024 * 1024,         // 5 MiB
  maxZipEntries: 200,
  maxCompressionRatio: 50,
};

function decodePdfLiteralString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[++i];
      if (next === 'n') out += '\n';
      else if (next === 'r') out += '\r';
      else if (next === 't') out += '\t';
      else if (next === 'b') out += '\b';
      else if (next === 'f') out += '\f';
      else if (next === '(' || next === ')' || next === '\\') out += next;
      else if (next >= '0' && next <= '7') {
        let oct = next;
        if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
        if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
        out += String.fromCharCode(parseInt(oct, 8));
      } else {
        out += next;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodePdfHexString(hex) {
  const cleaned = hex.replace(/\s+/g, '');
  const padded = cleaned.length % 2 === 1 ? cleaned + '0' : cleaned;
  const buf = Buffer.from(padded, 'hex');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    // UTF-16BE
    let out = '';
    for (let i = 2; i + 1 < buf.length; i += 2) {
      out += String.fromCharCode((buf[i] << 8) | buf[i + 1]);
    }
    return out;
  }
  return buf.toString('latin1');
}

function extractTextFromPdfContent(contentStr) {
  const segments = [];
  const btRegex = /BT\b([\s\S]*?)\bET\b/g;
  let btMatch;
  while ((btMatch = btRegex.exec(contentStr)) !== null) {
    const block = btMatch[1];
    const parts = [];
    // Parse literal strings, hex strings, and TJ arrays in order
    let i = 0;
    while (i < block.length) {
      const ch = block[i];
      if (ch === '(') {
        let depth = 1;
        let j = i + 1;
        while (j < block.length && depth > 0) {
          if (block[j] === '\\') {
            j += 2;
            continue;
          }
          if (block[j] === '(') depth++;
          else if (block[j] === ')') depth--;
          j++;
        }
        const literal = block.slice(i + 1, j - 1);
        parts.push(decodePdfLiteralString(literal));
        i = j;
      } else if (ch === '<' && block[i + 1] !== '<') {
        const end = block.indexOf('>', i + 1);
        if (end === -1) break;
        const hex = block.slice(i + 1, end);
        parts.push(decodePdfHexString(hex));
        i = end + 1;
      } else if (ch === 'T' && (block[i + 1] === 'd' || block[i + 1] === 'D' || block[i + 1] === '*')) {
        parts.push('\n');
        i += 2;
      } else {
        i++;
      }
    }
    const text = parts.join(' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
    if (text) segments.push(text);
  }
  return segments.join('\n').trim();
}

function parsePdfObjects(buf) {
  const str = buf.toString('latin1');
  const objects = new Map();
  const objRegex = /(\d+)\s+(\d+)\s+obj\b/g;
  let match;
  while ((match = objRegex.exec(str)) !== null) {
    const objNum = parseInt(match[1], 10);
    const bodyStart = match.index + match[0].length;
    const endObjIdx = str.indexOf('endobj', bodyStart);
    if (endObjIdx === -1) continue;
    const rawBody = str.slice(bodyStart, endObjIdx);
    const rawBodyBuf = buf.subarray(bodyStart, endObjIdx);
    objects.set(objNum, { num: objNum, raw: rawBody, rawBuf: rawBodyBuf });
  }
  return objects;
}

function readStreamContent(obj, limits) {
  const streamIdx = obj.raw.indexOf('stream');
  if (streamIdx === -1) return '';
  let dataStart = streamIdx + 6;
  if (obj.raw[dataStart] === '\r' && obj.raw[dataStart + 1] === '\n') dataStart += 2;
  else if (obj.raw[dataStart] === '\n' || obj.raw[dataStart] === '\r') dataStart += 1;

  const endStreamIdx = obj.raw.lastIndexOf('endstream');
  if (endStreamIdx === -1 || endStreamIdx < dataStart) return '';

  const dictPart = obj.raw.slice(0, streamIdx);
  let streamBuf = obj.rawBuf.subarray(dataStart, endStreamIdx);
  // Trim trailing single CRLF/LF before endstream if present
  if (streamBuf.length >= 2 && streamBuf[streamBuf.length - 2] === 0x0d && streamBuf[streamBuf.length - 1] === 0x0a) {
    streamBuf = streamBuf.subarray(0, streamBuf.length - 2);
  } else if (streamBuf.length >= 1 && (streamBuf[streamBuf.length - 1] === 0x0a || streamBuf[streamBuf.length - 1] === 0x0d)) {
    streamBuf = streamBuf.subarray(0, streamBuf.length - 1);
  }

  if (/\/FlateDecode\b/.test(dictPart)) {
    if (streamBuf.length > 0 && limits.maxCompressionRatio > 0) {
      try {
        const inflated = zlib.inflateSync(streamBuf, { maxOutputLength: limits.maxDecompressedBytes });
        if (inflated.length > streamBuf.length * limits.maxCompressionRatio && inflated.length > 64 * 1024) {
          throw Object.assign(new Error('PDF stream exceeds maximum compression ratio.'), {
            code: 'DECOMPRESSION_BOMB',
          });
        }
        return inflated.toString('latin1');
      } catch (err) {
        if (err && (err.code === 'ERR_BUFFER_TOO_LARGE' || err.code === 'DECOMPRESSION_BOMB')) {
          throw Object.assign(new Error('PDF stream exceeds safe decompression limits.'), {
            code: 'DECOMPRESSION_BOMB',
          });
        }
        throw Object.assign(new Error('Malformed FlateDecode stream in PDF.'), {
          code: 'MALFORMED_PDF',
        });
      }
    }
  }

  return streamBuf.toString('latin1');
}

function parsePdf(buf, limits) {
  const header = buf.subarray(0, 8).toString('latin1');
  if (!header.startsWith('%PDF-')) {
    return { ok: false, parserVersion: PARSER_VERSION, errorCode: 'INVALID_SIGNATURE', errorMessage: 'Missing %PDF- header.' };
  }
  const objects = parsePdfObjects(buf);
  if (objects.size === 0) {
    return { ok: false, parserVersion: PARSER_VERSION, errorCode: 'MALFORMED_PDF', errorMessage: 'PDF contains no readable objects.' };
  }

  // Extract metadata from /Info if present
  const metadata = {};
  for (const obj of objects.values()) {
    const titleMatch = obj.raw.match(/\/Title\s*\(([^)]*)\)/);
    if (titleMatch && !metadata.title) metadata.title = decodePdfLiteralString(titleMatch[1]);
    const authorMatch = obj.raw.match(/\/Author\s*\(([^)]*)\)/);
    if (authorMatch && !metadata.author) metadata.author = decodePdfLiteralString(authorMatch[1]);
  }

  // Collect page objects in tree order via /Type /Pages -> /Kids
  const visited = new Set();
  const pageObjs = [];
  function walkNode(objNum) {
    if (visited.has(objNum)) return;
    visited.add(objNum);
    const obj = objects.get(objNum);
    if (!obj) return;
    if (/\/Type\s*\/Pages\b/.test(obj.raw)) {
      const kidsMatch = obj.raw.match(/\/Kids\s*\[([^\]]*)\]/);
      if (kidsMatch) {
        const refRegex = /(\d+)\s+\d+\s+R/g;
        let rm;
        while ((rm = refRegex.exec(kidsMatch[1])) !== null) {
          walkNode(parseInt(rm[1], 10));
        }
      }
    } else if (/\/Type\s*\/Page\b/.test(obj.raw)) {
      pageObjs.push(obj);
    }
  }

  // Find root Pages object (prefer one without /Parent)
  const pagesRoots = [];
  for (const obj of objects.values()) {
    if (/\/Type\s*\/Pages\b/.test(obj.raw) && !/\/Parent\b/.test(obj.raw)) {
      pagesRoots.push(obj.num);
    }
  }
  for (const rootNum of pagesRoots) walkNode(rootNum);

  // Fallback: collect all /Type /Page objects sorted by object number
  if (pageObjs.length === 0) {
    const fallbackPages = [];
    for (const obj of objects.values()) {
      if (/\/Type\s*\/Page\b/.test(obj.raw) && !/\/Type\s*\/Pages\b/.test(obj.raw)) {
        fallbackPages.push(obj);
      }
    }
    fallbackPages.sort((a, b) => a.num - b.num);
    pageObjs.push(...fallbackPages);
  }

  if (pageObjs.length === 0) {
    return { ok: false, parserVersion: PARSER_VERSION, errorCode: 'MALFORMED_PDF', errorMessage: 'No PDF page objects found.' };
  }

  const pages = [];
  for (let pageIndex = 0; pageIndex < pageObjs.length; pageIndex++) {
    const pageObj = pageObjs[pageIndex];
    const contentRefs = [];
    const arrMatch = pageObj.raw.match(/\/Contents\s*\[([^\]]*)\]/);
    if (arrMatch) {
      const refRegex = /(\d+)\s+\d+\s+R/g;
      let rm;
      while ((rm = refRegex.exec(arrMatch[1])) !== null) {
        contentRefs.push(parseInt(rm[1], 10));
      }
    } else {
      const singleMatch = pageObj.raw.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
      if (singleMatch) contentRefs.push(parseInt(singleMatch[1], 10));
    }

    const pageTexts = [];
    for (const refNum of contentRefs) {
      const contentObj = objects.get(refNum);
      if (!contentObj) continue;
      const decoded = readStreamContent(contentObj, limits);
      const txt = extractTextFromPdfContent(decoded);
      if (txt) pageTexts.push(txt);
    }

    const fullText = pageTexts.join('\n').trim();
    const blocks = [];
    if (fullText) {
      let cursor = 0;
      const lines = fullText.split(/\n{1,}/).map((l) => l.trim()).filter(Boolean);
      for (let b = 0; b < lines.length; b++) {
        const line = lines[b];
        const start = fullText.indexOf(line, cursor);
        const charStart = start >= 0 ? start : cursor;
        const charEnd = charStart + line.length;
        cursor = charEnd;
        blocks.push({
          blockId: `pdf-p${pageIndex + 1}-b${b + 1}`,
          text: line,
          charStart,
          charEnd,
        });
      }
    }

    pages.push({
      pageIndex,
      pageNumber: pageIndex + 1,
      text: fullText,
      blocks,
    });
  }

  return {
    ok: true,
    parserVersion: PARSER_VERSION,
    pages,
    metadata,
  };
}

function unescapeXml(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseZipEntries(buf, limits) {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw Object.assign(new Error('Invalid ZIP structure: missing EOCD.'), { code: 'MALFORMED_DOCX' });
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  if (totalEntries > limits.maxZipEntries) {
    throw Object.assign(new Error(`Archive exceeds maximum entry count (${limits.maxZipEntries}).`), {
      code: 'ARCHIVE_BOMB',
    });
  }

  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;
  let totalDeclaredUncompressed = 0;
  const entries = new Map();

  for (let e = 0; e < totalEntries; e++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw Object.assign(new Error('Invalid ZIP central directory entry.'), { code: 'MALFORMED_DOCX' });
    }
    const compressionMethod = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const fileNameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const fileName = buf.subarray(pos + 46, pos + 46 + fileNameLen).toString('utf8');

    if (uncompressedSize > limits.maxEntryBytes) {
      throw Object.assign(new Error(`ZIP entry ${fileName} exceeds maximum uncompressed size.`), {
        code: 'ARCHIVE_BOMB',
      });
    }
    totalDeclaredUncompressed += uncompressedSize;
    if (totalDeclaredUncompressed > limits.maxDecompressedBytes) {
      throw Object.assign(new Error('Archive exceeds maximum total uncompressed size.'), {
        code: 'ARCHIVE_BOMB',
      });
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > limits.maxCompressionRatio && uncompressedSize > 64 * 1024) {
      throw Object.assign(new Error(`ZIP entry ${fileName} exceeds maximum compression ratio.`), {
        code: 'ARCHIVE_BOMB',
      });
    }

    entries.set(fileName, {
      fileName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    pos += 46 + fileNameLen + extraLen + commentLen;
  }

  return entries;
}

function readZipEntry(buf, entry, limits) {
  const lh = entry.localHeaderOffset;
  if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) {
    throw Object.assign(new Error(`Invalid local file header for ${entry.fileName}.`), { code: 'MALFORMED_DOCX' });
  }
  const fnLen = buf.readUInt16LE(lh + 26);
  const exLen = buf.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + fnLen + exLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buf.length) {
    throw Object.assign(new Error(`Truncated ZIP entry data for ${entry.fileName}.`), { code: 'MALFORMED_DOCX' });
  }
  const raw = buf.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    if (raw.length > limits.maxEntryBytes) {
      throw Object.assign(new Error('Entry exceeds maximum size.'), { code: 'ARCHIVE_BOMB' });
    }
    return raw;
  }
  if (entry.compressionMethod === 8) {
    try {
      const inflated = zlib.inflateRawSync(raw, { maxOutputLength: limits.maxEntryBytes });
      if (raw.length > 0 && inflated.length / raw.length > limits.maxCompressionRatio && inflated.length > 64 * 1024) {
        throw Object.assign(new Error('ZIP entry exceeds maximum compression ratio.'), { code: 'ARCHIVE_BOMB' });
      }
      return inflated;
    } catch (err) {
      if (err && (err.code === 'ERR_BUFFER_TOO_LARGE' || err.code === 'ARCHIVE_BOMB')) {
        throw Object.assign(new Error('ZIP entry exceeds safe decompression limits.'), { code: 'ARCHIVE_BOMB' });
      }
      throw Object.assign(new Error(`Failed to decompress ${entry.fileName}.`), { code: 'MALFORMED_DOCX' });
    }
  }
  throw Object.assign(new Error(`Unsupported ZIP compression method ${entry.compressionMethod}.`), { code: 'MALFORMED_DOCX' });
}

function parseDocx(buf, limits) {
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    return { ok: false, parserVersion: PARSER_VERSION, errorCode: 'INVALID_SIGNATURE', errorMessage: 'Missing ZIP/DOCX signature.' };
  }

  const entries = parseZipEntries(buf, limits);
  const docEntry = entries.get('word/document.xml');
  if (!docEntry) {
    return { ok: false, parserVersion: PARSER_VERSION, errorCode: 'MALFORMED_DOCX', errorMessage: 'DOCX missing word/document.xml.' };
  }

  const xmlBuf = readZipEntry(buf, docEntry, limits);
  const xml = xmlBuf.toString('utf8');

  const paragraphs = [];
  const headingStack = [];
  let pCounter = 0;

  // Walk tables and top-level paragraphs in order
  const tokenRegex = /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let match;
  while ((match = tokenRegex.exec(xml)) !== null) {
    if (match[1] !== undefined) {
      // Table block
      const tblXml = match[1];
      const rows = [];
      const rowRegex = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      let rm;
      while ((rm = rowRegex.exec(tblXml)) !== null) {
        const cells = [];
        const cellRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        let cm;
        while ((cm = cellRegex.exec(rm[1])) !== null) {
          const textParts = [];
          const tRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
          let tm;
          while ((tm = tRegex.exec(cm[1])) !== null) {
            textParts.push(unescapeXml(tm[1]));
          }
          cells.push(textParts.join('').trim());
        }
        if (cells.some(Boolean)) rows.push(cells.join(' | '));
      }
      if (rows.length > 0) {
        pCounter++;
        paragraphs.push({
          paragraphId: `docx-t-${String(pCounter).padStart(4, '0')}`,
          sectionType: 'table',
          headingPath: headingStack.length > 0 ? headingStack.join(' > ') : null,
          text: rows.join('\n'),
        });
      }
    } else if (match[2] !== undefined) {
      // Paragraph block
      const pXml = match[2];
      const styleMatch = pXml.match(/<w:pStyle\s+[^>]*w:val="([^"]+)"/);
      const styleVal = styleMatch ? styleMatch[1] : '';
      const headingMatch = styleVal.match(/^Heading([1-6])$/i);

      const textParts = [];
      const tRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
      let tm;
      while ((tm = tRegex.exec(pXml)) !== null) {
        textParts.push(unescapeXml(tm[1]));
      }
      const text = textParts.join('').trim();
      if (!text) continue;

      pCounter++;
      if (headingMatch) {
        const level = parseInt(headingMatch[1], 10);
        headingStack.length = Math.max(0, level - 1);
        headingStack[level - 1] = text;
        paragraphs.push({
          paragraphId: `docx-h-${String(pCounter).padStart(4, '0')}`,
          sectionType: 'heading',
          headingPath: headingStack.join(' > '),
          text,
        });
      } else {
        paragraphs.push({
          paragraphId: `docx-p-${String(pCounter).padStart(4, '0')}`,
          sectionType: 'paragraph',
          headingPath: headingStack.length > 0 ? headingStack.join(' > ') : null,
          text,
        });
      }
    }
  }

  return {
    ok: true,
    parserVersion: PARSER_VERSION,
    paragraphs,
    metadata: { entryCount: entries.size },
  };
}

function main() {
  const chunks = [];
  process.stdin.on('data', (chunk) => chunks.push(chunk));
  process.stdin.on('end', () => {
    try {
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (payload.simulateCrash) {
        process.stderr.write('Simulated parser crash\n');
        process.exit(139);
      }
      if (payload.simulateHangMs && Number(payload.simulateHangMs) > 0) {
        setTimeout(() => {
          process.stdout.write(JSON.stringify({ ok: false, parserVersion: PARSER_VERSION, errorCode: 'TIMEOUT', errorMessage: 'Hang ended.' }));
        }, Number(payload.simulateHangMs));
        return;
      }
      const limits = { ...DEFAULT_LIMITS, ...(payload.limits || {}) };
      const buf = Buffer.from(payload.contentBase64 || '', 'base64');
      let result;
      if (payload.fileType === 'pdf') {
        result = parsePdf(buf, limits);
      } else if (payload.fileType === 'docx') {
        result = parseDocx(buf, limits);
      } else {
        result = { ok: false, parserVersion: PARSER_VERSION, errorCode: 'UNSUPPORTED_TYPE', errorMessage: `Unsupported file type: ${payload.fileType}` };
      }
      process.stdout.write(JSON.stringify(result));
    } catch (err) {
      const code = err && err.code ? String(err.code) : 'PARSER_ERROR';
      const message = err && err.message ? String(err.message) : 'Unexpected parser error.';
      process.stdout.write(JSON.stringify({ ok: false, parserVersion: PARSER_VERSION, errorCode: code, errorMessage: message }));
    }
  });
}

main();
