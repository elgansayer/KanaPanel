#!/usr/bin/env python3
"""Benchmarks Manga OCR on KanaPanel-owned Japanese test images from benchmark-local-ocr.mjs."""
import json
import os
import re
import time
import unicodedata
from pathlib import Path

cache_root = Path.home() / ".cache" / "kanapanel-ocr-benchmark"
os.environ.setdefault("HF_HOME", str(cache_root / "huggingface"))

from manga_ocr import MangaOcr
from PIL import Image

EXPECTED = ["あ、雨だ。", "にゃあ……", "寒いでしょう？", "いっしょに帰ろう！", "おやすみ、ねこちゃん。"]

def normalize(text: str) -> str:
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))

started = time.monotonic()
ocr = MangaOcr()
comic_results = []
for index, expected in enumerate(EXPECTED, start=1):
    image = cache_root / "fixtures" / f"comic-page-{index}.webp"
    prediction = ocr(Image.open(image))
    comic_results.append({"page": index, "exactMatch": normalize(expected) in normalize(prediction)})

synthetic_image = cache_root / "fixtures" / "ja.png"
synthetic_expected = "雨の日に猫を見つけた。"
synthetic_prediction = ocr(Image.open(synthetic_image))
print(json.dumps({
    "engine": "manga-ocr 0.1.16 / kha-white/manga-ocr-base, CPU",
    "ownedComicExactMatches": sum(result["exactMatch"] for result in comic_results),
    "ownedComicPages": len(comic_results),
    "ownedComicResults": comic_results,
    "syntheticJapaneseExactMatch": normalize(synthetic_expected) in normalize(synthetic_prediction),
    "elapsedSeconds": round(time.monotonic() - started, 2),
}, ensure_ascii=False, indent=2))
