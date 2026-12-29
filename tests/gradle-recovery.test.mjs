import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

const builder = resolve('client/scripts/docker-android-build.sh');
const hash = 'abc01234'.repeat(4);
const other = 'd'.repeat(32);
const diagnostic = dir => 'Could not read workspace metadata from ' + dir + '/metadata.bin';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'volna-gradle-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const home = join(root, 'gradle home');
  const version = join(home, 'caches/8.14.3');
  const transforms = join(version, 'transforms');
  const broken = join(transforms, hash);
  const healthy = join(transforms, other);
  const message = diagnostic(broken);
  const corrupt = [17, '   > ' + message + '\nCaused by: java.io.UncheckedIOException: ' + message + '\nCaused by: java.io.EOFException'];
  const output = join(root, 'out/Volna-debug.apk');
  const file = (path, data = 'cached', mode = 0o644) => {
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, data, {mode});
  };
  const command = (path, text) => file(join(root, path), '#!/bin/sh\nset -eu\n' + text + '\n', 0o755);
  for (const path of ['sdk/platforms/android-36/android.jar', 'sdk/licenses/android-sdk-license']) file(join(root, path));
  for (const path of ['sdk/cmdline-tools/latest/bin/sdkmanager', 'sdk/platform-tools/adb', 'bin/curl']) command(path, 'exit 96');
  for (const name of ['prepare-expressions', 'prepare-animated-emojis', 'check-apk-version']) file(join(root, 'scripts', name + '.py'), '');
  file(join(root, 'scripts/sms-app-hash.py'), 'print("AbCdEfGhIjK")');
  command('sdk/build-tools/36.0.0/aapt2', `for p in INTERNET ACCESS_NETWORK_STATE USE_FULL_SCREEN_INTENT; do echo "uses-permission: name='android.permission.$p'"; done`);
  command('bin/unzip', 'echo assets/emoji/TelegramEmoji.ttf assets/animated-emoji/manifest.json assets/emoji/catalog.json');
  command('bin/gradle', `
echo "$*" >> calls
n=$(wc -l < calls)
test -f "step-$n" || exit 98
cat "step-$n" >&2
code=$(cat "status-$n")
if [ "$code" = 0 ]; then
  mkdir -p app/build/outputs/apk/debug
  echo apk >app/build/outputs/apk/debug/app-debug.apk
fi
exit "$code"`);
  file(join(broken, 'metadata.bin'), 'truncated');
  file(join(broken, 'transformed/classes.jar'), 'preserve');
  file(join(healthy, 'metadata.bin'), 'healthy');
  file(join(root, 'android-home/debug.keystore'), 'original');
  function run(mode, ...steps) {
    steps.forEach(([code, message = ''], i) => {
      file(join(root, 'step-' + (i + 1)), message + '\n');
      file(join(root, 'status-' + (i + 1)), String(code));
    });
    const result = spawnSync('sh', [builder], {cwd: root, encoding: 'utf8', env: {
      PATH: join(root, 'bin') + ':' + process.env.PATH, HOME: root, TMPDIR: join(root, 'tmp'),
      ANDROID_HOME: join(root, 'sdk'), ANDROID_DOWNLOAD_CACHE: join(root, 'downloads'),
      ANDROID_OUTPUT_DIR: join(root, 'out'), ANDROID_BUILD_OFFLINE: mode, GRADLE_USER_HOME: home,
    }});
    const calls = readFileSync(join(root, 'calls'), 'utf8').trim().split('\n');
    for (const args of calls) assert.match(args, /^(--offline )?--no-daemon --stacktrace :app:testDebugUnitTest :app:assembleDebug$/);
    assert.equal(readFileSync(join(root, 'android-home/debug.keystore'), 'utf8'), 'original');
    assert.equal(existsSync(output), result.status === 0);
    const quarantines = readdirSync(version).filter(s => s.startsWith('volna-quarantine-'));
    return {...result, offline: calls.map(s => s.startsWith('--offline')), quarantines};
  }
  return {run, broken, healthy, version, corrupt, root};
}

