// Verifies seed/seed-week-2026-11-30.json against the verified weekly report:
// 46 jobs, 16 drivers, grand total $3,305, exact daily + per-driver totals.
// Run: node scripts/verify-seed.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const seedPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seed', 'seed-week-2026-11-30.json');
const seed = JSON.parse(readFileSync(seedPath, 'utf8'));

const EXPECTED = {
  jobs: 46,
  drivers: 16,
  grandTotal: 3305,
  daily: {
    '2026-11-30': { jobs: 3, total: 200 },
    '2026-12-01': { jobs: 6, total: 455 },
    '2026-12-02': { jobs: 11, total: 770 },
    '2026-12-03': { jobs: 13, total: 895 },
    '2026-12-04': { jobs: 4, total: 440 },
    '2026-12-05': { jobs: 8, total: 475 },
    '2026-12-06': { jobs: 1, total: 70 },
  },
  perDriver: {
    Ghuman: { jobs: 7, total: 485 },
    Shahzaib: { jobs: 7, total: 475 },
    Tahir: { jobs: 5, total: 400 },
    'Abdul Sami': { jobs: 4, total: 260 },
    Saani: { jobs: 3, total: 255 },
    'Irfan bhai': { jobs: 3, total: 250 },
    'Shahid Bhai HC': { jobs: 3, total: 210 },
    'Asad Ali': { jobs: 3, total: 180 },
    Wasim: { jobs: 2, total: 160 },
    Antol: { jobs: 2, total: 140 },
    Awez: { jobs: 2, total: 135 },
    Hassen: { jobs: 1, total: 80 },
    'Imran Ch': { jobs: 1, total: 80 },
    Saad: { jobs: 1, total: 65 },
    'Usama EK': { jobs: 1, total: 65 },
    Vlad: { jobs: 1, total: 65 },
  },
};

let failures = 0;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`);
  if (!ok) failures++;
};

// Structure
check('weekStart is Monday 2026-11-30', seed.weekStart, '2026-11-30');
check('weekEnd is Sunday 2026-12-06', seed.weekEnd, '2026-12-06');
check('driver count', seed.drivers.length, EXPECTED.drivers);
check('job count', seed.jobs.length, EXPECTED.jobs);
check('grand total', seed.jobs.reduce((s, j) => s + j.pay, 0), EXPECTED.grandTotal);

// Every job references a known driver, date inside the week, pay is a non-negative integer
const driverIds = new Set(seed.drivers.map((d) => d.id));
const badRefs = seed.jobs.filter((j) => !driverIds.has(j.driverId));
check('jobs with unknown driverId', badRefs.length, 0);
const badDates = seed.jobs.filter((j) => j.date < seed.weekStart || j.date > seed.weekEnd);
check('jobs outside week range', badDates.length, 0);
const badPay = seed.jobs.filter((j) => !Number.isInteger(j.pay) || j.pay < 0);
check('jobs with invalid pay', badPay.length, 0);
const dupIds = seed.jobs.length - new Set(seed.jobs.map((j) => j.id)).size;
check('duplicate job ids', dupIds, 0);

// Daily totals
for (const [date, exp] of Object.entries(EXPECTED.daily)) {
  const dayJobs = seed.jobs.filter((j) => j.date === date);
  check(`daily ${date}`, { jobs: dayJobs.length, total: dayJobs.reduce((s, j) => s + j.pay, 0) }, exp);
}

// Per-driver totals
const byId = Object.fromEntries(seed.drivers.map((d) => [d.id, d.name]));
for (const [name, exp] of Object.entries(EXPECTED.perDriver)) {
  const dj = seed.jobs.filter((j) => byId[j.driverId] === name);
  check(`driver ${name}`, { jobs: dj.length, total: dj.reduce((s, j) => s + j.pay, 0) }, exp);
}

console.log(failures === 0 ? '\nSEED VERIFIED: 46 jobs, 16 drivers, $3,305 — matches the weekly report exactly.' : `\nSEED FAILED: ${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
