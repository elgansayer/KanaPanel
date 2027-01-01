import type { ComponentProps } from 'react';
import { Button, type ButtonProps } from './Button';

export function TabList(props: Omit<ComponentProps<'div'>, 'role' | 'onKeyDown'>) {
  return (
    <div
      {...props}
      role="tablist"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const list = event.currentTarget;
        const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('button[role="tab"]:not(:disabled)'));
        const current = tabs.findIndex((tab) => tab === event.target);
        if (current < 0) return;
        const rtl = getComputedStyle(list).direction === 'rtl';
        let next;
        switch (event.key) {
          case 'ArrowLeft':
            next = current + (rtl ? 1 : -1);
            break;
          case 'ArrowRight':
            next = current + (rtl ? -1 : 1);
            break;
          case 'Home':
            next = 0;
            break;
          case 'End':
            next = tabs.length - 1;
            break;
          default:
            return;
        }
        event.preventDefault();
        const tab = tabs[(next + tabs.length) % tabs.length];
        tab.focus();
        tab.click();
      }}
    />
  );
}

export function Tab({ selected, ...props }: Omit<ButtonProps, 'role' | 'variant' | 'aria-selected'> & { selected: boolean }) {
  return <Button {...props} variant="unstyled" role="tab" aria-selected={selected} />;
}
