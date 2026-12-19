# Security policy

A workbook is data from somewhere else: an uploaded file, a document in a
database, a collaborator's edit. The package is built so that no cell, file or
message becomes active content in the page.

## What is guaranteed

- **Text is text.** Cell values, sheet names, link labels and chart titles are
  rendered as text nodes or escaped SVG text; no field of the model is ever
  inserted as HTML. The cell editor is a plain `<textarea>`.
- **No requests of its own.** Without a provider the editor fetches nothing.
  With `httpProvider`, requests go only to the `base` you give it, with the
  page's cookies (`credentials: same-origin`) and the headers you pass.
- **Formulas cannot reach out.** The engine evaluates arithmetic, text and
  lookups over the workbook itself. It has no function that reads a file, a
  URL or the page, and no external workbook references.
- **Links are checked.** Only web, mail, phone, `ftp`, relative and in-workbook
  addresses are accepted; `javascript:` and `data:` are refused.
- **Parsing is strict.** `parseWorkbook` and `parseChart` keep only known
  fields, check colours, references and numbers, and refuse unknown versions.
  `readXlsx` limits the archive (entries, size after unpacking, nesting of
  XML, number of cells and sheets), and refuses encrypted and Zip64 files.
- **CSV does not execute.** Import does not turn text beginning with `=` into a
  formula unless asked; export guards text a spreadsheet would run as a
  formula.
- **Clipboard.** Pasted data goes through the same commands as any edit.

## What the host is responsible for

- **Permissions.** `SheetServer` orders and limits batches; it does not know
  users. Check that the sender may edit the workbook before `receive`, and that
  a reader may read it before serving the snapshot, batches and presence.
- **Limits.** Keep request size limits in the transport as well; the server
  limits calls, changes and size of one batch (`ServerLimits`).
- **Files you serve.** A saved `.xlsx` or CSV contains what users typed; treat
  it as user content where you offer it for download.

## Reporting a vulnerability

Please report privately through GitHub's
[security advisories](https://github.com/dskripchenko/sheet/security/advisories/new)
rather than an issue.
