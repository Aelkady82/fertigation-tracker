# Fertigation Tracker

أداة بسيطة لتجميع كميات التسميد والري من جدول يومي، وإخراج تقرير Excel شهري بالعربي (من اليمين لليسار).

A small tool that totals daily fertigation quantities from a CSV schedule and writes a monthly Excel report, with right-to-left Arabic headers.

## Quick start

```bash
pip install -r requirements.txt
python fertigation_report.py template/schedule_template.csv report.xlsx
```

## CSV format

| column | meaning |
|---|---|
| date | YYYY-MM-DD |
| product | product name |
| quantity | number (no units inside) |
| unit | kg, L, g, mm, ... |
| irrigation_start | optional, HH:MM |
| irrigation_end | optional, HH:MM |
| notes | optional |

Quantities are never added across different units.

## Status

Early version. Reads CSV only. Importing PDF or Odoo exports is not included yet.

## License

MIT
