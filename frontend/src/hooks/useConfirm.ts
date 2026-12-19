import { useCallback, useRef, useState } from "react";

/** Promise-based window.confirm. Render `dialogProps` into a <ConfirmDialog>. */
export function useConfirm() {
  const [message, setMessage] = useState<string | null>(null);
  const resolver = useRef<(ok: boolean) => void>();

  const confirm = useCallback((msg: string) => {
    resolver.current?.(false);
    setMessage(msg);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const respond = (ok: boolean) => {
    resolver.current?.(ok);
    setMessage(null);
  };

  return {
    confirm,
    dialogProps: {
      open: message !== null,
      message: message ?? "",
      onConfirm: () => respond(true),
      onCancel: () => respond(false),
    },
  };
}
