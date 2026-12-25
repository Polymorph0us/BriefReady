import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AnalyticsDashboardResponse,
  DocumentFileType,
  Phase6FeatureFlags,
} from '@briefready/contracts';

export const PHASE6_PARSER_VERSION = 'p6-parser-v1';
export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB

const ALLOWED_EXTENSIONS: Record<string, DocumentFileType> = {
  '.pdf': 'pdf',
  '.docx': 'docx',
};

const ALLOWED_MIMES: Record<DocumentFileType, Set<string>> = {
  pdf: new Set(['application/pdf']),
  docx: new Set([
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'application/octet-stream',
  ]),
};

// ── Feature Flags (ALL optional features DISABLED by default) ─────────────────
export function getPhase6FeatureFlags(env: NodeJS.ProcessEnv = process.env): Phase6FeatureFlags {
  return {
    ocrEnabled: env.PHASE6_OCR_ENABLED === 'true',
    voiceEnabled: env.PHASE6_VOICE_ENABLED === 'true',
    multilingualEnabled: env.PHASE6_MULTILINGUAL_ENABLED === 'true',
    webhooksEnabled: env.PHASE6_WEBHOOKS_ENABLED === 'true',
    cacheEnabled: env.PHASE6_CACHE_ENABLED === 'true',
  };
}

// ── Upload Validation (S7) ────────────────────────────────────────────────────
export function sanitizeFilename(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() || 'document';
  const cleaned = base
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .trim();
  return cleaned.slice(0, 180) || 'document';
}

export interface DocumentValidationResult {
  valid: boolean;
  fileType?: DocumentFileType;
  safeFilename?: string;
  sha256Hash?: string;
  errorCode?: string;
  errorMessage?: string;
}

export function validateDocumentUpload(input: {
  filename: string;
  mimeType: string;
  content: Buffer;
  maxBytes?: number;
}): DocumentValidationResult {
  const maxBytes = input.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const safeFilename = sanitizeFilename(input.filename);

  if (!input.content || input.content.length === 0) {
    return { valid: false, errorCode: 'EMPTY_FILE', errorMessage: 'Uploaded file is empty.' };
  }
  if (input.content.length > maxBytes) {
    return {
      valid: false,
      errorCode: 'FILE_TOO_LARGE',
      errorMessage: `File exceeds maximum allowed size (${maxBytes} bytes).`,
    };
  }

  const ext = path.extname(safeFilename).toLowerCase();
  const fileType = ALLOWED_EXTENSIONS[ext];
  if (!fileType) {
    return {
      valid: false,
      errorCode: 'UNSUPPORTED_FILE_TYPE',
      errorMessage: 'Only PDF (.pdf) and DOCX (.docx) files are supported.',
    };
  }

  const normalizedMime = input.mimeType.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_MIMES[fileType].has(normalizedMime)) {
    return {
      valid: false,
      errorCode: 'MIME_MISMATCH',
      errorMessage: `MIME type "${normalizedMime}" does not match .${fileType} extension.`,
    };
  }

  // Magic-byte signature verification (never trust extension or Content-Type alone)
  if (fileType === 'pdf') {
    const header = input.content.subarray(0, 5).toString('latin1');
    if (header !== '%PDF-') {
      return {
        valid: false,
        errorCode: 'INVALID_SIGNATURE',
        errorMessage: 'File signature does not match a valid PDF document.',
      };
    }
  } else if (fileType === 'docx') {
    if (
      input.content.length < 4 ||
      input.content[0] !== 0x50 ||
      input.content[1] !== 0x4b ||
      input.content[2] !== 0x03 ||
      input.content[3] !== 0x04
    ) {
      return {
        valid: false,
        errorCode: 'INVALID_SIGNATURE',
        errorMessage: 'File signature does not match a valid DOCX (ZIP) archive.',
      };
    }
  }

  const sha256Hash = crypto.createHash('sha256').update(input.content).digest('hex');
  return { valid: true, fileType, safeFilename, sha256Hash };
}

// ── Object Storage Abstraction (tenant-isolated, outside web root) ────────────
export interface ObjectStorageProvider {
  buildTenantKey(orgId: string, projectId: string, fileType: DocumentFileType): string;
  putObject(storageKey: string, content: Buffer): Promise<void>;
  getObject(storageKey: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<void>;
  objectExists(storageKey: string): Promise<boolean>;
}

export class LocalObjectStorage implements ObjectStorageProvider {
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = path.resolve(
      rootDir || process.env.BRIEFREADY_STORAGE_DIR || path.resolve(process.cwd(), '.briefready-storage')
    );
  }

