"""Build a monthly fertigation totals report (Excel, RTL) from a CSV schedule.

Quantities are summed per (month, product, unit). Different units are never
added together, so kg and L stay on separate rows.

Usage:
    python fertigation_report.py schedule.csv report.xlsx
"""
import csv
import sys
from collections import defaultdict
from datetime import date

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

HEADERS = ["الشهر", "المنتج", "الوحدة", "الكمية", "عدد أيام الري"]


def read_rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        for line_no, row in enumerate(csv.DictReader(f), start=2):
            try:
                d = date.fromisoformat(row["date"].strip())
                qty = float(row["quantity"])
            except (KeyError, ValueError) as exc:
                raise SystemExit(f"Line {line_no}: invalid date or quantity ({exc})")
            yield d, row["product"].strip(), row["unit"].strip(), qty


def summarize(rows):
    totals = defaultdict(lambda: {"qty": 0.0, "days": set()})
    for d, product, unit, qty in rows:
        key = (f"{d.year}-{d.month:02d}", product, unit)
        totals[key]["qty"] += qty
        totals[key]["days"].add(d)
    return totals


def write_report(totals, out_path):
    wb = Workbook()
    ws = wb.active
    ws.title = "الإجمالي الشهري"
    ws.sheet_view.rightToLeft = True

    header_fill = PatternFill("solid", fgColor="1F4E78")
    for col, h in enumerate(HEADERS, start=1):
        cell = ws.cell(row=1, column=col, value=h)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")

    for r, ((month, product, unit), v) in enumerate(sorted(totals.items()), start=2):
        ws.cell(row=r, column=1, value=month)
        ws.cell(row=r, column=2, value=product)
        ws.cell(row=r, column=3, value=unit)
        ws.cell(row=r, column=4, value=round(v["qty"], 2))
        ws.cell(row=r, column=5, value=len(v["days"]))

    for col, width in zip("ABCDE", [12, 22, 10, 14, 16]):
        ws.column_dimensions[col].width = width
    wb.save(out_path)


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python fertigation_report.py schedule.csv report.xlsx")
    totals = summarize(read_rows(sys.argv[1]))
    write_report(totals, sys.argv[2])
    print(f"Wrote {len(totals)} rows to {sys.argv[2]}")


if __name__ == "__main__":
    main()
