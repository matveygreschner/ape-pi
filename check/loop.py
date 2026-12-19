#!/usr/bin/env python3
"""The goal-and-score loop: every rewrite gets a score from 0 to 100 against the written goal of its prompt.

    python3 check/loop.py run [draws] [--set prompts.json] [--goals goals.json] [--variant change.json] [--out folder]
    python3 check/loop.py score run.json [--goals goals.json]
    python3 check/loop.py compare before.json after.json [--noise points]
    python3 check/loop.py selftest

`run` makes the rewrites the way check/live.py does (this machine's Claude, tools off), scores them and saves the run.
With no --set it runs the twelve examples of check/examples.ts against check/goals.json and saves in check/runs/,
which git ignores. With --set it needs --out, a folder outside this repository: a set of your own stays out of it.
A set file may carry its own "goals"; --goals names another file.

--variant tries a change without touching the source: {"name": "...", "edits": [{"file": "hooks/register.tsx",
"find": "...", "replace": "..."}]}. Each "find" must stand exactly once in that file of the temporary copy.

The judge is the code in this file and asks no model, so one rewrite always gets the same score. A goal is a sentence
and two lists of patterns: what the rewrite must carry and what it must not add. The score:

    50  carried: the share of the goal's "must" items found in the rewrite
    30  nothing added: the share of its "must_not" items that are absent
    10  read right: the rewriter's Kind line is one the goal allows
     5  checks quiet: none of added, lost, limit or count (hooks/criteria.ts) fired, counted before any mend
     5  size: the rewrite is no longer than the goal's max_chars

A rewrite that failed scores 0. The score says whether a rewrite carries what its goal needs. It does not say whether
Claude then does better work, and a rewrite that says a needed thing in words no pattern expects loses points.
"""
import concurrent.futures
import datetime
import json
import os
import re
import statistics
import sys
import tempfile

import live

FLAGS = ('added', 'lost', 'limit', 'count')
PARTS = (('carried', 50), ('clean', 30), ('kind', 10), ('quiet', 5), ('size', 5))


def flagged(r):
    """Whether one of the four flags fired, before any mend: the check line or the mend line names what was found."""
    return bool(r.get('doubt') or r.get('mended')) or any(name in FLAGS for name in r.get('fired', []))


def score(r, goal):
    """One rewrite against its goal: the total, its five parts, and which items were missed or added."""
    if r.get('error') or not r.get('answer'):
        return {'score': 0, 'failed': True, 'parts': {name: 0 for name, _ in PARTS}, 'missed': [], 'added': []}
    text = r['answer']
    has = lambda item: re.search(item['any'], text, re.I) is not None
    missed = [item['what'] for item in goal['must'] if not has(item)]
    added = [item['what'] for item in goal['must_not'] if has(item)]
    share = {
        'carried': 1 - len(missed) / len(goal['must']) if goal['must'] else 1,
        'clean': 1 - len(added) / len(goal['must_not']) if goal['must_not'] else 1,
        'kind': 1 if r.get('kind') in goal['kinds'] else 0,
        'quiet': 0 if flagged(r) else 1,
        'size': 1 if len(text) <= goal['max_chars'] else 0,
    }
    parts = {name: round(points * share[name], 2) for name, points in PARTS}
    return {'score': round(sum(parts.values()), 2), 'failed': False, 'parts': parts, 'missed': missed, 'added': added}


def summary(results, goals):
    """Per prompt the mean of its draws, and the run's mean over prompts. A prompt with no goal is an error, not a zero."""
    by = {}
    for r in results:
        if r['id'] not in goals:
            sys.exit(f"no goal is written for {r['id']}")
        by.setdefault(r['id'], []).append(score(r, goals[r['id']]))
    prompts = {i: {'mean': round(statistics.mean(s['score'] for s in ss), 2), 'draws': [s['score'] for s in ss]} for i, ss in by.items()}
    every = [s for ss in by.values() for s in ss]
    return {
        'mean': round(statistics.mean(p['mean'] for p in prompts.values()), 2),
        'prompts': prompts,
        'failed': sum(1 for s in every if s['failed']),
        'flagged': sum(1 for r in results if not r.get('error') and flagged(r)),
        'parts': {name: round(statistics.mean(s['parts'][name] for s in every), 2) for name, _ in PARTS},
        # How far two draws of one prompt lie apart, the middle prompt: what one draw's score is worth.
        'spread': round(statistics.median(max(p['draws']) - min(p['draws']) for p in prompts.values()), 2),
    }


