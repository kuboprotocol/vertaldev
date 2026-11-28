#!/usr/bin/env python3
"""Acha um nó no dump do uiautomator e imprime o centro "x y".
uso: ui.py DUMP.xml REGEX [--attr text|class|id|desc|any] [--enabled] [--clickable] [--not REGEX] [--class REGEX] [--text] [--all]
Sem resultado: sai com código 1."""
import re, sys, xml.etree.ElementTree as ET

def main():
    a = sys.argv[1:]
    path, rx = a[0], re.compile(a[1], re.I)
    attr = a[a.index('--attr') + 1] if '--attr' in a else 'any'
    keys = {'text': ['text'], 'class': ['class'], 'id': ['resource-id'], 'desc': ['content-desc'],
            'any': ['text', 'content-desc', 'resource-id']}[attr]
    try:
        root = ET.parse(path).getroot()
    except Exception:
        sys.exit(1)
    hits = []
    for n in root.iter('node'):
        if '--enabled' in a and n.get('enabled') != 'true':
            continue
        if '--clickable' in a and n.get('clickable') != 'true':
            continue
        if '--class' in a and not re.search(a[a.index('--class') + 1], n.get('class', '') or ''):
            continue
        if '--not' in a and re.search(a[a.index('--not') + 1], n.get('text', '') or '', re.I):
            continue
        if any(rx.search(n.get(k, '') or '') for k in keys):
            m = re.match(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', n.get('bounds', ''))
            if not m:
                continue
            x1, y1, x2, y2 = map(int, m.groups())
            if x2 <= x1 or y2 <= y1:
                continue
            hits.append(((x1 + x2) // 2, (y1 + y2) // 2, n))
    if not hits:
        sys.exit(1)
    if '--all' in a:
        for x, y, n in hits:
            print(x, y, n.get('class'), repr(n.get('text')), n.get('enabled'))
    elif '--text' in a:
        print(hits[0][2].get('text', ''))
    else:
        print(hits[0][0], hits[0][1])

if __name__ == '__main__':
    main()
