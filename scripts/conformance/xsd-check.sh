#!/usr/bin/env bash
# Validate every part of the given workbooks against the ECMA-376 Transitional
# schemas (scripts/fetch-ooxml-schemas.sh): the workbook, styles, worksheets,
# drawings and charts.
#
# Usage: scripts/conformance/xsd-check.sh [xlsx-file ...]
#   default: every .xlsx in build/conformance
#
# Env: XMLLINT overrides the binary. Exits non-zero on any invalid part.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
XSD_DIR="$ROOT/.cache/ooxml-xsd"
XMLLINT="${XMLLINT:-xmllint}"

[ -f "$XSD_DIR/sml.xsd" ] || { echo "Schemas not cached - run scripts/fetch-ooxml-schemas.sh first" >&2; exit 2; }

if [ "$#" -gt 0 ]; then
    FILES=("$@")
else
    FILES=("$ROOT"/build/conformance/*.xlsx)
fi
[ -f "${FILES[0]}" ] || { echo "No workbooks - run SHEET_CONFORMANCE_DIR=build/conformance pnpm exec vitest run tests/conformance.spec.ts first" >&2; exit 2; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fail=0
found=0
check() {
    local schema="$1" part="$2" label="$3"
    found=$((found + 1))
    if "$XMLLINT" --noout --schema "$XSD_DIR/$schema" "$part" 2> "$WORK/err.txt"; then
        echo "PASS $label"
    else
        echo "FAIL $label" >&2
        sed 's/^/  /' "$WORK/err.txt" | head -8 >&2
        fail=1
    fi
}

for xlsx in "${FILES[@]}"; do
    dir="$WORK/$(basename "$xlsx" .xlsx)"
    mkdir -p "$dir"
    unzip -oq "$xlsx" -d "$dir"
    name="$(basename "$xlsx")"
    for part in "$dir"/xl/workbook.xml "$dir"/xl/styles.xml "$dir"/xl/worksheets/sheet*.xml; do
        [ -f "$part" ] && check sml.xsd "$part" "$name:${part#"$dir"/}"
    done
    for part in "$dir"/xl/drawings/drawing*.xml; do
        [ -f "$part" ] && check dml-spreadsheetDrawing.xsd "$part" "$name:${part#"$dir"/}"
    done
    for part in "$dir"/xl/charts/chart*.xml; do
        [ -f "$part" ] && check dml-chart.xsd "$part" "$name:${part#"$dir"/}"
    done
done

[ "$found" -gt 0 ] || { echo "No SpreadsheetML parts found" >&2; exit 2; }
echo "$found parts checked"
exit "$fail"
