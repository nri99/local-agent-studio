// 2026-11-08: comment normalization must save valid attempts without hiding prompt or code changes.
// In-memory sources exercise the real ownership and fingerprint paths without touching saved runs.
import { impactHashes, IMPACT_VERSION } from './eval/impact.mjs';

const baseFiles = {
  'server/tools.js': [
    "import { owned } from './owned.js';",
    'export function createTools() {',
    '  return {',
    '    sample: {',
    "      schema: fn('sample', 'A prompt // kept'),",
    '      // implementation note',
    '      run: () => owned(),',
    '    },',
    '  };',
    '}',
  ].join('\n'),
  'server/agent.js': [
    '// core note',
    "const answer = 'https://example.com/a';",
    "    has('sample') && 'Use the tool',",
    '        this.messages.push(msg);',
    '        if (!toolCalls.length) {',
    '          // glue note',
    '          return answer;',
    '        }',
  ].join('\n'),
  'server/owned.js': '// owned note\nexport function owned() { return 1; }\n',
  'server/core.js': '// another note\nconst value = 1;\n',
  'server/answerchecks.js': '// check note\nexport const check = 1;\n',
  'server/factcheck.js': 'export const fact = 1;\n',
  'playbooks/procedure.md': '/* This text is a prompt */\n',
  'knowledge/settings.json': '{"url":"https://example.com"}\n',
  'knowledge/note.txt': '// This text is data\n',
  'server/helper.ps1': '# PowerShell source stays literal\n',
};

function fixture(overrides = {}) {
  const files = { ...baseFiles, ...overrides };
  return {
    read(rel) {
      if (!(rel in files)) throw new Error(`Missing fixture ${rel}`);
      return files[rel];
    },
    list(dir) {
      const children = new Map();
      for (const file of Object.keys(files)) {
        if (!file.startsWith(`${dir}/`)) continue;
        const parts = file.slice(dir.length + 1).split('/');
        children.set(parts[0], { name: parts[0], dir: parts.length > 1 });
      }
      return [...children.values()];
    },
  };
}

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
}
const hashes = (overrides = {}, version = 3) => impactHashes(fixture(overrides), { version });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const baseline = hashes();
check('new fingerprints record version 3', IMPACT_VERSION === 3 && baseline.version === 3);
check('line comment edits leave the v3 core unchanged', baseline.core === hashes({
  'server/core.js': '// revised core note\nconst value = 1;\n',
}).core);
check('adding whole comment lines leaves v3 unchanged', baseline.core === hashes({
  'server/core.js': '// first\n  // second\nconst value = 1;\n',
}).core);
check('a code edit changes the v3 core', baseline.core !== hashes({
  'server/core.js': '// another note\nconst value = 2;\n',
}).core);
check('block comment edits and interior blank lines leave v3 unchanged', same(hashes({
  'server/core.js': '/* first\n * note\n */\nconst value = 1;\n',
}), hashes({
  'server/core.js': '/* changed\n\n    \n * longer note\n */\nconst value = 1;\n',
})));
check('trailing line comments are removed after quoted values', same(hashes({
  'server/core.js': 'const value = "x"; // before\n',
}), hashes({
  'server/core.js': 'const value = "x"; // after\n',
})));
check('inline block comment text is ignored', same(hashes({
  'server/core.js': 'const value = /* before */ 1;\n',
}), hashes({
  'server/core.js': 'const value = /* after */ 1;\n',
})));
for (const extension of ['mjs', 'cjs']) {
  check(`${extension} owned/core source comments normalize`, same(hashes({
    [`server/extra.${extension}`]: '// first\nconst value = 1;\n',
  }), hashes({
    [`server/extra.${extension}`]: '// second\nconst value = 1;\n',
  })));
}
check('inline block-comment line terminators retain ASI significance', !same(hashes({
  'server/core.js': 'function f() { return /*\n*/ value; }\n',
}), hashes({
  'server/core.js': 'function f() { return /**/ value; }\n',
})));

