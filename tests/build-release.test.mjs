import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=process.cwd();
function fixture(t){
 const cwd=mkdtempSync(join(tmpdir(),'volna-update-'));
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 const file=(path,content,mode=0o644)=>{
  mkdirSync(dirname(join(cwd,path)),{recursive:true});
  writeFileSync(join(cwd,path),content,{mode});
 };
 const run=(cmd,args=[])=>spawnSync(cmd,args,{cwd,encoding:'utf8',env:{...process.env,PATH:join(cwd,'bin')+':'+process.env.PATH}});
 return {cwd,file,run};
}

test('published downloads must match exact release metadata and HTTP file digests',t=>{
 const {cwd,file,run}=fixture(t),current='0.12.108',name='Volna-Setup-'+current+'.exe';
 const sha=(value,algorithm='sha256',format='hex')=>createHash(algorithm).update(value).digest(format);
 const release=()=>run('sh',['scripts/check-downloads.sh','all']);
 file('scripts/check-downloads.sh',readFileSync('scripts/check-downloads.sh'));
 file('bin/docker',`#!/bin/sh
for path do :; done
if [ "$path" = "$(cat override)" ]; then printf stale | sha256sum
else sha256sum "client/public/download/$path"; fi
`,0o755);
 file('package.json',JSON.stringify({version:current}));
 file('android-native/app/build.gradle.kts','val volnaVersionCode = 12_108');
 const download=(p,content)=>file('client/public/download/'+p,content);
 const android={version_name:current,version_code:12108,apk_path:'/download/volna-android.apk',sha256:sha('apk')};
 download('volna-android.apk','apk');
 download('volna-android-version.json',JSON.stringify(android));
 const feed=`version: ${current}
files:
  - url: ${name}
    sha512: ${sha('exe','sha512','base64')}
    size: 3
path: ${name}
sha512: ${sha('exe','sha512','base64')}
`;
 download('windows/latest.yml',feed);
 download('volna-windows.exe','exe');
 download('windows/'+name,'exe');
 download('windows/'+name+'.blockmap','map');
 file('override','');
 const ok=release();
 assert.equal(ok.status,0,ok.stderr);
 assert.equal(ok.stdout.match(/Verified \/download/g)?.length,6);
 for(const path of ['volna-android.apk','volna-android-version.json','volna-windows.exe','windows/'+name,'windows/'+name+'.blockmap','windows/latest.yml']){
  file('override',path);
  assert.match(release().stderr,/HTTP checksum mismatch/);
 }
 file('override','');
 download('windows/latest.yml',feed.replace(current,current+'1'));
 assert.match(release().stderr,/Windows update feed/);
 download('volna-android-version.json',JSON.stringify({...android,version_code:12107}));
 assert.match(release().stderr,/Android update metadata/);
});

test('one-command source upgrade verifies payload before changing files and keeps the existing signing identity',t=>{
 const {cwd,file,run}=fixture(t);
 for(const path of ['scripts/install-source.py','scripts/package-update.py'])file(path,readFileSync(resolve(root,path)));
 const release='{"version":"0.12.108"}';
 file('package.json',release);file('client/package.json',release);
 file('compose.yaml','services: {}\n');
 file('android-native/app/build.gradle.kts','val volnaVersionName = "0.12.108"');
 file('android-native/app/src/New.kt','updated');
 file('scripts/backup.sh','echo backup >> order\n');
 file('scripts/build-clients.sh','echo "$VOLNA_BUILD_NETWORK" >> order\n');
 file('scripts/check-windows-space.py','');
 assert.equal(run('git',['init','-q']).status,0);
 assert.equal(run('git',['add','.']).status,0);
 const packaged=run('python3',['scripts/package-update.py','bundle.run']);
 assert.equal(packaged.status,0,packaged.stderr);
 const check=run('sh',['bundle.run','--check']);
 assert.equal(check.status,0,check.stderr);
 const corrupt=readFileSync(join(cwd,'bundle.run'));corrupt[corrupt.length-1]^=1;
 file('bad.run',corrupt);
 assert.notEqual(run('sh',['bad.run','--check']).status,0);
 file('package.json','{"version":"0.12.107"}');
 file('.env','VITE_API_URL=https://test.example.org\n');
 file('bin/docker','#!/bin/sh\nexit 0\n',0o755);
 file('artifacts/Volna-debug.apk','previous');
 file('android-native/app/src/Obsolete.kt','old');
 const update=()=>run('sh',['bundle.run']);
 assert.match(update().stderr,/ключа Android/);
 file('artifacts/android-home/debug.keystore','original');
 const result=update();
 assert.equal(result.status,0,result.stderr);
 const read=path=>readFileSync(join(cwd,path),'utf8');
 assert.equal(read('order'),'backup\nhost\n');
 assert.equal(read('artifacts/android-home/debug.keystore'),'original');
 assert.equal(read('.env'),'VITE_API_URL=https://test.example.org\n');
 assert.equal(read('package.json'),release);
 assert.equal(read('android-native/app/src/New.kt'),'updated');
 assert.throws(()=>read('android-native/app/src/Obsolete.kt'),{code:'ENOENT'});
});
