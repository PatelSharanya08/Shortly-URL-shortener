import { useState, type FormEvent } from 'react';
export type Field = {
  key: string;
  label?: string;
  type?: string;
  choices?: string[];
  optional?: boolean;
};
export function BusinessForm({
  title,
  fields,
  initial = {},
  save,
}: {
  title: string;
  fields: Field[];
  initial?: Record<string, string>;
  save: (values: Record<string, string>) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      await save(values);
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="business-form" onSubmit={submit}>
      <h3>{title}</h3>
      {fields.map((f) => (
        <label key={f.key}>
          {f.label ?? f.key.replaceAll('_', ' ')}
          {f.choices ? (
            <select name={f.key} defaultValue={initial[f.key]}>
              {f.choices.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          ) : (
            <input
              name={f.key}
              type={f.type ?? 'text'}
              required={!f.optional}
              defaultValue={
                f.type === 'date' ? initial[f.key]?.slice(0, 10) : (initial[f.key] ?? '')
              }
              min={f.type === 'number' ? 0 : undefined}
              step={f.type === 'number' ? '0.01' : undefined}
            />
          )}
        </label>
      ))}
      <button disabled={busy}>{busy ? 'Saving...' : title}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
