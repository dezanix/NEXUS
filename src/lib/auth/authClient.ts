import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../firebase';
import {
  evaluatePasswordStrength,
  mapAuthErrorMessage,
  validateDisplayName,
  validateEmail,
  validatePassword,
  type AuthMode,
  type FieldValidationResult,
  type PasswordStrengthInfo,
} from './authValidation';

export {
  evaluatePasswordStrength,
  mapAuthErrorMessage,
  validateDisplayName,
  validateEmail,
  validatePassword,
  type AuthMode,
  type FieldValidationResult,
  type PasswordStrengthInfo,
};

export interface AuthActionResult<T = User> {
  ok: boolean;
  data?: T;
  error?: string;
  needsEmailVerification?: boolean;
}

async function applyAuthPersistence(rememberMe: boolean): Promise<void> {
  await setPersistence(
    auth,
    rememberMe ? browserLocalPersistence : browserSessionPersistence
  );
}

export async function signInWithGoogleAuth(
  rememberMe = true
): Promise<AuthActionResult<User>> {
  try {
    await applyAuthPersistence(rememberMe);
    const cred = await signInWithPopup(auth, googleAuthProvider);
    return { ok: true, data: cred.user };
  } catch (err) {
    return {
      ok: false,
      error: mapAuthErrorMessage(err, 'Google authentication cancelled or blocked.'),
    };
  }
}

export async function signInWithEmailAuth(params: {
  email: string;
  password: string;
  rememberMe?: boolean;
}): Promise<AuthActionResult<User>> {
  const emailCheck = validateEmail(params.email);
  if (!emailCheck.valid) {
    return { ok: false, error: emailCheck.message };
  }
  const passCheck = validatePassword(params.password, 'signin');
  if (!passCheck.valid) {
    return { ok: false, error: passCheck.message };
  }

  try {
    await applyAuthPersistence(params.rememberMe !== false);
    const cred = await signInWithEmailAndPassword(
      auth,
      params.email.trim().toLowerCase(),
      params.password
    );
    return {
      ok: true,
      data: cred.user,
      needsEmailVerification: !cred.user.emailVerified,
    };
  } catch (err) {
    return {
      ok: false,
      error: mapAuthErrorMessage(err, 'Unable to sign in with email and password.'),
    };
  }
}

export async function signUpWithEmailAuth(params: {
  displayName: string;
  email: string;
  password: string;
  rememberMe?: boolean;
}): Promise<AuthActionResult<User>> {
  const nameCheck = validateDisplayName(params.displayName);
  if (!nameCheck.valid) {
    return { ok: false, error: nameCheck.message };
  }
  const emailCheck = validateEmail(params.email);
  if (!emailCheck.valid) {
    return { ok: false, error: emailCheck.message };
  }
  const passCheck = validatePassword(params.password, 'signup');
  if (!passCheck.valid) {
    return { ok: false, error: passCheck.message };
  }

  try {
    await applyAuthPersistence(params.rememberMe !== false);
    const cred = await createUserWithEmailAndPassword(
      auth,
      params.email.trim().toLowerCase(),
      params.password
    );
    await updateProfile(cred.user, {
      displayName: params.displayName.trim().slice(0, 100),
    });
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Verification dispatch is best-effort
    }
    return {
      ok: true,
      data: cred.user,
      needsEmailVerification: !cred.user.emailVerified,
    };
  } catch (err) {
    return {
      ok: false,
      error: mapAuthErrorMessage(err, 'Unable to create your account right now.'),
    };
  }
}

export async function sendPasswordResetAuth(email: string): Promise<AuthActionResult<void>> {
  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) {
    return { ok: false, error: emailCheck.message };
  }
  try {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: mapAuthErrorMessage(err, 'Unable to send password reset email.'),
    };
  }
}

export async function signOutAuth(): Promise<void> {
  await signOut(auth);
}
