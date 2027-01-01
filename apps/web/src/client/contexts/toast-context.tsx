import {
  createContext,
  useCallback,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

type ToastKind = "success" | "error";

type Toast = {
  id: number;
  kind: ToastKind;
  message: string;
  action?: { label: string; run: () => void };
};

type ToastContextValue = {
  toasts: Toast[];
  showToast: (
    kind: ToastKind,
    message: string,
    action?: Toast["action"],
  ) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

let nextId = 0;

const TOAST_DURATION_MS = 4000;
/** `--motion-fast`: how long a toast takes to fade before it is removed. */
const TOAST_LEAVE_MS = 120;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback(
    (kind: ToastKind, message: string, action?: Toast["action"]) => {
      const id = nextId++;
      setToasts((prev) => [...prev, { id, kind, message, action }]);
    },
    [],
  );

  // Stable, so that a new toast does not restart the timers of the others.
  const dismiss = useCallback(
    (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)),
    [],
  );

  return (
    <ToastContext.Provider value={{ toasts, showToast }}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}

function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: (id: number) => void;
}) {
  const { t } = useTranslation();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLeaving(true), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast.id]);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => onDismiss(toast.id), TOAST_LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving, toast.id, onDismiss]);

  const bgClass =
    toast.kind === "success"
      ? "bg-green-50 border-green-300 text-green-800"
      : "bg-red-50 border-red-300 text-red-800";

  const iconLabel = toast.kind === "success" ? "✓" : "✗";

  return (
    <div
      role="status"
      className={`${leaving ? "ui-toast-leave" : "ui-toast-enter"} flex items-center gap-2 rounded-md border px-4 py-3 text-sm shadow-md ${bgClass}`}
    >
      <span aria-hidden="true">{iconLabel}</span>
      <span>{toast.message}</span>
      {toast.action ? (
        <button
          type="button"
          onClick={() => {
            if (leaving) return;
            toast.action?.run();
            setLeaving(true);
          }}
          className="underline"
        >
          {toast.action.label}
        </button>
      ) : null}
      <button
        type="button"
        className="ml-2 text-current opacity-60 hover:opacity-100"
        onClick={() => setLeaving(true)}
        aria-label={t("layout.notifications.close")}
      >
        ×
      </button>
    </div>
  );
}
