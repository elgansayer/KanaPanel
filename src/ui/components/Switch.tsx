import { Check, Minus } from 'lucide-react';
import { Button, type ButtonProps } from './Button';

interface SwitchProps extends Omit<ButtonProps, 'onClick' | 'onPress' | 'type' | 'variant' | 'render' | 'aria-pressed'> {
  checked: boolean;
  indicator?: boolean;
  onChange: (checked: boolean) => void;
}

const switchClasses = 'w-full min-h-[var(--ui-control-min-size)] px-3 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-start text-sm font-semibold';

/** A button with switch semantics also exposes its whole visible row to keyboard and touch users. */
export function Switch({ checked, indicator = true, onChange, className, style, children, title, ...props }: SwitchProps) {
  return (
    <Button
      {...props}
      variant="unstyled"
      className={className ?? switchClasses}
      style={style ?? {
        borderColor: 'var(--reader-border)',
        backgroundColor: 'var(--reader-surface-elevated)',
        color: 'var(--reader-text)',
      }}
      onPress={() => onChange(!checked)}
      render={(buttonProps) => <button {...buttonProps} role="switch" aria-checked={checked} title={title} />}
    >
      {children}
      {indicator && (
        <span aria-hidden="true" className={`ms-auto flex w-[44px] shrink-0 items-center rounded-full border border-current p-[2px] ${checked ? 'justify-end' : 'justify-start'}`}>
          {checked ? <Check className="size-[20px] rounded-full bg-[var(--reader-accent)] text-[var(--reader-accent-fg)]" /> : <Minus className="size-[20px]" />}
        </span>
      )}
    </Button>
  );
}
