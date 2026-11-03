import type { ReactNode } from 'react';

interface FormFieldProps {
  label: string;
  error?: string;
  /**
   * radio, checkbox 묶음처럼 label 하나로 감쌀 수 없는 경우 true.
   * label 대신 fieldset/legend로 그룹화한다. (label 중첩 방지 + 접근성)
   */
  group?: boolean;
  children: ReactNode;
}

const rowStyle = { marginBottom: 16 };
const errorStyle = { color: 'crimson', fontSize: 12, margin: '4px 0 0' };

export default function FormField({ label, error, group = false, children }: FormFieldProps) {
  const errorMessage = error && (
    <p role="alert" style={errorStyle}>
      {error}
    </p>
  );

  if (group) {
    return (
      <fieldset style={{ ...rowStyle, border: 'none', padding: 0 }}>
        <legend style={{ padding: 0 }}>{label}</legend>
        {children}
        {errorMessage}
      </fieldset>
    );
  }

  return (
    <div style={rowStyle}>
      <label>
        {label}
        <br />
        {children}
      </label>
      {errorMessage}
    </div>
  );
}
