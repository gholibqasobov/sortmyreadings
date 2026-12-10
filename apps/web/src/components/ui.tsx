import { forwardRef, type ButtonHTMLAttributes, type ReactNode, type SVGProps } from 'react';
import { Dialog as RDialog, Tooltip as RTooltip } from 'radix-ui';
import { X } from 'lucide-react';

export function cx(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(' ');
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
};

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = 'secondary', size = 'md', className, ...p },
  ref,
) {
  return (
    <button
      ref={ref}
      {...p}
      className={cx(
        'focus-ring inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-[background,box-shadow,color,transform] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
        size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-9 px-3.5 text-[13.5px]',
        variant === 'primary' && 'bg-primary text-primary-ink shadow-card hover:opacity-90',
        variant === 'secondary' &&
          'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-surface-2',
        variant === 'ghost' && 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        variant === 'danger' && 'bg-[#e5484d] text-white hover:opacity-90',
        className,
      )}
    />
  );
});

export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }
>(function IconButton({ label, active, className, children, ...p }, ref) {
  return (
    <Tooltip label={label}>
      <button
        ref={ref}
        aria-label={label}
        {...p}
        className={cx(
          'focus-ring grid size-8 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink',
          active && 'bg-surface-3 text-ink',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
});

export function Tooltip({
  label,
  children,
  side = 'top',
}: {
  label: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  return (
    <RTooltip.Root delayDuration={350}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side={side}
          sideOffset={6}
          className="z-[80] animate-fade-in rounded-md bg-[#1c1c1e] px-2 py-1 text-[11.5px] font-medium text-white shadow-pop dark:bg-[#ededed] dark:text-[#0e0f12]"
        >
          {label}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Modal({
  open,
  onOpenChange,
  title,
  children,
  width = 'max-w-2xl',
  hideTitle,
  onEscape,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  children: ReactNode;
  width?: string;
  hideTitle?: boolean;
  onEscape?: (e: KeyboardEvent) => void;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/25 backdrop-blur-[2px] dark:bg-black/50" />
        <RDialog.Content
          onEscapeKeyDown={onEscape}
          className={cx(
            'fixed top-[8vh] left-1/2 z-50 flex max-h-[84vh] w-[calc(100vw-2rem)] -translate-x-1/2 animate-pop-in flex-col overflow-hidden rounded-2xl bg-surface shadow-pop ring-1 ring-line focus:outline-none',
            width,
          )}
          aria-describedby={undefined}
        >
          <RDialog.Title className={hideTitle ? 'sr-only' : 'px-5 pt-4 text-[15px] font-semibold'}>
            {title}
          </RDialog.Title>
          {!hideTitle && (
            <RDialog.Close className="focus-ring absolute top-3 right-3 grid size-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink">
              <X size={16} />
            </RDialog.Close>
          )}
          {children}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="animate-spin text-ink-3"
      aria-hidden
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="3"
        fill="none"
        opacity="0.25"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ------------------------------------------------------------------ brand glyphs (not in lucide)

export function GithubIcon(p: SVGProps<SVGSVGElement> & { size?: number }) {
  const { size = 14, ...rest } = p;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden {...rest}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export function YoutubeIcon(p: SVGProps<SVGSVGElement> & { size?: number }) {
  const { size = 14, ...rest } = p;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden {...rest}>
      <rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="currentColor" />
      <path d="M10 9.2v5.6l4.8-2.8z" fill="var(--surface, #fff)" />
    </svg>
  );
}

export function ArxivIcon(p: SVGProps<SVGSVGElement> & { size?: number }) {
  const { size = 14, ...rest } = p;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden
      {...rest}
    >
      <path d="M5 4l14 16M19 4L5 20" />
    </svg>
  );
}
