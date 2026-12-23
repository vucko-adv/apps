#!/usr/bin/env python3
"""Refreshes blitzer-kit/, Blitzer's own copy of what it is built from (kit/ without its emulator, and the shared/
files its app.json names).

    python tools/blitzer/sync_kit.py

The Store offers an app again, with its version unchanged, when anything it is built from changes. Built from the
shared kit/, Blitzer showed an update with every Zeiger release that touched it. So: run this only for a Blitzer
release, with a version bump in the same commit.
"""
import json, os, shutil

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'blitzer-kit')
SKIP = shutil.ignore_patterns('emu', '__pycache__', '*.pyc')

for part in ('kit', 'shared'):
    shutil.rmtree(os.path.join(OUT, part), ignore_errors=True)
shutil.copytree(os.path.join(ROOT, 'kit'), os.path.join(OUT, 'kit'), ignore=SKIP)
os.makedirs(os.path.join(OUT, 'shared'))
with open(os.path.join(ROOT, 'apps', 'blitzer', 'app.json'), encoding='utf-8') as f:
    names = json.load(f).get('shared', [])
for name in names:
    shutil.copy(os.path.join(ROOT, 'shared', name), os.path.join(OUT, 'shared', name))
print('blitzer-kit: kit and %s copied; bump Blitzer\'s version with it' % ', '.join(names))
