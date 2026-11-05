#!/usr/bin/env python3
"""Rebuild data/songs.js from data/songs.csv (artist,title per line)."""
import csv, json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
rows, seen = [], set()
with open(root / 'data/songs.csv', newline='', encoding='utf-8') as f:
    for r in csv.reader(f):
        if len(r) < 2: continue
        a, t = r[0].strip(), r[1].strip()
        if not a or not t or (a.lower(), t.lower()) in seen: continue
        seen.add((a.lower(), t.lower())); rows.append({'artist': a, 'title': t})
(root / 'data/songs.json').write_text(json.dumps(rows, ensure_ascii=False, indent=0), encoding='utf-8')
(root / 'data/songs.js').write_text('// Generated from data/songs.csv — edit the CSV and re-run: python3 scripts/build-songs.py\nwindow.SONGS = ' + json.dumps(rows, ensure_ascii=False, indent=1) + ';\n', encoding='utf-8')
print(len(rows), 'songs')
