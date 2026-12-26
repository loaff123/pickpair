# PickPair

[Open the interactive planner · 在线体验](https://loaff123.github.io/pickpair/)

Two changes to a 128-slot fast-pick zone raised complete coverage from 53 to 70 of 2,005 October baskets in a historical replay. Picking by frequency covered more individual lines but only 59 complete baskets.

PickPair finds the best **zero, one or two simultaneous exchanges** for a known batch. Lock essential SKUs and cap how many previously complete baskets may lose coverage. Review exactly which baskets change. One SKU takes one slot, with enough stock for every order. Check space, stock, replenishment and handling costs separately before moving goods.

[Technical report](REPORT.md) · [Acceptance criteria](ACCEPTANCE.md) · [简体中文](#简体中文)

## Try it offline

From the project directory with Node.js 24, run one command. No npm install, accounts or network access required.

```sh
node cli.mjs demo
```

Expect additions 23084 and 23284 and removals 20712 and 20727. With the same rack change, November rises from 67 to 88 of 2,751 baskets. **Future gains are uncertain.** In 60 overlapping settings, next-month coverage beat frequency 17 times, tied 15 times and trailed 28 times. The exact search beat sequential swaps on the planning month in only three settings.

For the bilingual interface, serve a local folder and visit [the local app](http://127.0.0.1:8000/pickpair/) in a recent browser with module workers and gzip decompression support.

```sh
python3 -B release.py --site demo-web/pickpair
python3 -m http.server 8000 -b 127.0.0.1 -d demo-web
```

Try **May · Pair gain** to see three baskets that require both additions. Try **Jan · Reversal** to see a better January plan lose two complete baskets in February. Presets restore both limits to two and clear locks. Select the simulated pair example and lower Max lost to zero to see why the original assortment stays. Imported orders are processed in a browser worker. Use anonymous SKU codes and keep exported data private.

## Plan and audit a batch

```sh
node cli.mjs plan examples/pair.csv 2 2 result
node cli.mjs check result/input.csv 2 2 result
```

Arguments after the file give maximum swaps and maximum lost baskets, then a new output directory. Omit the directory for a summary. Check recomputes all four files and reports any byte mismatch. Keep a trusted copy of the original input and limits to detect changes to them. Exit code 2 indicates a rejected request or failed check.

```csv
kind,count,items
rack,0,A B C
lock,0,A
order,4,A D
order,5,D E
order,1,B
later,2,B C
```

* Use plain UTF-8 and the exact header, one rack, optional lock subset, positive integer basket counts and optional later orders. No quotes, empty rows or duplicate codes within a row. Use single spaces between codes. Keep leading zeros. Each identifier matches `[A-Za-z0-9][A-Za-z0-9_.-]{0,29}` and case matters.
* Use 1–256 slots and at most 5,000 distinct SKUs overall. Each period allows 25,000 rows, 250,000 SKU entries before weighting and a billion baskets. Both periods together allow 4,000,000 bytes of order rows with LF endings and a final newline. The entire file is limited to 4,016,400 bytes. Loss cap ranges from zero to a billion. Excessive search work stops with an error.
* Save **input.csv** with locks and **plan.json** with the two limits and comparisons. **changes.csv** uses one-based row numbers within each period. **next.csv** retains baskets and replaces the rack. Importing it starts a new exchange and loss budget. The recommendation covers the final set only.

## Reproduce

[Run the checks](REPORT.md#verification) against [saved evidence](evidence). The [runtime record](runtime.lock) lists tested versions. Only browser tests require [Python packages](requirements.txt).

## Data and rights

The retail sample adapts Daqing Chen, [Online Retail](https://doi.org/10.24432/C5BW33), UCI Machine Learning Repository (2015), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Positive merchandise lines were filtered, collapsed to SKU sets and aggregated by month. Invoice and customer identifiers were removed. Racks are simulated. This data licence applies to the adapted data. No separate software licence is granted.

## 简体中文

PickPair 为快拣区挑选最多两种同时换入的商品。它按已知订单计算能在区内配齐的整单数，支持锁定商品和限制原本能配齐、换货后却配不齐的订单数。新增订单不能抵消这个上限。假设每种商品占一格且库存充足。实际操作前还要核对体积、数量、补货和搬运成本。

用 Node.js 24 运行 `node cli.mjs demo` 即可离线复现。模拟的 128 个货位按 9 月订单频次初始化。10 月 2,005 单中，配齐数从 53 增至 70，按商品行频次优化只能配齐 59 单。11 月回放从 67 增至 88 单。60 组设置中，次月对频次法为 17 胜、15 平、28 负。结果适用于输入订单，不能保证下期收益。

按上文命令启动网页，点击右上角切换语言。试用“5 月 · 组合收益”和“1 月 · 后期变差”查看真实订单与模拟货架的组合。网页在浏览器内处理导入数据。案例会恢复两次交换和两单损失上限，并清空锁定。

按上方 CSV 示例写入当前货架 rack、可选锁定 lock、决策期 order 和可选留出期 later。次数是订单数，每行商品去重、区分大小写、用单个空格分隔。逐期最多 25,000 行、25 万个商品项和十亿单，两期订单行共 4 MB，货位 1–256 个，总商品种类不超过 5,000。运行 `node cli.mjs plan examples/pair.csv 2 2 result`，再用 `node cli.mjs check result/input.csv 2 2 result` 复核四份文件。变动行号从各期第 1 行起算。重新导入 next.csv 会重置预算。

[技术报告](REPORT.md)提供复现命令、边界与反例。零售样本来自上方注明的 UCI Online Retail，按 CC BY 4.0 授权，已去除客户和发票标识并按月汇总。软件未另授许可。
