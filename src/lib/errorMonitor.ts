import { isSupabaseConfigured, supabase } from './supabase';

export interface ErrorLogEntry {
  id: string;
  source: 'boundary' | 'runtime' | 'rejection' | 'manual';
  message: string;
  stack?: string;
  route: string;
  timestamp: string;
  count: number;
  appVersion: string;
  userAgent: string;
  online: boolean;
}

export interface RemoteErrorLogEntry {
  id: string;
  user_id: string;
  staff_name: string;
  source: ErrorLogEntry['source'];
  fingerprint: string;
  message: string;
  stack: string | null;
  route: string;
  app_version: string;
  user_agent: string;
  online: boolean;
  occurrence_count: number;
  first_seen_at: string;
  last_seen_at: string;
}

const STORAGE_KEY = 'sheveils_error_logs_v1';
const UNSENT_QUEUE_KEY = 'sheveils_error_unsent_v1';
const MAX_LOGS = 50;
const MAX_UNSENT = 30;
const DEDUPE_WINDOW_MS = 60_000;
const SYNC_DEBOUNCE_MS = 2_500;
const ERROR_EVENT_NAME = 'sheveils:error-logged';

let installed = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight = false;
let remoteTableUnavailable = false;
const reportedFingerprints = new Set<string>();

/** Scrubs sensitive tokens, emails, query params, and BD phone numbers before storing/sharing. */
export function sanitizeErrorText(raw: unknown): string {
  const str = String(raw ?? '').trim();
  if (!str) return 'Unknown error';
  return str
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*/g, '[jwt-redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email-redacted]')
    .replace(/(?:\+?88)?01[3-9]\d{8}/g, '[phone-redacted]')
    .replace(/([?&](?:token|key|apikey|access_token|refresh_token)=)[^&\s]+/gi, '$1[redacted]')
    .slice(0, 1200);
}

export function getErrorFingerprint(
  source: ErrorLogEntry['source'],
  message: string,
  route: string,
): string {
  return `${source}|${route}|${message.slice(0, 140)}`.slice(0, 240);
}

export function readErrorLogs(): ErrorLogEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeErrorLogs(logs: ErrorLogEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(logs.slice(0, MAX_LOGS)));
  } catch {
    // Ignore storage quota failures
  }
}

function readUnsentQueue(): ErrorLogEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(UNSENT_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeUnsentQueue(queue: ErrorLogEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(UNSENT_QUEUE_KEY, JSON.stringify(queue.slice(0, MAX_UNSENT)));
  } catch {
    // Ignore quota errors
  }
}

export function getPendingRemoteErrorCount(): number {
  return readUnsentQueue().length;
}

function enqueueUnsentError(entry: ErrorLogEntry): void {
  const queue = readUnsentQueue();
  const fp = getErrorFingerprint(entry.source, entry.message, entry.route);
  const idx = queue.findIndex(
    (q) => getErrorFingerprint(q.source, q.message, q.route) === fp,
  );
  if (idx >= 0) {
    const next = [...queue];
    next[idx] = {
      ...next[idx],
      count: (next[idx].count || 1) + 1,
      timestamp: entry.timestamp,
      online: entry.online,
    };
    writeUnsentQueue(next);
  } else {
    writeUnsentQueue([entry, ...queue].slice(0, MAX_UNSENT));
  }
}

export function clearErrorLogs(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ERROR_EVENT_NAME));
  }
}

export function subscribeErrorLogs(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb();
  window.addEventListener(ERROR_EVENT_NAME, handler);
  return () => window.removeEventListener(ERROR_EVENT_NAME, handler);
}

function resolveAppVersion(): string {
  try {
    const v = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
    return String(v || 'unknown');
  } catch {
    return 'unknown';
  }
}

function shouldIgnoreNoise(message: string): boolean {
  if (!message) return true;
  return (
    /ResizeObserver loop/i.test(message) ||
    /WebSocket.*vite/i.test(message) ||
    /Script error\.?$/i.test(message) ||
    /app_error_logs|report_app_error/i.test(message) ||
    /Non-Error promise rejection captured with value: undefined/i.test(message)
  );
}

function isMissingRelationOrRpcError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === '42883' ||
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    /Could not find the (function|table)|does not exist|report_app_error|app_error_logs/i.test(msg)
  );
}

function scheduleRemoteSync(): void {
  if (typeof window === 'undefined' || remoteTableUnavailable || !isSupabaseConfigured) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncPendingErrorLogs();
  }, SYNC_DEBOUNCE_MS);
}