def show(run):
    s = run['summary']
    print(f"{run.get('variant') or 'as shipped'}: mean {s['mean']} of 100 over {len(s['prompts'])} prompts, {s['failed']} failed, {s['flagged']} flagged, spread {s['spread']}")
    print('  parts: ' + ', '.join(f"{name} {s['parts'][name]}/{points}" for name, points in PARTS))
    for i, p in s['prompts'].items():
        print(f"  {i:4} {p['mean']:6.2f}  {p['draws']}")


def apply(plugin, variant):
    for edit in variant.get('edits', []):
        path = os.path.join(plugin, edit['file'])
        if os.path.isabs(edit['file']) or not inside(path, plugin):
            sys.exit(f"variant {variant.get('name')}: {edit['file']} is not a file of the plugin's temporary copy")
        text = open(path, encoding='utf-8').read()
        if text.count(edit['find']) != 1:
            sys.exit(f"variant {variant.get('name')}: \"{edit['find'][:60]}\" stands {text.count(edit['find'])} times in {edit['file']}, not once")
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text.replace(edit['find'], edit['replace']))


def inside(path, folder):
    """Whether `path`, or the nearest folder above it that exists, is `folder` or lies in it. Links and letter case are followed as the disk has them."""
    at = os.path.realpath(path)
    while not os.path.exists(at) and os.path.dirname(at) != at:
        at = os.path.dirname(at)
    while True:
        if os.path.samefile(at, folder):
            return True
        if os.path.dirname(at) == at:
            return False
        at = os.path.dirname(at)


def checked(goals, prompts):
    """Stops before any rewrite is made when a prompt has no goal or a pattern does not compile."""
    for example in prompts:
        goal = goals.get(example['id']) or sys.exit(f"no goal is written for {example['id']}")
        for item in goal['must'] + goal['must_not']:
            try:
                re.compile(item['any'])
            except re.error as error:
                sys.exit(f"{example['id']}: the pattern for \"{item['what']}\" does not compile: {error}")


def arg(args, name):
    return args[args.index(name) + 1] if name in args and args.index(name) + 1 < len(args) else ''


def load(path):
    return json.load(open(path, encoding='utf-8'))


def goals_for(args, own):
    named = arg(args, '--goals')
    if named:
        return load(named)['goals']
    if own:
        return load(own).get('goals') or sys.exit('the set has no "goals": name a file with --goals')
    return load(os.path.join(live.HERE, 'goals.json'))['goals']


def run(args):
    own, out, change = arg(args, '--set'), arg(args, '--out'), arg(args, '--variant')
    draws = int(args[0]) if args and args[0].isdigit() else 1
    if not 1 <= draws <= 20:
        sys.exit('draws: 1 to 20')
    if own and not out:
        sys.exit('--set needs --out, a folder outside this repository')
    if out and inside(out, live.REPO):
        sys.exit('--out must be outside this repository')
    goals = goals_for(args, own)
    variant = load(change) if change else {}
    ex = live.examples()
    if own:
        ex['prompts'] = load(own)['prompts']
    checked(goals, ex['prompts'])
    with tempfile.TemporaryDirectory(prefix='ape-pi-check-') as work:
        plugin = live.build(work, ex)
        apply(plugin, variant)
        jobs = [(example, draw) for draw in range(1, draws + 1) for example in ex['prompts']]
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            results = list(pool.map(lambda job: live.rewrite(work, plugin, *job), jobs))
    when = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H-%M-%SZ')
    saved = {'when': when, 'kind': 'loop', 'variant': variant.get('name', ''), 'draws': draws, 'set': os.path.basename(own) if own else 'examples', 'summary': summary(results, goals), 'results': results}
    folder = out or live.RUNS
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{when}-loop-{variant.get('name') or 'shipped'}.json")
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(saved, f, indent=1, ensure_ascii=False)
    show(saved)
    print(f'saved: {path}')


