import type { ComponentProps, ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';

export interface ButtonProps extends Omit<ComponentProps<typeof AriaButton>, 'children' | 'className'> {
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
  title?: string;
  variant?: 'default' | 'primary' | 'unstyled';
}

export function Button({ className, disabled, isDisabled, title, variant = 'default', render, ...props }: ButtonProps) {
  const classes = [
    variant !== 'unstyled' && 'button',
    variant === 'primary' && 'button-main',
    className,
  ].filter(Boolean).join(' ');

  return (
    <AriaButton
      {...props}
      className={classes}
      isDisabled={isDisabled ?? disabled}
      render={render ?? (title ? (buttonProps) => <button {...buttonProps} title={title} /> : undefined)}
    />
  );
}

interface IconButtonProps extends ButtonProps {
  'aria-label': string;
}

export function IconButton({ className, ...props }: IconButtonProps) {
  return <Button {...props} className={['aspect-square shrink-0 px-0! min-w-12', className].filter(Boolean).join(' ')} />;
}