  buildTenantKey(orgId: string, projectId: string, fileType: DocumentFileType): string {
    const safeOrg = orgId.replace(/[^a-zA-Z0-9-]/g, '');
    const safeProj = projectId.replace(/[^a-zA-Z0-9-]/g, '');
    const objectId = crypto.randomUUID();
    return `tenants/${safeOrg}/projects/${safeProj}/${objectId}.${fileType}`;
  }

  private resolveSafePath(storageKey: string): string {
    if (!storageKey || storageKey.includes('..') || storageKey.includes('\0') || path.isAbsolute(storageKey)) {
      throw new Error('Invalid storage key.');
    }
    const resolved = path.resolve(this.rootDir, storageKey);
    const rootWithSep = this.rootDir.endsWith(path.sep) ? this.rootDir : this.rootDir + path.sep;
    if (!resolved.startsWith(rootWithSep)) {
      throw new Error('Storage path traversal blocked.');
    }
    return resolved;
  }

  async putObject(storageKey: string, content: Buffer): Promise<void> {
    const fullPath = this.resolveSafePath(storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content);
  }

  async getObject(storageKey: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(storageKey);
    return fs.readFile(fullPath);
  }

  async deleteObject(storageKey: string): Promise<void> {
    const fullPath = this.resolveSafePath(storageKey);
    await fs.rm(fullPath, { force: true });
  }

  async objectExists(storageKey: string): Promise<boolean> {
    const fullPath = this.resolveSafePath(storageKey);
    try {
      await fs.access(fullPath);
      return true;
    } catch {
      return false;
    }
  }
}

// ── Isolated Document Parser Runner ───────────────────────────────────────────
export interface ParsedPdfBlock {
  blockId: string;
  text: string;
  charStart: number;
  charEnd: number;
}

export interface ParsedPdfPage {
  pageIndex: number;
  pageNumber: number;
  text: string;
  blocks: ParsedPdfBlock[];
}

export interface ParsedDocxParagraph {
  paragraphId: string;
  sectionType: 'paragraph' | 'heading' | 'table';
  headingPath: string | null;
  text: string;
}

export interface IsolatedParseResult {
  ok: boolean;
  parserVersion: string;
  pages?: ParsedPdfPage[];
  paragraphs?: ParsedDocxParagraph[];
  metadata?: Record<string, unknown>;
  errorCode?: string;
  errorMessage?: string;
  durationMs: number;
}

export interface IsolatedParseOptions {
  timeoutMs?: number;
  maxMemoryMb?: number;
  limits?: {
    maxDecompressedBytes?: number;
    maxEntryBytes?: number;
    maxZipEntries?: number;
    maxCompressionRatio?: number;
  };
  simulateHangMs?: number;
  simulateCrash?: boolean;
}

export async function parseDocumentIsolated(
  fileType: DocumentFileType,
  content: Buffer,
  options: IsolatedParseOptions = {}
): Promise<IsolatedParseResult> {
  const startedAt = Date.now();
  const timeoutMs = options.timeoutMs ?? 5000;
  const maxMemoryMb = options.maxMemoryMb ?? 128;
  const workerPath = path.resolve(__dirname, 'documentParserWorker.cjs');
  const maxStdoutBytes = 10 * 1024 * 1024;

  return new Promise<IsolatedParseResult>((resolve) => {
    let settled = false;
    let timedOut = false;

    const finish = (result: Omit<IsolatedParseResult, 'durationMs'>) => {
      if (settled) return;
      settled = true;
      resolve({ ...result, durationMs: Date.now() - startedAt });
    };

    // Strip all application secrets/env vars from the parser child process
    const child = spawn(process.execPath, [`--max-old-space-size=${maxMemoryMb}`, workerPath], {
      env: { NODE_ENV: 'production' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
      finish({
        ok: false,
        parserVersion: PHASE6_PARSER_VERSION,
        errorCode: 'PARSER_TIMEOUT',
        errorMessage: `Document parser exceeded timeout (${timeoutMs}ms).`,
      });
    }, timeoutMs);

    const stdoutChunks: Buffer[] = [];
    let stdoutLen = 0;

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutLen += chunk.length;
      if (stdoutLen > maxStdoutBytes) {
        child.kill('SIGKILL');
        clearTimeout(timer);
        finish({
          ok: false,
          parserVersion: PHASE6_PARSER_VERSION,
          errorCode: 'PARSER_OUTPUT_TOO_LARGE',
          errorMessage: 'Parser output exceeded maximum allowed buffer size.',
        });
        return;
      }
      stdoutChunks.push(chunk);
    });

    // Drain stderr without echoing untrusted content into logs
    child.stderr.on('data', () => {});

    child.on('error', (err) => {
      clearTimeout(timer);
      finish({
        ok: false,
        parserVersion: PHASE6_PARSER_VERSION,
        errorCode: 'PARSER_SPAWN_ERROR',
        errorMessage: err.message,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut || settled) return;
      if (code !== 0) {
        finish({
          ok: false,
          parserVersion: PHASE6_PARSER_VERSION,
          errorCode: 'PARSER_CRASH',
          errorMessage: `Parser worker exited abnormally with code ${code}.`,
        });
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(stdoutChunks).toString('utf8'));
        finish(parsed);
      } catch {
        finish({
          ok: false,
          parserVersion: PHASE6_PARSER_VERSION,
          errorCode: 'PARSER_INVALID_OUTPUT',
          errorMessage: 'Parser worker returned invalid JSON output.',
        });
      }
    });

    const payload = JSON.stringify({
      fileType,
      contentBase64: content.toString('base64'),
      limits: options.limits,
      simulateHangMs: options.simulateHangMs,
      simulateCrash: options.simulateCrash,
    });
    child.stdin.write(payload);
    child.stdin.end();
  });
}