for (const [name, before, after] of [
  ['single-quoted comment markers', "const text = '// first';\n", "const text = '// second';\n"],
  ['a URL in a double-quoted string', 'const url = "https://a.test";\n', 'const url = "https://b.test";\n'],
  ['escaped string quotes', "const text = 'can\\'t // first';\n", "const text = 'can\\'t // second';\n"],
  ['block markers inside strings', 'const text = "/* first */";\n', 'const text = "/* second */";\n'],
  ['literal template content', 'const text = `// first\n/* prompt */`;\n', 'const text = `// second\n/* prompt */`;\n'],
  ['nested template expressions', 'const text = `x ${`${{ a: "// first" }.a}`} y`;\n', 'const text = `x ${`${{ a: "// second" }.a}`} y`;\n'],
  ['a regex containing escaped slashes', 'const re = /\\/\\//;\n', 'const re = /\\/x\\//;\n'],
  ['comment-like characters in regex classes', 'const re = /[/*]/;\n', 'const re = /[/*x]/;\n'],
  ['an ambiguous template expression', 'const text = `${a / b}`;\nconst x = 1;\n', 'const text = `${a / b}`;\nconst x = 2;\n'],
]) {
  check(`${name} remain fingerprinted`, hashes({ 'server/core.js': before }).core !== hashes({ 'server/core.js': after }).core);
}
check('normalization resumes after a safely bounded template', same(hashes({
  'server/core.js': 'const text = `x ${`${{ a: "// kept" }.a}`}`;\n// first\n',
}), hashes({
  'server/core.js': 'const text = `x ${`${{ a: "// kept" }.a}`}`;\n// second\n',
})));
check('ordinary regex lines stay intact and later comments can normalize', same(hashes({
  'server/core.js': 'const re = /abc/;\n// first\n',
}), hashes({
  'server/core.js': 'const re = /abc/;\n// second\n',
})));
check('ambiguous slash lines with a block opener retain their tail', !same(hashes({
  'server/core.js': 'value / divisor; /* block\n// */ const next = 1;\n',
}), hashes({
  'server/core.js': 'value / divisor; /* block\n// */ const next = 2;\n',
})));

const allCommentsChanged = hashes({
  'server/agent.js': baseFiles['server/agent.js'].replace('core note', 'different core').replace('glue note', 'different glue'),
  'server/tools.js': baseFiles['server/tools.js'].replace('implementation note', "owned from './invented.js'"),
  'server/owned.js': '// another owned note\nexport function owned() { return 1; }\n',
  'server/answerchecks.js': '// another check note\nexport const check = 1;\n',
});
check('core/glue/tool/check hashes and ownership ignore proven comment edits', same(baseline, allCommentsChanged));
check('tool interface strings still change the interface hash', baseline.tools.sample.iface !== hashes({
  'server/tools.js': baseFiles['server/tools.js'].replace('A prompt // kept', 'A prompt // changed'),
}).tools.sample.iface);
check('owned-module code edits still change tool implementation', baseline.tools.sample.impl !== hashes({
  'server/owned.js': 'export function owned() { return 2; }\n',
}).tools.sample.impl);
for (const rel of ['playbooks/procedure.md', 'knowledge/settings.json', 'knowledge/note.txt', 'server/helper.ps1']) {
  check(`${rel} stays byte-sensitive`, baseline.core !== hashes({ [rel]: baseFiles[rel] + '// appended data\n' }).core);
}

// Captured from the committed pre-v3 impactHashes(fixture(), { version: 2 }) on 2026-11-08.
const expectedV2 = {
  "core": "bcd86d3af361",
  "checks": "4f533d2f5fe2",
  "glue": "6f4e9d4180fe",
  "version": 2,
  "tools": {
    "sample": {
      "iface": "da4489713f49",
      "impl": "26a47fa72a6f"
    }
  },
  "owners": {
    "index.js": [
      "_server"
    ],
    "owned.js": [
      "sample"
    ],
    "browser.js": [
      "browser_open",
      "browser_read",
      "browser_click",
      "browser_type",
      "browser_upload",
      "fill_form",
      "browser_scroll",
      "browser_back",
      "browser_look",
      "request_sign_in",
      "download_file",
      "fetch_url"
    ]
  }
};
check('v2 preserves the committed algorithm output', same(hashes({}, 2), expectedV2));
check('v2 remains sensitive to comments', hashes({}, 2).core !== hashes({
  'server/core.js': '// changed\nconst value = 1;\n',
}, 2).core);
const v2Before = hashes({}, 2);
hashes({ 'server/core.js': '// newer note\nconst value = 3;\n' });
check('v2 is stable after a v3 call restores source state', same(v2Before, hashes({}, 2)));
try {
  impactHashes({ ...fixture(), read() { throw new Error('unreadable fixture'); } }, { version: 3 });
  check('a source read error propagates', false);
} catch (err) { check('a source read error propagates', err.message === 'unreadable fixture'); }
check('v2 source state is restored after an error', same(v2Before, hashes({}, 2)));
check('legacy version 0 still omits glue and version', !('version' in hashes({}, 0)) && !('glue' in hashes({}, 0)));
check('legacy option still selects version 0', same(impactHashes(fixture(), { legacy: true }), hashes({}, 0)));
check('version 1 remains explicit', hashes({}, 1).version === 1);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