for (const mode of ['auto', '0', '1']) {
  test('Android isolates one corrupt Gradle transform and retries in mode ' + mode, t => {
    const {run, broken, healthy, version, corrupt} = fixture(t);
    const result = run(mode, corrupt, [0]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.offline, [mode !== '0', mode !== '0']);
    assert.equal(result.quarantines.length, 1);
    const saved = join(version, result.quarantines[0], hash);
    assert.equal(readFileSync(join(saved, 'metadata.bin'), 'utf8'), 'truncated');
    assert.equal(readFileSync(join(saved, 'transformed/classes.jar'), 'utf8'), 'preserve');
    assert.equal(existsSync(broken), false);
    assert.equal(readFileSync(join(healthy, 'metadata.bin'), 'utf8'), 'healthy');
  });
}

test('auto mode allows a missing dependency fallback and one online recovery, preserving the final error', t => {
  const {run, healthy, corrupt} = fixture(t);
  const result = run('auto', [2, 'No cached version available for offline mode'], corrupt, [23, diagnostic(healthy)]);
  assert.equal(result.status, 23);
  assert.deepEqual(result.offline, [true, false, false]);
  assert.equal(result.quarantines.length, 1);
  assert.equal(readFileSync(join(healthy, 'metadata.bin'), 'utf8'), 'healthy');
});

for (const mode of ['1', 'auto', '0']) {
  test('Other Gradle failures retain their status without a retry in mode ' + mode, t => {
    const {run, broken} = fixture(t);
    const result = run(mode, [41, 'Compilation error accessing ' + broken + '/metadata.bin']);
    assert.equal(result.status, 41);
    assert.deepEqual(result.offline, [mode !== '0']);
    assert.deepEqual(result.quarantines, []);
    assert.match(result.stdout + result.stderr, /Compilation error/);
  });
}

test('Ambiguous Gradle diagnostics leave both transforms untouched', t => {
  const {run, broken, healthy} = fixture(t);
  const result = run('auto', [37, diagnostic(broken) + '\n' + diagnostic(healthy)]);
  assert.equal(result.status, 37);
  assert.deepEqual(result.offline, [true]);
  assert.deepEqual(result.quarantines, []);
  assert.ok(existsSync(broken) && existsSync(healthy));
});

test('Gradle diagnostics cannot follow a redirected transform', t => {
  const {run, broken, healthy, root} = fixture(t);
  const redirected = join(root, 'redirected');
  mkdirSync(redirected);
  rmSync(broken, {recursive: true});
  symlinkSync(redirected, broken);
  const result = run('1', [35, diagnostic(broken)]);
  assert.equal(result.status, 35);
  assert.deepEqual(result.offline, [true]);
  assert.deepEqual(result.quarantines, []);
  assert.ok(existsSync(broken) && existsSync(healthy));
});

test('Gradle diagnostics cannot follow redirected workspace metadata', t => {
  const {run, broken, healthy} = fixture(t);
  const metadata = join(broken, 'metadata.bin');
  rmSync(metadata);
  symlinkSync(join(healthy, 'metadata.bin'), metadata);
  const result = run('0', [36, diagnostic(broken)]);
  assert.equal(result.status, 36);
  assert.deepEqual(result.offline, [false]);
  assert.deepEqual(result.quarantines, []);
  assert.equal(readFileSync(metadata, 'utf8'), 'healthy');
});

test('Gradle metadata outside the exact transforms directory is ignored', t => {
  const {run, healthy, version} = fixture(t);
  const result = run('auto', [39, diagnostic(version + '/transforms/../transforms/' + other)]);
  assert.equal(result.status, 39);
  assert.deepEqual(result.offline, [true]);
  assert.deepEqual(result.quarantines, []);
  assert.ok(existsSync(healthy));
});
