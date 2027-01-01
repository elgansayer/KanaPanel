import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';

interface FieldLabelProps {
  label?: ReactNode;
  description?: ReactNode;
}

const fieldClasses = 'w-full min-h-[var(--ui-control-min-size)] px-3 py-2 rounded-xl border border-[var(--reader-text-muted)] bg-[var(--reader-surface)] text-[var(--reader-text)] disabled:opacity-60';

function FieldLabel({ id, label, description, children }: FieldLabelProps & { id: string; children: ReactNode }) {
  if (label == null && description == null) return children;

  return (
    <div className="space-y-1 min-w-0">
      {label != null && <label htmlFor={id} className="block font-semibold">{label}</label>}
      {children}
      {description != null && <p id={`${id}-description`} className="text-sm text-[var(--reader-text-muted)]">{description}</p>}
    </div>
  );
}

function fieldDescription(id: string, description: ReactNode, extraId?: string) {
  return [extraId, description != null && `${id}-description`].filter(Boolean).join(' ') || undefined;
}

// Native fields preserve the system picker and keyboard in each browser and mobile WebView.
export function TextField({
  label, description, id, className = fieldClasses, 'aria-describedby': describedBy, dir, type, ...props
}: FieldLabelProps & ComponentPropsWithRef<'input'>) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <FieldLabel id={fieldId} label={label} description={description}>
      <input {...props} type={type} dir={dir ?? (!type || type === 'text' || type === 'search' ? 'auto' : undefined)} id={id ?? (label != null ? fieldId : undefined)} className={className}
        aria-describedby={fieldDescription(fieldId, description, describedBy)} />
    </FieldLabel>
  );
}

export function TextArea({
  label, description, id, className = fieldClasses, 'aria-describedby': describedBy, ...props
}: FieldLabelProps & ComponentPropsWithRef<'textarea'>) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <FieldLabel id={fieldId} label={label} description={description}>
      <textarea dir="auto" {...props} id={id ?? (label != null ? fieldId : undefined)} className={className}
        aria-describedby={fieldDescription(fieldId, description, describedBy)} />
    </FieldLabel>
  );
}

export function Select({
  label, description, id, className = fieldClasses, 'aria-describedby': describedBy, ...props
}: FieldLabelProps & ComponentPropsWithRef<'select'>) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <FieldLabel id={fieldId} label={label} description={description}>
      <select {...props} id={id ?? (label != null ? fieldId : undefined)} className={className}
        aria-describedby={fieldDescription(fieldId, description, describedBy)} />
    </FieldLabel>
  );
}
