"""Exhaustively score final racks from scratch, without planner shortcuts.

Run with Python 3.12 and Node, or use --self-test for the standalone controls.
"""
from itertools import combinations
import json
from pathlib import Path
from random import Random
import subprocess
import sys

SEED = 832717
ROOT = Path(__file__).resolve().parent


def job(rack, rows, moves=2, cap=0, locked=()):
    orders = [dict(items=list(items), count=count) for items, count in rows]
    return dict(rack=list(rack), locked=list(locked), orders=orders, moves=moves, maxLost=cap)


def scenarios():
    # Hand-derived outcomes are checked separately before comparing to Node.
    yield 'pair-only', job('AB', [('XY', 10), ('X', 2), ('Y', 3), ('Z', 6)])
    yield 'cap-blocks', job('AB', [('AB', 2), ('XY', 20)], cap=1)
    yield 'cap-equal', job('AB', [('AB', 2), ('XY', 20)], cap=2)
    yield 'one-beats-two-on-tie', job('AB', [('AX', 8), ('YZ', 8)])
    yield 'smaller-loss', job('AB', [('A', 3), ('BX', 7), ('AY', 4)], moves=1, cap=3)
    yield 'empty-beats-tie', job('AB', [('AB', 7), ('XY', 7)], cap=7)
    yield 'locked', job('ABC', [('A', 5), ('BCX', 100), ('YZ', 2)], cap=5, locked='A')
    yield 'three-absent', job('ABCD', [('XYZ', 100)])
    yield 'duplicates', job('AB', [('BA', 3), ('AB', 4), ('XY', 12)], cap=7)
    yield 'all-fixed', job('AB', [('XY', 8)], locked='AB')
    yield 'zero-moves', job('AB', [('XY', 8)], moves=0)
    yield 'add-before-remove', job('AB', [('BY', 7), ('AX', 7)], moves=1)
    yield 'ascii', job(['A2', 'A10'], [(['9'], 7), (['10'], 7)], moves=1)

    # All nonempty unit-weight order collections with four SKUs and
    # singleton or pair baskets, with two occupied slots and no locks.
    patterns = [p for k in (1, 2) for p in combinations('ABCD', k)]
    for mask in range(1, 1 << len(patterns)):
        rows = [(p, 1) for i, p in enumerate(patterns) if mask & (1 << i)]
        yield 'mask-' + str(mask), job('AB', rows, cap=10)

    rng = Random(SEED)
    names = ['A1', 'A2', 'A10', 'A3', 'A21', 'B', 'D5', 'D59', 'B2', 'B1', 'X', 'Z', '04', '5']
    for serial in range(2000):
        size = rng.randint(1, 7)
        labels = rng.sample(names, size + rng.randint(0, 7))
        rack = labels[:size]
        locked = rng.sample(rack, rng.randint(0, size)) if serial % 3 == 0 else []
        rows = []
        for i in range(rng.randint(1, 20)):
            if i and rng.randrange(6) == 0:
                items = rng.choice(rows)[0][::-1]
            else:
                items = rng.sample(labels, rng.randint(1, min(len(labels), 6)))
            rows.append((items, 1 if serial % 4 == 0 else rng.randint(1, 20)))
        yield 'random-' + str(serial), job(rack, rows, (0, 1, 2, 2, 2)[serial % 5],
                                           (0, 1, 5, 15, 1000)[(serial // 5) % 5], locked)


def reference(case):
    rack = set(case['rack'])
    free = sorted(rack.difference(case['locked']))
    baskets = [set(row['items']) for row in case['orders']]
    weights = [row['count'] for row in case['orders']]
    candidates = sorted(set.union(*baskets) - rack)
    original = {i for i, b in enumerate(baskets) if b <= rack}
    before = sum(weights[i] for i in original)
    best, winner = None, None
    tried = blocked = 0
    for n in range(case['moves'] + 1):
        for remove in combinations(free, n):
            for add in combinations(candidates, n):
                tried += 1
                final = rack.difference(remove).union(add)
                covered = {i for i, b in enumerate(baskets) if b <= final}
                lost = sum(weights[i] for i in original - covered)
                if lost > case['maxLost']:
                    blocked += 1
                    continue
                after = sum(weights[i] for i in covered)
                key = (-after, n, lost, add, remove)
                if best is None or key < best:
                    best = key
                    gained = sum(weights[i] for i in covered - original)
                    winner = dict(before=before, after=after, gained=gained, lost=lost,
                                  add=list(add), remove=list(remove))
    return winner, tried, blocked


def check(expected, actual):
    if not isinstance(actual, dict):
        raise ValueError('expected result object')
    for k, v in expected.items():
        if type(actual.get(k)) is not type(v) or actual[k] != v:
            raise ValueError('mismatch in ' + k)


def controls():
    known = {
        'pair-only': (15, 'XY', 'AB'), 'cap-blocks': (2, '', ''),
        'cap-equal': (20, 'XY', 'AB'), 'one-beats-two-on-tie': (8, 'X', 'B'),
        'smaller-loss': (7, 'Y', 'B'), 'empty-beats-tie': (7, '', ''),
        'locked': (7, 'YZ', 'BC'), 'three-absent': (0, '', ''),
        'duplicates': (12, 'XY', 'AB'), 'all-fixed': (0, '', ''),
        'zero-moves': (0, '', ''), 'add-before-remove': (7, 'X', 'B'),
        'ascii': (7, ['10'], ['A10'])
    }
    pairs = {}
    for name, case in scenarios():
        if name not in known:
            break
        pairs[name] = reference(case)[0]
    for name, (after, add, remove) in known.items():
        check(dict(after=after, add=list(add), remove=list(remove)), pairs[name])
    bad = [
        ('pair-only', dict(add=['Z'], remove=['A'], after=6, gained=6)),
        ('cap-blocks', pairs['cap-equal']),
        ('one-beats-two-on-tie', dict(add=['Y', 'Z'], remove=['A', 'B'])),
        ('smaller-loss', dict(add=['X'], remove=['A'], gained=7, lost=3)),
        ('add-before-remove', dict(add=['Y'], remove=['A'])),
        ('locked', dict(remove=['A', 'B'])), ('duplicates', dict(lost=3)),
        ('cap-equal', dict(before=1)), ('all-fixed', dict(after=False)),
        ('ascii', dict(add=['9'])), ('pair-only', dict(add=['Y', 'X']))
    ]
    for name, edit in bad:
        try:
            check(pairs[name], pairs[name] | edit)
        except ValueError:
            continue
        raise AssertionError(f'accepted incorrect result for {name}')
    return len(known), len(bad)


def main():
    hand, rejected = controls()
    report = dict(seed=SEED, hand=hand, negative_controls_rejected=rejected,
                  exhaustive_collections=0, seeded_cases=0, checked=0,
                  candidate_racks=0, blocked_by_cap=0, best_by_moves=[0, 0, 0],
                  positive_loss=0, tight_positive_cap=0, all_locked=0, zero_cap=0)
    if sys.argv[1:] == ['--self-test']:
        print(json.dumps(report, indent=2))
        return
    if sys.argv[1:]:
        raise SystemExit('usage: oracle.py [--self-test]')
    jobs = list(scenarios())
    proc = subprocess.run(['node', 'bridge.mjs'], cwd=ROOT, text=True,
                          input=json.dumps([case for _, case in jobs]), stdout=subprocess.PIPE,
                          check=True, timeout=90)
    actual = json.loads(proc.stdout)
    if not isinstance(actual, list) or len(actual) != len(jobs):
        raise AssertionError('incorrect result batch')
    for (name, case), result in zip(jobs, actual):
        expected, tried, blocked = reference(case)
        try:
            check(expected, result)
        except ValueError as err:
            print(json.dumps(dict(name=name, seed=SEED, job=case, expected=expected,
                                  actual=result, reason=str(err))), file=sys.stderr)
            raise SystemExit(1) from err
        report['seeded_cases'] += name.startswith('random-')
        report['exhaustive_collections'] += name.startswith('mask-')
        report['candidate_racks'] += tried
        report['blocked_by_cap'] += blocked
        report['best_by_moves'][len(expected['add'])] += 1
        report['positive_loss'] += expected['lost'] > 0
        report['tight_positive_cap'] += 0 < expected['lost'] == case['maxLost']
        report['all_locked'] += len(case['locked']) == len(case['rack'])
        report['zero_cap'] += case['maxLost'] == 0
        report['checked'] += 1
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
