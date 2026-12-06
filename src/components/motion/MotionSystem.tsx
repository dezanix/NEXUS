import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import gsap from 'gsap';
import { AlertTriangle, Lock, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { WorkspaceDataError } from '../../types/nexus';

// 1. Initial Application Loading: Cinematic Branded Intro
export function BrandedIntroLoader({ onComplete }: { onComplete?: () => void }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      const t = window.setTimeout(() => {
        setVisible(false);
        onComplete?.();
      }, 250);
      return () => window.clearTimeout(t);
    }

    if (svgRef.current) {
      const paths = svgRef.current.querySelectorAll('.nexus-stroke');
      gsap.fromTo(
        paths,
        { strokeDasharray: 180, strokeDashoffset: 180 },
        { strokeDashoffset: 0, duration: 0.7, stagger: 0.1, ease: 'power3.out' }
      );
    }

    const timer = window.setTimeout(() => {
      setVisible(false);
      onComplete?.();
    }, 950);

    return () => window.clearTimeout(timer);
  }, [onComplete]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.3, ease: [0.16, 1, 0.3, 1] } }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#090B10] text-slate-100"
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col items-center gap-4"
          >
            <svg ref={svgRef} width="52" height="52" viewBox="0 0 52 52" fill="none">
              <rect
                x="4"
                y="4"
                width="44"
                height="44"
                rx="12"
                stroke="#232838"
                strokeWidth="1.5"
                fill="#11141C"
              />
              <path
                className="nexus-stroke"
                d="M16 35V17L36 35V17"
                stroke="#6366F1"
                strokeWidth="2.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div className="flex flex-col items-center gap-1">
              <span className="font-display text-lg font-semibold tracking-tight text-white">NEXUS</span>
              <span className="text-xs text-slate-400">Initializing workspace</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// 2. Dashboard Loading: Animated Structural Skeleton
export function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-28 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5 flex flex-col justify-between"
          >
            <div className="h-3 w-24 rounded bg-slate-200 dark:bg-[#1E2433]" />
            <div className="h-7 w-16 rounded bg-slate-200 dark:bg-[#1E2433]" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 h-72 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5" />
        <div className="h-72 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-5" />
      </div>
    </div>
  );
}

// 3. Project Loading: Staggered Content Reveal
export function ProjectStaggerReveal({ children, index = 0 }: { children: React.ReactNode; index?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index * 0.05, 0.3), ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

// 4. Board Loading: Progressive Column & Card Appearance
export function BoardCascadeLoader() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((col) => (
        <motion.div
          key={col}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: col * 0.06 }}
          className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-100/70 dark:bg-[#11141C] p-3 space-y-3"
        >
          <div className="h-5 w-28 rounded bg-slate-200 dark:bg-[#1E2433] animate-pulse" />
          {[0, 1, 2].slice(0, 3 - (col % 2)).map((card) => (
            <div
              key={card}
              className="h-24 rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#171B26] p-3 animate-pulse"
            />
          ))}
        </motion.div>
      ))}
    </div>
  );
}

// 5. Analytics Loading: Animated Chart Construction
export function AnalyticsChartLoader() {
  const heights = [38, 64, 48, 82, 56, 74, 90, 62];
  return (
    <div className="h-64 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-6 flex items-end justify-between gap-3">
      {heights.map((h, i) => (
        <motion.div
          key={i}
          initial={{ scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ duration: 0.4, delay: i * 0.05, ease: [0.16, 1, 0.3, 1] }}
          style={{ height: `${h}%`, transformOrigin: 'bottom' }}
          className="flex-1 rounded-t-md bg-indigo-500/20 dark:bg-indigo-500/25"
        />
      ))}
    </div>
  );
}

