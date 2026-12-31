import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

test('Windows low-space preflight respects opt-out, stops before the build and preserves files', () => {
  const root = mkdtempSync(join(tmpdir(), 'volna-space-'));
  try {
    for (const dir of ['scripts','bin','client/public/download']) mkdirSync(join(root,dir),{recursive:true});
    for (const file of ['build-windows.sh','check-windows-space.py']) copyFileSync('scripts/'+file,join(root,'scripts',file));
    writeFileSync(join(root,'.env'),'KEEP=secret\n');
    writeFileSync(join(root,'compose.yaml'),'services: {}\n');
    writeFileSync(join(root,'client/public/download/volna-windows.exe'),'previous installer');
    const log=join(root,'calls');
    writeFileSync(join(root,'bin/docker'),'#!/bin/sh\necho "$*" >> "$TEST_LOG"\nif [ "$1" = info ]; then printf "%s\\n" "$TEST_ROOT"; fi\n',{mode:0o755});
    const env={...process.env,PATH:join(root,'bin')+':'+process.env.PATH,TEST_LOG:log,TEST_ROOT:root,VOLNA_AUTO_PRUNE:'0',WINDOWS_BUILD_MIN_FREE_MB:'2147483647'};
    const result=spawnSync('sh',['scripts/build-windows.sh'],{cwd:root,env,encoding:'utf8'});
    assert.equal(result.status,1,result.stderr);
    assert.match(result.stderr,/Недостаточно места/);
    assert.match(result.stdout,/VOLNA_AUTO_PRUNE=0/);
    assert.doesNotMatch(readFileSync(log,'utf8'),/compose|prune|run|build/);
    assert.equal(readFileSync(join(root,'.env'),'utf8'),'KEEP=secret\n');
    assert.equal(readFileSync(join(root,'client/public/download/volna-windows.exe'),'utf8'),'previous installer');
    const invalid=spawnSync('python3',['scripts/check-windows-space.py'],{cwd:root,env:{...env,WINDOWS_BUILD_MIN_FREE_MB:'invalid'},encoding:'utf8'});
    assert.equal(invalid.status,1);
    assert.match(invalid.stderr,/must be an integer/);
    assert.equal(readFileSync(log,'utf8').trim(),'info --format {{.DockerRootDir}}');
    writeFileSync(log, '');
    const auto = {...env, DOCKER_HOST:'unix:///var/run/docker.sock', DOCKER_CONTEXT:'', BUILDX_BUILDER:''};
    delete auto.VOLNA_AUTO_PRUNE;
    const retry = spawnSync('sh',['scripts/build-windows.sh'],{cwd:root,env:auto,encoding:'utf8'});
    assert.equal(retry.status,1,retry.stderr);
    assert.match(retry.stderr,/Недостаточно места/);
    assert.deepEqual(readFileSync(log,'utf8').trim().split('\n'),[
      'info --format {{.DockerRootDir}}','builder prune -af'
    ]);
    assert.equal(readFileSync(join(root,'.env'),'utf8'),'KEEP=secret\n');
    assert.equal(readFileSync(join(root,'client/public/download/volna-windows.exe'),'utf8'),'previous installer');
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('build cache cleanup only targets low local Docker filesystems', () => {
  const result = spawnSync('python3', ['tests/test_build_space.py'], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr || result.error?.message);
});

test('the installer and each build check disk space before writing or building', () => {
  for (const [file, step] of [
    ['install-source.py', "source/'scripts/backup.sh'"],
    ['build-android.sh', 'compose run --build --rm android-builder'],
    ['build-windows.sh', 'compose run --build --rm windows-builder'],
    ['update.sh', 'compose build server web transcription']
  ]) {
    const source = readFileSync('scripts/' + file, 'utf8');
    const check = source.indexOf('scripts/check-windows-space.py');
    assert.ok(check >= 0 && check < source.indexOf(step), file);
  }
});
