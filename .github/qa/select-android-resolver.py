"""Select only an exact label or the one-time action from Android's stock chooser."""
from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET

path, stage, label = sys.argv[1:]
if not Path(path).is_file():
    raise SystemExit(1)
tree = ET.parse(path)
targets = []
for node in tree.iter('node'):
    attrs = node.attrib
    if attrs.get('package') != 'android' or attrs.get('enabled') != 'true':
        continue
    text = attrs.get('text', '').strip()
    content = attrs.get('content-desc', '').strip()
    if stage == 'app':
        if label not in (text, content): continue
    elif stage == 'once':
        if attrs.get('resource-id') != 'android:id/button_once' and text.casefold() != 'just once':
            continue
    else:
        raise SystemExit(2)
    match = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', attrs.get('bounds', ''))
    if match:
        left, top, right, bottom = map(int, match.groups())
        if right > left and bottom > top:
            targets.append(((left + right) // 2, (top + bottom) // 2))
if len(set(targets)) != 1:
    raise SystemExit(1)
print(*targets[0])
