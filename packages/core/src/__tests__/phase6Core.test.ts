import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  computeAnalyticsDashboard,
  getPhase6FeatureFlags,
  LocalObjectStorage,
  parseDocumentIsolated,
  sanitizeFilename,
  validateDocumentUpload,
} from '../phase6';

/** Build a valid multi-page PDF buffer with exact text per page. */
function buildTestPdf(pagesText: string[], useFlate = false): Buffer {
  const objects: string[] = [];
  // 1: Catalog, 2: Pages
  const pageObjNums: number[] = [];
  const nextObjStart = 3;
  for (let i = 0; i < pagesText.length; i++) {
    pageObjNums.push(nextObjStart + i * 2);
  }
  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pagesText.length} >>\nendobj`
  );

  for (let i = 0; i < pagesText.length; i++) {
    const pNum = nextObjStart + i * 2;
    const cNum = pNum + 1;
    const rawStream = `BT\n/F1 12 Tf\n72 720 Td\n(${pagesText[i]}) Tj\nET`;
    objects.push(
      `${pNum} 0 obj\n<< /Type /Page /Parent 2 0 R /Contents ${cNum} 0 R >>\nendobj`
    );
    if (useFlate) {
      const compressed = zlib.deflateSync(Buffer.from(rawStream, 'latin1'));
      const header = `${cNum} 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`;
      const footer = `\nendstream\nendobj`;
      objects.push(header + compressed.toString('latin1') + footer);
    } else {
      objects.push(
        `${cNum} 0 obj\n<< /Length ${rawStream.length} >>\nstream\n${rawStream}\nendstream\nendobj`
      );
    }
  }
  return Buffer.from(`%PDF-1.4\n${objects.join('\n')}\n%%EOF\n`, 'latin1');
}

/** Build a valid minimal uncompressed ZIP (DOCX) buffer with given files. */
function buildTestZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 8); // stored (no compression)
    lh.writeUInt32LE(f.data.length, 18);
    lh.writeUInt32LE(f.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lh, nameBuf, f.data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(f.data.length, 20);
    cd.writeUInt32LE(f.data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += lh.length + nameBuf.length + f.data.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildTestDocx(): Buffer {
  const docXml = `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Project Scope</w:t></w:r></w:p>
        <w:p><w:r><w:t>Build an online bakery store with Stripe checkout.</w:t></w:r></w:p>
        <w:tbl>
          <w:tr><w:tc><w:p><w:r><w:t>Milestone</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Due</w:t></w:r></w:p></w:tc></w:tr>
          <w:tr><w:tc><w:p><w:r><w:t>Launch</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2026-06-01</w:t></w:r></w:p></w:tc></w:tr>
        </w:tbl>
      </w:body>
    </w:document>`;
  return buildTestZip([{ name: 'word/document.xml', data: Buffer.from(docXml, 'utf8') }]);
}

describe('Phase 6 Core: Validation, Storage, Isolated Parser, Analytics & Flags', () => {
  test('optional feature flags default strictly to DISABLED', () => {
    const flags = getPhase6FeatureFlags({});
    expect(flags).toEqual({
      ocrEnabled: false,
      voiceEnabled: false,
      multilingualEnabled: false,
      webhooksEnabled: false,
      cacheEnabled: false,
    });
  });

  test('upload validation accepts valid PDF/DOCX and rejects unsafe/malformed files', () => {
    const pdf = buildTestPdf(['Hello Page 1']);
    const docx = buildTestDocx();

    expect(
      validateDocumentUpload({ filename: 'brief.pdf', mimeType: 'application/pdf', content: pdf }).valid
    ).toBe(true);
    expect(
      validateDocumentUpload({
        filename: 'brief.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        content: docx,
      }).valid
    ).toBe(true);

    // Empty file
    expect(
      validateDocumentUpload({ filename: 'empty.pdf', mimeType: 'application/pdf', content: Buffer.alloc(0) }).errorCode
    ).toBe('EMPTY_FILE');
    // Oversized file
    expect(
      validateDocumentUpload({ filename: 'big.pdf', mimeType: 'application/pdf', content: pdf, maxBytes: 10 }).errorCode
    ).toBe('FILE_TOO_LARGE');
    // Unsupported extension
    expect(
      validateDocumentUpload({ filename: 'evil.exe', mimeType: 'application/octet-stream', content: pdf }).errorCode
    ).toBe('UNSUPPORTED_FILE_TYPE');
    // MIME mismatch
    expect(
      validateDocumentUpload({ filename: 'fake.pdf', mimeType: 'text/plain', content: pdf }).errorCode
    ).toBe('MIME_MISMATCH');
    // Invalid signature
    expect(
      validateDocumentUpload({ filename: 'fake.pdf', mimeType: 'application/pdf', content: Buffer.from('not a pdf') }).errorCode
    ).toBe('INVALID_SIGNATURE');
    // Path traversal sanitization
    expect(sanitizeFilename('../../etc/passwd.pdf')).toBe('passwd.pdf');
  });

  test('LocalObjectStorage enforces tenant isolation and blocks path traversal', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'briefready-p6-'));
    try {
      const storage = new LocalObjectStorage(tmpDir);
      const key = storage.buildTenantKey('org-1', 'proj-1', 'pdf');
      expect(key).toMatch(/^tenants\/org-1\/projects\/proj-1\/.+\.pdf$/);
      await storage.putObject(key, Buffer.from('secret-bytes'));
      expect(await storage.objectExists(key)).toBe(true);
      expect((await storage.getObject(key)).toString()).toBe('secret-bytes');
      await storage.deleteObject(key);
      expect(await storage.objectExists(key)).toBe(false);

      await expect(storage.getObject('../outside.txt')).rejects.toThrow(/Invalid storage key/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('isolated parser extracts multi-page PDF with exact 1-based page numbers (plain & FlateDecode)', async () => {
    const plainPdf = buildTestPdf(['Page one budget is 5000', 'Page two launch in June'], false);
    const r1 = await parseDocumentIsolated('pdf', plainPdf);
    expect(r1.ok).toBe(true);
    expect(r1.pages).toHaveLength(2);
    expect(r1.pages![0].pageNumber).toBe(1);
    expect(r1.pages![0].pageIndex).toBe(0);
    expect(r1.pages![0].text).toContain('Page one budget is 5000');
    expect(r1.pages![1].pageNumber).toBe(2);
    expect(r1.pages![1].text).toContain('Page two launch in June');

    const flatePdf = buildTestPdf(['Compressed page alpha', 'Compressed page beta'], true);
    const r2 = await parseDocumentIsolated('pdf', flatePdf);
    expect(r2.ok).toBe(true);
    expect(r2.pages).toHaveLength(2);
    expect(r2.pages![0].text).toContain('Compressed page alpha');
    expect(r2.pages![1].text).toContain('Compressed page beta');
  });

  test('isolated parser extracts DOCX headings, paragraphs, and tables with stable paragraph IDs', async () => {
    const docx = buildTestDocx();
    const res = await parseDocumentIsolated('docx', docx);
    expect(res.ok).toBe(true);
    expect(res.paragraphs).toHaveLength(3);
    expect(res.paragraphs![0]).toMatchObject({
      sectionType: 'heading',
      paragraphId: 'docx-h-0001',
      text: 'Project Scope',
    });
    expect(res.paragraphs![1]).toMatchObject({
      sectionType: 'paragraph',
      paragraphId: 'docx-p-0002',
      headingPath: 'Project Scope',
    });
    expect(res.paragraphs![2]).toMatchObject({
      sectionType: 'table',
      paragraphId: 'docx-t-0003',
    });
    expect(res.paragraphs![2].text).toContain('Milestone | Due');
  });

  test('isolated parser handles timeout, crash, malformed input, and archive bomb limits', async () => {
    const pdf = buildTestPdf(['ok']);
    const timeoutRes = await parseDocumentIsolated('pdf', pdf, {
      timeoutMs: 150,
      simulateHangMs: 3000,
    });
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.errorCode).toBe('PARSER_TIMEOUT');

    const crashRes = await parseDocumentIsolated('pdf', pdf, { simulateCrash: true });
    expect(crashRes.ok).toBe(false);
    expect(crashRes.errorCode).toBe('PARSER_CRASH');

    // Archive bomb: limit maxZipEntries to 1 while ZIP has 2 files
    const multiZip = buildTestZip([
      { name: 'word/document.xml', data: Buffer.from('<w:document/>') },
      { name: 'extra.xml', data: Buffer.from('<x/>') },
    ]);
    const bombRes = await parseDocumentIsolated('docx', multiZip, {
      limits: { maxZipEntries: 1 },
    });
    expect(bombRes.ok).toBe(false);
    expect(bombRes.errorCode).toBe('ARCHIVE_BOMB');
  });

  test('analytics engine matches manually calculated deterministic fixture values', () => {
    const out = computeAnalyticsDashboard({
      window: { from: '2026-01-01T00:00:00.000Z', to: '2026-12-31T23:59:59.000Z', projectId: null },
      projectIds: ['p1', 'p2'],
      questions: [
        { id: 'q1', projectId: 'p1', questionType: 'budget', status: 'OPEN', createdAt: '2026-02-01T00:00:00.000Z' },
        { id: 'q2', projectId: 'p2', questionType: 'budget', status: 'OPEN', createdAt: '2026-02-02T00:00:00.000Z' },
        { id: 'q3', projectId: 'p1', questionType: 'timeline', status: 'ANSWERED', createdAt: '2026-02-03T00:00:00.000Z' },
        // Outside window
        { id: 'q4', projectId: 'p1', questionType: 'scope', status: 'OPEN', createdAt: '2025-01-01T00:00:00.000Z' },
      ],
      portalSubmissions: [
        { id: 's1', projectId: 'p1', questionId: 'q3', choice: 'not_sure', createdAt: '2026-02-04T00:00:00.000Z' },
        // Duplicate not_sure for same project+questionId must be deduplicated
        { id: 's2', projectId: 'p1', questionId: 'q3', choice: 'not_sure', createdAt: '2026-02-04T01:00:00.000Z' },
      ],
      shareLinks: [
        { id: 'sl1', projectId: 'p1', baselineVersionId: 'bv1', versionHash: 'h1', createdAt: '2026-03-01T00:00:00.000Z' },
        { id: 'sl2', projectId: 'p2', baselineVersionId: 'bv2', versionHash: 'h2', createdAt: '2026-03-01T00:00:00.000Z' },
        { id: 'sl3', projectId: 'p2', baselineVersionId: 'bv3', versionHash: 'h3', createdAt: '2026-03-05T00:00:00.000Z' }, // pending
      ],
      approvals: [
        { id: 'a1', projectId: 'p1', baselineVersionId: 'bv1', versionHash: 'h1', approvedAt: '2026-03-01T02:00:00.000Z' }, // 2h
        { id: 'a2', projectId: 'p2', baselineVersionId: 'bv2', versionHash: 'h2', approvedAt: '2026-03-01T06:00:00.000Z' }, // 6h
        { id: 'a3', projectId: 'p1', baselineVersionId: 'bvX', versionHash: 'orphan', approvedAt: '2026-03-02T00:00:00.000Z' }, // excluded
      ],
      changeInboxItems: [
        { id: 'i1', projectId: 'p1', suggestedClassification: 'SCOPE_CHANGE', finalClassification: 'NEW_REQUEST', reviewStatus: 'ACCEPTED', createdAt: '2026-04-01T00:00:00.000Z' },
        { id: 'i2', projectId: 'p2', suggestedClassification: 'IN_SCOPE', finalClassification: null, reviewStatus: 'REJECTED', createdAt: '2026-04-02T00:00:00.000Z' },
      ],
      changeRequests: [
        { id: 'cr1', projectId: 'p1', inboxItemId: 'i1', status: 'OPEN', createdAt: '2026-04-01T01:00:00.000Z' },
      ],
    });

    expect(out.missedSlots).toEqual([
      {
        slotKey: 'budget',
        incompleteCount: 2,
        notSureCount: 0,
        clarificationRequestedCount: 0,
        totalOccurrences: 2,
        affectedProjects: 2,
        percentageOfProjects: 100,
      },
      {
        slotKey: 'timeline',
        incompleteCount: 0,
        notSureCount: 1, // deduplicated
        clarificationRequestedCount: 0,
        totalOccurrences: 1,
        affectedProjects: 1,
        percentageOfProjects: 50,
      },
    ]);
    expect(out.timeToApproval).toEqual({
      averageHours: 4, // (2 + 6) / 2
      medianHours: 4,
      approvedCount: 2,
      pendingCount: 1,
      excludedIncompleteCount: 1,
    });
    expect(out.changesPerProject).toEqual({
      totalProjects: 2,
      totalIncomingRequests: 2,
      totalAcceptedChangeRequests: 1,
      totalRejectedRequests: 1,
      avgIncomingRequestsPerProject: 1,
      avgAcceptedChangesPerProject: 0.5,
      byClassification: {
        IN_SCOPE: 1,
        SCOPE_CHANGE: 0,
        NEW_REQUEST: 1, // override used
        UNCLEAR: 0,
      },
    });
  });

  test('analytics engine handles empty dataset safely', () => {
    const out = computeAnalyticsDashboard({
      window: { from: null, to: null, projectId: null },
      projectIds: [],
      questions: [],
      portalSubmissions: [],
      shareLinks: [],
      approvals: [],
      changeInboxItems: [],
      changeRequests: [],
    });
    expect(out.missedSlots).toEqual([]);
    expect(out.timeToApproval.averageHours).toBeNull();
    expect(out.timeToApproval.medianHours).toBeNull();
    expect(out.changesPerProject.avgIncomingRequestsPerProject).toBe(0);
  });
});
