#!/usr/bin/env python3
"""Check build filesystems and reclaim unused local Docker build cache on demand."""
import os
from pathlib import Path
import subprocess
import sys


def docker_value(*args):
    result = subprocess.run(['docker', *args], text=True, capture_output=True, timeout=15)
    if result.returncode:
        raise RuntimeError('Не удалось проверить Docker. Проверьте доступ к локальному демону.')
    return result.stdout.strip()


def measure(docker_root, minimum):
    paths = [Path.cwd(), Path.cwd() / 'artifacts']
    storage = [Path('/var/lib/containerd')]
    if docker_root:
        storage.append(Path(docker_root))

    # A project path often names the same filesystem as Docker. Keep both roles
    # even when reporting the free space only once per device.
    devices = {}
    docker_devices = set()
    for location in paths + storage:
        if location.is_dir():
            device = location.stat().st_dev
            devices.setdefault(device, location)
            if location in storage:
                docker_devices.add(device)

    short = {}
    for device, location in devices.items():
        stat = os.statvfs(location)
        free = stat.f_bavail * stat.f_frsize // (1024 * 1024)
        print(f'Диск сборки {location} — свободно {free} МиБ, порог {minimum} МиБ.', flush=True)
        if free < minimum:
            short[device] = f'{location} (не хватает {minimum - free} МиБ)'
    return short, docker_devices


def local_builder_env():
    # A remote Docker daemon can report a path that also exists locally.
    host = os.environ.get('DOCKER_HOST')
    if not host or os.environ.get('DOCKER_CONTEXT'):
        host = docker_value('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
    if not host.startswith('unix://') or os.environ.get('BUILDX_BUILDER', '') not in ('', 'default'):
        return None
    # Pin cleanup to the inspected socket and the daemon's default builder.
    env = dict(os.environ, DOCKER_HOST=host, BUILDX_BUILDER='default')
    env.pop('DOCKER_CONTEXT', None)
    return env


def main():
    raw = os.environ.get('WINDOWS_BUILD_MIN_FREE_MB', '4096')
    if len(raw) > 10 or not raw.isdecimal() or not 512 <= int(raw) <= 2_147_483_647:
        raise RuntimeError('WINDOWS_BUILD_MIN_FREE_MB must be an integer of at least 512 (default: 4096).')
    minimum = int(raw)
    auto = os.environ.get('VOLNA_AUTO_PRUNE', '1')
    if auto not in ('0', '1'):
        raise RuntimeError('VOLNA_AUTO_PRUNE must be 0 or 1.')
    docker_root = docker_value('info', '--format', '{{.DockerRootDir}}')
    short, docker_devices = measure(docker_root, minimum)
    if not short:
        return
    if auto == '0':
        print('Автоочистка отключена через VOLNA_AUTO_PRUNE=0.', flush=True)
    elif not docker_root or not docker_devices.issuperset(short):
        print('На одном из заполненных дисков не обнаружено хранилище Docker. Кэш сохранён.', flush=True)
    elif (env := local_builder_env()) is None:
        print('Автоочистка доступна только для стандартного локального сборщика Docker.', flush=True)
    else:
        print('Мало места. Очищаю неиспользуемый кэш сборки Docker для всех проектов '
              '(docker builder prune -af).', flush=True)
        result = subprocess.run(['docker', 'builder', 'prune', '-af'], env=env, timeout=600)
        if result.returncode:
            print(f'Docker сообщил об ошибке очистки (код {result.returncode}).', file=sys.stderr)
        short, _ = measure(docker_root, minimum)
    if short:
        raise RuntimeError('Недостаточно места для сборки на ' + ', '.join(short.values()) +
                           '. Проверьте df -h и docker system df или увеличьте диск. '
                           'Сохраните .env, artifacts и тома Docker.')


if __name__ == '__main__':
    try:
        main()
    except (OSError, subprocess.SubprocessError, RuntimeError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
