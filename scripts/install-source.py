"""Install a verified Volna source bundle on the existing Linux build host."""
import hashlib
import io
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

def check_version(source):
    version = json.loads((source / 'package.json').read_text())['version']
    gradle = (source / 'android-native/app/build.gradle.kts').read_text()
    if (not re.fullmatch(r'0[.]12[.][0-9]+', version)
            or version != json.loads((source / 'client/package.json').read_text())['version']
            or re.findall(r'^val\s+volnaVersionName\s*=\s*"([^"]+)"', gradle, re.M) != [version]):
        raise SystemExit('Версии Android, Windows и сервера не совпадают.')
    return version


def source_path(path):
    return (path.parts and not path.is_absolute() and '..' not in path.parts
            and path.parts[0] not in {'.git', 'artifacts', 'backups', 'data', 'work'}
            and not {'.git', 'node_modules', 'dist', 'release'}.intersection(path.parts)
            and path.parts[:3] != ('client', 'public', 'download')
            and (not path.name.startswith('.env.') or path.name == '.env.example')
            and path.name not in {'.env', 'local.properties', 'config.json', 'electron-builder.windows.json'}
            and path.suffix.lower() not in {'.db', '.db-wal', '.db-shm', '.keystore', '.jks', '.pem', '.key', '.apk', '.exe', '.blockmap', '.run'})


def unpack(bundle, digest, target):
    with open(bundle, 'rb') as f:
        for line in f:
            if line == b'VOLNA_INSTALLER\n':
                break
        data = f.read()
    if not data or hashlib.sha256(data).hexdigest() != digest:
        raise SystemExit('Архив повреждён. Рабочие файлы не менялись.')
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
        for member in archive:
            path = Path(member.name)
            if not member.isfile() or not source_path(path):
                raise SystemExit('Недопустимый путь в архиве.')
            dest = target / path
            dest.parent.mkdir(parents=True,exist_ok=True)
            with archive.extractfile(member) as content, dest.open('xb') as output:
                shutil.copyfileobj(content,output)
            dest.chmod(0o755 if member.mode & 0o111 else 0o644)
    return check_version(target)

def check_android_key(root):
    # The Android builder uses this directory as ANDROID_USER_HOME.
    key = root / 'artifacts/android-home/debug.keystore'
    previous = ('client/public/download/volna-android.apk',
                'client/public/download/volna-android-version.json',
                'artifacts/Volna-debug.apk', 'artifacts/Volna-sms-app-hash.txt')
    if any((root / p).exists() for p in previous) and not (key.is_file() and key.stat().st_size):
        raise SystemExit('Нет прежнего ключа Android. Восстановите artifacts/android-home из резервной копии.')


def install(source, version, all_clients):
    root = Path.cwd()
    if not all((root/p).is_file() for p in ('.env','compose.yaml','package.json')):
        raise SystemExit('Запустите обновление в каталоге действующего проекта с .env и compose.yaml.')
    current = json.loads((root / 'package.json').read_text())['version']
    if not re.fullmatch(r'0[.]12[.][0-9]+', current) or int(current.split('.')[-1]) > int(version.split('.')[-1]):
        raise SystemExit('Пакет предназначен для обновления Волны 0.12.x без понижения версии.')
    if all_clients:
        check_android_key(root)
    os.environ.setdefault('VOLNA_BUILD_NETWORK','host')
    if os.environ['VOLNA_BUILD_NETWORK'] not in ('default','host'):
        raise SystemExit('VOLNA_BUILD_NETWORK должен быть host или default.')
    # This internal flag is only set by build-clients.sh for its individual steps.
    os.environ.pop('VOLNA_BUILD_PUBLISH_ONLY', None)
    files = [path.relative_to(source) for path in source.rglob('*') if path.is_file()]
    for rel in files:
        dest = root/rel
        if dest.resolve() != dest:
            raise SystemExit('Путь исходников содержит символическую ссылку: '+str(rel))
    check = subprocess.run(['python3',str(source/'scripts/check-windows-space.py')])
    if check.returncode:
        raise SystemExit('Обновление остановлено до резервного копирования и замены исходников.')
    subprocess.run(['docker','compose','--profile','build','config','--quiet'],check=True)
    # The existing compose project owns the database and signing identity.
    subprocess.run(['sh',str(source/'scripts/backup.sh')],check=True)
    backups = root/'backups'
    backups.mkdir(exist_ok=True)
    previous = Path(tempfile.mkdtemp(prefix='source-before-'+version+'-', dir=backups))
    print('Резервная копия исходников:', previous, flush=True)
    shutil.copy2(root/'.env', previous/'.env')
    android = Path('android-native/app/src')
    # Keep replaced sources and remove obsolete Kotlin files from the build.
    for rel in files:
        dest = root/rel
        if android not in rel.parents and dest.is_file():
            (previous/rel).parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(dest,previous/rel)
    if (root/android).is_dir():
        (previous/android).parent.mkdir(parents=True,exist_ok=True)
        shutil.move(str(root/android),str(previous/android))
    for rel in files:
        dest = root/rel
        dest.parent.mkdir(parents=True,exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=dest.parent,delete=False) as temp:
            with (source/rel).open('rb') as f:
                shutil.copyfileobj(f,temp)
        shutil.copymode(source/rel,temp.name)
        os.replace(temp.name,dest)
    build = 'scripts/build-clients.sh' if all_clients else 'scripts/build-windows.sh'
    print('Сборка Android и Windows' if all_clients else 'Сборка Windows', version, flush=True)
    subprocess.run(['sh',build],check=True)

def main(bundle,digest,args):
    if args not in ([], ['--check'], ['--all']):
        raise SystemExit('Без параметров — Windows. --check проверяет пакет. --all собирает Android и Windows.')
    with tempfile.TemporaryDirectory(prefix='volna-source-') as name:
        source=Path(name)
        version=unpack(bundle,digest,source)
        if args == ['--check']:
            print('Проверено содержимое пакета Волны',version)
            return
        install(source,version,all_clients=args == ['--all'])
