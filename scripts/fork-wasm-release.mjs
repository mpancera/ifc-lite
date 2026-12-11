#!/usr/bin/env node
/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Fork (mpancera/ifc-lite): WASM runtime for Cloudflare Pages.
 *
 * The published @ifc-lite/wasm on npm can lag the upstream sources this fork
 * merges (missing exports and whole payloads), and building the runtime from
 * source on Cloudflare takes longer than its 20-minute build limit. So the
 * workflow .github/workflows/fork-wasm-runtime.yml builds the runtime on
 * GitHub Actions and attaches it to a release tagged `wasm-<key>`, and the
 * Cloudflare build downloads it (scripts/fetch-prebuilt-wasm.mjs calls `fetch`
 * when CF_PAGES=1).
 *
 * The key is a digest of the git object ids of every path in
 * scripts/wasm-build-inputs.txt at HEAD, so a commit that does not touch the
 * Rust side reuses the runtime of an earlier one.
 *
 * Subcommands:
 *   key    print the key
 *   pack   write the built runtime (the git-ignored files under
 *          packages/wasm/pkg*) to the archive path given as argument
 *   fetch  download and unpack the runtime for HEAD; waits for the workflow
 *          while the release does not exist yet (IFCLITE_WASM_WAIT_MINUTES,
 *          default 15)
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readInputList } from './lib/wasm-build-inputs.mjs';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = process.env.IFCLITE_WASM_RELEASE_REPO || 'mpancera/ifc-lite';
const ASSET = 'wasm-runtime.tar.gz';

const git = (...args) => execFileSync('git', args, { cwd: rootDir, encoding: 'utf8' });

export function runtimeKey() {
  const paths = readInputList(rootDir);
  const listing = git('ls-tree', 'HEAD', '--', ...paths);
  for (const path of paths) {
    if (!listing.includes(`\t${path}\n`)) throw new Error(`wasm build input '${path}' is not at HEAD`);
  }
  return createHash('sha256').update(listing).digest('hex').slice(0, 16);
}

function pack(archive) {
  const files = git('ls-files', '--others', '--ignored', '--exclude-standard', '--', 'packages/wasm/pkg*')
    .split('\n').filter(Boolean);
  if (!files.some((f) => f === 'packages/wasm/pkg/ifc-lite_bg.wasm')) {
    throw new Error('packages/wasm/pkg/ifc-lite_bg.wasm is missing: build the runtime first');
  }
  const list = join(mkdtempSync(join(tmpdir(), 'wasm-pack-')), 'files.txt');
  writeFileSync(list, `${files.join('\n')}\n`);
  execFileSync('tar', ['-czf', resolve(archive), '-T', list], { cwd: rootDir, stdio: 'inherit' });
  console.log(`Packed ${files.length} runtime files into ${archive}`);
}

async function fetchRuntime() {
  const key = runtimeKey();
  const url = `https://github.com/${REPO}/releases/download/wasm-${key}/${ASSET}`;
  const deadline = Date.now() + Number(process.env.IFCLITE_WASM_WAIT_MINUTES || 15) * 60_000;
  console.log(`Fetching the WASM runtime wasm-${key} from ${REPO} releases…`);
  for (;;) {
    const response = await fetch(url, { redirect: 'follow' });
    if (response.ok) {
      const dir = mkdtempSync(join(tmpdir(), 'wasm-runtime-'));
      const archive = join(dir, ASSET);
      writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
      execFileSync('tar', ['-xzf', archive], { cwd: rootDir, stdio: 'inherit' });
      rmSync(dir, { recursive: true, force: true });
      console.log('Installed the WASM runtime built by the fork-wasm-runtime workflow.');
      return;
    }
    if (response.status !== 404) throw new Error(`GET ${url}: HTTP ${response.status}`);
    if (Date.now() > deadline) {
      throw new Error(`No release wasm-${key} yet. Check the "Fork WASM runtime" workflow on GitHub, then retry the deployment.`);
    }
    console.log('Release not there yet (the workflow is probably still building); retrying in 30 s…');
    await new Promise((r) => setTimeout(r, 30_000));
  }
}

const command = process.argv[2];
try {
  if (command === 'key') console.log(runtimeKey());
  else if (command === 'pack') pack(process.argv[3] || ASSET);
  else if (command === 'fetch') await fetchRuntime();
  else {
    console.error('usage: fork-wasm-release.mjs key | pack <archive> | fetch');
    process.exit(2);
  }
} catch (error) {
  console.error(`\n${error.message}`);
  process.exit(1);
}
