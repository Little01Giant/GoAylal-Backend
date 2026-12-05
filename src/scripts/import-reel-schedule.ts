/**
 * Schedules Reels from the posting-schedule CSV through the running backend. The CSV files are only read.
 *
 *   npm run reels:import -- <schedule.csv> <descriptions.csv>            dry run: writes a preview, sends nothing
 *   npm run reels:import -- <schedule.csv> <descriptions.csv> --apply    schedules the matched videos
 *   ... --limit=1                                                        only the next N posts
 *   ... --from=2026-12-06                                                nothing before that day
 *   ... --to=2026-12-26                                                  nothing after that day (inclusive)
 *
 * REELS_API_URL (e.g. https://api.goaylal.mn) and REELS_ADMIN_TOKEN come from the environment or .env.
 * Without them the dry run still checks the CSV files, but cannot match them against Drive.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { MAX_BULK_ITEMS } from '../modules/reels/reels.constants.js';
import { baseName, parseCsv, planImport, type PlannedReel } from '../modules/reels/schedule-import.js';

const PREVIEW_FILE = 'reels-import-preview.json';

interface DriveFile {
  readonly id: string;
  readonly name: string;
  readonly reel: { status: string } | null;
}

interface BulkResult {
  readonly scheduled: unknown[];
  readonly rejected: { driveFileId: string; reason: string }[];
}

function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

async function api<T>(base: string, token: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${base.replace(/\/+$/, '')}/api/reels/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(120_000),
  });
  const payload = (await response.json().catch(() => ({}))) as { success?: boolean; data?: T; error?: string };
  if (!response.ok || !payload.success || payload.data === undefined) {
    throw new Error(`${path}: HTTP ${response.status} ${payload.error ?? ''}`);
  }
  return payload.data;
}

/** Pairs each planned post with its Drive file by name; ambiguous or finished files are skipped. */
function match(reels: PlannedReel[], files: DriveFile[]): (PlannedReel & { driveFileId: string })[] {
  const byName = new Map<string, DriveFile[]>();
  for (const file of files) {
    const name = baseName(file.name);
    byName.set(name, [...(byName.get(name) ?? []), file]);
  }
  const missing: string[] = [];
  const items = reels.flatMap((reel) => {
    const [file, duplicate] = byName.get(reel.fileName) ?? [];
    if (!file || duplicate) {
      missing.push(`${reel.fileName}${duplicate ? ' (Drive дээр давхардсан)' : ''}`);
      return [];
    }
    const status = file.reel?.status;
    return status === 'published' || status === 'processing' ? [] : [{ ...reel, driveFileId: file.id }];
  });
  if (missing.length > 0) {
    log(`Drive дээр олдоогүй: ${missing.length} (эхний 10: ${missing.slice(0, 10).join(', ')})`);
  }
  return items;
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile('.env');
  } catch {
    // No .env file: rely on the process environment.
  }
  const args = process.argv.slice(2);
  const [schedulePath, descriptionsPath] = args.filter((arg) => !arg.startsWith('--'));
  if (!schedulePath || !descriptionsPath) {
    throw new Error('Usage: npm run reels:import -- <schedule.csv> <descriptions.csv> [--apply] [--limit=N]');
  }
  const apply = args.includes('--apply');
  const limitArg = args.find((arg) => arg.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : Number.POSITIVE_INFINITY;
  if (!(limit > 0)) {
    throw new Error('--limit must be a positive number');
  }

  const plan = planImport(
    parseCsv(await readFile(schedulePath, 'utf8')),
    parseCsv(await readFile(descriptionsPath, 'utf8')),
    new Date(),
  );
  const from = args.find((arg) => arg.startsWith('--from='))?.slice('--from='.length) ?? '';
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    throw new Error('--from must look like 2026-12-06');
  }
  const to = args.find((arg) => arg.startsWith('--to='))?.slice('--to='.length) ?? '';
  if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new Error('--to must look like 2026-12-26');
  }
  const upcoming = plan.reels.filter((reel) => reel.scheduledAt >= from && (!to || reel.scheduledAt.slice(0, 10) <= to));
  const reels = upcoming.slice(0, limit);
  await writeFile(PREVIEW_FILE, JSON.stringify(reels, null, 2), 'utf8');
  log(`Товлох: ${reels.length}, цаг нь өнгөрсөн тул алгассан: ${plan.past}, хугацааны гадуурх: ${plan.reels.length - upcoming.length}, асуудалтай: ${plan.problems.length}`);
  for (const problem of plan.problems.slice(0, 10)) {
    log(`  - ${problem}`);
  }
  if (reels[0]) {
    log(`Эхнийх: ${reels[0].scheduledAt} ${reels[0].fileName}`);
    log(`Сүүлийнх: ${reels.at(-1)?.scheduledAt} ${reels.at(-1)?.fileName}`);
  }
  log(`Бүх caption: ${PREVIEW_FILE}`);

  const base = process.env.REELS_API_URL;
  const token = process.env.REELS_ADMIN_TOKEN;
  if (!base || !token) {
    if (apply) {
      throw new Error('REELS_API_URL and REELS_ADMIN_TOKEN are required with --apply');
    }
    log('Dry run. REELS_API_URL / REELS_ADMIN_TOKEN тохируулаагүй тул Drive-тай тулгаагүй.');
    return;
  }

  const items = match(reels, await api<DriveFile[]>(base, token, 'drive-files'));
  log(`Drive-тай таарсан: ${items.length}`);
  if (!apply) {
    log('Dry run. Товлохын тулд --apply нэмнэ.');
    return;
  }
  let scheduled = 0;
  for (let start = 0; start < items.length; start += MAX_BULK_ITEMS) {
    const batch = items.slice(start, start + MAX_BULK_ITEMS);
    const result = await api<BulkResult>(base, token, 'bulk-schedule', { items: batch });
    scheduled += result.scheduled.length;
    for (const rejected of result.rejected) {
      log(`  татгалзсан ${rejected.driveFileId}: ${rejected.reason}`);
    }
    log(`Товлосон: ${scheduled}/${items.length}`);
  }
}

try {
  await main();
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
