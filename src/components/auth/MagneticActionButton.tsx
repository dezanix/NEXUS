import React, { useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { Check, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface MagneticActionButtonProps {
  children: React.ReactNode;
  status?: 'idle' | 'loading' | 'success';
  loadingLabel?: string;
  successLabel?: string;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

export function MagneticActionButton({
  children,
  status = 'idle',
  loadingLabel = 'Authenticating...',
  successLabel = 'Authenticated',
  type = 'button',
  disabled = false,
  onClick,
  className,
}: MagneticActionButtonProps) {
  const prefersReducedMotion = useReducedMotion();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [hovered, setHovered] = useState(false);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 320, damping: 24, mass: 0.35 });
  const springY = useSpring(rawY, { stiffness: 320, damping: 24, mass: 0.35 });

  const isBusy = status === 'loading' || status === 'success';
  const isDisabled = disabled || isBusy;

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = btnRef.current;
    if (!el || isDisabled) return;
    const rect = el.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty('--mx', `${px.toFixed(1)}%`);
    el.style.setProperty('--my', `${py.toFixed(1)}%`);

    if (!prefersReducedMotion && window.matchMedia('(pointer: fine)').matches) {
      const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.14;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.2;
      rawX.set(Math.max(-9, Math.min(9, dx)));
      rawY.set(Math.max(-6, Math.min(6, dy)));
    }
  };

  const handleMouseLeave = () => {
    setHovered(false);
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <motion.button
      ref={btnRef}
      type={type}
      disabled={isDisabled}
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={prefersReducedMotion ? undefined : { x: springX, y: springY }}
      whileTap={isDisabled || prefersReducedMotion ? undefined : { scale: 0.985 }}
      className={cn(
        'group relative w-full h-12 rounded-xl overflow-hidden font-medium text-sm text-white select-none transition-opacity',
        'bg-gradient-to-r from-indigo-600 via-indigo-500 to-sky-600',
        'border border-indigo-400/35 shadow-[0_10px_30px_-10px_rgba(79,70,229,0.75)]',
        'disabled:opacity-60 disabled:cursor-not-allowed',
        status === 'success' && 'from-emerald-600 via-emerald-500 to-teal-500 border-emerald-400/45',
        className
      )}
    >
      {/* Dynamic cursor-tracking light radial */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-0 transition-opacity duration-300',
          hovered && !isDisabled ? 'opacity-100' : 'opacity-0'
        )}
        style={{
          background:
            'radial-gradient(150px circle at var(--mx, 50%) var(--my, 50%), rgba(255,255,255,0.28), transparent 70%)',
        }}
      />

      {/* Subtle sweeping specular highlight */}
      {!prefersReducedMotion && status === 'idle' && !disabled && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/20 to-transparent skew-x-[-22deg] translate-x-0 group-hover:translate-x-[420%] transition-transform duration-700 ease-out"
        />
      )}

      <span className="relative z-10 flex items-center justify-center gap-2">
        {status === 'loading' ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{loadingLabel}</span>
          </>
        ) : status === 'success' ? (
          <>
            <motion.span
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 450, damping: 24 }}
            >
              <Check className="w-4 h-4" />
            </motion.span>
            <span>{successLabel}</span>
          </>
        ) : (
          children
        )}
      </span>
    </motion.button>
  );
}