// 6. Route Navigation Indicator
export function RouteTransitionBar({ triggerKey }: { triggerKey: string }) {
  const [active, setActive] = useState(false);

  useEffect(() => {
    setActive(true);
    const t = window.setTimeout(() => setActive(false), 320);
    return () => window.clearTimeout(t);
  }, [triggerKey]);

  return (
    <AnimatePresence>
      {active && (
        <motion.div
          initial={{ scaleX: 0, opacity: 1 }}
          animate={{ scaleX: 1, opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          style={{ transformOrigin: 'left' }}
          className="fixed top-0 left-0 right-0 h-[2px] z-50 bg-indigo-500"
        />
      )}
    </AnimatePresence>
  );
}

// Route-category specific page transition wrapper
export function PageTransitionView({
  viewKey,
  category = 'workspace',
  children,
}: {
  viewKey: string;
  category?: 'workspace' | 'board' | 'analytics' | 'settings';
  children: React.ReactNode;
}) {
  const initial =
    category === 'board'
      ? { opacity: 0, y: 6 }
      : category === 'analytics'
      ? { opacity: 0, scale: 0.99 }
      : category === 'settings'
      ? { opacity: 0, x: 8 }
      : { opacity: 0, y: 8 };

  return (
    <motion.div
      key={viewKey}
      initial={initial}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="h-full"
    >
      {children}
    </motion.div>
  );
}

// Animated SVG Progress Ring
export function AnimatedProgressRing({
  percent,
  size = 44,
  strokeWidth = 3.5,
  color = '#6366F1',
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-slate-200 dark:text-[#232838]"
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <span className="absolute font-mono text-[10px] font-medium tabular-nums text-slate-700 dark:text-slate-300">
        {Math.round(clamped)}%
      </span>
    </div>
  );
}

// Magnetic interactive button
export function MagneticButton({
  children,
  className,
  onClick,
  type = 'button',
  disabled,
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled || !ref.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 6;
    const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 4;
    setPos({ x: dx, y: dy });
  };

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      onClick={onClick}
      onMouseMove={handleMove}
      onMouseLeave={() => setPos({ x: 0, y: 0 })}
      animate={{ x: pos.x, y: pos.y }}
      whileTap={disabled ? undefined : { scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 disabled:pointer-events-none',
        className
      )}
    >
      {children}
    </motion.button>
  );
}

// Custom animated empty-state illustration
export function EmptyStateIllustration({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 border border-dashed border-slate-200 dark:border-[#232838] rounded-xl bg-white/50 dark:bg-[#11141C]/50">
      <motion.svg
        width="76"
        height="60"
        viewBox="0 0 76 60"
        fill="none"
        className="mb-4 text-slate-300 dark:text-slate-700"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <rect x="6" y="10" width="64" height="44" rx="8" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6 22H70" stroke="currentColor" strokeWidth="1.5" />
        <motion.rect
          x="14"
          y="29"
          width="22"
          height="6"
          rx="2"
          fill="#6366F1"
          fillOpacity="0.25"
          animate={{ opacity: [0.3, 0.7, 0.3] }}
          transition={{ duration: 2.6, repeat: Infinity }}
        />
        <rect x="14" y="40" width="44" height="5" rx="2" fill="currentColor" fillOpacity="0.4" />
      </motion.svg>
      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

// Explicit Workspace Error State (never masks permission/network/server failures as 0 metrics)
export function WorkspaceErrorState({
  error,
  onRetry,
  secondaryAction,
}: {
  error: WorkspaceDataError;
  onRetry?: () => void;
  secondaryAction?: React.ReactNode;
}) {
  const meta =
    error.code === 'PERMISSION_DENIED'
      ? {
          title: 'Permission denied',
          badge: 'ACCESS RESTRICTED',
          icon: <Lock className="w-5 h-5 text-red-500" />,
        }
      : error.code === 'NOT_MEMBER'
      ? {
          title: 'Workspace membership required',
          badge: 'NOT A MEMBER',
          icon: <ShieldAlert className="w-5 h-5 text-amber-500" />,
        }
      : error.code === 'INVALID_WORKSPACE'
      ? {
          title: 'Workspace unavailable',
          badge: 'INVALID WORKSPACE',
          icon: <AlertTriangle className="w-5 h-5 text-amber-500" />,
        }
      : error.code === 'NETWORK'
      ? {
          title: 'Connection interrupted',
          badge: 'NETWORK FAILURE',
          icon: <WifiOff className="w-5 h-5 text-amber-500" />,
        }
      : {
          title: 'Unable to load workspace data',
          badge: 'SERVER ERROR',
          icon: <AlertTriangle className="w-5 h-5 text-red-500" />,
        };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center text-center py-14 px-6 rounded-xl border border-red-500/25 bg-red-500/[0.04] dark:bg-[#141118]"
    >
      <div className="w-11 h-11 rounded-xl border border-red-500/25 bg-red-500/10 flex items-center justify-center mb-4">
        {meta.icon}
      </div>
      <span className="font-mono text-[10px] tracking-wider uppercase text-red-600 dark:text-red-400 font-semibold">
        {meta.badge}
      </span>
      <h3 className="mt-1.5 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
        {meta.title}
      </h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">
        {error.message}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        {onRetry && error.retryable && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Sync</span>
          </button>
        )}
        {secondaryAction}
      </div>
    </motion.div>
  );
}
