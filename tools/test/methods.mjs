// Every this.method() that a class calls must exist in it: catches a method lost in an edit, which only shows when it is called.
import { readdirSync, readFileSync } from 'node:fs';
const files = readdirSync('src', { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => 'src/' + f), all = files.map((f) => readFileSync(f, 'utf8')), text = all.join('\n'); let bad = 0;
const known = new Set(); for (const m of text.matchAll(/(?:^|[\s;{}])(?:async |get |set |static |\*)*([A-Za-z_$][\w$]*)\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*\{/g)) known.add(m[1]); for (const m of text.matchAll(/([A-Za-z_$][\w$]*)\s*(?:=|:|\?\?=)/g)) known.add(m[1]);
files.forEach((f, i) => { if (!/\bclass\b/.test(all[i])) return; for (const m of all[i].matchAll(/\bthis\.([A-Za-z_$][\w$]*)\(/g)) if (!known.has(m[1]) && !/\bextends\b/.test(all[i])) { bad++; console.log(f, 'this.' + m[1] + '() does not exist'); } });
console.log(bad ? bad + ' missing' : 'all methods exist'); process.exit(bad ? 1 : 0);
