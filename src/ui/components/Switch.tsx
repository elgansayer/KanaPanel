import { Button, type ButtonProps } from './Button';

interface SwitchProps extends Omit<ButtonProps, 'onClick' | 'onPress' | 'type' | 'variant' | 'render' | 'aria-pressed'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const switchClasses = 'w-full min-h-12 px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-start text-sm font-semibold';

/** A button with switch semantics also exposes its whole visible row to keyboard and touch users. */
export function Switch({ checked, onChange, className, style, ...props }: SwitchProps) {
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
      render={(buttonProps) => <button {...buttonProps} role="switch" aria-checked={checked} />}
    />
  );
}
