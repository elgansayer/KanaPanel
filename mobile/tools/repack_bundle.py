#!/usr/bin/env python3
"""Repacks a signed bundle at the highest zip compression: repack_bundle.py IN.aab OUT.aab

Every entry keeps its content, so the signature stays valid. It stops if any entry differs.
"""
import sys
import zipfile

src, dst = sys.argv[1:]
with zipfile.ZipFile(src) as i, zipfile.ZipFile(dst, "w") as o:
    for entry in i.infolist():
        o.writestr(entry, i.read(entry), compress_type=entry.compress_type, compresslevel=9)
with zipfile.ZipFile(src) as i, zipfile.ZipFile(dst) as o:
    if i.namelist() != o.namelist() or any(i.read(n) != o.read(n) for n in i.namelist()):
        sys.exit("repacked bundle differs from the original")
