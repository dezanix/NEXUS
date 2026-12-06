import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import gsap from 'gsap';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  Layers,
  Lock,
  Mail,
  MailCheck,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  Users,
  XCircle,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import {
  evaluatePasswordStrength,
  validateDisplayName,
  validateEmail,
  validatePassword,
  type AuthMode,
} from '../../lib/auth/authClient';
import { acceptWorkspaceInvitation, rejectWorkspaceInvitation } from '../../lib/nexusService';
import { ROLE_META } from '../../lib/rbac';
import { cn } from '../../lib/utils';
import { extractActionErrorMessage } from '../../lib/workspaceErrors';
import { MagneticButton } from '../motion/MotionSystem';
import { FloatingField } from './FloatingField';
import { MagneticActionButton } from './MagneticActionButton';
import { ThreeAuthCanvas } from './ThreeAuthCanvas';

export function AuthView() {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    enterGuestMode,
    authError,
    reducedMotion: appReducedMotion,
  } = useNexus();

  const osReducedMotion = useReducedMotion();
  const reducedMotion = Boolean(appReducedMotion || osReducedMotion);

  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  const [touched, setTouched] = useState<{ name?: boolean; email?: boolean; password?: boolean }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'loading' | 'success'>('idle');
  const [googleBusy, setGoogleBusy] = useState(false);
  const [authPulseKey, setAuthPulseKey] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const cursorRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const stageRevealRef = useRef<HTMLDivElement | null>(null);
  const cardRevealRef = useRef<HTMLDivElement | null>(null);

  // Initial cinematic GSAP entrance timeline
  useEffect(() => {
    if (reducedMotion || !rootRef.current) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      if (stageRevealRef.current) {
        tl.fromTo(
          stageRevealRef.current.querySelectorAll('[data-intro-item]'),
          { y: 22, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.72, stagger: 0.085, clearProps: 'transform' },
          0.08
        );
      }
      if (cardRevealRef.current) {
        tl.fromTo(
          cardRevealRef.current,
          { y: 24, opacity: 0, scale: 0.985 },
          { y: 0, opacity: 1, scale: 1, duration: 0.76, clearProps: 'transform' },
          0.16
        );
      }
    }, rootRef);

    return () => ctx.revert();
  }, [reducedMotion]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    cursorRef.current.x = Math.max(-1, Math.min(1, nx));
    cursorRef.current.y = Math.max(-1, Math.min(1, ny));

    el.style.setProperty('--spot-x', `${(e.clientX - rect.left).toFixed(0)}px`);
    el.style.setProperty('--spot-y', `${(e.clientY - rect.top).toFixed(0)}px`);
  };

  const nameValidation = useMemo(() => validateDisplayName(displayName), [displayName]);
  const emailValidation = useMemo(() => validateEmail(email), [email]);
  const passwordValidation = useMemo(
    () => validatePassword(password, mode === 'signup' ? 'signup' : 'signin'),
    [password, mode]
  );
  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setFormError(null);
    setResetSentTo(null);
    setTouched({});
    setSubmitStatus('idle');
    setAuthPulseKey((k) => k + 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setResetSentTo(null);

    if (mode === 'forgot') {
      setTouched({ email: true });
      if (!emailValidation.valid) {
        setFormError(emailValidation.message || 'Enter a valid email address.');
        return;
      }
      setSubmitStatus('loading');
      setAuthPulseKey((k) => k + 1);
      const res = await sendPasswordReset(email);
      if (res.ok) {
        setSubmitStatus('success');
        setResetSentTo(email.trim().toLowerCase());
        window.setTimeout(() => setSubmitStatus('idle'), 1400);
      } else {
        setSubmitStatus('idle');
        setFormError(res.error || 'Unable to send password reset email.');
      }
      return;
    }

    if (mode === 'signup') {
      setTouched({ name: true, email: true, password: true });
      if (!nameValidation.valid || !emailValidation.valid || !passwordValidation.valid) {
        setFormError(
          nameValidation.message ||
            emailValidation.message ||
            passwordValidation.message ||
            'Please fix the highlighted fields.'
        );
        return;
      }
      setSubmitStatus('loading');
      setAuthPulseKey((k) => k + 1);
      const res = await signUpWithEmail({
        displayName,
        email,
        password,
        rememberMe,
      });
      if (res.ok) {
        setSubmitStatus('success');
      } else {
        setSubmitStatus('idle');
        setFormError(res.error || 'Unable to create account.');
      }
      return;
    }

    setTouched({ email: true, password: true });
    if (!emailValidation.valid || !passwordValidation.valid) {
      setFormError(
        emailValidation.message ||
          passwordValidation.message ||
          'Check your email and password.'
      );
      return;
    }
    setSubmitStatus('loading');
    setAuthPulseKey((k) => k + 1);
    const res = await signInWithEmail({
      email,
      password,
      rememberMe,
    });
    if (res.ok) {
      setSubmitStatus('success');
    } else {
      setSubmitStatus('idle');
      setFormError(res.error || 'Invalid credentials.');
    }
  };

  const handleGoogleAuth = async () => {
    setFormError(null);
    setGoogleBusy(true);
    setAuthPulseKey((k) => k + 1);
    try {
      await signInWithGoogle(rememberMe);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGuestExplore = () => {
    setAuthPulseKey((k) => k + 1);
    enterGuestMode();
  };

  const visibleBannerError = formError || authError;

  const strengthColors = [
    'bg-[#232838]',
    'bg-red-500',
    'bg-amber-500',
    'bg-indigo-400',
    'bg-emerald-400',
  ];

  return (
    <div
      ref={rootRef}
      onPointerMove={handlePointerMove}
      className="relative min-h-screen w-full overflow-x-hidden bg-[#090B10] text-slate-100 flex flex-col justify-between"
    >
      {/* Interactive Three.js WebGL 3D Scene (or Static SVG/CSS fallback on reduced motion / non-WebGL) */}
      <ThreeAuthCanvas
        cursorRef={cursorRef}
        authMode={mode}
        authPulseKey={authPulseKey}
        reducedMotion={reducedMotion}
      />

      {/* Atmospheric vignette & interactive cursor ambient spotlight (zero backdrop-blur over WebGL) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(640px circle at var(--spot-x, 70%) var(--spot-y, 45%), rgba(99, 102, 241, 0.085), transparent 62%), linear-gradient(90deg, rgba(9, 11, 16, 0.22) 0%, rgba(9, 11, 16, 0.58) 54%, rgba(9, 11, 16, 0.88) 100%)',
        }}
      />

      {/* Subtle architectural coordinate hairline grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #818CF8 1px, transparent 1px), linear-gradient(to bottom, #818CF8 1px, transparent 1px)',
          backgroundSize: '72px 72px',
          maskImage: 'radial-gradient(ellipse at 30% 50%, black 15%, transparent 78%)',
        }}
      />

      {/* Top Navigation Chrome */}
      <header className="relative z-10 w-full max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 pt-6 flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 border border-indigo-400/40 shadow-[0_8px_24px_-6px_rgba(79,70,229,0.75)] flex items-center justify-center font-display font-bold text-white text-sm">
            N
          </div>
          <div>
            <span className="font-display text-base font-semibold tracking-tight text-white block leading-none">
              NEXUS
            </span>
            <span className="text-[11px] text-slate-400 tracking-wide">
              Workspace Architecture
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleGuestExplore}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#2A3147] bg-[#11141C]/90 hover:border-indigo-400/60 hover:bg-[#161B28] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
        >
          <Compass className="w-3.5 h-3.5 text-indigo-400" />
          <span>Test as Guest</span>
        </button>
      </header>

      {/* Main Responsive Stage */}
      <main className="relative z-10 flex-1 w-full max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 py-8 lg:py-10 grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12">
        {/* Left Editorial Stage framing the 3D Nexus Monument */}
        <section
          ref={stageRevealRef}
          className="lg:col-span-7 flex flex-col justify-between lg:min-h-[540px] pt-2 lg:pt-6 order-2 lg:order-1"
        >
          <div className="max-w-xl">
            <div
              data-intro-item
              className="inline-flex items-center gap-2 text-xs font-medium tracking-wider uppercase text-indigo-300/90 mb-4"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>Multi-Tenant Engineering Platform</span>
            </div>

            <h1
              data-intro-item
              className="font-display text-3xl sm:text-4xl xl:text-[46px] font-semibold tracking-tight text-white leading-[1.1] [text-wrap:balance]"
            >
              Orchestrate high-velocity delivery with spatial clarity.
            </h1>

            <p
              data-intro-item
              className="mt-4 text-sm sm:text-base text-slate-300/90 leading-relaxed max-w-lg"
            >
              Coordinate sprint Kanban workflows, timeline dependencies, live team presence, and executive analytics inside role-isolated workspaces.
            </p>
          </div>

          <div
            data-intro-item
            className="mt-8 lg:mt-auto pt-6 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-5 max-w-2xl"
          >
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Layers className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>Multi-Board Flow</span>
              </div>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Version-checked moves, WIP constraints, and Gantt scheduling.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Users className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Live Collaboration</span>
              </div>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Real-time peer cursors, comments, and activity momentum.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>5-Tier RBAC</span>
              </div>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Enforced isolation across Owners, Admins, Managers, and Guests.
              </p>
            </div>
          </div>
        </section>

        {/* Right Integrated Authentication Interface */}
        <section className="lg:col-span-5 flex justify-center lg:justify-end order-1 lg:order-2">
          <div
            ref={cardRevealRef}
            className="relative w-full max-w-[440px] rounded-2xl border border-[#232838] bg-[#11141C]/[0.92] shadow-[0_28px_80px_-20px_rgba(0,0,0,0.85)] overflow-hidden"
          >
            {/* Top specular rim highlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none h-[1px] w-full bg-gradient-to-r from-transparent via-indigo-400/55 to-transparent"
            />

            <div className="p-6 sm:p-8">
              {/* Mode Switcher Tabs (Sign In / Sign Up) */}
              {mode !== 'forgot' ? (
                <div className="grid grid-cols-2 p-1 rounded-xl bg-[#090B10] border border-[#1E2436] mb-6">
                  {(['signin', 'signup'] as const).map((tab) => {
                    const active = mode === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => switchMode(tab)}
                        className={cn(
                          'relative py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer',
                          active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="authModeHighlight"
                            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                            className="absolute inset-0 rounded-lg bg-[#191E2D] border border-indigo-500/30"
                          />
                        )}
                        <span className="relative z-10">
                          {tab === 'signin' ? 'Sign In' : 'Create Account'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300 mb-5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
              )}

              {/* Smooth State-Aware Transitions */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={mode}
                  initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, y: -10 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                    {mode === 'signin'
                      ? 'Welcome back'
                      : mode === 'signup'
                      ? 'Create your workspace identity'
                      : 'Reset your password'}
                  </h2>
                  <p className="mt-1.5 text-xs sm:text-sm text-slate-400 leading-relaxed">
                    {mode === 'signin'
                      ? 'Sign in to access your sprint boards, schedules, and analytics.'
                      : mode === 'signup'
                      ? 'Provision your NEXUS profile to create or join engineering workspaces.'
                      : 'Enter your account email and we will send a secure recovery link.'}
                  </p>

                  {visibleBannerError && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      role="alert"
                      className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
                    >
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <span>{visibleBannerError}</span>
                    </motion.div>
                  )}

                  {resetSentTo && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
                    >
                      <MailCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>
                        Recovery instructions sent to <strong>{resetSentTo}</strong>. Check your inbox and spam folder.
                      </span>
                    </motion.div>
                  )}

                  <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-3.5">
                    {mode === 'signup' && (
                      <FloatingField
                        name="name"
                        label="Full Name"
                        type="text"
                        autoComplete="name"
                        maxLength={80}
                        value={displayName}
                        onChange={(v) => {
                          setDisplayName(v);
                          if (formError) setFormError(null);
                        }}
                        onBlur={() => setTouched((t) => ({ ...t, name: true }))}
                        icon={<UserIcon className="w-4 h-4" />}
                        error={touched.name && !nameValidation.valid ? nameValidation.message : null}
                        valid={displayName.length > 0 && nameValidation.valid}
                      />
                    )}

                    <FloatingField
                      name="email"
                      label="Email Address"
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                      value={email}
                      onChange={(v) => {
                        setEmail(v);
                        if (formError) setFormError(null);
                      }}
                      onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                      icon={<Mail className="w-4 h-4" />}
                      error={touched.email && !emailValidation.valid ? emailValidation.message : null}
                      valid={email.length > 0 && emailValidation.valid}
                    />

                    {mode !== 'forgot' && (
                      <div className="space-y-2">
                        <FloatingField
                          name="password"
                          label="Password"
                          type="password"
                          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                          maxLength={128}
                          value={password}
                          onChange={(v) => {
                            setPassword(v);
                            if (formError) setFormError(null);
                          }}
                          onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                          icon={<Lock className="w-4 h-4" />}
                          error={
                            touched.password && !passwordValidation.valid
                              ? passwordValidation.message
                              : null
                          }
                        />

                        {mode === 'signup' && password.length > 0 && (
                          <div className="px-1 space-y-1.5">
                            <div className="grid grid-cols-4 gap-1.5">
                              {[1, 2, 3, 4].map((step) => (
                                <span
                                  key={step}
                                  className={cn(
                                    'h-1 rounded-full transition-colors duration-300',
                                    strength.score >= step
                                      ? strengthColors[strength.score]
                                      : 'bg-[#1D2232]'
                                  )}
                                />
                              ))}
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-400">
                              <span>Strength: {strength.label}</span>
                              <span className="font-mono">8+ chars · A-Z · 0-9</span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {mode !== 'forgot' && (
                      <div className="flex items-center justify-between pt-0.5 text-xs">
                        <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-[#313950] bg-[#0B0E15] text-indigo-500 focus:ring-indigo-500/40"
                          />
                          <span>Remember me</span>
                        </label>

                        {mode === 'signin' && (
                          <button
                            type="button"
                            onClick={() => switchMode('forgot')}
                            className="text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                    )}

                    <div className="pt-1.5">
                      <MagneticActionButton
                        type="submit"
                        status={submitStatus}
                        loadingLabel={
                          mode === 'forgot'
                            ? 'Sending link...'
                            : mode === 'signup'
                            ? 'Provisioning account...'
                            : 'Authenticating...'
                        }
                        successLabel={
                          mode === 'forgot'
                            ? 'Reset Link Sent'
                            : mode === 'signup'
                            ? 'Account Created'
                            : 'Signed In'
                        }
                      >
                        <span>
                          {mode === 'signin'
                            ? 'Sign In'
                            : mode === 'signup'
                            ? 'Create Account'
                            : 'Send Reset Link'}
                        </span>
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                      </MagneticActionButton>
                    </div>
                  </form>

                  {mode !== 'forgot' && (
                    <>
                      <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-wider text-slate-500">
                        <span className="h-px flex-1 bg-[#232838]" />
                        <span>or continue with</span>
                        <span className="h-px flex-1 bg-[#232838]" />
                      </div>

                      <div className="space-y-2.5">
                        <button
                          type="button"
                          disabled={googleBusy || submitStatus !== 'idle'}
                          onClick={handleGoogleAuth}
                          className="w-full h-11 rounded-xl border border-[#282F42] bg-[#161B26] hover:bg-[#1C2230] hover:border-[#39435E] text-xs sm:text-sm font-medium text-slate-100 flex items-center justify-center gap-2.5 transition-colors disabled:opacity-55 cursor-pointer"
                        >
                          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              fill="currentColor"
                              d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                            />
                          </svg>
                          <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleGuestExplore}
                          className="w-full h-11 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.08] hover:bg-indigo-500/[0.14] hover:border-indigo-400/45 text-xs sm:text-sm font-medium text-indigo-200 flex items-center justify-between px-4 transition-colors cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Compass className="w-4 h-4 text-indigo-400" />
                            <span>Visit as Guest (Full Test Mode)</span>
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-indigo-300" />
                        </button>
                      </div>
                    </>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 w-full max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 pb-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>Isolated multi-tenant workspaces backed by Firebase Authentication.</span>
        <span>Guest login generates a unique Guest ID with full interactive sandbox access.</span>
      </footer>
    </div>
  );
}

export function OnboardingWizard() {
  const {
    user,
    isGuestMode,
    guestId,
    actorDisplayName,
    exitGuestMode,
    publicProfile,
    pendingInvitations,
    inviteTokenParam,
    clearInviteTokenParam,
    createWorkspace,
    setActiveWorkspaceId,
    pushToast,
    requestLogout,
  } = useNexus();
  const [name, setName] = useState('Acme Engineering');
  const [description, setDescription] = useState('Core product delivery, infrastructure, and design sprints.');
  const [withStarter, setWithStarter] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);

  const actionableInvites = useMemo(() => {
    const now = Date.now();
    return pendingInvitations.filter(
      (inv) => inv.status === 'PENDING' && Date.parse(inv.expiresAtIso) > now
    );
  }, [pendingInvitations]);

  const tokenInviteIssue = useMemo(() => {
    if (!inviteTokenParam) return null;
    const match = pendingInvitations.find((inv) => inv.token === inviteTokenParam);
    if (!match) {
      return 'This invitation link is invalid, revoked, or belongs to a different email address.';
    }
    if (match.status === 'REVOKED') return 'This invitation has been revoked by a workspace administrator.';
    if (match.status === 'REJECTED') return 'You previously declined this invitation.';
    if (match.status === 'EXPIRED' || Date.parse(match.expiresAtIso) <= Date.now()) {
      return 'This invitation has expired. Ask a workspace owner or admin to send a new invite.';
    }
    return null;
  }, [inviteTokenParam, pendingInvitations]);

  const handleAcceptInvite = async (inviteId: string) => {
    if (!user) return;
    const inv = pendingInvitations.find((i) => i.id === inviteId);
    if (!inv) return;
    setInviteBusyId(inviteId);
    try {
      const wsId = await acceptWorkspaceInvitation({
        invite: inv,
        user,
        displayName: publicProfile?.displayName || user.displayName || 'Member',
        tokenCheck: inviteTokenParam && inv.token === inviteTokenParam ? inviteTokenParam : undefined,
      });
      setActiveWorkspaceId(wsId);
      clearInviteTokenParam();
      pushToast({
        title: `Joined ${inv.workspaceName}`,
        description: `Access granted as ${ROLE_META[inv.role].label}.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Unable to accept invitation',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setInviteBusyId(null);
    }
  };

  const handleRejectInvite = async (inviteId: string) => {
    if (!user) return;
    const inv = pendingInvitations.find((i) => i.id === inviteId);
    if (!inv) return;
    setInviteBusyId(inviteId);
    try {
      await rejectWorkspaceInvitation({ invite: inv, user });
      if (inviteTokenParam === inv.token) clearInviteTokenParam();
      pushToast({ title: 'Invitation declined', tone: 'info' });
    } catch (err) {
      pushToast({
        title: 'Unable to decline invitation',
        description: extractActionErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setInviteBusyId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await createWorkspace(name.trim(), description.trim(), withStarter);
      pushToast({
        title: 'Workspace ready',
        description: `${name.trim()} has been provisioned.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Workspace creation failed',
        description: extractActionErrorMessage(err, 'Please try again.'),
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#090B10] px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-6 sm:p-8"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-display font-bold text-white text-sm">
              N
            </div>
            <span className="font-display text-base font-semibold text-slate-900 dark:text-white">
              NEXUS
            </span>
          </div>
          <button
            type="button"
            onClick={isGuestMode ? exitGuestMode : requestLogout}
            className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
          >
            {isGuestMode ? 'Back to Sign In' : 'Sign out'}
          </button>
        </div>

        <h1 className="mt-6 font-display text-2xl font-semibold text-slate-900 dark:text-white">
          Welcome, {actorDisplayName || publicProfile?.displayName || user?.displayName || 'Builder'}
          {isGuestMode && guestId ? ` (${guestId})` : ''}
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          {actionableInvites.length > 0
            ? 'Accept a workspace invitation below or create a new workspace of your own.'
            : 'Set up your first enterprise workspace to start organizing projects and collaborating in real time.'}
        </p>

        {tokenInviteIssue && (
          <div className="mt-5 flex items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{tokenInviteIssue}</span>
            </div>
            <button
              type="button"
              onClick={clearInviteTokenParam}
              className="text-[11px] font-medium underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {actionableInvites.length > 0 && (
          <div className="mt-5 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
              <MailCheck className="w-4 h-4" />
              <span>Pending Workspace Invitations ({actionableInvites.length})</span>
            </div>
            {actionableInvites.map((inv) => (
              <div
                key={inv.id}
                className="rounded-lg border border-indigo-500/30 bg-indigo-500/[0.06] p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {inv.workspaceName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Invited by {inv.invitedByName} · Role:{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {ROLE_META[inv.role]?.label || inv.role}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={inviteBusyId === inv.id}
                    onClick={() => handleRejectInvite(inv.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#232838] text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171B26] disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Decline</span>
                  </button>
                  <button
                    type="button"
                    disabled={inviteBusyId === inv.id}
                    onClick={() => handleAcceptInvite(inv.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{inviteBusyId === inv.id ? 'Joining...' : 'Accept'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleCreate} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Workspace Name
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Nexus Platform Engineering"
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Description
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <button
            type="button"
            onClick={() => setWithStarter((v) => !v)}
            className="w-full flex items-start gap-3 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50/70 dark:bg-[#171B26]/60 p-3.5 text-left transition-colors hover:border-indigo-500/50"
          >
            <div
              className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                withStarter
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'border-slate-300 dark:border-slate-600'
              }`}
            >
              {withStarter && <Check className="w-3 h-3" />}
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                <span>Include starter project &amp; Kanban workflow</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Creates an initial project (NX), 4 workflow columns, labels, and scheduled tasks.
              </p>
            </div>
          </button>

          <MagneticButton
            type="submit"
            disabled={submitting || !name.trim()}
            className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium"
          >
            <span>{submitting ? 'Provisioning workspace...' : 'Launch Workspace'}</span>
            <ArrowRight className="w-4 h-4" />
          </MagneticButton>
        </form>
      </motion.div>
    </div>
  );
}
