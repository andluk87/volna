#!/usr/bin/env python3
"""Bundle tracked sources from the checkout into a one-command Linux VPS update."""
import hashlib
import io
from pathlib import Path
import subprocess
from runpy import run_path
import sys
import tarfile

root = Path(__file__).resolve().parents[1]
installer = root / 'scripts/install-source.py'
checks = run_path(str(installer))
version = checks['check_version'](root)
output = Path(sys.argv[1]) if len(sys.argv)>1 else root/('volna-'+version+'.run')
names = subprocess.check_output(['git','ls-files','-z'],cwd=root).decode().split('\0')
def source_permissions(info):
    info.mode = 0o755 if info.mode & 0o111 else 0o644
    info.uid = info.gid = 0
    info.uname = info.gname = ''
    return info

content = io.BytesIO()
with tarfile.open(mode='w:gz',fileobj=content,compresslevel=5,dereference=True) as archive:
    for name in names:
        if not name:
            continue
        path = root/name
        if path.resolve()!=path or not path.is_file() or not checks['source_path'](Path(name)):
            raise SystemExit('Refusing to include a local or non-source file: '+name)
        archive.add(path,arcname=name,recursive=False,filter=source_permissions)
data=content.getvalue()
digest=hashlib.sha256(data).hexdigest()
header='#!/bin/sh\nexec python3 - "$0" "$@" <<\'VOLNA_INSTALLER\'\n'
header+=installer.read_text()
header+=f"\nmain(sys.argv[1],'{digest}',sys.argv[2:])\nVOLNA_INSTALLER\n"
output.write_bytes(header.encode()+data)
print('Packaged',version,output)