// ── Deterministic Analytics Engine (F14) ──────────────────────────────────────
export interface AnalyticsInputData {
  window: { from: string | null; to: string | null; projectId: string | null };
  projectIds: string[];
  questions: Array<{
    id: string;
    projectId: string;
    questionType: string;
    status: string;
    createdAt: string;
  }>;
  portalSubmissions: Array<{
    id: string;
    projectId: string;
    questionId: string;
    choice: string;
    createdAt: string;
  }>;
  shareLinks: Array<{
    id: string;
    projectId: string;
    baselineVersionId: string;
    versionHash: string;
    createdAt: string;
  }>;
  approvals: Array<{
    id: string;
    projectId: string | null;
    baselineVersionId: string | null;
    versionHash: string;
    approvedAt: string;
  }>;
  changeInboxItems: Array<{
    id: string;
    projectId: string;
    suggestedClassification: string;
    finalClassification: string | null;
    reviewStatus: string;
    createdAt: string;
  }>;
  changeRequests: Array<{
    id: string;
    projectId: string;
    inboxItemId: string;
    status: string;
    createdAt: string;
  }>;
}

export const ANALYTICS_DEFINITIONS = {
  missedSlots:
    'Deduplicated per (projectId, questionType/slot). Counts questions still OPEN (incomplete), portal submissions marked not_sure, and clarification requests. Percentage = affected distinct projects / total projects in window * 100.',
  timeToApproval:
    'Duration in hours from the earliest share_link.createdAt for a baseline version hash to the matching approval.approvedAt with the identical versionHash. Pending = shared versions without approval. Incomplete/mismatched records are excluded from average and median.',
  changesPerProject:
    'Separates incoming change_inbox_items from accepted change_requests and rejected inbox items. Classification breakdown uses finalClassification when reviewed, otherwise suggestedClassification.',
};

