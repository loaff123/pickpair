# PickPair · what two assortment changes can do

## Decision

A shift planner has a known batch and room for at most two substitutions in a fixed fast-pick zone. Can more baskets be picked entirely there, without pushing too many previously complete baskets out? This is a planning hypothesis. No warehouse operator or labour study validated the model.

[Warehouse & Distribution Science, chapter 8](https://www.scl.gatech.edu/sites/default/files/downloads/gtscl-warehouse_science_bartholdi.pdf#page=117) explains the trade-off between forward picking and replenishment. [Kong and Masel, 2008](https://www.iise.org/uploadedFiles/IIE/Technical_Resources/Conference_Proceedings/Annual/641.pdf#page=1) discuss fast-pick area design and management. Here the operator supplies the slot count and protected SKUs. Maximizing individual lines ignores which items occur together. Sequential moves can miss complementary additions. These are comparisons of rules under common constraints, without a comparison to a commercial WMS or a claim of algorithmic novelty.

A basket counts if every distinct code is present. The loss ceiling counts previously complete baskets that would become incomplete. All counts include multiplicities. Positions within the zone, dimensions, stock depth, returns, travel, execution order, revenue and work outside it are unknown. A lost basket may still be filled elsewhere. Review replenishment and picking costs before acting.

## Evidence

[Daqing Chen, Online Retail, UCI (2015)](https://doi.org/10.24432/C5BW33), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), supplies the historical baskets. The racks and constraints are simulated. See [conversion](prepare.py) and [counts](evidence/source.json). Of 541,909 lines, the filter excludes the partial final month, nonnumeric invoice numbers, nonpositive quantity or price, and codes outside five digits with optional letter suffixes. Filtering can remove real products and make baskets easier to cover. Collapse repeats within invoice and month, discard quantities, prices, exact dates and identifiers other than SKU, then aggregate by month and SKU set. The result spans December 2010 through November 2011 with 18,957 baskets and 18,567 monthly patterns.

For each January–October decision, initialize the rack with the previous month's most frequent basket codes, breaking ties by code. Set both limits to two with no locks. Run once on all baskets and once keeping only multi-code baskets throughout the three months. Test 48, 128 and 256 slots. Keep later orders out of ranking and search. Overlapping windows, shared customers and one retailer limit inference. Comparing settings after observing the outcomes can introduce selection bias.

| PickPair compared with | Decision wins / ties / losses | Following month wins / ties / losses |
|---|---:|---:|
| Leave rack unchanged | 60 / 0 / 0 | 33 / 24 / 3 |
| Maximize individual lines | 58 / 2 / 0 | 17 / 15 / 28 |
| Best improving single, then extend | 3 / 57 / 0 | 2 / 58 / 0 |

[All settings and counts](evidence/replay.json) include gross losses in both periods. Cases are descriptive, not independent trials. The main advantage is a checkable best decision for the supplied batch. The sequential method usually ties. There is no demonstrated predictive advantage over frequency.

* [October, 128 slots](evidence/demo.json) starts at 53 and reaches 70 of 2,005. Sequential ties. Sixteen of the 17 gains involve just one distinct code. None need both additions. Frequency reaches only 59 but covers 12,798 lines against 12,647. November gains 22 and loses one with PickPair.
* In May with 48 slots and multi-code baskets, adding 21733 and 22804 raises coverage from 6 to 10 of 1,523. Three gains require both. Sequential reaches 8. All four policies cover only two in June.
* January with 256 slots improves from 47 to 51. In February it covers 43 against 45 unchanged and loses three formerly covered baskets, exceeding the planning ceiling. Recheck against the actual batch.
* In the [synthetic example](examples/pair.csv), TEA and TIN unlock 12 orders together. Dropping LID and SOAP costs two. The result is 18 against 8 unchanged and 11 sequentially. With a zero loss allowance every productive exchange is blocked.
* [Case sensitivity](evidence/case.json) repeats the experiment after uppercasing and deduplicating codes in each basket. This alters 10 decisions, 16 planning scores and 14 later scores. Without a catalogue, either merging distinct items or splitting aliases can distort coverage. The default preserves original codes.

## Implementation and correctness

The CLI and module worker share the parser, solver and replay. For a rack R, removals D and additions A, a previously complete basket is lost exactly when it intersects D. This loss is independent of A. Index individual hits and subtract pair overlap once for two removals. Filter removals by locks and loss cap, sort by loss then codes.

Group incomplete baskets by the missing set relative to R. Sets larger than two and baskets larger than the rack cannot gain. Evaluate all productive singles and every observed two-code deficit. Other pairs only need two productive singles. Without a joint deficit, an unused addition and one removal can be dropped without worsening coverage or loss, winning any tie on fewer moves.

For a fixed A, the sum of counts for all nonempty missing sets contained in A bounds gains. Subtract the ordered loss to bound the final score. Stop scanning removals when the bound cannot win, including ties on fewer swaps, fewer losses, sorted additions then sorted removals. For remaining candidates, exclude potential gains that need a removed item. For pairs without joint deficits the partner list is sorted by decreasing singleton count then ID. The best possible bound for a fixed first code thus decreases or breaks ties in increasing ID order. Joint deficits were already evaluated separately.

With n free slots and u productive outside codes, the worst case includes O(n²u²) combinations plus basket scans. Each index/search pass charges for overlap work, partner iterations, removal bounds and scored group rows. Above 32 million work units the program refuses the instance. This guard is neither a time guarantee nor a memory cap. No heuristic result is silently substituted.

The frequency comparator maximizes covered SKU lines. For each feasible exchange size it takes the highest outside frequencies and minimizes removed frequency among allowed sets, preferring fewer exchanges on equal net improvement. Sequential fixes the best strictly improving single swap, then finds the best permitted extension under the original cap. Direct before/after replay checks each proposal. Only PickPair emits per-basket change details.

## Verification

Use Node 24 and CPython 3.12. Use fresh paths for outputs. On Linux choose an allowed logical CPU for taskset.

```sh
set -e -o pipefail
node --test verify.mjs
node cli.mjs demo demo-result | cmp - evidence/demo.json
node cli.mjs check demo-result/input.csv 2 2 demo-result
python3 -I -B check-cli.py
python3 -I -B oracle.py | cmp - evidence/oracle.json
node benchmark.mjs | cmp - evidence/replay.json
node benchmark.mjs --case | cmp - evidence/case.json
taskset -c 0 node --max-old-space-size=96 benchmark.mjs --stress
python3 -I -B release.py PickPair.zip
```

The Python [independent enumerator](oracle.py) checked 65,612 candidate racks across 3,036 cases including 2,000 seeded cases (832717). It rejected 11 deliberately wrong answers. The 16 Node groups include separate comparison of all three methods on 1,023 collections and 512 seeded inputs (609221). Suites overlap. Process checks corrupt each output, reject invalid UTF-8 and verify a full 4 MB payload after a longer code is substituted.

[Stress run](evidence/time.json) used a single logical AMD EPYC 9V74 CPU, Linux x64 and Node 24.22.3. A synthetic 256-slot rack with 20,000 orders, 1,400 alternatives and loss limit 30 used seed 4391781. Five trials rotated method order. Median solver times were 50.329 ms exact, 55.258 ms frequency and 67.362 ms sequential. Peak process RSS across all three was 148,304 KiB. The 96 MiB flag controls old space only. An earlier uncapped run using sets for short baskets approached the 256 MiB criterion at 259,520 KiB. The implementation now uses arrays for up to 16 codes. Variability and different scoring work preclude a speed ranking. Large adversarial inputs may be refused.

For browser verification with chromium on PATH, install the test-only dependencies in a virtual environment, then run against the static subpath. This covers Chromium viewports, keyboard controls, document language, labelled inputs, asset digests, console, local import, receipt downloads and comparison to the CLI. It does not establish full accessibility compliance or physical-device compatibility.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -B browser.py shots
```

Optional online data rebuild uses the pinned source checksum. Compare decompressed content because gzip versions can differ.

```sh
python3 -I -B prepare.py rebuilt.csv.gz | cmp - evidence/source.json
gzip -dc rebuilt.csv.gz | cmp - <(gzip -dc examples/months.csv.gz)
```

The ZIP adds a checksum manifest. After extraction run `sha256sum -c MANIFEST.sha256` inside PickPair. With the same Python and compression library, rebuilding yields identical bytes. See [acceptance plan](ACCEPTANCE.md).
