import { pool } from '../../config/db';
export class BusinessError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function rows(sql: string, args: unknown[] = []) {
  return (await pool.query(sql, args)).rows;
}
export async function one(sql: string, args: unknown[]) {
  const [row] = await rows(sql, args);
  if (!row) throw new BusinessError(404, 'Resource not found');
  return row;
}
// Callers pass only fields returned by the corresponding closed Zod object.
export function updateFields(
  table: string,
  tenantColumn: string,
  id: string,
  tenant: string,
  fields: Record<string, unknown>,
) {
  const entries = Object.entries(fields);
  if (!entries.length) throw new BusinessError(400, 'Supply at least one field');
  const assignments = entries.map(([key], i) => key + '=$' + (i + 3));
  return one(
    'UPDATE ' +
      table +
      ' SET ' +
      assignments.join(',') +
      ',updated_at=now() WHERE id=$1 AND ' +
      tenantColumn +
      '=$2 RETURNING *',
    [id, tenant, ...entries.map(([, v]) => v)],
  );
}
