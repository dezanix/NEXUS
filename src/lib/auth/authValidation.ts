export type AuthMode = 'signin' | 'signup' | 'forgot';

export interface FieldValidationResult {
  valid: boolean;
  message?: string;
}

export interface PasswordStrengthInfo {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  requirements: {
    length: boolean;
    uppercase: boolean;
    lowercase: boolean;
    numberOrSymbol: boolean;
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(email: string): FieldValidationResult {
  const trimmed = email.trim();
  if (!trimmed) {
    return { valid: false, message: 'Email address is required.' };
  }
  if (trimmed.length > 254 || !EMAIL_REGEX.test(trimmed)) {
    return { valid: false, message: 'Enter a valid work or personal email address.' };
  }
  return { valid: true };
}

export function validateDisplayName(name: string): FieldValidationResult {
  const trimmed = name.trim();
  if (!trimmed) {
    return { valid: false, message: 'Full name is required.' };
  }
  if (trimmed.length < 2) {
    return { valid: false, message: 'Name must be at least 2 characters.' };
  }
  if (trimmed.length > 80) {
    return { valid: false, message: 'Name must be 80 characters or fewer.' };
  }
  return { valid: true };
}

export function evaluatePasswordStrength(password: string): PasswordStrengthInfo {
  const requirements = {
    length: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    numberOrSymbol: /[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password),
  };

  const passed = Object.values(requirements).filter(Boolean).length;
  const score = Math.min(4, passed) as 0 | 1 | 2 | 3 | 4;
  const labels = ['Empty', 'Weak', 'Fair', 'Strong', 'Excellent'] as const;

  return {
    score,
    label: password.length === 0 ? labels[0] : labels[score],
    requirements,
  };
}

export function validatePassword(
  password: string,
  mode: 'signin' | 'signup'
): FieldValidationResult {
  if (!password) {
    return { valid: false, message: 'Password is required.' };
  }
  if (mode === 'signin') {
    if (password.length < 6) {
      return { valid: false, message: 'Password must be at least 6 characters.' };
    }
    return { valid: true };
  }
  if (password.length < 8) {
    return { valid: false, message: 'Use at least 8 characters for account security.' };
  }
  if (
    !/[A-Za-z]/.test(password) ||
    !/[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password)
  ) {
    return {
      valid: false,
      message: 'Include at least one letter and one number or symbol.',
    };
  }
  return { valid: true };
}

export function mapAuthErrorMessage(err: unknown, fallback = 'Authentication failed.'): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Double-check your credentials and try again.';
    case 'auth/invalid-email':
      return 'The email address appears invalid.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with numbers or symbols.';
    case 'auth/too-many-requests':
      return 'Too many consecutive attempts. Wait a moment before trying again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Allow popups for this site and retry.';
    case 'auth/network-request-failed':
      return 'Network error while reaching the authentication server. Check your connection.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in the Firebase project Console (Authentication → Sign-in method). Use Google Sign-In or Guest Preview.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact a workspace administrator.';
    default:
      if (/operation-not-allowed/i.test(rawMessage)) {
        return 'Email/Password sign-in is not yet enabled in Firebase Console. Use Google Sign-In or Guest Preview.';
      }
      return rawMessage || fallback;
  }
}
