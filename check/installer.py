#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms: see NOTICE.
"""Runs the installer's shell script from hooks/skills.ts in a throwaway home, with a stand-in for npx. Nothing is downloaded."""
import pathlib, re, subprocess, tempfile

src = (pathlib.Path(__file__).parents[1] / 'hooks/skills.ts').read_text()
script = re.search(r'^const INSTALL = `(.*?)`$', src, re.M | re.S)[1].replace('\\${', '${').replace('${INSTALLER}', 'skills@0.0.0')
homes = tempfile.TemporaryDirectory()

def run(npx):
    home = pathlib.Path(tempfile.mkdtemp(dir=homes.name))
    (home / 'bin').mkdir()
    (home / 'bin/npx').write_text('#!/bin/sh\n' + npx)
    (home / 'bin/npx').chmod(0o755)
    env = {'HOME': str(home), 'PATH': f'{home}/bin:/usr/bin:/bin'}
    def go(*paths, stdin=None):
        source = '' if paths else 'maple/skills'
        return subprocess.run(['/bin/sh', '-c', script, 'sh', source, 'pdf', *paths], env=env, input=stdin, capture_output=True, text=True)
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

# Both installer streams reach process.run's stderr. Only a saved path belongs on stdout.
c, go = run(r"printf '\033[31mNo matching skills found for: pdf\033[0m\n'; echo failed >&2; exit 1")
r = go()
assert (r.returncode, r.stdout, r.stderr) == (73, '', '\033[31mNo matching skills found for: pdf\033[0m\nfailed\n') and left(c) == ['skills'], r

# The site's files travel as one escaped line each. The shell must not run any of it.
c, go = run('exit 1')
text = '---\nname: pdf\n---\n$(touch "$HOME/ran")\n\\n\\c\\t \' " \u2603\n'
line = text.replace('\\', '\\\\').replace('\n', '\\n') + '\n'
r = go('SKILL.md', 'docs/help.md', 'empty', stdin=line + '  help  \n\n')
skill = c / 'skills/pdf'
assert (r.returncode, r.stdout) == (0, str(skill / 'SKILL.md')), r
assert (skill / 'SKILL.md').read_text() == text and not (c.parent / 'ran').exists()
assert (skill / 'docs/help.md').read_text() == '  help  ' and (skill / 'empty').read_bytes() == b''
assert left(c) == ['skills', 'pdf']
assert go('SKILL.md', stdin='other\n').returncode == 71 and (skill / 'SKILL.md').read_text() == text

# Even with SKILL.md written, a cut-off last file leaves nothing behind.
c, go = run('exit 1')
assert go('SKILL.md', 'docs/help.md', stdin=line + 'part').returncode == 73 and left(c) == ['skills']
assert go('docs/help.md', stdin='help\n').returncode == 73 and left(c) == ['skills']
(c / 'skills/pdf').symlink_to('missing')
assert go('SKILL.md', stdin=line).returncode == 71 and (c / 'skills/pdf').is_symlink()

# Another install finishes during npx. The second check catches it before mv -n.
c, go = run(GOOD + '\nmkdir -p "$HOME/.claude/skills/pdf" && echo mine > "$HOME/.claude/skills/pdf/SKILL.md"')
assert go().returncode == 71 and (c / 'skills/pdf/SKILL.md').read_text() == 'mine\n'
assert left(c) == ['skills', 'pdf']

# Let the other install finish after both checks, just as mv -n runs.
c, go = run(GOOD)
move = c.parent / 'bin/mv'
move.write_text('#!/bin/sh\nmkdir "$HOME/.claude/skills/pdf" && echo mine > "$HOME/.claude/skills/pdf/SKILL.md"\nexec /bin/mv "$@"\n')
move.chmod(0o755)
assert go().returncode == 71 and (c / 'skills/pdf/SKILL.md').read_text() == 'mine\n'
assert left(c) == ['skills', 'pdf']
homes.cleanup()
print('installer: 12 checks passed')
