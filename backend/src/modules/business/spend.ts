import { BusinessError, rows } from './store';
import { spend } from './schema';
import { z } from 'zod';
export function insertSpend(w: string, c: string, s: z.infer<typeof spend>) {
  return rows(
    `INSERT INTO campaign_spend(workspace_id,campaign_id,spend_date,amount,currency,source,external_reference)
 VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *`,
    [w, c, s.spend_date, s.amount, s.currency, s.source, s.external_reference],
  );
}
// Handles escaped quotes, quoted delimiters, CRLF and embedded newlines.
export function parseCsv(text: string) {
  const records: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === ',' || ch === '\n' || ch === '\r') {
      row.push(field.trim());
      field = '';
      closed = false;
      if (ch !== ',') {
        if (row.some(Boolean)) records.push(row);
        row = [];
        if (ch === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (ch === '"' && !field && !closed) quoted = true;
    else if (ch === '"' || closed) throw new BusinessError(400, 'Malformed CSV quoting');
    else field += ch;
  }
  if (quoted) throw new BusinessError(400, 'Unclosed CSV quote');
  row.push(field.trim());
  if (row.some(Boolean)) records.push(row);
  return records;
}
export async function importSpend(w: string, text: string) {
  const [header, ...records] = parseCsv(text);
  if (
    !header ||
    !['date', 'campaign_name', 'amount', 'currency'].every((k) => header.includes(k)) ||
    new Set(header).size !== header.length
  )
    throw new BusinessError(
      400,
      'Expected unique columns including date, campaign_name, amount, currency',
    );
  const campaigns = await rows('SELECT id,name FROM campaigns WHERE workspace_id=$1', [w]);
  const summary = { imported: 0, duplicates: 0, errors: [] as { row: number; message: string }[] };
  for (const [i, values] of records.entries()) {
    const r = Object.fromEntries(header.map((key, j) => [key, values[j]]));
    const matches = campaigns.filter((c) => c.name === r.campaign_name);
    const data = spend.safeParse({
      spend_date: r.date,
      amount: /^\d+(\.\d{1,2})?$/.test(r.amount) ? Number(r.amount) : NaN,
      currency: r.currency?.toUpperCase(),
      source: r.source || 'csv_import',
      external_reference: r.external_reference || null,
    });
    if (values.length !== header.length || matches.length !== 1 || !data.success) {
      summary.errors.push({
        row: i + 2,
        message:
          matches.length !== 1
            ? 'Unknown or ambiguous campaign'
            : !data.success
              ? data.error.issues[0].message
              : 'Column count mismatch',
      });
      continue;
    }
    if ((await insertSpend(w, matches[0].id, data.data)).length) summary.imported++;
    else summary.duplicates++;
  }
  return summary;
}
