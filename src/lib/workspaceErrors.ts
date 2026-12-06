import type { WorkspaceDataError, WorkspaceDataErrorCode } from '../types/nexus';

export function classifyWorkspaceError(
  err: unknown,
  path?: string
): WorkspaceDataError {
  const rawMessage =
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unexpected workspace error';
  const lower = rawMessage.toLowerCase();

  let code: WorkspaceDataErrorCode = 'SERVER';
  let message = rawMessage;
  let retryable = true;

  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('403') ||
    lower.includes('forbidden')
  ) {
    code = 'PERMISSION_DENIED';
    message =
      'You do not have permission to access this workspace resource, or your membership permissions changed.';
    retryable = true;
  } else if (
    lower.includes('not a member') ||
    lower.includes('not-member') ||
    lower.includes('no active membership')
  ) {
    code = 'NOT_MEMBER';
    message = 'You are not an active member of this workspace.';
    retryable = false;
  } else if (
    lower.includes('not-found') ||
    lower.includes('invalid workspace') ||
    lower.includes('no longer exists')
  ) {
    code = 'INVALID_WORKSPACE';
    message = 'This workspace could not be found or may have been deleted.';
    retryable = false;
  } else if (
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('offline') ||
    lower.includes('deadline-exceeded')
  ) {
    code = 'NETWORK';
    message = 'Unable to reach workspace services. Check your connection and try again.';
    retryable = true;
  } else if (lower.includes('unauthenticated') || lower.includes('401')) {
    code = 'PERMISSION_DENIED';
    message = 'Your session has expired. Please sign in again.';
    retryable = false;
  }

  return {
    code,
    message,
    path,
    retryable,
  };
}

export function extractActionErrorMessage(
  err: unknown,
  fallback = 'The requested action could not be completed.'
): string {
  if (err instanceof Error && err.message.trim()) {
    try {
      const parsed = JSON.parse(err.message) as { error?: string };
      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        if (parsed.error.toLowerCase().includes('insufficient permissions')) {
          return 'Permission denied: your current workspace role cannot perform this action.';
        }
        return parsed.error;
      }
    } catch {
      // Plain error message
    }
    if (err.message.toLowerCase().includes('requires-recent-login')) {
      return 'For security, please sign out and sign in again before deleting your account.';
    }
    return err.message;
  }
  return fallback;
}
