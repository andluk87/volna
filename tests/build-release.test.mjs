import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,readdirSync,statSync,symlinkSync} from 'node:fs';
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
 const env={PATH:join(cwd,'bin')+':'+process.env.PATH,HOME:cwd,LC_ALL:'C.UTF-8'};
 const run=(cmd,args=[])=>spawnSync(cmd,args,{cwd,encoding:'utf8',env});
 return {cwd,file,run};
}

test('published downloads must match exact release metadata and HTTP file digests',t=>{
 const {cwd,file,run}=fixture(t),current='0.12.113',name='Volna-Setup-'+current+'.exe';
 const sha=(value,algorithm='sha256',format='hex')=>createHash(algorithm).update(value).digest(format);
 const release=()=>run('sh',['scripts/check-downloads.sh','all']);
 file('scripts/check-downloads.sh',readFileSync('scripts/check-downloads.sh'));
 file('bin/docker',`#!/bin/sh
for path do :; done
if [ "$path" = "$(cat override)" ]; then printf stale | sha256sum
else sha256sum "client/public/download/$path"; fi
`,0o755);
 file('package.json',JSON.stringify({version:current}));
 file('android-native/app/build.gradle.kts','val volnaVersionCode = 12_113');
 const download=(p,content)=>file('client/public/download/'+p,content);
 const android={version_name:current,version_code:12113,apk_path:'/download/volna-android.apk',sha256:sha('apk')};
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
 download('volna-android-version.json',JSON.stringify({...android,version_code:12112}));
 assert.match(release().stderr,/Android update metadata/);
 download('windows/latest.yml',feed);
 const win=run('sh',['scripts/check-downloads.sh','windows']);
 assert.equal(win.status,0,win.stderr);
 assert.equal(win.stdout.match(/Verified \/download/g)?.length,4);
 assert.doesNotMatch(win.stdout,/android/);
 assert.notEqual(run('sh',['scripts/check-downloads.sh','unknown']).status,0);
});

function installerFixture(t,spaceCheck=''){
 const {cwd,file,run}=fixture(t);
 for(const path of ['scripts/install-source.py','scripts/package-update.py'])file(path,readFileSync(resolve(root,path)));
 const release='{"version":"0.12.113"}',old='{"version":"0.12.112"}';
 const settings='VITE_API_URL=https://test.example.org\nPRESERVE=yes\n';
 file('package.json',release);
 file('client/package.json',release);
 file('compose.yaml','services: {}\n');
 file('android-native/app/build.gradle.kts','val volnaVersionName = "0.12.113"');
 file('android-native/app/src/New.kt','updated');
 file('scripts/backup.sh','echo backup >> order\n');
 file('scripts/build-windows.sh','echo "windows:$VOLNA_BUILD_NETWORK" >> order\n');
 file('scripts/build-clients.sh','echo "both:$VOLNA_BUILD_NETWORK" >> order\n');
 file('scripts/check-windows-space.py',spaceCheck);
 assert.equal(run('git',['init','-q']).status,0);
 assert.equal(run('git',['add','.']).status,0);
 const pack=()=>run('python3',['scripts/package-update.py','bundle.run']);
 const packaged=pack();
 assert.equal(packaged.status,0,packaged.stderr);
 file('package.json',old);
 file('.env',settings,0o600);
 file('bin/docker','#!/bin/sh\necho "$*" >> docker-calls\n',0o755);
 file('client/public/download/volna-android.apk','previous');
 file('android-native/app/src/Obsolete.kt','old');
 const update=(...args)=>run('sh',['bundle.run',...args]);
 const read=path=>readFileSync(join(cwd,path),'utf8');
 const untouched=()=>{
  assert.equal(read('.env'),settings);
  assert.equal(read('client/public/download/volna-android.apk'),'previous');
  assert.equal(read('android-native/app/src/Obsolete.kt'),'old');
  for(const name of ['order','docker-calls','backups'])assert.equal(existsSync(join(cwd,name)),false,name);
 };
 return {cwd,file,read,run,pack,update,untouched,settings,old,release};
}

