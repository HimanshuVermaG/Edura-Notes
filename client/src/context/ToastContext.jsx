import { createContext, useContext, useState, useCallback } from 'react';

const ToastContext = createContext(null);

const TOAST_TTL_MS = 4000;
// Toasts with an action (e.g. Undo) stay longer so there is time to click it.
const ACTION_TOAST_TTL_MS = 8000;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // options.action = { label, onClick } adds a button such as "Undo".
  const addToast = useCallback((message, type = 'info', options = {}) => {
    const id = Date.now() + Math.random();
    const { action } = options;
    setToasts((prev) => [...prev, { id, message, type, action }]);
    setTimeout(() => removeToast(id), action ? ACTION_TOAST_TTL_MS : TOAST_TTL_MS);
  }, [removeToast]);

  const value = { addToast };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-container-edura position-fixed bottom-0 end-0 p-3" style={{ zIndex: 1100 }}>
        {toasts.map((t) => (
          <div
            key={t.id}
            role="alert"
            className={`toast-edura alert ${t.type === 'success' ? 'alert-success' : t.type === 'error' ? 'alert-danger' : 'alert-info'} mb-2 shadow d-flex align-items-center gap-3`}
          >
            <span className="me-auto">{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="btn btn-sm btn-link p-0 fw-semibold toast-edura-action"
                onClick={() => {
                  removeToast(t.id);
                  t.action.onClick();
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) return { addToast: () => {} };
  return ctx;
}
