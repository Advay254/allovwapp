// Copies the markdown files of docs/ into landing/docs/ and writes a plain index page.
// Run it with: npm run landing:docs   (nothing in it names a website)
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stdout } from 'node:process';

const from = 'docs';
const to = join('landing', 'docs');
mkdirSync(to, { recursive: true });
const files = readdirSync(from)
  .filter((name) => name.endsWith('.md'))
  .sort();
const rows = [];
for (const name of files) {
  copyFileSync(join(from, name), join(to, name));
  const title = readFileSync(join(from, name), 'utf8')
    .split('\n')
    .find((l) => l.startsWith('# '));
  rows.push(
    `<li><a href="${name}">${(title ?? name).replace(/^# /, '').replace(/</g, '&lt;')}</a></li>`,
  );
}
writeFileSync(
  join(to, 'index.html'),
  `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AllovWapp documentation</title></head>\n<body>\n<p><a href="../">Back to the home page</a></p>\n<h1>AllovWapp documentation</h1>\n<ul>\n${rows.join('\n')}\n</ul>\n</body></html>\n`,
);
stdout.write(`${files.length} documents copied\n`);