export async function syncPendingErrorLogs(): Promise<{
  uploaded: number;
  remaining: number;
  unavailable?: boolean;
}> {
  if (
    syncInFlight ||
    remoteTableUnavailable ||
    typeof window === 'undefined' ||
    !navigator.onLine ||
    !isSupabaseConfigured
  ) {
    return {
      uploaded: 0,
      remaining: readUnsentQueue().length,
      unavailable: remoteTableUnavailable,
    };
  }

  const queue = readUnsentQueue();
  if (queue.length === 0) return { uploaded: 0, remaining: 0 };

  syncInFlight = true;
  let uploaded = 0;
  const stillPending: ErrorLogEntry[] = [];

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData?.session?.user?.id;
    if (!userId) {
      return { uploaded: 0, remaining: queue.length };
    }

    // Upload oldest first so timeline ordering stays natural
    const ordered = [...queue].reverse();
    for (let i = 0; i < ordered.length; i++) {
      const entry = ordered[i];
      const fp = getErrorFingerprint(entry.source, entry.message, entry.route);
      const { error: rpcErr } = await supabase.rpc('report_app_error', {
        p_source: entry.source,
        p_fingerprint: fp,
        p_message: sanitizeErrorText(entry.message),
        p_stack: entry.stack ? sanitizeErrorText(entry.stack).slice(0, 2400) : null,
        p_route: (entry.route || '/').slice(0, 240),
        p_app_version: (entry.appVersion || 'unknown').slice(0, 40),
        p_user_agent: (entry.userAgent || '').slice(0, 240),
        p_online: Boolean(entry.online),
        p_count: Math.max(1, Math.min(entry.count || 1, 100)),
      });

      if (!rpcErr) {
        uploaded++;
        continue;
      }

      if (isMissingRelationOrRpcError(rpcErr)) {
        // Fallback: try direct table insert in case table exists without RPC
        const { error: insErr } = await supabase.from('app_error_logs').insert({
          user_id: userId,
          source: entry.source,
          fingerprint: fp,
          message: sanitizeErrorText(entry.message),
          stack: entry.stack ? sanitizeErrorText(entry.stack).slice(0, 2400) : null,
          route: (entry.route || '/').slice(0, 240),
          app_version: (entry.appVersion || 'unknown').slice(0, 40),
          user_agent: (entry.userAgent || '').slice(0, 240),
          online: Boolean(entry.online),
          occurrence_count: Math.max(1, Math.min(entry.count || 1, 100)),
        });

        if (!insErr) {
          uploaded++;
          continue;
        }
        if (isMissingRelationOrRpcError(insErr)) {
          remoteTableUnavailable = true;
          stillPending.push(...ordered.slice(i));
          break;
        }
      }

      // Network or transient failure — keep remaining queue for next online retry
      stillPending.push(entry);
    }

    writeUnsentQueue(stillPending.reverse());
    if (uploaded > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(ERROR_EVENT_NAME));
    }
    return {
      uploaded,
      remaining: stillPending.length,
      unavailable: remoteTableUnavailable,
    };
  } catch {
    return { uploaded, remaining: readUnsentQueue().length };
  } finally {
    syncInFlight = false;
  }
}

export async function fetchRemoteErrorLogs(limit = 50): Promise<{
  logs: RemoteErrorLogEntry[];
  unavailable?: boolean;
  error?: string;
}> {
  if (!isSupabaseConfigured) {
    return { logs: [], unavailable: true };
  }
  try {
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const { data, error } = await supabase
      .from('app_error_logs')
      .select(
        'id,user_id,staff_name,source,fingerprint,message,stack,route,app_version,user_agent,online,occurrence_count,first_seen_at,last_seen_at',
      )
      .order('last_seen_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      if (isMissingRelationOrRpcError(error)) {
        remoteTableUnavailable = true;
        return { logs: [], unavailable: true };
      }
      return { logs: [], error: error.message };
    }
    remoteTableUnavailable = false;
    return { logs: (data as RemoteErrorLogEntry[]) || [] };
  } catch (err) {
    return {
      logs: [],
      error: err instanceof Error ? err.message : 'Failed to load remote logs',
    };
  }
}

export async function deleteRemoteErrorLog(id: string): Promise<boolean> {
  if (!isSupabaseConfigured || !id) return false;
  const { error } = await supabase.from('app_error_logs').delete().eq('id', id);
  return !error;
}

export async function clearRemoteErrorLogs(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { error } = await supabase
    .from('app_error_logs')
    .delete()
    .not('id', 'is', null);
  return !error;
}

