import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

interface ToastState {
  id: number;
  message: string;
  variant: 'success' | 'error' | 'info';
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastContextValue {
  showToast: (
    message: string,
    options?: {
      variant?: 'success' | 'error' | 'info';
      durationMs?: number;
      actionLabel?: string;
      onAction?: () => void;
    },
  ) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    setToast(null);
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const showToast: ToastContextValue['showToast'] = useCallback(
    (message, options) => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      const id = Date.now();
      setToast({
        id,
        message,
        variant: options?.variant || 'success',
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
      const duration = options?.durationMs ?? (options?.onAction ? 6000 : 2800);
      timerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, duration);
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={dismiss}
            className={`fixed bottom-[calc(86px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[400] max-w-[92vw] flex items-center gap-3 px-4 py-2.5 rounded-full text-[13px] font-semibold text-white shadow-xl backdrop-blur-md border border-white/25 cursor-pointer select-none ${
              toast.variant === 'error'
                ? 'bg-red-600/92'
                : toast.variant === 'info'
                  ? 'bg-slate-900/90 dark:bg-slate-800/92'
                  : 'bg-emerald-600/92'
            }`}
          >
            <span className="truncate max-w-[68vw]">{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const fn = toast.onAction;
                  dismiss();
                  fn?.();
                }}
                className="px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                {toast.actionLabel}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </ToastContext.Provider>
  );
};

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