test('Windows is the default even when the previous APK exists without an Android key',t=>{
 const {cwd,update,read,old,release,settings}=installerFixture(t);
 const result=update();
 assert.equal(result.status,0,result.stderr);
 assert.equal(read('order'),'backup\nwindows:host\n');
 assert.equal(read('package.json'),release);
 assert.equal(read('android-native/app/src/New.kt'),'updated');
 assert.equal(existsSync(join(cwd,'android-native/app/src/Obsolete.kt')),false);
 assert.equal(read('client/public/download/volna-android.apk'),'previous');
 assert.equal(read('.env'),settings);
 assert.equal(statSync(join(cwd,'.env')).mode&0o777,0o600);
 const backups=readdirSync(join(cwd,'backups'));
 assert.equal(backups.length,1);
 const backup=join('backups',backups[0]);
 assert.equal(read(join(backup,'.env')),settings);
 assert.equal(read(join(backup,'package.json')),old);
 assert.equal(read(join(backup,'android-native/app/src/Obsolete.kt')),'old');
});

test('--all checks the old Android signing key before any side effects and runs both clients once',t=>{
 const {file,read,update,untouched,settings}=installerFixture(t);
 const key='artifacts/android-home/debug.keystore';
 assert.match(update('--all').stderr,/ключа Android/);
 file(key,'');
 file('artifacts/android-home/saved/debug.keystore','unused backup');
 assert.match(update('--all').stderr,/ключа Android/);
 untouched();
 file(key,'original');
 const result=update('--all');
 assert.equal(result.status,0,result.stderr);
 assert.equal(read('order'),'backup\nboth:host\n');
 assert.equal(read(key),'original');
 assert.equal(read('.env'),settings);
});

test('--all runs the bundled disk check against a previous installation before replacing anything',t=>{
 const script='scripts/check-windows-space.py';
 const {cwd,file,read,old,untouched}=installerFixture(t,readFileSync(resolve(root,script)));
 file('artifacts/android-home/debug.keystore','original');
 file(script,'raise SystemExit("obsolete disk check")\n');
 file('bin/docker',`#!/bin/sh
echo "$*" >> build-space-log
case "$1" in
 info) pwd ;;
 context) echo unix:///var/run/docker.sock ;;
 builder) test "$*" = "builder prune -af" ;;
 *) exit 99 ;;
esac
`,0o755);
 const result=spawnSync('sh',['bundle.run','--all'],{cwd,encoding:'utf8',env:{
  PATH:join(cwd,'bin')+':'+process.env.PATH,HOME:cwd,LC_ALL:'C.UTF-8',WINDOWS_BUILD_MIN_FREE_MB:'2147483647'
 }});
 assert.equal(result.status,1,result.stderr);
 assert.match(result.stderr,/Недостаточно места/);
 assert.doesNotMatch(result.stderr,/Traceback|obsolete/);
 assert.deepEqual(read('build-space-log').trim().split('\n'),[
  'info --format {{.DockerRootDir}}','context inspect --format {{.Endpoints.docker.Host}}','builder prune -af'
 ]);
 assert.equal(read('artifacts/android-home/debug.keystore'),'original');
 assert.equal(read('package.json'),old);
 assert.equal(read(script),'raise SystemExit("obsolete disk check")\n');
 untouched();
});

test('check, invalid arguments, damaged payload, downgrade and redirected paths never touch installed files',t=>{
 const {cwd,update,run,file,read,untouched,old}=installerFixture(t);
 const checked=update('--check');
 assert.equal(checked.status,0,checked.stderr);
 assert.match(checked.stdout,/0\.12\.113/);
 for(const args of [['--all','--check'],['--unknown']])assert.notEqual(update(...args).status,0);
 const corrupt=readFileSync(join(cwd,'bundle.run'));corrupt[corrupt.length-1]^=1;
 file('bad.run',corrupt);
 assert.match(run('sh',['bad.run']).stderr,/повреждён/);
 assert.equal(read('package.json'),old);
 file('package.json','{"version":"0.12.114"}');
 assert.match(update().stderr,/понижения/);
 file('package.json',old);
 rmSync(join(cwd,'client/package.json'));
 symlinkSync(join(cwd,'.env'),join(cwd,'client/package.json'));
 assert.match(update().stderr,/символическую ссылку/);
 untouched();
});

test('source packager rejects mismatched versions, tracked installers and local secrets',t=>{
 const {file,run,pack,release}=installerFixture(t);
 assert.match(pack().stderr,/не совпадают/);
 file('package.json',release);
 for(const path of ['Volna-Setup-0.12.113.exe','.env','debug.keystore','client/public/download/volna-android.apk']){
  file(path,'not for distribution');
  assert.equal(run('git',['add','--',path]).status,0);
  assert.match(pack().stderr,/Refusing to include/);
  assert.equal(run('git',['rm','--cached','--',path]).status,0);
 }
});
