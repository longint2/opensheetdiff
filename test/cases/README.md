# 表格对比回归样本

所有数据都是虚构的。每个子目录包含 before.csv 和 after.csv。预期结果记录在 cases.json。默认按 order_id 对齐，按字符串保留标识符，缺少明确列映射或主键不唯一时停止自动匹配。金额按十进制比较。这里记录的是推荐的产品行为。

## 复现实验

实测环境为 macOS、Node 24.6.0 和 npm 包 daff 1.4.2。已安装对应版本时，可在解压后的 table-cases 目录运行下列命令。

~~~sh
daff --fail-if-diff 01-duplicate-header/before.csv 01-duplicate-header/after.csv
echo $?
daff --fail-if-diff 02-unique-header/before.csv 02-unique-header/after.csv
echo $?
daff --fail-if-diff 02-unique-header/before.csv 02-unique-header/before.csv
echo $?
~~~

依次观察到 0、1、0。首组有两个同名 amount 列，两个位置均由 125 改为 126，但命令没有报出变化。第二组只改变表头命名方式，命令检出差异。第三组使用完全相同的输入作为对照。测试线索来自 [daff #215](https://github.com/paulfitz/daff/issues/215)。该现象只在上述版本实测。其余组是为候选产品设计的验收样本，没有据此评价其他软件。


## 10-mapped

将 order_id 配对到订单号，amount 配对到总额。按 order_id 匹配，以十进制比较 amount。预期新增、删除、修改、未变各一行。没有配对时应中止并提示表头不一致。
