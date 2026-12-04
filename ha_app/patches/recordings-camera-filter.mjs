// Graham's patched copy - recordings list on busy days (upstream issue keesmod/ha-eufy-cam#380)
//
// The HomeBase answers a recordings query with at most 100 rows, for all of its
// cameras together. Once a day passes 100 recordings, the client library cannot
// confirm the day is complete and the bridge shows no list at all.
//
// This patch changes the client library at build time:
// 1. The query asks the HomeBase for the requested cameras only (its device_info
//    filter), so one camera's day normally stays well under 100 rows and confirms.
//    If the HomeBase refuses the filter, it falls back to the original query.
// 2. If a day still cannot be confirmed complete, it returns the rows the HomeBase
//    did send (newest-first after sorting) and logs a warning, instead of nothing.
//
// The build fails if the library code no longer matches, so a library update that
// moves this code is noticed instead of silently losing the patch.
import { readFileSync, writeFileSync } from 'node:fs';

const file = 'node_modules/@keesmod/eufy-mega-client/dist/recordings.js';
let src = readFileSync(file, 'utf8');

function replaceOnce(before, after, label) {
  const count = src.split(before).length - 1;
  if (count !== 1) {
    console.error(`[patch] ${label}: expected 1 match, found ${count} - library changed, patch needs updating`);
    process.exit(1);
  }
  src = src.replace(before, after);
}

replaceOnce(
  'page(station, start, end, limit, abort, observation, classify) {',
  'page(station, start, end, limit, abort, observation, classify, serials = []) {',
  'page signature',
);

replaceOnce(
  'station.databaseQueryByDate([], start, end, 0, 0, 0, limit)',
  'station.databaseQueryByDate(serials, start, end, 0, 0, 0, limit)',
  'camera filter',
);

replaceOnce(
  'const rows = await completeHistory((limit) => this.page(station, start, end, limit, abort, observation, classify));',
  `let filter = Array.isArray(cameraIds) && cameraIds.length ? [...cameraIds] : [];
            const read = (serials) => completeHistory((limit) => this.page(station, start, end, limit, abort, observation, classify, serials));
            let rows;
            try {
                try {
                    rows = await read(filter);
                }
                catch (error) {
                    if (!filter.length || !(error instanceof EufyError) || error.code !== 'history_rejected')
                        throw error;
                    console.warn(\`[patched] \${day}: HomeBase refused the camera filter, querying all cameras\`);
                    filter = [];
                    rows = await read(filter);
                }
            }
            catch (error) {
                if (!(error instanceof EufyError) || error.code !== 'history_completeness_unconfirmed')
                    throw error;
                rows = await this.page(station, start, end, 100, abort, observation, classify, filter);
                console.warn(\`[patched] \${day}: day not confirmed complete - showing the \${rows.length} rows the HomeBase sent\`);
            }`,
  'list query',
);

writeFileSync(file, src);
console.log('[patch] recordings camera filter + partial fallback applied');
