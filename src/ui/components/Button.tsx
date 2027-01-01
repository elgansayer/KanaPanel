import type { AriaRole, ComponentProps, ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';

export interface ButtonProps extends Omit<ComponentProps<typeof AriaButton>, 'children' | 'className'> {
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
  title?: string;
  role?: AriaRole;
  'aria-busy'?: boolean;
  'aria-selected'?: boolean;
  variant?: 'default' | 'primary' | 'unstyled';
}

export function Button({ className, disabled, isDisabled, title, role, 'aria-busy': busy, 'aria-selected': selected, variant = 'default', render, ...props }: ButtonProps) {
  const classes = [
    variant !== 'unstyled' && 'button',
    variant === 'primary' && 'button-main',
    (selected || props['aria-pressed'] === true) && 'ui-selected',
    className,
  ].filter(Boolean).join(' ');

  const unavailable = isDisabled ?? disabled;

  return (
    <AriaButton
      {...props}
      className={classes}
      isDisabled={unavailable}
      render={render ?? (title || role || busy !== undefined || selected !== undefined ? (buttonProps) => (
        <button
          {...buttonProps}
          title={title}
          role={role}
          aria-busy={busy}
          aria-selected={selected}
          tabIndex={role === 'tab' ? (selected && !unavailable ? 0 : -1) : buttonProps.tabIndex}
        />
      ) : undefined)}
    />
  );
}

interface IconButtonProps extends ButtonProps {
  'aria-label': string;
}

export function IconButton({ className, ...props }: IconButtonProps) {
  return <Button {...props} className={['aspect-square shrink-0 px-0! min-h-[var(--ui-control-min-size)] min-w-[var(--ui-control-min-size)]', className].filter(Boolean).join(' ')} />;
}