function isInWindow(isoDate: string, fromMs: number | null, toMs: number | null): boolean {
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return false;
  if (fromMs !== null && ts < fromMs) return false;
  if (toMs !== null && ts > toMs) return false;
  return true;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeAnalyticsDashboard(input: AnalyticsInputData): AnalyticsDashboardResponse {
  const fromMs = input.window.from ? Date.parse(input.window.from) : null;
  const toMs = input.window.to ? Date.parse(input.window.to) : null;
  const projectFilter = input.window.projectId;
  const inProject = (pid: string | null) => !projectFilter || pid === projectFilter;

  const activeProjects = input.projectIds.filter((pid) => inProject(pid));
  const totalProjects = activeProjects.length;

  // 1. Most-missed clarification slots (deduplicated per project+questionId/event)
  const slotStats = new Map<
    string,
    {
      incompleteIds: Set<string>;
      notSureIds: Set<string>;
      clarificationIds: Set<string>;
      projects: Set<string>;
    }
  >();

  const questionSlotMap = new Map<string, string>();
  for (const q of input.questions) {
    if (!inProject(q.projectId)) continue;
    questionSlotMap.set(q.id, q.questionType);
    if (!isInWindow(q.createdAt, fromMs, toMs)) continue;
    if (q.status === 'OPEN') {
      const entry = slotStats.get(q.questionType) ?? {
        incompleteIds: new Set(),
        notSureIds: new Set(),
        clarificationIds: new Set(),
        projects: new Set(),
      };
      entry.incompleteIds.add(`${q.projectId}:${q.id}`);
      entry.projects.add(q.projectId);
      slotStats.set(q.questionType, entry);
    }
  }

  for (const sub of input.portalSubmissions) {
    if (!inProject(sub.projectId) || !isInWindow(sub.createdAt, fromMs, toMs)) continue;
    const slotKey = questionSlotMap.get(sub.questionId) || 'general';
    if (sub.choice === 'not_sure') {
      const entry = slotStats.get(slotKey) ?? {
        incompleteIds: new Set(),
        notSureIds: new Set(),
        clarificationIds: new Set(),
        projects: new Set(),
      };
      entry.notSureIds.add(`${sub.projectId}:${sub.questionId}`);
      entry.projects.add(sub.projectId);
      slotStats.set(slotKey, entry);
    }
  }

  const missedSlots = Array.from(slotStats.entries())
    .map(([slotKey, s]) => {
      const incompleteCount = s.incompleteIds.size;
      const notSureCount = s.notSureIds.size;
      const clarificationRequestedCount = s.clarificationIds.size;
      const totalOccurrences = incompleteCount + notSureCount + clarificationRequestedCount;
      const affectedProjects = s.projects.size;
      const percentageOfProjects =
        totalProjects > 0 ? round2((affectedProjects / totalProjects) * 100) : 0;
      return {
        slotKey,
        incompleteCount,
        notSureCount,
        clarificationRequestedCount,
        totalOccurrences,
        affectedProjects,
        percentageOfProjects,
      };
    })
    .sort((a, b) => b.totalOccurrences - a.totalOccurrences || a.slotKey.localeCompare(b.slotKey));

  // 2. Time to approval (start = earliest share link for versionHash; end = matching approval)
  const earliestShareByKey = new Map<string, number>();
  for (const sl of input.shareLinks) {
    if (!inProject(sl.projectId)) continue;
    const key = `${sl.projectId}:${sl.versionHash}`;
    const ts = Date.parse(sl.createdAt);
    if (Number.isNaN(ts)) continue;
    const prev = earliestShareByKey.get(key);
    if (prev === undefined || ts < prev) earliestShareByKey.set(key, ts);
  }

  const approvedKeys = new Set<string>();
  const durationsHours: number[] = [];
  let excludedIncompleteCount = 0;

  for (const ap of input.approvals) {
    if (!ap.projectId || !inProject(ap.projectId)) continue;
    if (!isInWindow(ap.approvedAt, fromMs, toMs)) continue;
    const key = `${ap.projectId}:${ap.versionHash}`;
    if (approvedKeys.has(key)) continue; // deduplicate repeated approval events
    const startTs = earliestShareByKey.get(key);
    const endTs = Date.parse(ap.approvedAt);
    if (startTs === undefined || Number.isNaN(endTs) || endTs < startTs) {
      excludedIncompleteCount++;
      continue;
    }
    approvedKeys.add(key);
    durationsHours.push((endTs - startTs) / 3_600_000);
  }

  let pendingCount = 0;
  for (const key of earliestShareByKey.keys()) {
    if (!approvedKeys.has(key)) pendingCount++;
  }

  let averageHours: number | null = null;
  let medianHours: number | null = null;
  if (durationsHours.length > 0) {
    const sum = durationsHours.reduce((a, b) => a + b, 0);
    averageHours = round2(sum / durationsHours.length);
    const sorted = [...durationsHours].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    medianHours =
      sorted.length % 2 === 1
        ? round2(sorted[mid])
        : round2((sorted[mid - 1] + sorted[mid]) / 2);
  }

  // 3. Changes per project
  const byClassification = {
    IN_SCOPE: 0,
    SCOPE_CHANGE: 0,
    NEW_REQUEST: 0,
    UNCLEAR: 0,
  };
  let totalIncomingRequests = 0;
  let totalRejectedRequests = 0;

  for (const item of input.changeInboxItems) {
    if (!inProject(item.projectId) || !isInWindow(item.createdAt, fromMs, toMs)) continue;
    totalIncomingRequests++;
    const cls = (item.finalClassification || item.suggestedClassification) as keyof typeof byClassification;
    if (cls in byClassification) byClassification[cls]++;
    if (item.reviewStatus === 'REJECTED') totalRejectedRequests++;
  }

  const acceptedIds = new Set<string>();
  for (const cr of input.changeRequests) {
    if (!inProject(cr.projectId) || !isInWindow(cr.createdAt, fromMs, toMs)) continue;
    acceptedIds.add(cr.inboxItemId);
  }
  const totalAcceptedChangeRequests = acceptedIds.size;

  return {
    window: input.window,
    missedSlots,
    timeToApproval: {
      averageHours,
      medianHours,
      approvedCount: durationsHours.length,
      pendingCount,
      excludedIncompleteCount,
    },
    changesPerProject: {
      totalProjects,
      totalIncomingRequests,
      totalAcceptedChangeRequests,
      totalRejectedRequests,
      avgIncomingRequestsPerProject:
        totalProjects > 0 ? round2(totalIncomingRequests / totalProjects) : 0,
      avgAcceptedChangesPerProject:
        totalProjects > 0 ? round2(totalAcceptedChangeRequests / totalProjects) : 0,
      byClassification,
    },
    definitions: ANALYTICS_DEFINITIONS,
  };
}
