"""Deterministic disk and Docker fixtures. No real Docker commands are executed."""
import contextlib
import io
import os
from pathlib import Path
import runpy
import subprocess
from types import SimpleNamespace
import unittest
from unittest.mock import patch


check = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts/check-windows-space.py'))['main']
project = Path('/project')
docker = Path('/var/lib/docker')
containerd = Path('/var/lib/containerd')


class DiskCheck(unittest.TestCase):
    def setUp(self):
        self.devices = {project: 1, project / 'artifacts': 1, docker: 1}
        self.free = {1: 2629}
        self.reclaimed = {1: 1467}
        self.endpoint = 'unix:///var/run/docker.sock'
        self.status = 0
        self.commands = []
        self.output = io.StringIO()

    def run_docker(self, args, **kwargs):
        self.commands.append(args)
        if args == ['docker', 'info', '--format', '{{.DockerRootDir}}']:
            return subprocess.CompletedProcess(args, 0, str(docker))
        if args == ['docker', 'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']:
            return subprocess.CompletedProcess(args, 0, self.endpoint)
        self.assertEqual(args, ['docker', 'builder', 'prune', '-af'])
        self.assertEqual(kwargs['env']['DOCKER_HOST'], self.endpoint)
        self.assertEqual(kwargs['env']['BUILDX_BUILDER'], 'default')
        self.assertNotIn('DOCKER_CONTEXT', kwargs['env'])
        for device, amount in self.reclaimed.items():
            self.free[device] += amount
        return subprocess.CompletedProcess(args, self.status)

    def verify(self, **env):
        def statvfs(path):
            return SimpleNamespace(f_bavail=self.free[self.devices[path]], f_frsize=1024**2)
        with contextlib.ExitStack() as stack:
            stack.enter_context(contextlib.redirect_stdout(self.output))
            stack.enter_context(contextlib.redirect_stderr(self.output))
            stack.enter_context(patch.dict(os.environ, env, clear=True))
            stack.enter_context(patch('subprocess.run', self.run_docker))
            stack.enter_context(patch.object(Path, 'cwd', return_value=project))
            stack.enter_context(patch.object(Path, 'is_dir', lambda p: p in self.devices))
            stack.enter_context(patch.object(Path, 'stat', lambda p: SimpleNamespace(st_dev=self.devices[p])))
            stack.enter_context(patch('os.statvfs', statvfs))
            check()

    def prunes(self):
        return sum('prune' in command for command in self.commands)

    def test_exact_threshold_and_custom_threshold_preserve_cache(self):
        self.verify(WINDOWS_BUILD_MIN_FREE_MB='2629')
        self.free[1] = 9000
        self.verify()
        self.assertEqual(self.prunes(), 0)
        self.assertEqual(len(self.commands), 2)

    def test_shared_disk_reclaims_only_once_and_measures_again(self):
        self.verify()
        self.assertEqual(self.prunes(), 1)
        self.assertIn('2629', self.output.getvalue())
        self.assertEqual(self.free[1], 4096)

    def test_separate_containerd_disk(self):
        self.devices[containerd] = 2
        self.free = {1: 5000, 2: 3000}
        self.reclaimed = {2: 1200}
        self.verify()
        self.assertEqual(self.prunes(), 1)

    def test_still_low_or_failed_cleanup_stops_with_actual_shortfall(self):
        for self.status in (0, 1):
            self.commands.clear()
            self.free = {1: 2629}
            self.reclaimed = {1: 100}
            with self.assertRaisesRegex(RuntimeError, '1367'):
                self.verify()
            self.assertEqual(self.prunes(), 1)

    def test_unrelated_project_or_artifacts_disk_does_not_prune(self):
        self.devices[project / 'artifacts'] = 2
        self.free = {1: 9000, 2: 2600}
        with self.assertRaisesRegex(RuntimeError, 'artifacts'):
            self.verify()
        self.assertEqual(self.prunes(), 0)

    def test_remote_custom_or_disabled_builder_does_not_prune(self):
        for env in ({'DOCKER_HOST': 'tcp://remote:2376'}, {'BUILDX_BUILDER': 'other'},
                    {'VOLNA_AUTO_PRUNE': '0'}, {'VOLNA_AUTO_PRUNE': 'typo'},
                    {'WINDOWS_BUILD_MIN_FREE_MB': '0'}):
            with self.assertRaises(RuntimeError):
                self.verify(**env)
        self.endpoint = 'ssh://remote'
        with self.assertRaises(RuntimeError):
            self.verify(DOCKER_HOST='unix:///var/run/docker.sock', DOCKER_CONTEXT='prod')
        self.assertEqual(self.prunes(), 0)


if __name__ == '__main__':
    unittest.main()
