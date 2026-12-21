// Robotul de pe PC: citește FIP (și, tot atunci, Padel Tour) și publică ce s-a schimbat.
// De ce există: de pe serverele GitHub, padelfip.com nu se deschide (din decembrie 2026), iar de pe un PC obișnuit da.
// Îl pornește zilnic Task Scheduler (vezi „Robotul de pe PC” în README).
//
// Lucrează DOAR în copia lui de cod: la fiecare rulare o aduce la zi cu GitHub și aruncă orice altceva găsește în ea.
// De aceea refuză să pornească dacă lipsește fișierul-semn .git/robot-pc, pus la instalare.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LOG = path.join(ROOT, '..', 'robot.log');
const TEST = !!process.env.ROBOT_TEST; // la teste nu anunțăm motoarele de căutare
const DATA = ['public/data', 'public/img/reels', 'public/index.html', 'public/en.html', 'public/antrenamente.html',
  'public/en/training.html', 'public/sitemap.xml', 'public/robots.txt', 'public/llms.txt'];

if (!existsSync(path.join(ROOT, '.git', 'robot-pc'))) {
  console.error('Aici nu e copia robotului (lipsește .git/robot-pc), deci nu pornesc: aș șterge modificările nesalvate.');
  process.exit(2);
}

function log(msg) {
  const line = `${new Date().toLocaleString('sv-SE')}  ${msg}`;
  console.log(line);
  const old = existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean) : [];
  writeFileSync(LOG, `${[...old, line].slice(-600).join('\n')}\n`);
}
const sleep = (s) => new Promise((ok) => setTimeout(ok, s * 1000));

// fără ferestre și fără întrebări: dacă lipsește parola de GitHub, comanda eșuează și scrie în jurnal
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
function run(cmd, args, { shell = false, minutes = 5 } = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, env, shell, encoding: 'utf8', windowsHide: true, timeout: minutes * 60000 });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}`.trim() };
}
const git = (...args) => run('git', ['-c', 'safe.directory=*', ...args]);
const must = (r, what) => { if (!r.ok) throw new Error(`${what}: ${r.out.split('\n').slice(-3).join(' | ')}`); return r; };

async function sync() {
  // după trezirea laptopului, internetul poate întârzia un minut-două
  for (let i = 1; ; i++) {
    const r = git('fetch', '-q', 'origin', 'main');
    if (r.ok) break;
    if (i === 5) must(r, 'GitHub nu răspunde');
    await sleep(TEST ? 1 : 60);
  }
  must(git('reset', '-q', '--hard', 'origin/main'), 'git reset');
  must(git('clean', '-fdq'), 'git clean');
  const lock = createHash('sha1').update(readFileSync(path.join(ROOT, 'package-lock.json'))).digest('hex');
  const mark = path.join(ROOT, 'node_modules', '.robot-lock');
  if (!existsSync(mark) || readFileSync(mark, 'utf8') !== lock) {
    log('Instalez pachetele…');
    must(run('npm ci --ignore-scripts --no-audit --no-fund', [], { shell: true, minutes: 10 }), 'npm ci');
    must(run('npx playwright install chromium', [], { shell: true, minutes: 15 }), 'playwright install');
    writeFileSync(mark, lock);
  }
}

async function once() {
  await sync();
  const res = ['update-stats.mjs', 'fip-next.mjs'].map((s) => {
    const r = run(process.execPath, [path.join(ROOT, 'scripts', s)], { minutes: 10 });
    for (const l of r.out.split('\n').filter((x) => x.trim() && !/^ {2}\d{4}-/.test(x))) log(`  ${s}: ${l.trim().slice(0, 400)}`);
    return r.ok;
  });
  must(git('add', '--', ...DATA), 'git add');
  if (git('diff', '--cached', '--quiet').ok) return { pushed: false, ok: res.every(Boolean) };
  const files = git('diff', '--cached', '--name-only').out.split('\n');
  must(git('-c', 'user.name=stats-bot (PC)', '-c', `user.email=${git('config', 'robot.email').out || '41898282+github-actions[bot]@users.noreply.github.com'}`,
    'commit', '-q', '-m', `Statistici actualizate ${new Date().toISOString().slice(0, 10)} (PC)`), 'git commit');
  const p = git('push', '-q', 'origin', 'HEAD:main');
  if (!p.ok) return { retry: p.out.split('\n').slice(-2).join(' | ') };
  if (!TEST && files.includes('public/sitemap.xml')) log(`  ${run(process.execPath, [path.join(ROOT, 'scripts', 'indexnow.mjs')]).out.split(' · ')[0]}`);
  return { pushed: true, files, ok: res.every(Boolean) };
}

try {
  log('Pornit.');
  let r;
  // dacă între timp a publicat altcineva (robotul din GitHub sau o modificare de site), o luăm de la capăt cu codul nou
  for (let i = 1; i <= 3; i++) {
    r = await once();
    if (!r.retry) break;
    log(`Nu am putut publica (${r.retry}). Încercarea ${i} din 3.`);
  }
  if (r.retry) throw new Error('nu am reușit să public');
  log(r.pushed ? `Publicat: ${r.files.join(', ')}` : 'Nimic nou de publicat.');
  process.exitCode = r.ok ? 0 : 1;
} catch (e) {
  log(`EROARE: ${e.message}`);
  process.exitCode = 1;
}
