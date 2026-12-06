import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { cn, getInitials } from '../../lib/utils';

const AVATAR_INITIALS_PALETTES = [
  'bg-indigo-600/15 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300',
  'bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
  'bg-sky-600/15 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
  'bg-amber-600/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
  'bg-rose-600/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
  'bg-violet-600/15 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
];

function getAvatarToneClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_INITIALS_PALETTES[hash % AVATAR_INITIALS_PALETTES.length];
}

export function Avatar({
  name,
  src,
  size = 'sm',
  ringColor,
  className,
}: {
  name: string;
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  ringColor?: string;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const dims =
    size === 'xs'
      ? 'w-5 h-5 text-[10px]'
      : size === 'sm'
      ? 'w-7 h-7 text-xs'
      : size === 'md'
      ? 'w-9 h-9 text-xs'
      : 'w-12 h-12 text-sm';

  const cleanSrc = src?.trim();
  const showImage = Boolean(cleanSrc) && !imgFailed;

  return (
    <div
      style={ringColor ? { boxShadow: `0 0 0 2px ${ringColor}` } : undefined}
      title={name}
      className={cn(
        'relative rounded-full overflow-hidden shrink-0 inline-flex items-center justify-center font-display font-semibold border border-slate-200 dark:border-[#232838]',
        showImage ? 'bg-slate-100 dark:bg-[#171B26]' : getAvatarToneClass(name || 'User'),
        dims,
        className
      )}
    >
      {showImage ? (
        <img
          src={cleanSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{getInitials(name || 'User')}</span>
      )}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-lg',
  closeOnBackdrop = true,
  closeOnEscape = true,
  disableClose = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  disableClose?: boolean;
}) {
  useEffect(() => {
    if (!open || !closeOnEscape || disableClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, closeOnEscape, disableClose, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (closeOnBackdrop && !disableClose) {
                onClose();
              }
            }}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className={cn(
              'relative z-10 w-full rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] shadow-2xl overflow-hidden',
              maxWidth
            )}
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-[#232838]">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {title}
                </h2>
                {description && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p>
                )}
              </div>
              <button
                type="button"
                disabled={disableClose}
                onClick={onClose}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#171B26] transition-colors disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function ToastViewport() {
  const { toasts, dismissToast } = useNexus();

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0">
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] p-3.5 shadow-lg"
          >
            <div className="mt-0.5 shrink-0">
              {toast.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : toast.tone === 'warning' || toast.tone === 'error' ? (
                <AlertTriangle
                  className={cn(
                    'w-4 h-4',
                    toast.tone === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                  )}
                />
              ) : (
                <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                {toast.title}
              </p>
              {toast.description && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-3">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function ConfirmDialogHost() {
  const { confirmDialog, closeConfirm } = useNexus();
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setBusy(false);
    setErrorMessage(null);
  }, [confirmDialog?.title, confirmDialog?.open]);

  if (!confirmDialog) return null;

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      await confirmDialog.onConfirm();
      closeConfirm();
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message ? err.message : 'Unable to complete action. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={confirmDialog.open}
      onClose={() => {
        if (!busy) closeConfirm();
      }}
      title={confirmDialog.title}
      maxWidth="max-w-md"
      closeOnBackdrop={false}
      closeOnEscape={!busy}
      disableClose={busy}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        {confirmDialog.description}
      </p>
      {errorMessage && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-600 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}
      <div className="mt-6 flex items-center justify-end gap-2.5">
        <button
          type="button"
          disabled={busy}
          onClick={closeConfirm}
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#232838] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171B26] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {confirmDialog.cancelLabel || 'Cancel'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={handleConfirm}
          className={cn(
            'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50',
            confirmDialog.destructive
              ? 'bg-red-600 hover:bg-red-700'
              : 'bg-indigo-600 hover:bg-indigo-700'
          )}
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{busy ? confirmDialog.busyLabel || 'Working...' : confirmDialog.confirmLabel || 'Confirm'}</span>
        </button>
      </div>
    </Modal>
  );
}
