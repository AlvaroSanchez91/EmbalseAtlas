"""Añadir únicamente semanas completas y válidas de MITECO."""
import json
import sys
import tempfile
import zipfile
from datetime import date
from pathlib import Path
from access_parser import AccessParser

root = Path(__file__).resolve().parents[1]
file = root / 'assets/historicos.js'
history = json.loads(file.read_text('utf8').split('=', 1)[1].strip().rstrip(';'))
stations = json.loads((root / 'scripts/estaciones.json').read_text('utf8'))
lookup = {(name, basin): (slug, ref) for slug, (name, basin, ref) in stations.items()}
assert set(stations) == set(history) and len(lookup) == len(history)

with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(sys.argv[1]) as archive:
    db = AccessParser(archive.extract('BD-Embalses.mdb', tmp))
    table, = [name for name in db.catalog if name.startswith('T_Datos Embalses')]
    rows = db.parse_table(table)

updates = {key: {} for key in history}
matched = set()
fields = 'FECHA EMBALSE_NOMBRE AMBITO_NOMBRE AGUA_TOTAL AGUA_ACTUAL'.split()
for stamp, name, basin, capacity, volume in zip(*(rows[f] for f in fields), strict=True):
    if (name, basin) not in lookup:
        continue
    key, ref = lookup[name, basin]
    day = str(stamp)[:10]
    last = history[key]['rows'][-1][0]
    if day == last:
        matched.add(key)
    if day <= last or not day[:4].isdigit() or date.fromisoformat(day) > date.today():
        continue
    capacity, volume = (float(str(x).replace(',', '.')) for x in (capacity, volume))
    if not capacity or not 0 <= volume <= capacity * 1.15:
        raise ValueError((key, day, capacity, volume))
    value = (round(100 * volume / (ref or capacity), 3), volume)
    if updates[key].setdefault(day, value) != value:
        raise ValueError((key, day, 'duplicado'))

print('Coincidencias', sorted(matched), 'Última fecha fuente', max(str(d)[:10] for d in rows['FECHA']))
if matched != set(history):
    raise ValueError(('Falta fecha de referencia', set(history)-matched))
for key, data in updates.items():
    for day, (percent, volume) in sorted(data.items()):
        history[key]['rows'].append([day, percent])
        history[key]['latestVolume'] = volume
    print(key, len(data), history[key]['rows'][-1])
if any(updates.values()):
    file.write_text('window.ATLAS_HISTORY = '+json.dumps(history, ensure_ascii=False, separators=(',', ':'))+';\n', encoding='utf8')

