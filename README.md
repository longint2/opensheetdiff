# OpenSheetDiff

[简体中文](README.zh-CN.md) · [Download offline app](https://github.com/longint2/opensheetdiff/releases/latest/download/OpenSheetDiff.html) · [Regression fixtures](test/cases)

**Compare two spreadsheets by ID, even when the rows have moved.** See added orders, removed records and changed cells with the original row numbers. Duplicate headers or keys stop the comparison and point to the conflict.

Download **OpenSheetDiff.html** and open the saved file in a recent desktop browser. No installation, account, upload or local server. Chrome is the tested browser. The app includes sample orders and an English / Chinese switch.

![Six changes in two sample order lists](docs/preview.png)

## Try the sample

The built-in example matches records on `order_id`. It treats `amount` as an exact decimal. Expect **2 added, 1 removed, 3 changed and 4 unchanged**. The changed rows contain four edited cells.

1. Replace A with the original file and B with the updated file. Selecting the first file removes both samples. Choose a worksheet for each workbook.
2. Review **Match by**. Select multiple columns if one does not identify a unique row. The initial selection is a suggestion.
3. Choose **Exact decimals** for amounts. Use **Ignore columns** for fields such as export timestamps. The remaining fields use exact text. Select **Compare tables**.
4. Filter by change type or search the details. A and B line numbers refer to the original inputs, including the header.

**Save counts** exports only a status and counts. **Save details** and **Save HTML report** include every change, regardless of filters. They include keys, edited values, and all included fields for added or removed rows. Review before sharing. The standalone report can be searched offline. No source file is modified.

## Compare exports with renamed headers

If the two tables have different column names, **Pair renamed columns** shows unmatched fields from A and B. Pick one from each list, select **Pair columns** and review the suggested key. Names already present in both tables match automatically. Each unmatched field can belong to only one pair.

Try the [bilingual sample](test/cases/10-mapped) with the two pairs below. Record `002` moved from row 3 to row 2 and its amount changed from 20.00 to 20.01. Record `001` kept its value, even though the new file displays fewer decimal places.

~~~sh
node cli.js test/cases/10-mapped/before.csv test/cases/10-mapped/after.csv --key order_id --decimal amount --map order_id=订单号 --map amount=总额
~~~

Rules and results use A’s names. Details include the selected pairs, and the counts-only export omits them. Ignoring a pair excludes both values. Clear that exclusion before unpairing. Replacing either input or changing sheets clears the pairs. If a header contains `=`, use the browser instead of the CLI.

![Column pairs and original row numbers](docs/mapped.png)

## Ignore noisy columns

Suppose both exports have an `updated_at` field that changes on every export, and only A has an `internal` column. Pick both in **Ignore columns** and compare again. Unmatched columns are labelled **A only** or **B only**. Exclusions reset when you replace a file or change sheets.

The report lists excluded column names. Their cell values are omitted from comparisons, search and detail exports, including added and removed rows. This rule applies only to the selected columns. Values repeated elsewhere may still appear. File validation still checks duplicate headers, malformed rows and unsupported Excel cells. Clear a key or decimal selection before ignoring that field.

## How the comparison works

- The first CSV record or first nonempty worksheet row supplies column names. Header edges are trimmed. Names must be unique and nonempty. Both tables must have the same columns after mapping and exclusions, in any order. Data whitespace and case are significant.
- Keys stay as text. `001` differs from `1`. A tuple of key values identifies each record. Blank key components and nonunique keys stop the run. The first blocking problem is shown.
- Plain decimal comparison normalizes sign and zeros without converting to floating point. `1.00` equals `1`, while `0.10000000000000001` differs from `0.1`. Blanks differ from zero. Currency symbols, digit grouping, exponent notation and surrounding whitespace are rejected in decimal columns.
- CSV uses UTF-8 and comma separators. TSV uses tabs. Double quotes can wrap delimiters and newlines. Escape a quote by doubling it. The first physical line of each record is reported. Blank lines within the file are records and must validate.
- The browser reads ordinary unencrypted XLSX worksheets, including shared strings and inline text. It compares stored values as text, ignoring display styles. Dates may appear as serial numbers. Blank worksheet rows are skipped, and hidden rows with values are included. Formula cells, merged ranges and Excel error cells stop the comparison. Export values first. Legacy XLS, formatting, macros and formula evaluation are outside this release.
- Keep identifiers as text **at the source**. Numeric cells with a display mask like 0000 can already have lost leading zeros. Digits lost upstream cannot be recovered.
- Limits per input are 12 MiB, 50,000 data rows, 512 columns and 500,000 cells including the header. Each XLSX XML part read is limited to 20 MiB. Files are processed in memory.

## CLI for CSV and TSV

Use Node.js 20 or newer. The command and the offline browser share the comparison engine.

~~~sh
node cli.js test/cases/07-decimal/before.csv test/cases/07-decimal/after.csv --key order_id --decimal amount --summary
~~~

The example exits with **1** because one amount changed. Repeat `--key` for composite keys and `--decimal` for multiple decimal columns. Without `--summary`, stdout contains JSON details. Exit codes are 0 for equal, 1 for changed and 2 for input errors or ambiguous comparisons. Errors go to stderr and may include field names.

Use `--ignore` once per excluded column. A typo, repeated selection or overlap with a key or decimal field is an input error. This example returns one addition, one removal, one changed amount and one unchanged row.

~~~sh
node cli.js test/cases/09-ignored/before.csv test/cases/09-ignored/after.csv --key order_id --ignore updated_at --ignore internal
~~~

## Development

~~~sh
node --test test/core.test.js
node build.js
~~~

The build inlines the HTML template, CSS and plain JavaScript in one file. Include the rebuilt file with source changes. The optional browser test requires Google Chrome and the development-only `playwright-core` package. Run `node test/browser.cjs` to check XLSX reading, narrow screens, reports and escaping.

The [duplicate-header case](test/cases/01-duplicate-header) was inspired by [daff #215](https://github.com/paulfitz/daff/issues/215). All examples are synthetic. The two XLSX test workbooks exercise inline and shared strings produced by openpyxl and XlsxWriter.

For a bug report, provide a small invented pair of inputs, selected columns and expected counts. Keep customer data and exported reports private.

[MIT](LICENSE)
