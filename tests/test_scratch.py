import os
from pathlib import Path
import subprocess
import tempfile
import unittest


RUNNER = Path(__file__).resolve().parents[1] / "scripts/test-run.sh"


class ScratchTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(dir=os.environ.get("TMPDIR", RUNNER.parents[1] / ".tmp"))
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.environment = {**os.environ, "TMPDIR": str(self.root)}

    def run_command(self, command, *args):
        return subprocess.run(
            ["bash", str(RUNNER), "bash", "-c", command, "fixture", *args],
            cwd=self.root,
            env=self.environment,
            capture_output=True,
            text=True,
            timeout=15,
        )

    def test_removes_owned_scratch_and_preserves_exit_status(self):
        sentinel = self.root / "sentinel"
        sentinel.write_text("keep")
        for exit_code in (0, 42):
            with self.subTest(exit_code=exit_code):
                result = self.run_command('echo evidence > "$TMPDIR/evidence"; exit "$1"', str(exit_code))
                self.assertEqual(result.returncode, exit_code, result.stderr)
                self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["sentinel"])
                self.assertEqual(sentinel.read_text(), "keep")

    def test_stops_children_before_removing_scratch_on_cancellation(self):
        result = self.run_command(
            "set -eu\n"
            'echo evidence > "$TMPDIR/evidence"\n'
            "trap 'test -f \"$TMPDIR/evidence\" && echo stopped > \"$PWD/stopped\"; exit 0' TERM\n"
            'mkfifo "$TMPDIR/wait"\n'
            'cat "$TMPDIR/wait" &\n'
            'kill -TERM "$PPID"\n'
            "wait"
        )
        self.assertEqual(result.returncode, 143, result.stderr)
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["stopped"])
        self.assertEqual((self.root / "stopped").read_text(), "stopped\n")

    def test_isolates_nested_concurrent_runs(self):
        sentinel = self.root / "sentinel"
        sentinel.write_text("keep")
        result = self.run_command(
            "set -eu\n"
            'echo parent > "$TMPDIR/parent"\n'
            'bash "$1" bash -c \'echo first > "$TMPDIR/first"\' &\n'
            "FIRST=$!\n"
            'bash "$1" bash -c \'echo second > "$TMPDIR/second"\' &\n'
            "SECOND=$!\n"
            'wait "$FIRST"\n'
            'wait "$SECOND"\n'
            'test "$(cat "$TMPDIR/parent")" = parent',
            str(RUNNER),
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["sentinel"])
        self.assertEqual(sentinel.read_text(), "keep")
