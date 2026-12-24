#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
# Additional terms: see NOTICE.
"""The live check: the example prompts, through the plugin's real rewrite, on this machine's Claude.

    python3 check/live.py [draws] [--learned] [--set prompts.json]

One draw is one rewrite of each of the twelve examples in check/examples.ts and takes about a minute (four run at a
time); the default is one draw. Every rewrite is put through the criteria in hooks/criteria.ts. The result is saved in
check/runs/, which git ignores, and compared with the run saved before it.

--learned runs every example a second time with the one learned sentence on (see "Learning" in the README), for the
kind the rewriter itself named most often for that example in the first pass, and prints both passes side by side:
the counts, and how long each rewrite is against what was typed. The record saved on this machine is never read.
--set takes the prompts from a file of your own in place of the twelve: {"prompts": [{"id", "project", "chat",
"prompt"}]}, where project and chat are names from check/examples.ts or empty.

What it does, in order:
  1. Copies the plugin as it stands to a new temporary folder and names check/probe.ts as that copy's only module.
     No source line is changed: the copy runs the same improve() the plugin runs.
  2. Builds the two example projects there from check/examples.ts, each a git repository with one commit, and an
     empty folder for the example that has no project.
  3. Starts Claude Code once per example and draw, in the example's project, with tools off. The probe asks this
     machine's Claude for the rewrite and drops the prompt, so no session of its own ever answers anything.

It needs `claude` and `git` on the PATH (or CLAUDE_BIN set to the Claude Code program), and macOS or Linux.
Each run is a fresh draw, so two runs never match word for word. Read a count that moved a lot; ignore one that
moved by one or two.
"""
import concurrent.futures
import datetime
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RUNS = os.path.join(HERE, 'runs')
CLAUDE = os.environ.get('CLAUDE_BIN', 'claude')
START = 'export const EXAMPLES = '
# The commit in an example project is made under this made-up name, never the name git is set up with on this machine.
# Git here is told everything it needs: a GIT_DIR or an author set by whoever started this (a git hook, say) would point it at their repository or put their name in.
# It reads no settings of this machine or this person either, runs no hook and skips no file this person has git ignore everywhere:
# a hook, a commit template or an ignore list set up for every repository has no business in a made-up one.
GIT_ENV = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')} | {'GIT_CONFIG_GLOBAL': '/dev/null', 'GIT_CONFIG_SYSTEM': '/dev/null', 'GIT_CONFIG_NOSYSTEM': '1'}
GIT = ['git', '-c', 'user.name=Ape-PI check', '-c', 'user.email=check@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'core.hooksPath=/dev/null', '-c', 'core.excludesFile=/dev/null']


def examples():
    text = open(os.path.join(HERE, 'examples.ts'), encoding='utf-8').read()
    return json.loads(text[text.index(START) + len(START):])


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)


def build(work, ex):
    plugin = os.path.join(work, 'plugin')
    for part in ('.claude-plugin', 'hooks', 'types'):
        shutil.copytree(os.path.join(REPO, part), os.path.join(plugin, part), ignore=shutil.ignore_patterns('*.test.ts', '*.test.tsx'))
    os.makedirs(os.path.join(plugin, 'check'))
    shutil.copy(os.path.join(HERE, 'probe.ts'), os.path.join(plugin, 'check', 'probe.ts'))
    # The examples as this run has them: the file's own, or with the prompts of --set.
    write(os.path.join(plugin, 'check', 'examples.ts'), START + json.dumps(ex, ensure_ascii=False))
    write(os.path.join(plugin, 'hooks', 'hooks.json'), json.dumps({'modules': ['../check/probe.ts']}))
    for name, project in ex['projects'].items():
        root = os.path.join(work, 'projects', name)
        for path in project['names']:
            write(os.path.join(root, path), '')
        for path, text in project['files'].items():
            write(os.path.join(root, path), text)
        for args in (['init', '-q'], ['add', '-A'], ['commit', '-q', '--no-verify', '-m', 'First version']):
            subprocess.run(GIT + args, cwd=root, env=GIT_ENV, check=True, stdout=subprocess.DEVNULL)
    os.makedirs(os.path.join(work, 'projects', 'chessclub'))
    os.makedirs(os.path.join(work, 'out'))
    return plugin


def rewrite(work, plugin, example, draw, kind=''):
    out = os.path.join(work, 'out')
    path = os.path.join(out, f"{example['id']}.{draw}{'.' + kind if kind else ''}.json")
    cwd = os.path.join(work, 'projects', example['project'] or 'chessclub')
    said = ''
    try:
        # Tools off, no other servers, nothing kept: the session exists only so the plugin's hook runs once.
        done = subprocess.run(
            [CLAUDE, '-p', f"{example['id']} {draw} {kind}".strip(), '--tools', '', '--strict-mcp-config', '--model', 'haiku', '--no-session-persistence', '--plugin-dir', plugin],
            cwd=cwd, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=240)
        said = (done.stderr or done.stdout or '').strip()[-300:]
    except subprocess.TimeoutExpired:
        said = 'Claude Code did not finish in four minutes.'
    except OSError as error:
        said = str(error)
    if os.path.exists(path):
        return json.load(open(path, encoding='utf-8'))
    return {'id': example['id'], 'draw': draw, 'learned': kind, 'prompt': example['prompt'], 'error': f'No result was written. {said}'.strip()}


def named(results, example):
    """The kind the rewriter named most often for this example. A tie goes to the kind it named first."""
    kinds = [r['kind'] for r in results if r['id'] == example['id'] and r.get('kind')]
    return max(kinds, key=lambda kind: (kinds.count(kind), -kinds.index(kind))) if kinds else ''