def compare(args):
    before, after = load(args[0]), load(args[1])
    if not arg(args, '--noise'):
        sys.exit('compare needs --noise: the gap between two runs of the same instructions on this set')
    noise = float(arg(args, '--noise'))
    a, b = before['summary'], after['summary']
    if (before.get('set'), before.get('draws'), sorted(a['prompts'])) != (after.get('set'), after.get('draws'), sorted(b['prompts'])):
        sys.exit('not compared: the two runs differ in their set, their draws or their prompts')
    up = [i for i in a['prompts'] if i in b['prompts'] and b['prompts'][i]['mean'] > a['prompts'][i]['mean']]
    down = [i for i in a['prompts'] if i in b['prompts'] and b['prompts'][i]['mean'] < a['prompts'][i]['mean']]
    gain = round(b['mean'] - a['mean'], 2)
    rules = [
        (f"mean {a['mean']} -> {b['mean']} ({gain:+}), needs more than {max(noise, 2)}", gain > noise and gain >= 2),
        (f"higher on {len(up)} prompts, lower on {len(down)}", len(up) > len(down)),
        (f"failed {a['failed']} -> {b['failed']}", b['failed'] <= a['failed']),
        (f"flagged {a['flagged']} -> {b['flagged']}", b['flagged'] <= a['flagged']),
    ]
    for said, ok in rules:
        print(f"  {'pass' if ok else 'FAIL'}  {said}")
    print('keep the change' if all(ok for _, ok in rules) else 'no change')
    return all(ok for _, ok in rules)


def selftest():
    goal = {'kinds': ['task'], 'max_chars': 100, 'must': [{'what': 'a', 'any': 'alpha'}, {'what': 'b', 'any': 'beta'}], 'must_not': [{'what': 'c', 'any': 'gamma'}]}
    full = {'answer': 'Alpha and beta.', 'kind': 'task', 'fired': []}
    assert score(full, goal)['score'] == 100
    assert score(full, goal) == score(full, goal)
    assert score({'error': 'Claude did not answer'}, goal)['score'] == 0
    assert score({'answer': ''}, goal)['failed']
    assert score({**full, 'answer': 'alpha'}, goal)['score'] == 75
    assert score({**full, 'answer': 'alpha beta gamma'}, goal)['score'] == 70
    assert score({**full, 'kind': 'open'}, goal)['score'] == 90
    assert score({**full, 'doubt': 'A limit you did not type'}, goal)['score'] == 95
    assert score({**full, 'mended': 'Left out: x'}, goal)['score'] == 95
    assert score({**full, 'answer': 'alpha beta ' + 'x' * 100}, goal)['score'] == 95
    runs = {'summary': summary([{**full, 'id': 'p'}, {**full, 'id': 'p', 'answer': 'alpha'}], {'p': goal})}
    assert runs['summary']['mean'] == 87.5 and runs['summary']['spread'] == 25
    assert inside(os.path.join(live.REPO, 'check', 'runs', 'x.json'), live.REPO) and inside(live.REPO, live.REPO) and inside(live.REPO.upper(), live.REPO) == os.path.exists(live.REPO.upper())
    assert not inside(tempfile.gettempdir(), live.REPO)
    print('selftest: 13 checks passed')


def main():
    what, args = (sys.argv[1] if len(sys.argv) > 1 else ''), sys.argv[2:]
    if what == 'run':
        run(args)
    elif what == 'score' and args:
        saved = load(args[0])
        goals = goals_for(args, '')
        first, again = summary(saved['results'], goals), summary(saved['results'], goals)
        print('scored twice, the same both times' if first == again else 'SCORED TWICE AND THEY DIFFER')
        show({**saved, 'summary': first})
    elif what == 'compare' and len(args) >= 2:
        sys.exit(0 if compare(args) else 1)
    elif what == 'selftest':
        selftest()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
