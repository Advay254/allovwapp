// Checks every Markdown file: relative links, heading anchors and file paths written in `code`.
// Run it with: npm run docs:check
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { exit, stdout } from 'node:process';

const SKIP = new Set(['node_modules', 'dist', '.git', 'docs']);
const files = [];
const walk = (dir, top = false) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (SKIP.has(name) && !(name === 'docs' && top)) continue;
      if (path === join('landing', 'docs')) continue;
      walk(path);
    } else if (name.endsWith('.md')) files.push(path);
  }
};
walk('.', true);
// the docs folder at the top is wanted, the copy under landing is not
const slug = (h) =>
  h
    .toLowerCase()
    .replace(/[`*_]/g, '')
    .replace(/[^\w\- ]/g, '')
    .trim()
    .replace(/ /g, '-');
const anchors = (text) =>
  new Set(
    text
      .split('\n')
      .filter((l) => /^#{1,6} /.test(l))
      .map((l) => slug(l.replace(/^#+ /, ''))),
  );
const problems = [];
const external = new Set();
const ROOTS = ['server/', 'web/', 'shared/', 'sdk/', 'docs/', 'n8n/', 'landing/', 'scripts/'];
const ROOT_FILES = [
  '.env.example',
  'docker-compose.yml',
  'Dockerfile',
  'render.yaml',
  'LICENSE',
  'package.json',
];
for (const file of files) {
  const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '');
  const here = dirname(file);
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^https?:/.test(target)) {
      external.add(target);
      continue;
    }
    if (/^(mailto:|\$\{)/.test(target)) continue;
    const [path, hash] = target.split('#');
    const full = path ? resolve(here, path) : resolve(file);
    if (!existsSync(full)) {
      problems.push(`${file}: broken link ${target}`);
      continue;
    }
    if (hash && full.endsWith('.md') && !anchors(readFileSync(full, 'utf8')).has(hash))
      problems.push(`${file}: missing heading #${hash} in ${path || file}`);
  }
  for (const [, ref] of text.matchAll(/`([A-Za-z0-9_./-]+\.[a-z]{1,5})`/g)) {
    const known = ROOTS.some((r) => ref.startsWith(r)) || ROOT_FILES.includes(ref);
    if (known && !ref.includes('*') && !existsSync(resolve(ref)) && !existsSync(resolve(here, ref)))
      problems.push(`${file}: file mentioned but not found: ${ref}`);
  }
}
stdout.write(
  `${files.length} Markdown files checked, ${external.size} external links (not fetched)\n`,
);
for (const p of problems) stdout.write(`PROBLEM ${p}\n`);
stdout.write(problems.length === 0 ? 'No problems found.\n' : `${problems.length} problems.\n`);
exit(problems.length === 0 ? 0 : 1);
