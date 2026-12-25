/*
 * Makes public/dds/solver.wasm from the build of DDS in @bridge-tools/dd.
 *
 * That build has one way of asking: every card the player on lead could play,
 * each worked out in full. The box of tricks needs only the best of them,
 * which DDS finds in less than half the time. So the three settings the build
 * fixed (target, solutions, mode) are read instead from the end of the answer
 * buffer, where src/engine/dds.ts puts them, and the whole is run through
 * Binaryen's optimiser. The solving itself is untouched.
 *
 *   npm i --no-save wabt@1.0.39 binaryen@134.0.0 && node tools/solver-wasm.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const from = path.join(root, 'node_modules/@bridge-tools/dd/wasm/compiled.wasm');
const to = path.join(root, 'public/dds/solver.wasm');
const features = { bulk_memory: true, exceptions: true };

require('wabt')().then((wabt) => {
  const read = wabt.readWasm(fs.readFileSync(from), { readDebugNames: true, ...features });
  read.applyNames();
  const t = read.toText({ foldExprs: false, inlineExport: false }).split('\n');
  const start = t.findIndex((l) => l.includes('(func (;18;)')); // dds_solve_board
  const call = t.findIndex((l, i) => i > start && /^\s+call 761$/.test(l)); // SolveBoardPBN(deal, target, solutions, mode, answer, thread)
  ['40', '38', '37', '36', '42', '38'].forEach((n, i) => {
    if (t[call - 6 + i].trim() !== `local.get ${n}`) throw new Error('Not the build this was written for');
  });
  [156, 160, 164].forEach((offset, i) => { t[call - 5 + i] = `    local.get 9\n    i32.load offset=${offset}`; });
  const made = wabt.parseWat('solver.wat', t.join('\n'), features);
  made.resolveNames();
  made.validate();
  fs.writeFileSync(to, Buffer.from(made.toBinary({}).buffer));
  execFileSync(path.join(root, 'node_modules/.bin/wasm-opt'), [to, '-O4', '--enable-bulk-memory', '--enable-sign-ext',
    '--enable-mutable-globals', '--enable-nontrapping-float-to-int', '-o', to]);
  console.log(`${path.relative(root, to)}: ${fs.statSync(to).size} bytes`);
});