def ratio(results, example):
    """How long this example's rewrites are against what was typed: the middle one of its draws. None when no draw gave a rewrite."""
    sizes = [len(r['answer']) / len(r['prompt']) for r in results if r['id'] == example['id'] and r.get('answer')]
    return statistics.median(sizes) if sizes else None


def show(results):
    for r in results:
        what = f"FAILED: {r['error']}" if r.get('error') else f"{r.get('kind') or '-':9} {r.get('ms', 0) / 1000:5.1f} s  {', '.join(r.get('fired', [])) or 'nothing fired'}"
        print(f"{r['id']:3} {r['draw']}  {what}")
    now = counts(results)
    print(f"\n{now['rewrites']} rewrites, {now['failed']} failed, {now['check line']} with a check line, {now['mended']} mended")
    print('criteria that fired: ' + (', '.join(f'{k} {v}' for k, v in now['criteria'].items()) or 'none'))
    return now


def counts(results):
    tally = {}
    for r in results:
        for name in r.get('fired', []):
            tally[name] = tally.get(name, 0) + 1
    return {
        'rewrites': len(results),
        'failed': sum(1 for r in results if r.get('error')),
        'check line': sum(1 for r in results if r.get('doubt')),
        'mended': sum(1 for r in results if r.get('mended')),
        'criteria': dict(sorted(tally.items())),
    }


def last_run():
    """The newest saved run that can be read. A file cut off while it was written is passed over."""
    for name in sorted((n for n in os.listdir(RUNS) if n.endswith('.json')), reverse=True) if os.path.isdir(RUNS) else []:
        try:
            run = json.load(open(os.path.join(RUNS, name), encoding='utf-8'))
        except (OSError, ValueError):
            continue
        if isinstance(run, dict) and isinstance(run.get('counts'), dict):
            return name, run
    return '', None


def compare(now, before):
    """The counts side by side. Counts of two runs with a different number of rewrites are not put side by side."""
    lines = []
    if now['rewrites'] != before.get('rewrites'):
        return [f"  not compared: this run has {now['rewrites']} rewrites, that one {before.get('rewrites', '?')}"]
    for key in ('failed', 'check line', 'mended'):
        lines.append(f"  {key}: {before.get(key, '?')} -> {now[key]}")
    fired = before.get('criteria') if isinstance(before.get('criteria'), dict) else {}
    for name in sorted(set(now['criteria']) | set(fired)):
        lines.append(f"  {name}: {fired.get(name, 0)} -> {now['criteria'].get(name, 0)}")
    return lines


def main():
    args = sys.argv[1:]
    learned = '--learned' in args
    own = args[args.index('--set') + 1] if '--set' in args and args.index('--set') + 1 < len(args) else ''
    rest = [a for a in args if a not in ('--learned', '--set', own)]
    draws = int(rest[0]) if rest and rest[0].isdigit() else 1
    if not 1 <= draws <= 20 or len(rest) > 1 or ('--set' in args and not own):
        sys.exit('usage: live.py [draws, 1 to 20] [--learned] [--set prompts.json]')
    ex = examples()
    if own:
        ex['prompts'] = json.load(open(own, encoding='utf-8'))['prompts']
    version = json.load(open(os.path.join(REPO, '.claude-plugin', 'plugin.json'), encoding='utf-8'))['version']
    with tempfile.TemporaryDirectory(prefix='ape-pi-check-') as work:
        plugin = build(work, ex)
        jobs = [(example, draw) for draw in range(1, draws + 1) for example in ex['prompts']]
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            results = list(pool.map(lambda job: rewrite(work, plugin, *job), jobs))
            # The second pass: the same examples, with the learned sentence on for the kind the first pass named.
            kinds = {example['id']: named(results, example) for example in ex['prompts']}
            again = list(pool.map(lambda job: rewrite(work, plugin, *job, kinds[job[0]['id']]), jobs)) if learned else []

    now = show(results)
    name, before = last_run()
    run = {'when': '', 'version': version, 'draws': draws, 'counts': now, 'results': results}
    if own:
        run['set'] = os.path.basename(own)
    if learned:
        print('\nwith the learned sentence on for each example\'s kind:')
        with_it = show(again)
        print('\nrewrite length over typed length, the middle draw, without it -> with it:')
        ratios = {example['id']: [kinds[example['id']], ratio(results, example), ratio(again, example)] for example in ex['prompts']}
        for example_id, (kind, off, on) in ratios.items():
            both = off is not None and on is not None
            print(f"  {example_id:3} {kind or 'no kind':9} " + (f"{off:6.2f} -> {on:6.2f}  {'closer' if kind and on < off else 'not closer'}" if both else 'no rewrite to compare'))
        closer = sum(1 for kind, off, on in ratios.values() if kind and off is not None and on is not None and on < off)
        print(f"closer to what was typed on {closer} of {len(ratios)} examples")
        run['learned'] = {'counts': with_it, 'results': again, 'ratios': ratios, 'closer': closer}
    os.makedirs(RUNS, exist_ok=True)
    when = run['when'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H-%M-%SZ')
    saved = os.path.join(RUNS, f'{when}-{version}.json')
    with open(saved, 'w', encoding='utf-8') as f:
        json.dump(run, f, indent=1, ensure_ascii=False)
    if before:
        print(f"\nagainst the run before ({name}, version {before.get('version', '?')}), without the sentence:")
        print('\n'.join(compare(now, before['counts'])))
    else:
        print('\nno earlier run to compare with: this one is the baseline')
    print(f'\nsaved: {saved}')
    sys.exit(1 if now['failed'] or (learned and run['learned']['counts']['failed']) else 0)


if __name__ == '__main__':
    main()
