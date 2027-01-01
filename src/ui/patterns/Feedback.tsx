import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';

interface StatusProps extends Omit<ComponentPropsWithRef<'div'>, 'role'> {
  as?: 'div' | 'p' | 'span';
  tone?: 'neutral' | 'success' | 'error';
}

export function Status({ as: Tag = 'div', tone = 'neutral', ...props }: StatusProps) {
  return <Tag {...props} role={tone === 'error' ? 'alert' : 'status'} data-tone={tone} />;
}

interface EmptyStateProps extends Omit<ComponentPropsWithRef<'section'>, 'title'> {
  title: ReactNode;
  headingAs?: 'h1' | 'h2' | 'h3';
  headingId?: string;
  headingClassName?: string;
  action?: ReactNode;
}

export function EmptyState({
  title, children, action, headingAs: Heading = 'h2', headingId,
  headingClassName = 'text-2xl font-bold', className = 'space-y-3', ...props
}: EmptyStateProps) {
  const generatedId = useId();
  const id = headingId ?? generatedId;

  return (
    <section {...props} className={className} aria-labelledby={id}>
      <Heading id={id} className={headingClassName}>{title}</Heading>
      {children}
      {action}
    </section>
  );
}
