#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "${1:-all}" in android|windows|all) ;; *) echo "Usage: sh scripts/check-downloads.sh [android|windows|all]" >&2; exit 1 ;; esac

# Compare the actual HTTP bodies to the verified build outputs. Checking the
# version alone won't detect a stale file, an HTML fallback or a truncated APK.
python3 - "${1:-all}" <<'PY'
import base64, hashlib, json, re, subprocess, sys
from pathlib import Path
mode = sys.argv[1]
version = json.loads(Path('package.json').read_text())['version']
public = Path('client/public/download')
if not re.fullmatch(r'\d+\.\d+\.\d+',version):
    raise SystemExit('Invalid application version')

def digest(path, algorithm='sha256'):
    h = hashlib.new(algorithm)
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h

def verify(path, expected=None):
    target = public / path
    if not target.stat().st_size:
        raise SystemExit('Empty download: '+path)
    sha = digest(target).hexdigest()
    if expected is not None and sha != expected:
        raise SystemExit('Local checksum mismatch: '+path)
    # BusyBox wget and sha256sum run inside nginx, without storing a second
    # copy of the large installers or relying on a host port binding.
    result = subprocess.run(['docker','compose','exec','-T','web','sh','-ec',
        'set -o pipefail; wget -Y off -T 45 -q -O - "http://127.0.0.1/download/$1" | sha256sum',
        'sh',path],stdout=subprocess.PIPE,text=True)
    if result.returncode:
        raise SystemExit('Failed to fetch /download/'+path+' inside the running web container')
    if result.stdout.split()[:1] != [sha]:
        raise SystemExit('HTTP checksum mismatch: /download/'+path)
    print('Verified /download/'+path,flush=True)

if mode in ('android','all'):
    name = 'volna-android-version.json'
    data = json.loads((public/name).read_text())
    gradle = Path('android-native/app/build.gradle.kts').read_text()
    code = int(re.search(r'val\s+volnaVersionCode\s*=\s*([\d_]+)',gradle)[1].replace('_',''))
    if (data.get('version_name')!=version or data.get('version_code')!=code
        or data.get('apk_path')!='/download/volna-android.apk'
        or not re.fullmatch('[a-f0-9]{64}',str(data.get('sha256')))):
        raise SystemExit('Android update metadata does not match the current build')
    verify(name)
    verify('volna-android.apk',data['sha256'])
if mode in ('windows','all'):
    name = 'Volna-Setup-'+version+'.exe'
    feed = (public/'windows/latest.yml').read_text()
    values = lambda field: re.findall(r'^\s*(?:-\s+)?'+field+r':\s*(\S+)\s*$',feed,re.M)
    binary = public/'windows'/name
    checksum = base64.b64encode(digest(binary,'sha512').digest()).decode()
    if (values('version')!=[version] or values('url')!=[name] or values('path')!=[name]
        or values('size')!=[str(binary.stat().st_size)] or values('sha512')!=[checksum,checksum]):
        raise SystemExit('Windows update feed does not match the current build')
    verify('windows/latest.yml')
    verify('windows/'+name)
    verify('windows/'+name+'.blockmap')
    verify('volna-windows.exe',digest(binary).hexdigest())
PY
