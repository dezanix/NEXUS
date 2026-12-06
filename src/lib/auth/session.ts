import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hash as argon2Hash, parseOptions, verify as argon2Verify, type Algorithm, type Version } from '@node-rs/argon2';
import { z } from 'zod';

// ==================== CONSTANTS & CONFIGURATION ====================

export const SESSION_COOKIE_NAME = 'nexus_session';
export const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const SLIDING_REFRESH_THRESHOLD_RATIO = 0.5;
const TOKEN_BYTE_LENGTH = 32;
const MAX_PASSWORD_LENGTH = 1024;
const MIN_PASSWORD_LENGTH = 8;

const ARGON2_POLICY = {
  algorithm: 2 as Algorithm, // Argon2id
  version: 1 as Version, // Version 0x13 (19)
  memoryCost: 19_456, // 19 MiB (OWASP minimum recommended for Argon2id)
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

// Precomputed dummy Argon2id hash used to equalize timing when a login email does not exist
const DUMMY_ARGON2_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHR2YWx1ZTEyMw$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

// ==================== DOMAIN TYPES & SCHEMAS ====================

export type AuthUserRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER' | 'GUEST';

export interface AuthUserRecord {
  id: string;
  email: string;
  displayName: string;
  role: AuthUserRole;
  passwordHash: string;
  emailVerified: boolean;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export type SafeAuthUser = Omit<AuthUserRecord, 'passwordHash'>;

export interface AuthSessionRecord {
  id: string;
  tokenHash: string;
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: number;
  lastSeenAt: number;
  revokedAt: number | null;
  createdAt: number;
}

export interface VerifiedSession {
  session: Omit<AuthSessionRecord, 'tokenHash'>;
  user: SafeAuthUser;
}

export interface SessionCreateMetadata {
  ipAddress?: string | null;
  userAgent?: string | null;
  ttlMs?: number;
}

export interface LoginResult {
  token: string;
  session: Omit<AuthSessionRecord, 'tokenHash'>;
  user: SafeAuthUser;
}

const emailSchema = z.string().trim().toLowerCase().email().max(254);
const passwordSchema = z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH);
const displayNameSchema = z.string().trim().min(1).max(100);
const roleSchema = z.enum(['OWNER', 'ADMIN', 'MANAGER', 'MEMBER', 'VIEWER', 'GUEST']);

// ==================== STORE INTERFACE ====================

export interface AuthSessionStore {
  createUser(user: AuthUserRecord): void | Promise<void>;
  findUserByEmail(email: string): AuthUserRecord | null | Promise<AuthUserRecord | null>;
  findUserById(userId: string): AuthUserRecord | null | Promise<AuthUserRecord | null>;
  updateUserPasswordHash(userId: string, passwordHash: string, updatedAt: number): void | Promise<void>;
  createSession(session: AuthSessionRecord): void | Promise<void>;
  findSessionWithUserByTokenHash(
    tokenHash: string
  ): { session: AuthSessionRecord; user: AuthUserRecord } | null | Promise<{ session: AuthSessionRecord; user: AuthUserRecord } | null>;
  touchSession(sessionId: string, lastSeenAt: number, expiresAt: number): void | Promise<void>;
  deleteSessionByTokenHash(tokenHash: string): boolean | Promise<boolean>;
  revokeSessionByTokenHash(tokenHash: string, revokedAt: number): boolean | Promise<boolean>;
  revokeAllUserSessions(userId: string, revokedAt: number): number | Promise<number>;
  deleteExpiredSessions(nowMs: number): number | Promise<number>;
}

// ==================== SQLITE DATABASE-BACKED STORE ====================

function toStringOrNull(val: unknown): string | null {
  return typeof val === 'string' ? val : null;
}

function toNumberOrNull(val: unknown): number | null {
  return typeof val === 'number' ? val : null;
}

function mapUserRow(row: Record<string, unknown>): AuthUserRecord {
  const rawRole = String(row.role || 'MEMBER');
  const role: AuthUserRole =
    rawRole === 'OWNER' ||
    rawRole === 'ADMIN' ||
    rawRole === 'MANAGER' ||
    rawRole === 'MEMBER' ||
    rawRole === 'VIEWER' ||
    rawRole === 'GUEST'
      ? rawRole
      : 'MEMBER';
  return {
    id: String(row.id),
    email: String(row.email),
    displayName: String(row.display_name),
    role,
    passwordHash: String(row.password_hash),
    emailVerified: Number(row.email_verified) === 1,
    isActive: Number(row.is_active) === 1,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapSessionRow(row: Record<string, unknown>, prefix = ''): AuthSessionRecord {
  return {
    id: String(row[`${prefix}id`]),
    tokenHash: String(row[`${prefix}token_hash`]),
    userId: String(row[`${prefix}user_id`]),
    ipAddress: toStringOrNull(row[`${prefix}ip_address`]),
    userAgent: toStringOrNull(row[`${prefix}user_agent`]),
    expiresAt: Number(row[`${prefix}expires_at`]),
    lastSeenAt: Number(row[`${prefix}last_seen_at`]),
    revokedAt: toNumberOrNull(row[`${prefix}revoked_at`]),
    createdAt: Number(row[`${prefix}created_at`]),
  };
}

export class SqliteAuthSessionStore implements AuthSessionStore {
  private readonly db: DatabaseSync;

  constructor(dbPath?: string) {
    const resolvedPath =
      dbPath ||
      process.env.NEXUS_AUTH_DB_PATH ||
      path.resolve(process.cwd(), 'data', 'nexus-auth.db');

    if (resolvedPath !== ':memory:') {
      const dir = path.dirname(resolvedPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    this.db = new DatabaseSync(resolvedPath, { timeout: 5000 });
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS auth_users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'MEMBER',
        password_hash TEXT NOT NULL,
        email_verified INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
        ip_address TEXT,
        user_agent TEXT,
        expires_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        revoked_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_auth_sessions_token_hash ON auth_sessions(token_hash);
      CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);
    `);
  }

  createUser(user: AuthUserRecord): void {
    const stmt = this.db.prepare(`
      INSERT INTO auth_users (
        id, email, display_name, role, password_hash, email_verified, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      user.id,
      user.email,
      user.displayName,
      user.role,
      user.passwordHash,
      user.emailVerified ? 1 : 0,
      user.isActive ? 1 : 0,
      user.createdAt,
      user.updatedAt
    );
  }

  findUserByEmail(email: string): AuthUserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM auth_users WHERE email = ? LIMIT 1')
      .get(email) as Record<string, unknown> | undefined;
    return row ? mapUserRow(row) : null;
  }

  findUserById(userId: string): AuthUserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM auth_users WHERE id = ? LIMIT 1')
      .get(userId) as Record<string, unknown> | undefined;
    return row ? mapUserRow(row) : null;
  }

  updateUserPasswordHash(userId: string, passwordHash: string, updatedAt: number): void {
    this.db
      .prepare('UPDATE auth_users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(passwordHash, updatedAt, userId);
  }

  createSession(session: AuthSessionRecord): void {
    const stmt = this.db.prepare(`
      INSERT INTO auth_sessions (
        id, token_hash, user_id, ip_address, user_agent, expires_at, last_seen_at, revoked_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      session.id,
      session.tokenHash,
      session.userId,
      session.ipAddress,
      session.userAgent,
      session.expiresAt,
      session.lastSeenAt,
      session.revokedAt,
      session.createdAt
    );
  }

  findSessionWithUserByTokenHash(
    tokenHash: string
  ): { session: AuthSessionRecord; user: AuthUserRecord } | null {
    const row = this.db
      .prepare(`
        SELECT
          s.id AS s_id,
          s.token_hash AS s_token_hash,
          s.user_id AS s_user_id,
          s.ip_address AS s_ip_address,
          s.user_agent AS s_user_agent,
          s.expires_at AS s_expires_at,
          s.last_seen_at AS s_last_seen_at,
          s.revoked_at AS s_revoked_at,
          s.created_at AS s_created_at,
          u.id AS id,
          u.email AS email,
          u.display_name AS display_name,
          u.role AS role,
          u.password_hash AS password_hash,
          u.email_verified AS email_verified,
          u.is_active AS is_active,
          u.created_at AS created_at,
          u.updated_at AS updated_at
        FROM auth_sessions s
        INNER JOIN auth_users u ON u.id = s.user_id
        WHERE s.token_hash = ?
        LIMIT 1
      `)
      .get(tokenHash) as Record<string, unknown> | undefined;

    if (!row) return null;
    return {
      session: mapSessionRow(row, 's_'),
      user: mapUserRow(row),
    };
  }

  touchSession(sessionId: string, lastSeenAt: number, expiresAt: number): void {
    this.db
      .prepare('UPDATE auth_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?')
      .run(lastSeenAt, expiresAt, sessionId);
  }

  deleteSessionByTokenHash(tokenHash: string): boolean {
    const res = this.db
      .prepare('DELETE FROM auth_sessions WHERE token_hash = ?')
      .run(tokenHash);
    return Number(res.changes) > 0;
  }

  revokeSessionByTokenHash(tokenHash: string, revokedAt: number): boolean {
    const res = this.db
      .prepare('UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .run(revokedAt, tokenHash);
    return Number(res.changes) > 0;
  }

  revokeAllUserSessions(userId: string, revokedAt: number): number {
    const res = this.db
      .prepare('UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
      .run(revokedAt, userId);
    return Number(res.changes);
  }

  deleteExpiredSessions(nowMs: number): number {
    const res = this.db
      .prepare('DELETE FROM auth_sessions WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?)')
      .run(nowMs, nowMs - 24 * 60 * 60 * 1000);
    return Number(res.changes);
  }

  close(): void {
    this.db.close();
  }
}

// ==================== PASSWORD & TOKEN CRYPTO HELPERS ====================

export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`Password must be between 1 and ${MAX_PASSWORD_LENGTH} characters.`);
  }
  return argon2Hash(password, ARGON2_POLICY);
}

export async function verifyPassword(storedHash: string, candidatePassword: string): Promise<boolean> {
  if (
    typeof storedHash !== 'string' ||
    !storedHash.startsWith('$argon2') ||
    typeof candidatePassword !== 'string' ||
    candidatePassword.length === 0 ||
    candidatePassword.length > MAX_PASSWORD_LENGTH
  ) {
    return false;
  }
  try {
    return await argon2Verify(storedHash, candidatePassword);
  } catch {
    return false;
  }
}

export function needsPasswordRehash(storedHash: string): boolean {
  try {
    const parsed = parseOptions(storedHash);
    return (
      parsed.algorithm !== ARGON2_POLICY.algorithm ||
      parsed.version !== ARGON2_POLICY.version ||
      parsed.memoryCost < ARGON2_POLICY.memoryCost ||
      parsed.timeCost < ARGON2_POLICY.timeCost ||
      parsed.parallelism < ARGON2_POLICY.parallelism ||
      parsed.outputLen < ARGON2_POLICY.outputLen
    );
  } catch {
    return true;
  }
}

export function generateOpaqueToken(): string {
  return `nx_sess_${crypto.randomBytes(TOKEN_BYTE_LENGTH).toString('base64url')}`;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function sanitizeUser(user: AuthUserRecord): SafeAuthUser {
  const { passwordHash: _omitted, ...safe } = user;
  return safe;
}

function sanitizeSession(session: AuthSessionRecord): Omit<AuthSessionRecord, 'tokenHash'> {
  const { tokenHash: _omitted, ...safe } = session;
  return safe;
}

// ==================== AUTH & SESSION SERVICE FACTORY ====================

export function createAuthService(store: AuthSessionStore) {
  async function registerUser(input: {
    email: string;
    password: string;
    displayName: string;
    role?: AuthUserRole;
    emailVerified?: boolean;
  }): Promise<SafeAuthUser> {
    const email = emailSchema.parse(input.email);
    const password = passwordSchema.parse(input.password);
    const displayName = displayNameSchema.parse(input.displayName);
    const role = roleSchema.parse(input.role ?? 'MEMBER');

    const existing = await store.findUserByEmail(email);
    if (existing) {
      throw new Error('An account with this email already exists.');
    }

    const now = Date.now();
    const passwordHash = await hashPassword(password);
    const user: AuthUserRecord = {
      id: `usr_${crypto.randomUUID().replace(/-/g, '')}`,
      email,
      displayName,
      role,
      passwordHash,
      emailVerified: Boolean(input.emailVerified),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    await store.createUser(user);
    return sanitizeUser(user);
  }

  async function createSessionForUser(
    userId: string,
    metadata: SessionCreateMetadata = {}
  ): Promise<{ token: string; session: Omit<AuthSessionRecord, 'tokenHash'> }> {
    const now = Date.now();
    const ttlMs = Math.max(60_000, metadata.ttlMs ?? DEFAULT_SESSION_TTL_MS);
    const token = generateOpaqueToken();
    const tokenHash = hashSessionToken(token);

    const session: AuthSessionRecord = {
      id: `ses_${crypto.randomUUID().replace(/-/g, '')}`,
      tokenHash,
      userId,
      ipAddress: metadata.ipAddress ? metadata.ipAddress.slice(0, 64) : null,
      userAgent: metadata.userAgent ? metadata.userAgent.slice(0, 300) : null,
      expiresAt: now + ttlMs,
      lastSeenAt: now,
      revokedAt: null,
      createdAt: now,
    };

    await store.createSession(session);
    return { token, session: sanitizeSession(session) };
  }

  async function loginWithPassword(input: {
    email: string;
    password: string;
    ipAddress?: string | null;
    userAgent?: string | null;
    ttlMs?: number;
  }): Promise<LoginResult | null> {
    const emailParsed = emailSchema.safeParse(input.email);
    if (!emailParsed.success || typeof input.password !== 'string' || input.password.length === 0) {
      return null;
    }

    const user = await store.findUserByEmail(emailParsed.data);
    if (!user) {
      // Equalize timing across nonexistent and existing accounts
      await verifyPassword(DUMMY_ARGON2_HASH, input.password);
      return null;
    }

    const passwordValid = await verifyPassword(user.passwordHash, input.password);
    if (!passwordValid || !user.isActive) {
      return null;
    }

    if (needsPasswordRehash(user.passwordHash)) {
      const upgradedHash = await hashPassword(input.password);
      await store.updateUserPasswordHash(user.id, upgradedHash, Date.now());
    }

    const { token, session } = await createSessionForUser(user.id, {
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      ttlMs: input.ttlMs,
    });

    return {
      token,
      session,
      user: sanitizeUser(user),
    };
  }

  async function verifySession(
    rawToken: string | null | undefined,
    options?: { slidingExpiration?: boolean; ttlMs?: number }
  ): Promise<VerifiedSession | null> {
    if (typeof rawToken !== 'string' || !rawToken.startsWith('nx_sess_') || rawToken.length > 256) {
      return null;
    }

    const tokenHash = hashSessionToken(rawToken);
    const match = await store.findSessionWithUserByTokenHash(tokenHash);
    if (!match) {
      return null;
    }

    const { session, user } = match;
    const now = Date.now();

    if (session.revokedAt !== null || session.expiresAt <= now || !user.isActive) {
      return null;
    }

    let nextExpiresAt = session.expiresAt;
    if (options?.slidingExpiration !== false) {
      const ttlMs = Math.max(60_000, options?.ttlMs ?? DEFAULT_SESSION_TTL_MS);
      const remainingMs = session.expiresAt - now;
      const shouldExtend = remainingMs < ttlMs * SLIDING_REFRESH_THRESHOLD_RATIO;
      nextExpiresAt = shouldExtend ? now + ttlMs : session.expiresAt;
      if (shouldExtend || now - session.lastSeenAt > 60_000) {
        await store.touchSession(session.id, now, nextExpiresAt);
      }
    }

    return {
      session: {
        ...sanitizeSession(session),
        lastSeenAt: now,
        expiresAt: nextExpiresAt,
      },
      user: sanitizeUser(user),
    };
  }

  async function rotateSession(
    currentToken: string,
    metadata: SessionCreateMetadata = {}
  ): Promise<LoginResult | null> {
    const verified = await verifySession(currentToken, { slidingExpiration: false });
    if (!verified) {
      return null;
    }

    await store.revokeSessionByTokenHash(hashSessionToken(currentToken), Date.now());
    const { token, session } = await createSessionForUser(verified.user.id, metadata);

    return {
      token,
      session,
      user: verified.user,
    };
  }

  async function deleteSession(rawToken: string | null | undefined): Promise<boolean> {
    if (typeof rawToken !== 'string' || !rawToken.startsWith('nx_sess_') || rawToken.length > 256) {
      return false;
    }
    return store.deleteSessionByTokenHash(hashSessionToken(rawToken));
  }

  async function logoutSession(rawToken: string | null | undefined): Promise<boolean> {
    if (typeof rawToken !== 'string' || !rawToken.startsWith('nx_sess_') || rawToken.length > 256) {
      return false;
    }
    return store.revokeSessionByTokenHash(hashSessionToken(rawToken), Date.now());
  }

  async function logoutAllUserSessions(userId: string): Promise<number> {
    if (!userId) return 0;
    return store.revokeAllUserSessions(userId, Date.now());
  }

  async function verifyRequestSession(
    headers: { authorization?: string; cookie?: string },
    cookieName = SESSION_COOKIE_NAME
  ): Promise<VerifiedSession | null> {
    const token = extractSessionTokenFromHeaders(headers, cookieName);
    if (!token) return null;
    return verifySession(token);
  }

  async function purgeExpiredSessions(): Promise<number> {
    return store.deleteExpiredSessions(Date.now());
  }

  return {
    registerUser,
    createSession: createSessionForUser,
    createSessionForUser,
    loginWithPassword,
    verifySession,
    verifyRequestSession,
    rotateSession,
    deleteSession,
    logoutSession,
    logoutAllUserSessions,
    purgeExpiredSessions,
  };
}

// ==================== HTTP TOKEN & COOKIE HELPERS ====================

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const rawVal = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

export function extractSessionTokenFromHeaders(
  headers: { authorization?: string; cookie?: string },
  cookieName = SESSION_COOKIE_NAME
): string | null {
  if (headers.authorization && headers.authorization.startsWith('Bearer ')) {
    const bearer = headers.authorization.slice(7).trim();
    if (bearer) return bearer;
  }
  return parseCookieValue(headers.cookie, cookieName);
}

export function buildSessionCookieHeader(
  token: string,
  expiresAtMs: number,
  cookieName = SESSION_COOKIE_NAME
): string {
  const maxAgeSec = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
  return `${cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`;
}

export function buildClearSessionCookieHeader(cookieName = SESSION_COOKIE_NAME): string {
  return `${cookieName}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
}

// ==================== LAZY DEFAULT SINGLETON ====================

let defaultStoreInstance: SqliteAuthSessionStore | null = null;
let defaultServiceInstance: ReturnType<typeof createAuthService> | null = null;

export function getDefaultAuthService() {
  if (!defaultStoreInstance) {
    defaultStoreInstance = new SqliteAuthSessionStore();
  }
  if (!defaultServiceInstance) {
    defaultServiceInstance = createAuthService(defaultStoreInstance);
  }
  return defaultServiceInstance;
}

export async function registerUser(
  input: Parameters<ReturnType<typeof createAuthService>['registerUser']>[0]
) {
  return getDefaultAuthService().registerUser(input);
}

export async function createSession(userId: string, metadata?: SessionCreateMetadata) {
  return getDefaultAuthService().createSessionForUser(userId, metadata);
}

export async function loginWithPassword(
  input: Parameters<ReturnType<typeof createAuthService>['loginWithPassword']>[0]
) {
  return getDefaultAuthService().loginWithPassword(input);
}

export async function verifySession(
  token: string | null | undefined,
  options?: { slidingExpiration?: boolean; ttlMs?: number }
) {
  return getDefaultAuthService().verifySession(token, options);
}

export async function verifyRequestSession(
  headers: { authorization?: string; cookie?: string },
  cookieName?: string
) {
  return getDefaultAuthService().verifyRequestSession(headers, cookieName);
}

export async function rotateSession(currentToken: string, metadata?: SessionCreateMetadata) {
  return getDefaultAuthService().rotateSession(currentToken, metadata);
}

export async function deleteSession(token: string | null | undefined) {
  return getDefaultAuthService().deleteSession(token);
}

export async function logoutSession(token: string | null | undefined) {
  return getDefaultAuthService().logoutSession(token);
}

export async function logoutAllUserSessions(userId: string) {
  return getDefaultAuthService().logoutAllUserSessions(userId);
}

export async function purgeExpiredSessions() {
  return getDefaultAuthService().purgeExpiredSessions();
}
