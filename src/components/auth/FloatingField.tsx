import React, { useId, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface FloatingFieldProps {
  label: string;
  type?: 'text' | 'email' | 'password';
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  icon: React.ReactNode;
  autoComplete?: string;
  error?: string | null;
  valid?: boolean;
  disabled?: boolean;
  required?: boolean;
  maxLength?: number;
  name?: string;
}

export function FloatingField({
  label,
  type = 'text',
  value,
  onChange,
  onBlur,
  icon,
  autoComplete,
  error,
  valid = false,
  disabled = false,
  required = false,
  maxLength,
  name,
}: FloatingFieldProps) {
  const inputId = useId();
  const [focused, setFocused] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const isPassword = type === 'password';
  const resolvedType = isPassword && showPassword ? 'text' : type;
  const isFloating = focused || value.length > 0;
  const hasError = Boolean(error);

  return (
    <div className="space-y-1.5">
      <div
        className={cn(
          'relative rounded-xl border bg-[#0B0E15] transition-colors duration-200',
          hasError
            ? 'border-red-500/70'
            : focused
            ? 'border-indigo-400/90 bg-[#0D111A]'
            : valid
            ? 'border-emerald-500/45'
            : 'border-[#232838] hover:border-[#343C54]',
          disabled && 'opacity-60 pointer-events-none'
        )}
      >
        {/* Dynamic illuminated focus underline */}
        <motion.div
          aria-hidden="true"
          initial={false}
          animate={{
            scaleX: focused ? 1 : 0,
            opacity: focused ? 1 : 0,
          }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className={cn(
            'pointer-events-none absolute -bottom-[1px] left-3 right-3 h-[2px] origin-center rounded-full',
            hasError
              ? 'bg-gradient-to-r from-red-500/0 via-red-400 to-red-500/0'
              : 'bg-gradient-to-r from-indigo-500/0 via-indigo-400 to-sky-400/0'
          )}
        />

        <div className="flex items-center px-3.5 h-[54px]">
          <span
            className={cn(
              'mr-3 transition-colors duration-200 shrink-0',
              hasError
                ? 'text-red-400'
                : focused
                ? 'text-indigo-400'
                : valid
                ? 'text-emerald-400'
                : 'text-slate-500'
            )}
          >
            {icon}
          </span>

          <div className="relative flex-1 h-full">
            <label
              htmlFor={inputId}
              className={cn(
                'pointer-events-none absolute left-0 origin-left transition-all duration-200 ease-out select-none',
                isFloating
                  ? 'top-[7px] text-[10.5px] font-medium tracking-wide uppercase'
                  : 'top-1/2 -translate-y-1/2 text-sm',
                hasError
                  ? 'text-red-400'
                  : focused
                  ? 'text-indigo-300'
                  : 'text-slate-400'
              )}
            >
              {label}
            </label>

            <input
              id={inputId}
              name={name}
              type={resolvedType}
              value={value}
              required={required}
              maxLength={maxLength}
              autoComplete={autoComplete}
              disabled={disabled}
              aria-invalid={hasError}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                onBlur?.();
              }}
              onChange={(e) => onChange(e.target.value)}
              className={cn(
                'w-full h-full bg-transparent pt-4 pb-1 text-sm text-slate-100 placeholder-transparent focus:outline-none',
                isPassword ? 'pr-9' : valid && !hasError ? 'pr-6' : ''
              )}
            />
          </div>

          {isPassword && (
            <button
              type="button"
              tabIndex={0}
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] transition-colors shrink-0"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          )}

          {!isPassword && valid && !hasError && (
            <motion.span
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="text-emerald-400 shrink-0"
              aria-hidden="true"
            >
              <CheckCircle2 className="w-4 h-4" />
            </motion.span>
          )}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {hasError && (
          <motion.p
            key={error}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            role="alert"
            className="flex items-center gap-1.5 px-1 text-[11.5px] text-red-400"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
