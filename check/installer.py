#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms: see NOTICE.
"""Runs the installer's shell script from hooks/skills.ts in a throwaway home, with a stand-in for npx. Nothing is downloaded."""
import os, pathlib, re, subprocess, tempfile

src = (pathlib.Path(__file__).parents[1] / 'hooks/skills.ts').read_text()
script = re.search(r'^const INSTALL = `(.*?)`$', src, re.M | re.S)[1].replace('\\${', '${').replace('${INSTALLER}', 'skills@0.0.0')

def run(npx):
    home = pathlib.Path(tempfile.mkdtemp())
    (home / 'bin').mkdir()
    (home / 'bin/npx').write_text('#!/bin/sh\n' + npx)
    (home / 'bin/npx').chmod(0o755)
    env = {'HOME': str(home), 'PATH': f'{home}/bin:/usr/bin:/bin'}
    go = lambda: subprocess.run(['/bin/sh', '-c', script, 'sh', 'maple/skills', 'pdf'], env=env, capture_output=True, text=True)
    return home / '.claude', go

def left(c):  # no half skill and no download folder stays behind
    return sorted(p.name for p in c.iterdir()) + sorted(p.name for p in (c / 'skills').iterdir())

GOOD = 'test "$XDG_STATE_HOME" = "$CLAUDE_CONFIG_DIR" && mkdir -p "$CLAUDE_CONFIG_DIR/skills/pdf" && echo new > "$CLAUDE_CONFIG_DIR/skills/pdf/SKILL.md"'
c, go = run(GOOD)
r = go()
assert (r.returncode, r.stdout) == (0, f'{c}/skills/pdf/SKILL.md'), r
assert left(c) == ['skills', 'pdf']
# A skill already there is never written over.
(c / 'skills/pdf/SKILL.md').write_text('mine\n')
assert go().returncode == 71 and (c / 'skills/pdf/SKILL.md').read_text() == 'mine\n'
for bad in ('mkdir -p "$CLAUDE_CONFIG_DIR/skills/pdf"; exit 1', 'exit 0'):
    c, go = run(bad)
    assert go().returncode == 73 and left(c) == ['skills'], bad
print('installer: 4 checks passed')
