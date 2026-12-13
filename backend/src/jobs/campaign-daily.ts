import { z } from 'zod';
import { pool } from '../config/db';
import { rebuildDaily } from '../modules/analytics/daily';
async function main() {
  const [workspace, from, to] = process.argv.slice(2);
  z.uuid().parse(workspace);
  console.log('Campaign days rebuilt:', await rebuildDaily(workspace, from, to));
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
