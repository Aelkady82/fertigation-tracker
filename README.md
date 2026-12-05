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

## Web app (PWA)

A dependency-free web app in `web/` for logging irrigation windows and fertigation products per zone, with monthly totals. It runs in any modern browser and can be installed on a phone home screen. Data is stored in the browser's localStorage on that device.

Features:

- Zones (add, delete when unused)
- Entries with an irrigation window (start/end), a fertigation product (quantity and unit), or both
- Report: fertigation totals per month, product and unit; irrigation hours per zone and month
- CSV import (the template format above, plus an optional `zone` column) and CSV export
- Offline after first load (service worker)

Run it locally:

```bash
python3 -m http.server 8000 --directory web
# then open http://localhost:8000
```

Service workers need HTTPS or localhost, so host the `web/` folder on a static host to use it on phones.

Run the unit tests (Node 18+):

```bash
npm test
```

## Status

- Web app: MVP. Single-device storage, no accounts or sync yet. UI is in English; names and notes accept Arabic text.
- Python CLI: reads CSV only, writes Excel. PDF and Odoo imports are not included yet.
- Overnight irrigation windows (crossing midnight) are not supported yet.

## License

MIT
