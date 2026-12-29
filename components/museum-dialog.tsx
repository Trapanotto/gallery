import { useLayoutEffect, useRef, type ReactNode } from 'react';

interface Props {
  label: string;
  className: string;
  onDismiss: () => void;
  onStep?: (direction: number) => void;
  children: ReactNode;
}

export function MuseumDialog({ label, className, onDismiss, onStep, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    // Closing before unmount lets the browser restore focus to the opener.
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`kh-dialog ${className}`}
      onKeyDown={event => {
        if (!onStep || event.target instanceof HTMLInputElement) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          onStep(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onDismiss(); }}
    >
      {children}
    </dialog>
  );
}
