import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  canAccess,
  evaluateAccess,
  getWorkspaceCapabilities,
  normalizeWorkspaceRole,
  VALID_ACCESS_ACTIONS,
  VALID_ACCESS_SCOPES,
  type AccessAction,
  type AccessScope,
} from './src/lib/auth/rbac.ts';
import { buildWorkspaceRelationalJoin } from './src/lib/workspaceJoin.ts';
import type {
  ActivityLog,
  Board,
  Column,
  DashboardWidget,
  Invitation,
  Label,
  Project,
  Task,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from './src/types/nexus.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const UPLOAD_ROOT = path.resolve(__dirname, 'uploads');
const BOOTSTRAP_ADMIN_EMAIL = 'mhfahim4504@gmail.com';
const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

if (!fs.existsSync(UPLOAD_ROOT)) {
  fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
}

// ==================== FIREBASE ID TOKEN VERIFIER ====================

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) throw new Error('Unable to fetch Firebase public keys');
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: Date.now() + maxAgeMs };
  return certs;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  rawToken: string;
}

export async function verifyFirebaseBearer(authHeader?: string): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    if (payload.aud !== firebaseConfig.projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}`) return null;
    if (!payload.sub || !payload.exp || payload.exp * 1000 < Date.now()) return null;

    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    const valid = verifier.verify(cert, parts[2], 'base64url');
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified,
      rawToken: token,
    };
  } catch {
    return null;
  }
}

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreDocResponse {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

function decodeFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDocument<T extends { id: string }>(docResp: FirestoreDocResponse): T | null {
  if (!docResp?.name || !docResp?.fields) return null;
  const id = docResp.name.split('/').pop();
  if (!id) return null;
  const out: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(docResp.fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out as T;
}

async function fetchFirestoreDocumentAsUser(
  docPath: string,
  idToken: string
): Promise<{ status: number; data: FirestoreDocResponse | null }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(`${FIRESTORE_REST_BASE}/${docPath}`, {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { status: resp.status, data: null };
    }
    const json = (await resp.json()) as FirestoreDocResponse;
    return { status: resp.status, data: json };
  } catch {
    return { status: 503, data: null };
  } finally {
    clearTimeout(timeout);
  }
}

async function runFirestoreWorkspaceSubquery<T extends { id: string }>(params: {
  workspaceId: string;
  collectionId: string;
  fieldPath: string;
  op: 'ARRAY_CONTAINS' | 'EQUAL';
  value: FirestoreRestValue;
  idToken: string;
  limitCount?: number;
}): Promise<{ status: number; items: T[]; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: params.collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath: params.fieldPath },
          op: params.op,
          value: params.value,
        },
      },
    };
    if (params.limitCount) {
      structuredQuery.limit = params.limitCount;
    }

    const resp = await fetch(
      `${FIRESTORE_REST_BASE}/workspaces/${encodeURIComponent(params.workspaceId)}:runQuery`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ structuredQuery }),
        signal: controller.signal,
      }
    );

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        status: resp.status,
        items: [],
        error: errText || `Firestore query HTTP ${resp.status}`,
      };
    }

    const rows = (await resp.json()) as Array<{ document?: FirestoreDocResponse }>;
    const items: T[] = [];
    for (const row of rows) {
      if (!row.document) continue;
      const decoded = decodeFirestoreDocument<T>(row.document);
      if (decoded) items.push(decoded);
    }
    return { status: 200, items };
  } catch (err) {
    return {
      status: 503,
      items: [],
      error: err instanceof Error ? err.message : 'Firestore subcollection query failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveWorkspaceMemberRole(
  workspaceId: string,
  authUser: VerifiedFirebaseUser
): Promise<{ isMember: boolean; role: WorkspaceRole | null; workspaceId: string; status: number }> {
  const { status, data } = await fetchFirestoreDocumentAsUser(
    `workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(authUser.uid)}`,
    authUser.rawToken
  );
  if (!data?.fields?.role?.stringValue) {
    return { isMember: false, role: null, workspaceId, status };
  }
  const docWorkspaceId = data.fields.workspaceId?.stringValue || workspaceId;
  if (docWorkspaceId !== workspaceId) {
    return { isMember: false, role: null, workspaceId: docWorkspaceId, status: 403 };
  }
  const normalized = normalizeWorkspaceRole(data.fields.role.stringValue);
  return { isMember: true, role: normalized, workspaceId: docWorkspaceId, status: 200 };
}

async function resolveIsPlatformAdmin(authUser: VerifiedFirebaseUser): Promise<boolean> {
  if (authUser.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL && authUser.emailVerified !== false) {
    return true;
  }
  const { status, data } = await fetchFirestoreDocumentAsUser(
    `admins/${encodeURIComponent(authUser.uid)}`,
    authUser.rawToken
  );
  return status === 200 && data?.fields?.role?.stringValue === 'SUPER_ADMIN';
}

type AuthedRequest = express.Request & { authUser?: VerifiedFirebaseUser };

async function requireFirebaseAuth(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const verified = await verifyFirebaseBearer(req.headers.authorization);
  if (!verified) {
    return res.status(401).json({ error: 'Authentication required or session expired.' });
  }
  req.authUser = verified;
  return next();
}

// ==================== RATE LIMITER ====================

interface RateEntry {
  count: number;
  resetAt: number;
}

const rateMap = new Map<string, RateEntry>();

function apiRateLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = rateMap.get(key);
  if (!entry || now > entry.resetAt) {
    rateMap.set(key, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  entry.count += 1;
  if (entry.count > 120) {
    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  }
  return next();
}

// ==================== VALIDATION SCHEMAS ====================

const safeIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

const uploadSchema = z.object({
  workspaceId: safeIdSchema,
  taskId: safeIdSchema,
  fileName: z.string().min(1).max(200),
  mimeType: z.enum([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/json',
    'text/markdown',
  ]),
  base64Data: z.string().min(1).max(7_500_000),
});

const presenceJoinSchema = z.object({
  workspaceId: safeIdSchema,
  boardId: safeIdSchema.optional(),
  uid: safeIdSchema.optional(),
  displayName: z.string().min(1).max(100),
  avatarUrl: z.string().max(2000).optional(),
  activeView: z.string().max(60).default('board'),
});

const cursorMoveSchema = z.object({
  workspaceId: safeIdSchema,
  boardId: safeIdSchema,
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

const realtimeEventSchema = z.object({
  workspaceId: safeIdSchema,
  boardId: safeIdSchema.optional(),
  taskId: safeIdSchema.optional(),
  actorId: safeIdSchema.optional(),
  actorName: z.string().min(1).max(100),
  type: z.string().min(1).max(60),
  summary: z.string().max(300).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});

// ==================== PRESENCE STATE ====================

interface PeerPresence {
  socketId: string;
  uid: string;
  displayName: string;
  avatarUrl?: string;
  color: string;
  workspaceId: string;
  role: WorkspaceRole;
  boardId?: string;
  activeView: string;
  cursor?: { x: number; y: number };
  updatedAt: number;
}

const PEER_COLORS = [
  '#6366F1',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
  '#14B8A6',
];

function colorForUid(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length];
}

const socketPresence = new Map<string, PeerPresence>();

function getWorkspacePeers(workspaceId: string): PeerPresence[] {
  const byUid = new Map<string, PeerPresence>();
  for (const peer of socketPresence.values()) {
    if (peer.workspaceId === workspaceId) {
      byUid.set(peer.uid, peer);
    }
  }
  return Array.from(byUid.values());
}

// ==================== SERVER BOOTSTRAP ====================

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: false,
    },
    maxHttpBufferSize: 1e6,
  });

  app.disable('x-powered-by');
  app.use(express.json({ limit: '8mb' }));
  app.use('/api', apiRateLimit);

  // Health Check
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      activeConnections: io.engine.clientsCount,
    });
  });

  const accessActionSchema = z
    .string()
    .refine((v): v is AccessAction => (VALID_ACCESS_ACTIONS as readonly string[]).includes(v));
  const accessScopeSchema = z
    .string()
    .refine(
      (v): v is AccessScope =>
        v !== 'admin' && (VALID_ACCESS_SCOPES as readonly string[]).includes(v)
    );

  // Workspace RBAC Capability & Access Verification Endpoint
  app.get('/api/workspaces/:workspaceId/access', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const wsParsed = safeIdSchema.safeParse(req.params.workspaceId);
    if (!wsParsed.success) {
      return res.status(400).json({ error: 'Invalid workspaceId parameter.' });
    }
    const workspaceId = wsParsed.data;
    const actionParsed = req.query.action
      ? accessActionSchema.safeParse(String(req.query.action))
      : { success: true as const, data: 'read' as AccessAction };
    const scopeParsed = req.query.scope
      ? accessScopeSchema.safeParse(String(req.query.scope))
      : { success: true as const, data: 'workspace' as AccessScope };

    if (!actionParsed.success || !scopeParsed.success) {
      return res.status(400).json({ error: 'Invalid action or scope query parameter.' });
    }

    const membership = await resolveWorkspaceMemberRole(workspaceId, req.authUser);
    const decision = evaluateAccess(
      membership.role,
      actionParsed.data,
      scopeParsed.data,
      {
        isMember: membership.isMember,
        workspaceId: membership.workspaceId,
        resourceWorkspaceId: workspaceId,
      }
    );

    if (!membership.isMember || !membership.role) {
      return res.status(403).json({
        workspaceId,
        isMember: false,
        allowed: false,
        reason: decision.reason || 'Access denied: you are not an active member of this workspace.',
      });
    }

    return res.status(decision.allowed ? 200 : 403).json({
      workspaceId,
      isMember: true,
      role: membership.role,
      allowed: decision.allowed,
      action: decision.action,
      scope: decision.scope,
      permission: decision.permission,
      reason: decision.reason,
      capabilities: getWorkspaceCapabilities(membership.role, {
        isMember: true,
        workspaceId: membership.workspaceId,
        resourceWorkspaceId: workspaceId,
      }),
    });
  });

  // Workspace Member Roster Endpoint (strictly workspaceId-isolated & role-verified)
  app.get('/api/workspaces/:workspaceId/members', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const startedAt = Date.now();
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const wsParsed = safeIdSchema.safeParse(req.params.workspaceId);
    if (!wsParsed.success) {
      return res.status(400).json({ error: 'Invalid workspaceId parameter.' });
    }
    const workspaceId = wsParsed.data;

    console.info('[NexusAPI] workspace:members:start', {
      workspaceId,
      uid: req.authUser.uid,
    });

    const membership = await resolveWorkspaceMemberRole(workspaceId, req.authUser);
    const access = evaluateAccess(membership.role, 'read', 'member', {
      isMember: membership.isMember,
      workspaceId: membership.workspaceId,
      resourceWorkspaceId: workspaceId,
    });

    if (!access.allowed || !membership.role) {
      console.warn('[NexusAPI] workspace:members:denied', {
        workspaceId,
        uid: req.authUser.uid,
        status: membership.status,
        reason: access.reason,
      });
      return res.status(403).json({
        error: access.reason || 'Forbidden: You are not an active member of this workspace.',
      });
    }

    const membersRes = await runFirestoreWorkspaceSubquery<WorkspaceMember>({
      workspaceId,
      collectionId: 'members',
      fieldPath: 'memberUids',
      op: 'ARRAY_CONTAINS',
      value: { stringValue: req.authUser.uid },
      idToken: req.authUser.rawToken,
    });

    if (membersRes.status !== 200) {
      console.error('[NexusAPI] workspace:members:error', {
        workspaceId,
        uid: req.authUser.uid,
        status: membersRes.status,
        error: membersRes.error,
      });
      return res.status(membersRes.status >= 400 ? membersRes.status : 502).json({
        error: membersRes.error || 'Failed to query workspace members.',
      });
    }

    const isolatedMembers = membersRes.items
      .filter((m) =>
        canAccess(membership.role, 'read', 'member', {
          isMember: membership.isMember,
          workspaceId,
          resourceWorkspaceId: m.workspaceId,
        })
      )
      .map((m) => ({ ...m, role: normalizeWorkspaceRole(m.role) }));

    const durationMs = Date.now() - startedAt;
    console.info('[NexusAPI] workspace:members:complete', {
      workspaceId,
      uid: req.authUser.uid,
      myRole: membership.role,
      memberCount: isolatedMembers.length,
      durationMs,
    });

    return res.json({
      workspaceId,
      myRole: membership.role,
      capabilities: getWorkspaceCapabilities(membership.role, {
        isMember: true,
        workspaceId,
        resourceWorkspaceId: workspaceId,
      }),
      members: isolatedMembers,
      meta: { durationMs, memberCount: isolatedMembers.length },
    });
  });

  // Unified Workspace Relational Join Hydration Endpoint (strictly workspaceId-isolated)
  app.get('/api/workspaces/:workspaceId/hydrate', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const startedAt = Date.now();
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const wsParsed = safeIdSchema.safeParse(req.params.workspaceId);
    if (!wsParsed.success) {
      return res.status(400).json({ error: 'Invalid workspaceId parameter.' });
    }
    const workspaceId = wsParsed.data;
    const uid = req.authUser.uid;

    console.info('[NexusAPI] workspace:hydrate:start', { workspaceId, uid });

    const membership = await resolveWorkspaceMemberRole(workspaceId, req.authUser);
    const access = evaluateAccess(membership.role, 'read', 'workspace', {
      isMember: membership.isMember,
      workspaceId: membership.workspaceId,
      resourceWorkspaceId: workspaceId,
    });

    if (!access.allowed || !membership.role) {
      console.warn('[NexusAPI] workspace:hydrate:denied', {
        workspaceId,
        uid,
        status: membership.status,
        reason: access.reason,
      });
      return res.status(403).json({
        error: access.reason || 'Forbidden: You are not an active member of this workspace.',
      });
    }

    console.info('[NexusAPI] workspace:hydrate:membership_verified', {
      workspaceId,
      uid,
      role: membership.role,
      elapsedMs: Date.now() - startedAt,
    });

    const idToken = req.authUser.rawToken;
    const uidVal: FirestoreRestValue = { stringValue: uid };

    const [
      wsDocRes,
      membersRes,
      invitationsRes,
      labelsRes,
      projectsRes,
      boardsRes,
      columnsRes,
      tasksRes,
      activityRes,
      widgetsRes,
    ] = await Promise.all([
      fetchFirestoreDocumentAsUser(`workspaces/${encodeURIComponent(workspaceId)}`, idToken),
      runFirestoreWorkspaceSubquery<WorkspaceMember>({
        workspaceId,
        collectionId: 'members',
        fieldPath: 'memberUids',
        op: 'ARRAY_CONTAINS',
        value: uidVal,
        idToken,
      }),
      runFirestoreWorkspaceSubquery<Invitation>({
        workspaceId,
        collectionId: 'invitations',
        fieldPath: 'memberUids',
        op: 'ARRAY_CONTAINS',
        value: uidVal,
        idToken,
      }),
      runFirestoreWorkspaceSubquery<Label>({
        workspaceId,
        collectionId: 'labels',
        fieldPath: 'memberUids',
        op: 'ARRAY_CONTAINS',
        value: uidVal,
        idToken,
      }),
      runFirestoreWorkspaceSubquery<Project>({
        workspaceId,
        collectionId: 'projects',
        fieldPath: 'memberUids',
        op: 'ARRAY_CONTAINS',
        value: uidVal,
        idToken,
      }),
      runFirestoreWorkspaceSubquery<Board>({
        workspaceId,
        collectionId: 'boards',
        fieldPath: 'memberUids',
        op: 'ARRAY_CONTAINS',
        value: uidVal,
        idToken,
      }),
      runFirestoreWorkspaceSubquery<Column>({
        workspaceId,
        collectionId: 'columns',
        fieldPath: 'memberUids',
        op: 'ARRAY_CONTAINS',
        value: uidVal,
        idToken,
      }),
      runFirestoreWorkspaceSubquery<Task>({
        workspaceId,
        collectionId: 'tasks',
        fieldPath: 'memberUids',
        op: 'ARRAY_CONTAINS',
        value: uidVal,
        idToken,
      }),
      runFirestoreWorkspaceSubquery<ActivityLog>({
        workspaceId,
        collectionId: 'activity',
        fieldPath: 'memberUids',
        op: 'ARRAY_CONTAINS',
        value: uidVal,
        idToken,
        limitCount: 60,
      }),
      runFirestoreWorkspaceSubquery<DashboardWidget>({
        workspaceId,
        collectionId: 'widgets',
        fieldPath: 'userId',
        op: 'EQUAL',
        value: uidVal,
        idToken,
      }),
    ]);

    if (wsDocRes.status === 404 || !wsDocRes.data) {
      console.warn('[NexusAPI] workspace:hydrate:not_found', {
        workspaceId,
        uid,
        wsDocStatus: wsDocRes.status,
      });
      return res.status(404).json({ error: 'Workspace not found or no longer exists.' });
    }

    const failedQuery = [
      ['members', membersRes],
      ['invitations', invitationsRes],
      ['labels', labelsRes],
      ['projects', projectsRes],
      ['boards', boardsRes],
      ['columns', columnsRes],
      ['tasks', tasksRes],
      ['activity', activityRes],
      ['widgets', widgetsRes],
    ].find(([, result]) => (result as { status: number }).status >= 400);

    if (failedQuery) {
      const [colName, errResult] = failedQuery as [string, { status: number; error?: string }];
      console.error('[NexusAPI] workspace:hydrate:subquery_failed', {
        workspaceId,
        uid,
        collection: colName,
        status: errResult.status,
        error: errResult.error,
      });
      return res.status(errResult.status).json({
        error: `Failed to hydrate workspace ${colName}: ${errResult.error || errResult.status}`,
      });
    }

    const decodedWorkspace = decodeFirestoreDocument<Workspace>(wsDocRes.data);
    const joined = buildWorkspaceRelationalJoin({
      workspaceId,
      workspace: decodedWorkspace,
      members: membersRes.items,
      invitations: invitationsRes.items,
      labels: labelsRes.items,
      projects: projectsRes.items,
      boards: boardsRes.items,
      columns: columnsRes.items,
      tasks: tasksRes.items,
      activityLogs: activityRes.items,
      widgets: widgetsRes.items,
    });

    const durationMs = Date.now() - startedAt;
    console.info('[NexusAPI] workspace:hydrate:join_complete', {
      workspaceId,
      uid,
      role: membership.role,
      durationMs,
      counts: {
        members: joined.members.length,
        projects: joined.projects.length,
        boards: joined.boards.length,
        columns: joined.columns.length,
        tasks: joined.tasks.length,
        labels: joined.labels.length,
        invitations: joined.invitations.length,
        activityLogs: joined.activityLogs.length,
        widgets: joined.widgets.length,
      },
    });

    return res.json({
      workspaceId,
      myRole: membership.role,
      capabilities: getWorkspaceCapabilities(membership.role, {
        isMember: true,
        workspaceId,
        resourceWorkspaceId: workspaceId,
      }),
      ...joined,
      meta: {
        workspaceId,
        hydratedAt: new Date().toISOString(),
        durationMs,
        counts: {
          members: joined.members.length,
          projects: joined.projects.length,
          boards: joined.boards.length,
          columns: joined.columns.length,
          tasks: joined.tasks.length,
        },
      },
    });
  });

  // Live Runtime Metrics for Admin Dashboard (requires verified platform admin)
  app.get('/api/admin/metrics', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const adminAllowed = await resolveIsPlatformAdmin(req.authUser);
    const adminDecision = evaluateAccess(null, 'read', 'admin', {
      isPlatformAdmin: adminAllowed,
    });
    if (!adminDecision.allowed) {
      return res.status(403).json({
        error: adminDecision.reason || 'Platform administrator privileges are required.',
      });
    }

    const workspacesActive = new Set<string>();
    for (const p of socketPresence.values()) {
      workspacesActive.add(p.workspaceId);
    }

    let uploadBytes = 0;
    let uploadFiles = 0;
    try {
      const wsDirs = fs.readdirSync(UPLOAD_ROOT);
      for (const dir of wsDirs) {
        const dirPath = path.resolve(UPLOAD_ROOT, dir);
        if (dirPath.startsWith(UPLOAD_ROOT + path.sep) && fs.statSync(dirPath).isDirectory()) {
          const files = fs.readdirSync(dirPath);
          for (const f of files) {
            const fp = path.resolve(dirPath, f);
            if (fp.startsWith(dirPath + path.sep)) {
              uploadFiles += 1;
              uploadBytes += fs.statSync(fp).size;
            }
          }
        }
      }
    } catch {
      // Ignore read errors on empty upload directory
    }

    return res.json({
      uptimeSeconds: Math.floor(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      activeSocketClients: io.engine.clientsCount,
      activeWorkspaces: workspacesActive.size,
      storedAttachments: uploadFiles,
      storedBytes: uploadBytes,
    });
  });

  // Secure Attachment Upload (requires verified Firebase auth + workspace contributor role)
  app.post('/api/attachments/upload', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const parsed = uploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid upload payload', details: parsed.error.flatten() });
    }

    const { workspaceId, taskId, fileName, mimeType, base64Data } = parsed.data;
    const membership = await resolveWorkspaceMemberRole(workspaceId, req.authUser);
    const uploadDecision = evaluateAccess(membership.role, 'upload', 'attachment', {
      isMember: membership.isMember,
      workspaceId: membership.workspaceId,
      resourceWorkspaceId: workspaceId,
    });
    if (!uploadDecision.allowed) {
      return res.status(403).json({
        error: uploadDecision.reason || 'Forbidden: You cannot upload attachments in this workspace.',
      });
    }

    // Verify target task belongs strictly to the requested workspace
    const taskDocRes = await fetchFirestoreDocumentAsUser(
      `workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(taskId)}`,
      req.authUser.rawToken
    );
    const decodedTask = taskDocRes.data ? decodeFirestoreDocument<Task>(taskDocRes.data) : null;
    if (!decodedTask) {
      return res.status(404).json({ error: 'Target task not found in this workspace.' });
    }
    const isolationDecision = evaluateAccess(membership.role, 'upload', 'attachment', {
      isMember: membership.isMember,
      workspaceId,
      resourceWorkspaceId: decodedTask.workspaceId || workspaceId,
    });
    if (!isolationDecision.allowed) {
      return res.status(403).json({ error: isolationDecision.reason || 'Workspace isolation check failed.' });
    }

    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'File must be between 1 byte and 5 MB.' });
    }

    const baseName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
    const storedName = `${taskId}_${Date.now()}_${baseName}`;
    const workspaceDir = path.resolve(UPLOAD_ROOT, workspaceId);

    if (!workspaceDir.startsWith(UPLOAD_ROOT + path.sep)) {
      return res.status(400).json({ error: 'Invalid workspace directory.' });
    }
    if (!fs.existsSync(workspaceDir)) {
      fs.mkdirSync(workspaceDir, { recursive: true });
    }

    const destination = path.resolve(workspaceDir, storedName);
    if (!destination.startsWith(workspaceDir + path.sep)) {
      return res.status(400).json({ error: 'Invalid file destination.' });
    }

    fs.writeFileSync(destination, buffer);

    return res.status(201).json({
      fileName: baseName,
      mimeType,
      sizeBytes: buffer.byteLength,
      url: `/api/attachments/file/${encodeURIComponent(workspaceId)}/${encodeURIComponent(storedName)}`,
    });
  });

  // Secure Attachment Retrieval (requires verified Firebase auth + workspace membership)
  app.get('/api/attachments/file/:workspaceId/:storedName', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const wsParsed = safeIdSchema.safeParse(req.params.workspaceId);
    const nameParsed = z.string().regex(/^[a-zA-Z0-9._-]{1,200}$/).safeParse(req.params.storedName);
    if (!wsParsed.success || !nameParsed.success) {
      return res.status(400).json({ error: 'Invalid attachment parameters.' });
    }

    const membership = await resolveWorkspaceMemberRole(wsParsed.data, req.authUser);
    const fileDecision = evaluateAccess(membership.role, 'read', 'attachment', {
      isMember: membership.isMember,
      workspaceId: membership.workspaceId,
      resourceWorkspaceId: wsParsed.data,
    });
    if (!fileDecision.allowed) {
      return res.status(403).json({
        error: fileDecision.reason || 'Forbidden: Workspace access denied for this attachment.',
      });
    }

    const workspaceDir = path.resolve(UPLOAD_ROOT, wsParsed.data);
    if (!workspaceDir.startsWith(UPLOAD_ROOT + path.sep)) {
      return res.status(400).json({ error: 'Invalid path.' });
    }

    const filePath = path.resolve(workspaceDir, nameParsed.data);
    if (!filePath.startsWith(workspaceDir + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Attachment not found.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${nameParsed.data}"`);
    return res.sendFile(filePath);
  });

  // Profile Avatar Upload (requires verified Firebase auth; stores bounded raster image and returns URL)
  const avatarUploadSchema = z.object({
    fileName: z.string().min(1).max(255),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
    base64Data: z.string().min(1).max(3_200_000),
  });

  const AVATAR_EXT_BY_MIME: Record<'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif', string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
  };

  app.post('/api/avatars/upload', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const parsed = avatarUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid avatar image payload.' });
    }

    const { mimeType, base64Data } = parsed.data;
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 2 * 1024 * 1024) {
      return res.status(400).json({ error: 'Profile photo must be between 1 byte and 2 MB.' });
    }

    const avatarsDir = path.resolve(UPLOAD_ROOT, '_avatars');
    if (!avatarsDir.startsWith(UPLOAD_ROOT + path.sep)) {
      return res.status(400).json({ error: 'Invalid avatar storage directory.' });
    }
    if (!fs.existsSync(avatarsDir)) {
      fs.mkdirSync(avatarsDir, { recursive: true });
    }

    const safeUid = req.authUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'user';
    const ext = AVATAR_EXT_BY_MIME[mimeType];
    const storedName = `${safeUid}_${Date.now()}.${ext}`;
    const destination = path.resolve(avatarsDir, storedName);
    if (!destination.startsWith(avatarsDir + path.sep)) {
      return res.status(400).json({ error: 'Invalid avatar destination.' });
    }

    fs.writeFileSync(destination, buffer);
    return res.status(201).json({
      avatarUrl: `/api/avatars/file/${encodeURIComponent(storedName)}`,
      sizeBytes: buffer.byteLength,
    });
  });

  app.get('/api/avatars/file/:storedName', (req, res) => {
    const nameParsed = z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,80}_[0-9]{10,20}\.(png|jpg|webp|gif)$/)
      .safeParse(req.params.storedName);
    if (!nameParsed.success) {
      return res.status(400).json({ error: 'Invalid avatar filename.' });
    }

    const avatarsDir = path.resolve(UPLOAD_ROOT, '_avatars');
    const filePath = path.resolve(avatarsDir, nameParsed.data);
    if (!filePath.startsWith(avatarsDir + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Avatar not found.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(filePath);
  });

  // ==================== SOCKET.IO REAL-TIME ENGINE ====================

  io.use(async (socket, next) => {
    const authToken =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers.authorization === 'string' &&
            socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7)
          : '';

    const verified = await verifyFirebaseBearer(authToken ? `Bearer ${authToken}` : undefined);
    if (!verified) {
      return next(new Error('UNAUTHORIZED'));
    }
    socket.data.authUser = verified;
    return next();
  });

  io.on('connection', (socket) => {
    const authUser = socket.data.authUser as VerifiedFirebaseUser | undefined;
    if (!authUser) {
      socket.disconnect(true);
      return;
    }

    socket.on('presence:join', async (raw) => {
      const parsed = presenceJoinSchema.safeParse(raw);
      if (!parsed.success) return;

      const { workspaceId, boardId, displayName, avatarUrl, activeView } = parsed.data;
      const membership = await resolveWorkspaceMemberRole(workspaceId, authUser);
      const joinDecision = evaluateAccess(membership.role, 'read', 'workspace', {
        isMember: membership.isMember,
        workspaceId: membership.workspaceId,
        resourceWorkspaceId: workspaceId,
      });
      if (!joinDecision.allowed || !membership.role) {
        socket.emit('presence:error', {
          code: 'FORBIDDEN',
          workspaceId,
          message: joinDecision.reason || 'Workspace membership verification failed.',
        });
        return;
      }

      const prev = socketPresence.get(socket.id);
      if (prev) {
        socket.leave(`workspace:${prev.workspaceId}`);
        if (prev.boardId) socket.leave(`board:${prev.boardId}`);
      }

      const peer: PeerPresence = {
        socketId: socket.id,
        uid: authUser.uid,
        displayName,
        avatarUrl,
        color: colorForUid(authUser.uid),
        workspaceId,
        role: membership.role,
        boardId,
        activeView,
        updatedAt: Date.now(),
      };

      socketPresence.set(socket.id, peer);
      socket.join(`workspace:${workspaceId}`);
      if (boardId) {
        socket.join(`board:${boardId}`);
      }

      io.to(`workspace:${workspaceId}`).emit('presence:sync', {
        workspaceId,
        peers: getWorkspacePeers(workspaceId),
      });

      if (prev && prev.workspaceId !== workspaceId) {
        io.to(`workspace:${prev.workspaceId}`).emit('presence:sync', {
          workspaceId: prev.workspaceId,
          peers: getWorkspacePeers(prev.workspaceId),
        });
      }
    });

    socket.on('cursor:move', (raw) => {
      const parsed = cursorMoveSchema.safeParse(raw);
      if (!parsed.success) return;
      const peer = socketPresence.get(socket.id);
      if (
        !peer ||
        peer.uid !== authUser.uid ||
        !canAccess(peer.role, 'read', 'board', {
          isMember: true,
          workspaceId: peer.workspaceId,
          resourceWorkspaceId: parsed.data.workspaceId,
        })
      ) {
        return;
      }

      peer.cursor = { x: parsed.data.x, y: parsed.data.y };
      peer.updatedAt = Date.now();

      socket.to(`board:${parsed.data.boardId}`).emit('cursor:moved', {
        uid: peer.uid,
        displayName: peer.displayName,
        color: peer.color,
        boardId: parsed.data.boardId,
        x: parsed.data.x,
        y: parsed.data.y,
      });
    });

    socket.on('workspace:broadcast', (raw) => {
      const parsed = realtimeEventSchema.safeParse(raw);
      if (!parsed.success) return;
      const peer = socketPresence.get(socket.id);
      if (!peer || peer.uid !== authUser.uid) return;

      const eventScope: AccessScope = parsed.data.type.startsWith('board:')
        ? 'board'
        : parsed.data.type.startsWith('column:')
          ? 'column'
          : parsed.data.type.startsWith('task:')
            ? 'task'
            : parsed.data.type.startsWith('comment:')
              ? 'comment'
              : 'workspace';
      const eventAction: AccessAction = parsed.data.type.includes('create')
        ? 'create'
        : parsed.data.type.includes('delete')
          ? 'delete'
          : 'update';

      const broadcastDecision = evaluateAccess(peer.role, eventAction, eventScope, {
        isMember: true,
        workspaceId: peer.workspaceId,
        resourceWorkspaceId: parsed.data.workspaceId,
      });
      if (!broadcastDecision.allowed) {
        socket.emit('presence:error', {
          code: 'FORBIDDEN',
          workspaceId: parsed.data.workspaceId,
          message: broadcastDecision.reason || 'Permission denied for workspace event.',
        });
        return;
      }

      socket.to(`workspace:${parsed.data.workspaceId}`).emit('workspace:event', {
        ...parsed.data,
        actorId: authUser.uid,
        timestamp: Date.now(),
      });
    });

    socket.on('disconnect', () => {
      const prev = socketPresence.get(socket.id);
      if (!prev) return;
      socketPresence.delete(socket.id);
      io.to(`workspace:${prev.workspaceId}`).emit('presence:sync', {
        workspaceId: prev.workspaceId,
        peers: getWorkspacePeers(prev.workspaceId),
      });
      if (prev.boardId) {
        socket.to(`board:${prev.boardId}`).emit('cursor:left', { uid: prev.uid });
      }
    });
  });

  // ==================== VITE / STATIC SERVING ====================

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NEXUS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NEXUS server:', err);
  process.exit(1);
});
