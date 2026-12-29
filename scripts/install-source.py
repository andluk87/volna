"""Install a verified Volna source bundle on the existing Linux build host."""
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

def check_version(source):
    version = json.loads((source / 'package.json').read_text())['version']
    if (version != json.loads((source / 'client/package.json').read_text())['version']
            or f'volnaVersionName = "{version}"' not in (source/'android-native/app/build.gradle.kts').read_text()):
        raise SystemExit('Версии Android, Windows и сервера не совпадают.')
    return version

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
            if (not member.isfile() or path.is_absolute() or '..' in path.parts
                    or path.parts[0] in {'.git','.env','artifacts','backups','data'}
                    or path.parts[:3] == ('client','public','download')):
                raise SystemExit('Недопустимый путь в архиве.')
            dest = target / path
            dest.parent.mkdir(parents=True,exist_ok=True)
            with archive.extractfile(member) as content, dest.open('xb') as output:
                shutil.copyfileobj(content,output)
            dest.chmod(0o755 if member.mode & 0o111 else 0o644)
    return check_version(target)

def install(source, version):
    root = Path.cwd()
    if not all((root/p).is_file() for p in ('.env','compose.yaml','package.json')):
        raise SystemExit('Запустите обновление в каталоге действующего проекта с .env и compose.yaml.')
    current = json.loads((root / 'package.json').read_text())['version']
    if not current.startswith('0.12.') or tuple(map(int,current.split('.'))) > tuple(map(int,version.split('.'))):
        raise SystemExit('Пакет предназначен для обновления Волны 0.12.x без понижения версии.')
    home = root / 'artifacts/android-home'
    if ((root/'client/public/download/volna-android.apk').exists() or (root/'artifacts/Volna-debug.apk').exists()) and not any(
            key.is_file() and key.stat().st_size for key in home.rglob('debug.keystore')):
        raise SystemExit('Нет прежнего ключа Android. Восстановите artifacts/android-home из резервной копии.')
    os.environ.setdefault('VOLNA_BUILD_NETWORK','host')
    if os.environ['VOLNA_BUILD_NETWORK'] not in ('default','host'):
        raise SystemExit('VOLNA_BUILD_NETWORK должен быть host или default.')
    subprocess.run(['python3',str(source/'scripts/check-windows-space.py')],check=True)
    subprocess.run(['docker','compose','--profile','build','config','--quiet'],check=True)
    # The existing compose project owns the database and signing identity.
    subprocess.run(['sh',str(source/'scripts/backup.sh')],check=True)
    backups = root/'backups'
    backups.mkdir(exist_ok=True)
    previous = Path(tempfile.mkdtemp(prefix='source-before-'+version+'-', dir=backups))
    print('Резервная копия исходников:', previous, flush=True)
    shutil.copy2(root/'.env', previous/'.env')
    android = Path('android-native/app/src')
    files = [path.relative_to(source) for path in source.rglob('*') if path.is_file()]
    # Keep replaced sources and remove obsolete Kotlin files from the build.
    for rel in files:
        dest = root/rel
        if dest.resolve()!=dest:
            raise SystemExit('Путь исходников содержит символическую ссылку: '+str(rel))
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
    print('Сборка APK и EXE, версия',version,flush=True)
    subprocess.run(['sh','scripts/build-clients.sh'],check=True)

def main(bundle,digest,args):
    if args not in ([],['--check']):
        raise SystemExit('Допустимый параметр проверки без установки: --check')
    with tempfile.TemporaryDirectory(prefix='volna-source-') as name:
        source=Path(name)
        version=unpack(bundle,digest,source)
        if args:
            print('Проверено содержимое пакета Волны',version)
            return
        install(source,version)
