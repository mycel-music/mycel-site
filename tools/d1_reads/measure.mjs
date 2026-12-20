/* Measuring only: how many rows D1 reads for each request on a busy site (seed.sql), summed from meta.rows_read.
   PLAYWRIGHT=<folder of playwright-core> TEST_PORT=<n> OUT=<folder> node tools/d1_reads/measure.mjs
   tools/upload_test/rows.mjs runs the same steps against budgets. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { busySite, measure, loadPw } from './run.mjs';
const out = process.env.OUT, busy = await busySite(out);
console.log('sizes', JSON.stringify(busy.sizes));
const steps = await measure(busy, loadPw(), st => console.log(String(st.rows).padStart(9), String(st.written).padStart(5), ' ', st.name, `(${st.log.length} queries)`));
writeFileSync(join(out, 'results.json'), JSON.stringify({ sizes: busy.sizes, steps }, null, 1));
await busy.stop(); process.exit(0);