export function captureAppError(params: {
  source: ErrorLogEntry['source'];
  error?: unknown;
  message?: string;
  stack?: string;
}): ErrorLogEntry | null {
  const errObj = params.error instanceof Error ? params.error : null;
  const rawMessage =
    params.message ||
    errObj?.message ||
    (typeof params.error === 'string' ? params.error : '') ||
    'Unexpected application error';

  const message = sanitizeErrorText(rawMessage);
  if (shouldIgnoreNoise(message)) return null;

  const stack =
    params.stack || errObj?.stack
      ? sanitizeErrorText(params.stack || errObj?.stack)
      : undefined;
  const route =
    typeof window !== 'undefined' ? `${window.location.pathname}` : '/';
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const existing = readErrorLogs();
  const fp = getErrorFingerprint(params.source, message, route);

  const dupIdx = existing.findIndex(
    (entry) =>
      getErrorFingerprint(entry.source, entry.message, entry.route) === fp &&
      nowMs - new Date(entry.timestamp).getTime() <= DEDUPE_WINDOW_MS,
  );

  let saved: ErrorLogEntry;
  let nextLogs: ErrorLogEntry[];

  if (dupIdx >= 0) {
    const prev = existing[dupIdx];
    saved = {
      ...prev,
      timestamp: nowIso,
      count: (prev.count || 1) + 1,
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    };
    nextLogs = [saved, ...existing.filter((_, i) => i !== dupIdx)];
  } else {
    saved = {
      id: `err-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      source: params.source,
      message,
      stack,
      route,
      timestamp: nowIso,
      count: 1,
      appVersion: resolveAppVersion(),
      userAgent:
        typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 180) : 'unknown',
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    };
    nextLogs = [saved, ...existing].slice(0, MAX_LOGS);
  }

  writeErrorLogs(nextLogs);
  enqueueUnsentError(saved);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ERROR_EVENT_NAME, { detail: saved }));
  }

  // Forward asynchronously to Supabase cloud log table when online & signed in
  scheduleRemoteSync();

  if (!reportedFingerprints.has(fp) && typeof window !== 'undefined' && navigator.onLine) {
    reportedFingerprints.add(fp);
    if (import.meta.env?.DEV) {
      console.warn('[SheVeils ErrorMonitor]', saved.source, saved.message);
    }
  }

  return saved;
}

export function formatErrorLogsReport(logs: ErrorLogEntry[]): string {
  if (!logs.length) return 'SheVeils Error Report: No errors recorded.';
  const lines = [
    `SheVeils Error Report (${logs.length} entries)`,
    `Generated: ${new Date().toISOString()}`,
    '---',
  ];
  for (const log of logs.slice(0, 20)) {
    lines.push(
      `[${log.timestamp}] (${log.source}${log.count > 1 ? ` x${log.count}` : ''}) v${log.appVersion} ${log.route} ${log.online ? 'online' : 'offline'}`,
    );
    lines.push(`Message: ${log.message}`);
    if (log.stack) {
      lines.push(`Stack: ${log.stack.split('\n').slice(0, 4).join(' | ')}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function formatRemoteErrorLogsReport(logs: RemoteErrorLogEntry[]): string {
  if (!logs.length) return 'SheVeils Cloud Error Report: No errors recorded.';
  const lines = [
    `SheVeils Cloud Error Report (${logs.length} entries)`,
    `Generated: ${new Date().toISOString()}`,
    '---',
  ];
  for (const log of logs.slice(0, 30)) {
    const who = log.staff_name || 'Staff';
    lines.push(
      `[${log.last_seen_at}] ${who} (${log.source}${log.occurrence_count > 1 ? ` x${log.occurrence_count}` : ''}) v${log.app_version} ${log.route} ${log.online ? 'online' : 'offline'}`,
    );
    lines.push(`Message: ${log.message}`);
    if (log.stack) {
      lines.push(`Stack: ${log.stack.split('\n').slice(0, 4).join(' | ')}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function installGlobalErrorMonitor(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (event) => {
    captureAppError({
      source: 'runtime',
      error: event.error,
      message: event.message,
      stack: event.error instanceof Error ? event.error.stack : undefined,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    captureAppError({
      source: 'rejection',
      error: reason,
      message:
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : undefined,
    });
  });

  // Flush any errors recorded while offline as soon as connectivity returns
  window.addEventListener('online', () => {
    remoteTableUnavailable = false;
    void syncPendingErrorLogs();
  });

  // Attempt one quiet flush on app startup if unsent errors exist
  if (navigator.onLine && readUnsentQueue().length > 0) {
    scheduleRemoteSync();
  }
}

declare global {
  const __APP_VERSION__: string | undefined;
}
