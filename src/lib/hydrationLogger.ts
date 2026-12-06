export type HydrationPhaseLevel = 'debug' | 'info' | 'warn' | 'error';

export interface HydrationLogEvent {
  timestamp: string;
  phase: string;
  level: HydrationPhaseLevel;
  workspaceId?: string | null;
  uid?: string | null;
  elapsedMs?: number;
  details?: Record<string, unknown>;
}

const MAX_TRACE_BUFFER = 100;
const traceBuffer: HydrationLogEvent[] = [];

export function logHydrationPhase(
  phase: string,
  options?: {
    level?: HydrationPhaseLevel;
    workspaceId?: string | null;
    uid?: string | null;
    elapsedMs?: number;
    details?: Record<string, unknown>;
  }
): HydrationLogEvent {
  const level = options?.level ?? 'info';
  const entry: HydrationLogEvent = {
    timestamp: new Date().toISOString(),
    phase,
    level,
    workspaceId: options?.workspaceId ?? undefined,
    uid: options?.uid ?? undefined,
    elapsedMs: options?.elapsedMs !== undefined ? Math.round(options.elapsedMs * 10) / 10 : undefined,
    details: options?.details,
  };

  traceBuffer.push(entry);
  if (traceBuffer.length > MAX_TRACE_BUFFER) {
    traceBuffer.shift();
  }

  const prefix = `[NexusHydration] ${entry.phase}`;
  const meta = {
    ...(entry.workspaceId ? { workspaceId: entry.workspaceId } : {}),
    ...(entry.uid ? { uid: entry.uid } : {}),
    ...(entry.elapsedMs !== undefined ? { elapsedMs: entry.elapsedMs } : {}),
    ...(entry.details || {}),
  };

  if (level === 'error') {
    console.error(prefix, meta);
  } else if (level === 'warn') {
    console.warn(prefix, meta);
  } else if (level === 'debug') {
    console.debug(prefix, meta);
  } else {
    console.info(prefix, meta);
  }

  return entry;
}

export function getHydrationTraceBuffer(): readonly HydrationLogEvent[] {
  return traceBuffer;
}

export function clearHydrationTraceBuffer(): void {
  traceBuffer.length = 0;
}
