#!/usr/bin/env python3
"""
process.py — Multi-Manga Panel Slicer, Reading Order, MangaOCR, Spaced-Kana,
Romaji & Optional English Translation Pipeline.

Processes raw manga pages from `data/raw/<series_slug>/chapter_XXXX/page_XXX.jpg`
(and also supports legacy flat `data/raw/chapter_XXXX/`) into:
  - `data/processed/library.json` (multi-manga catalog read by KanaPanel PWA)
  - `data/processed/<series_slug>/manifest.json`
  - `data/processed/<series_slug>/chapter_XXXX/data.json`
  - `data/processed/<series_slug>/chapter_XXXX/panel_XXX.webp`
  - `data/processed/<series_slug>.kanapanel.zip` (all chapters in one file, for the website and the app)

Each dialogue item includes:
  - `speaker_id`
  - `spaced_kana` (MeCab wakachigaki, kanji -> hiragana, katakana preserved)
  - `original_jp` (raw OCR Japanese)
  - `romaji` (Hepburn romaji generated automatically)
  - `tokens` (per-word `{ surface, kana, romaji }` for instant word lookup & Language Island)
  - `translation_en` (populated when `--translate` is passed and `deep-translator` is installed)

Usage:
    # Process all chapters of a manga with masked bubbles:
    python pipeline/process.py --series-slug my-manga --mask-bubbles

    # Process with automatic English translations:
    python pipeline/process.py --series-slug my-manga --mask-bubbles --translate
"""

from __future__ import annotations

import argparse
import json
import logging
import re
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import jaconv
import numpy as np
from fugashi import Tagger
from PIL import Image, ImageDraw
from tqdm import tqdm

# Must match PROCESSED_FORMAT_VERSION in src/utils/processedComic.ts.
FORMAT_VERSION = 1

DEFAULT_RAW_DIR = Path("data/raw")
DEFAULT_OUT_DIR = Path("data/processed")
DEFAULT_LOG_FILE = Path("data/process.log")

KANJI_RE = re.compile(r"[\u4e00-\u9fff\u3400-\u4dbf\u3005]")
KATAKANA_ONLY_RE = re.compile(r"^[\u30a1-\u30fa\u30fc\u30fb]+$")
PUNCT_RE = re.compile(r"^[。、！？…・,.!?\-ー「」『』（）()]+$")


def setup_logging(log_file: Path, verbose: bool = False) -> logging.Logger:
    log_file.parent.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger("kanapanel.process")
    logger.setLevel(logging.DEBUG if verbose else logging.INFO)
    logger.handlers.clear()

    fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s", "%Y-%m-%d %H:%M:%S")
    fh = logging.FileHandler(log_file, encoding="utf-8")
    fh.setLevel(logging.DEBUG)
    fh.setFormatter(fmt)
    logger.addHandler(fh)

    sh = logging.StreamHandler(sys.stdout)
    sh.setLevel(logging.DEBUG if verbose else logging.INFO)
    sh.setFormatter(fmt)
    logger.addHandler(sh)
    return logger


class JapaneseAnalyzer:
    """
    Tokenizes Japanese with fugashi + unidic-lite, outputs spaced kana (wakachigaki),
    Hepburn romaji, per-word tokens, and optional English translation.
    """

    def __init__(self, enable_translate: bool = False, logger: Optional[logging.Logger] = None) -> None:
        self.tagger = Tagger()
        self.kakasi = None
        try:
            import pykakasi  # type: ignore

            self.kakasi = pykakasi.kakasi()
        except Exception:
            if logger:
                logger.info("pykakasi not installed; romaji will be computed client-side by the PWA.")

        self.translator = None
        if enable_translate:
            try:
                from deep_translator import GoogleTranslator  # type: ignore

                self.translator = GoogleTranslator(source="ja", target="en")
            except Exception:
                if logger:
                    logger.warning("--translate requested but deep-translator is not installed; skipping translation_en.")

    def _to_romaji(self, kana: str) -> str:
        if kana == "は":
            return "wa"
        if kana == "へ":
            return "e"
        if kana == "を":
            return "o"
        if self.kakasi is not None:
            parts = self.kakasi.convert(kana)
            return "".join(p.get("hepburn", p.get("orig", "")) for p in parts)
        return ""

    def _merge_broken_tokens(self, tokens: List[Dict[str, str]]) -> List[Dict[str, str]]:
        if len(tokens) <= 1:
            return tokens

        standalone_particles = {
            "は", "が", "を", "に", "へ", "で", "と", "も", "の", "や", "か",
            "ね", "よ", "ぞ", "ぜ", "さ", "わ", "な", "から", "まで", "より",
            "けど", "けれど", "ので", "のに", "でも", "なら", "って",
        }
        bound_suffixes = {
            "て", "た", "たら", "たり", "ます", "ました", "ません", "ませんでした", "ましょう",
            "ない", "なく", "なくて", "なかった", "なきゃ", "なければ", "ず", "ずに",
            "たい", "たく", "たかった", "れる", "れた", "れて", "れない",
            "られる", "られた", "られて", "せる", "せた", "せて", "させる", "させた", "させて",
            "ちゃう", "ちゃった", "ちゃって", "ちまう", "ちまった", "ちまって",
            "てる", "てた", "てて", "てます", "ば", "すぎ", "すぎて", "すぎた", "すぎる",
        }
        te_aux = {"い", "いる", "いた", "いて", "います", "いました", "いません", "いない", "いなかった"}
        lead_attach_re = re.compile(r"^[っッぁぃぅぇぉゃゅょゎァィゥェォャュョヮー〜～―]")
        single_rep_re = re.compile(r"^[あいうえおぁぃぅぇぉアイウエオァィゥェォんンっッー〜～―]$")

        # 1. Collapse repeated single-kana runs (e.g. え え え -> えええ)
        collapsed: List[Dict[str, str]] = []
        i = 0
        while i < len(tokens):
            cur = tokens[i]
            if single_rep_re.match(cur["kana"]):
                j = i + 1
                while j < len(tokens) and tokens[j]["kana"] == cur["kana"]:
                    j += 1
                if j - i >= 2:
                    surf = "".join(t["surface"] for t in tokens[i:j])
                    kana = "".join(t["kana"] for t in tokens[i:j])
                    collapsed.append({"surface": surf, "kana": kana, "romaji": self._to_romaji(kana)})
                    i = j
                    continue
            collapsed.append(cur)
            i += 1

        # 2. Merge leading small kana, elongation marks, and split conjugations
        merged = collapsed
        for _ in range(3):
            out: List[Dict[str, str]] = []
            changed = False
            for tok in merged:
                if not out or PUNCT_RE.match(out[-1]["kana"]) or PUNCT_RE.match(tok["kana"]):
                    out.append(tok)
                    continue
                prev = out[-1]
                should_merge = False
                if lead_attach_re.match(tok["kana"]):
                    should_merge = True
                elif prev["kana"].endswith(("っ", "ッ")) and tok["kana"] in (bound_suffixes | {"ち", "ちゃ", "ちゃっ", "ちまっ"}):
                    should_merge = True
                elif (prev["kana"] == "ち" or prev["kana"].endswith("っち")) and tok["kana"] in {"まった", "まって", "まう", "まっ"}:
                    should_merge = True
                elif prev["kana"] == "れ" and tok["kana"] in {"た", "て", "る", "ない", "ます"}:
                    should_merge = True
                elif prev["kana"] == "さ" and tok["kana"] in {"せ", "せた", "せて", "せる"}:
                    should_merge = True
                elif len(prev["kana"]) >= 2 and prev["kana"].endswith(("て", "で")) and prev["kana"] not in standalone_particles and tok["kana"] in te_aux:
                    should_merge = True
                elif prev["kana"] not in standalone_particles and tok["kana"] in bound_suffixes:
                    should_merge = True

                if should_merge:
                    new_surface = prev["surface"] + tok["surface"]
                    new_kana = prev["kana"] + tok["kana"]
                    out[-1] = {"surface": new_surface, "kana": new_kana, "romaji": self._to_romaji(new_kana)}
                    changed = True
                else:
                    out.append(tok)
            merged = out
            if not changed:
                break
        return merged

    def analyze(self, text: str) -> Dict[str, Any]:
        cleaned = re.sub(r"\s+", "", text or "").strip()
        if not cleaned:
            return {"spaced_kana": "", "romaji": "", "tokens": [], "translation_en": ""}

        raw_tokens: List[Dict[str, str]] = []

        for word in self.tagger(cleaned):
            surface = word.surface
            if not surface:
                continue

            if PUNCT_RE.match(surface) and not re.match(r"^[ー〜～―]+$", surface):
                raw_tokens.append({"surface": surface, "kana": surface, "romaji": surface})
                continue

            if KATAKANA_ONLY_RE.match(surface):
                kana_tok = surface
            elif KANJI_RE.search(surface):
                reading = getattr(word.feature, "kana", None) or getattr(word.feature, "pron", None)
                kana_tok = jaconv.kata2hira(reading) if (reading and reading != "*") else surface
            else:
                kana_tok = surface

            rom = self._to_romaji(kana_tok)
            raw_tokens.append({"surface": surface, "kana": kana_tok, "romaji": rom})

        tokens = self._merge_broken_tokens(raw_tokens)

        closing_punct_re = re.compile(r"^[。、！？…・,.!?:;」』）)\]]+$")
        opening_punct_re = re.compile(r"^[「『（(\[]+$")
        spaced_chunks: List[str] = []
        romaji_parts: List[str] = []
        for idx, tok in enumerate(tokens):
            k = tok["kana"]
            if idx > 0 and not opening_punct_re.match(tokens[idx - 1]["kana"]) and not closing_punct_re.match(k):
                spaced_chunks.append(" ")
            spaced_chunks.append(k)
            if tok.get("romaji"):
                romaji_parts.append(tok["romaji"])

        spaced_kana = re.sub(r"\s{2,}", " ", "".join(spaced_chunks)).strip()
        romaji = " ".join(romaji_parts).strip()

        translation_en = ""
        if self.translator is not None:
            try:
                translation_en = self.translator.translate(cleaned) or ""
            except Exception:
                translation_en = ""

        return {
            "spaced_kana": spaced_kana,
            "romaji": romaji,
            "tokens": tokens,
            "translation_en": translation_en,
        }


def bbox_center(box: Sequence[float]) -> Tuple[float, float]:
    return ((box[0] + box[2]) * 0.5, (box[1] + box[3]) * 0.5)


def bbox_intersection_area(a: Sequence[float], b: Sequence[float]) -> float:
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[2], b[2]), min(a[3], b[3])
    return max(0.0, x2 - x1) * max(0.0, y2 - y1)


def natural_number_key(path_obj: Path) -> Tuple[int, str]:
    match = re.search(r"(\d+)(?!.*\d)", path_obj.stem if path_obj.is_file() else path_obj.name)
    return (int(match.group(1)) if match else 10**9, path_obj.name)


def sort_boxes_japanese_rtl(boxes: List[List[float]]) -> List[int]:
    """
    Orders manga panel or speech-bubble bounding boxes in strict Japanese reading order
    (right-to-left, top-to-bottom) using recursive XY-cut partitioning:
    1. Prefer horizontal gutters (top-to-bottom strip order).
    2. Otherwise split along vertical gutters (right-to-left column order, crucial when a tall
       panel sits beside two vertically stacked sub-panels).
    3. Fallback to overlap-grouped rows sorted right-to-left when boxes overlap without clean gutters.
    """
    if not boxes:
        return []

    def _xy_cut(indices: List[int]) -> List[int]:
        if len(indices) <= 1:
            return indices

        # Step 1: Try horizontal gutter split (top -> bottom)
        by_top = sorted(indices, key=lambda i: (boxes[i][1], -boxes[i][2]))
        h_groups: List[List[int]] = []
        current_group = [by_top[0]]
        current_max_y = boxes[by_top[0]][3]
        for idx in by_top[1:]:
            y1, y2 = boxes[idx][1], boxes[idx][3]
            h = max(1.0, y2 - y1)
            # Clean horizontal separation (allowing tiny 12% overlap margin for slanted frames)
            if y1 >= current_max_y - 0.12 * h:
                h_groups.append(current_group)
                current_group = [idx]
                current_max_y = y2
            else:
                current_group.append(idx)
                current_max_y = max(current_max_y, y2)
        h_groups.append(current_group)

        if len(h_groups) > 1:
            result: List[int] = []
            for grp in h_groups:
                result.extend(_xy_cut(grp))
            return result

        # Step 2: Try vertical gutter split (right -> left)
        by_right = sorted(indices, key=lambda i: (-boxes[i][2], boxes[i][1]))
        v_groups: List[List[int]] = []
        current_col = [by_right[0]]
        current_min_x = boxes[by_right[0]][0]
        for idx in by_right[1:]:
            x1, x2 = boxes[idx][0], boxes[idx][2]
            w = max(1.0, x2 - x1)
            if x2 <= current_min_x + 0.12 * w:
                v_groups.append(current_col)
                current_col = [idx]
                current_min_x = x1
            else:
                current_col.append(idx)
                current_min_x = min(current_min_x, x1)
        v_groups.append(current_col)

        if len(v_groups) > 1:
            result = []
            for col in v_groups:
                result.extend(_xy_cut(col))
            return result

        # Step 3: Fallback for overlapping irregular boxes — sort by top row, then right-to-left
        return sorted(indices, key=lambda i: (round(boxes[i][1] / 40.0), -boxes[i][2], boxes[i][1]))

    return _xy_cut(list(range(len(boxes))))


def assign_bubbles_to_panels(
    panels: List[List[float]],
    texts: List[List[float]],
    is_essential: Optional[List[bool]] = None,
) -> Dict[int, List[int]]:
    mapping: Dict[int, List[int]] = {i: [] for i in range(len(panels))}
    if not panels or not texts:
        return mapping

    for t_idx, t_box in enumerate(texts):
        if is_essential is not None and t_idx < len(is_essential) and not is_essential[t_idx]:
            continue
        best_panel = -1
        best_overlap = 0.0
        for p_idx, p_box in enumerate(panels):
            ov = bbox_intersection_area(t_box, p_box)
            if ov > best_overlap:
                best_overlap = ov
                best_panel = p_idx
        if best_panel == -1:
            tx, ty = bbox_center(t_box)
            best_panel = min(
                range(len(panels)),
                key=lambda p_idx: (tx - bbox_center(panels[p_idx])[0]) ** 2 + (ty - bbox_center(panels[p_idx])[1]) ** 2,
            )
        mapping[best_panel].append(t_idx)
    return mapping


class MagiV2AndOCRRunner:
    def __init__(self, device: str, logger: logging.Logger) -> None:
        import torch
        from manga_ocr import MangaOcr
        from transformers import AutoModel

        self.device = ("cuda" if torch.cuda.is_available() else "cpu") if device == "auto" else device
        logger.info("Loading Magi v2 (`ragavsachdeva/magiv2`) on device=%s ...", self.device)
        self.magi = AutoModel.from_pretrained("ragavsachdeva/magiv2", trust_remote_code=True).to(self.device)
        self.magi.eval()

        logger.info("Loading MangaOCR (`kha-white/manga-ocr-base`) ...")
        self.ocr = MangaOcr(force_cpu=(self.device == "cpu"))

    def detect_page(self, image_np: np.ndarray) -> Dict[str, Any]:
        import torch

        with torch.no_grad():
            return self.magi.predict_detections_and_associations([image_np])[0]

    def read_bubble(self, bubble_crop: Image.Image) -> str:
        return self.ocr(bubble_crop).strip()


def build_speaker_lookup(page_result: Dict[str, Any], chapter_speaker_map: Dict[int, str]) -> Dict[int, str]:
    t2c_pairs = page_result.get("text_character_associations") or []
    cluster_labels = page_result.get("character_cluster_labels") or []
    text_to_speaker: Dict[int, str] = {}
    for pair in t2c_pairs:
        if not isinstance(pair, (list, tuple)) or len(pair) < 2:
            continue
        t_idx, c_idx = int(pair[0]), int(pair[1])
        cluster_id = int(cluster_labels[c_idx]) if c_idx < len(cluster_labels) else c_idx
        if cluster_id not in chapter_speaker_map:
            chapter_speaker_map[cluster_id] = f"Speaker {len(chapter_speaker_map) + 1}"
        text_to_speaker[t_idx] = chapter_speaker_map[cluster_id]
    return text_to_speaker


def clamp_box(box: Sequence[float], width: int, height: int, pad: int = 0) -> Tuple[int, int, int, int]:
    x1 = max(0, int(round(box[0])) - pad)
    y1 = max(0, int(round(box[1])) - pad)
    x2 = min(width, max(x1 + 1, int(round(box[2])) + pad))
    y2 = min(height, max(y1 + 1, int(round(box[3])) + pad))
    return x1, y1, x2, y2


def process_chapter(
    series_slug: str,
    raw_chapter_dir: Path,
    series_out_dir: Path,
    runner: MagiV2AndOCRRunner,
    analyzer: JapaneseAnalyzer,
    mask_bubbles: bool,
    webp_quality: int,
    force: bool,
    logger: logging.Logger,
) -> Optional[Dict[str, Any]]:
    chapter_id = raw_chapter_dir.name
    out_chapter_dir = series_out_dir / chapter_id
    out_data_path = out_chapter_dir / "data.json"

    raw_meta_path = raw_chapter_dir / "meta.json"
    raw_meta: Dict[str, Any] = json.loads(raw_meta_path.read_text(encoding="utf-8")) if raw_meta_path.exists() else {}

    chapter_number = int(raw_meta.get("chapter_number") or re.sub(r"\D+", "", chapter_id) or 1)
    title = raw_meta.get("title") or f"第{chapter_number}話"
    title_kana = analyzer.analyze(title)["spaced_kana"]

    url_prefix = f"/data/processed/{series_slug}/{chapter_id}"

    if not force and out_data_path.exists():
        existing = json.loads(out_data_path.read_text(encoding="utf-8"))
        logger.info("[SKIP] %s/%s already processed (%d panels).", series_slug, chapter_id, len(existing.get("panels", [])))
        return {
            "chapter_id": chapter_id,
            "chapter_number": chapter_number,
            "title": existing.get("title", title),
            "title_kana": existing.get("title_kana", title_kana),
            "panel_count": len(existing.get("panels", [])),
            "data_url": f"{url_prefix}/data.json",
        }

    page_files = sorted(raw_chapter_dir.glob("page_*.jpg"), key=natural_number_key)
    if not page_files:
        return None

    out_chapter_dir.mkdir(parents=True, exist_ok=True)
    panels_output: List[Dict[str, Any]] = []
    chapter_speaker_map: Dict[int, str] = {}
    panel_counter = 0

    for page_num, page_path in enumerate(tqdm(page_files, desc=f"{series_slug}/{chapter_id}", unit="page"), start=1):
        with Image.open(page_path) as pil_im:
            rgb_im = pil_im.convert("RGB")
            img_w, img_h = rgb_im.size
            page_result = runner.detect_page(np.array(rgb_im))

            raw_panels = [list(b) for b in (page_result.get("panels") or [])] or [[0.0, 0.0, float(img_w), float(img_h)]]
            raw_texts = [list(b) for b in (page_result.get("texts") or [])]
            is_essential = page_result.get("is_essential_text")

            panel_order = sort_boxes_japanese_rtl(raw_panels)
            panel_to_texts = assign_bubbles_to_panels(raw_panels, raw_texts, is_essential)
            text_to_speaker = build_speaker_lookup(page_result, chapter_speaker_map)

            for p_idx in panel_order:
                panel_counter += 1
                px1, py1, px2, py2 = clamp_box(raw_panels[p_idx], img_w, img_h, pad=2)
                panel_crop = rgb_im.crop((px1, py1, px2, py2))

                bubble_indices = panel_to_texts.get(p_idx, [])
                if bubble_indices:
                    ordered_local = sort_boxes_japanese_rtl([raw_texts[t] for t in bubble_indices])
                    ordered_bubbles = [bubble_indices[i] for i in ordered_local]
                else:
                    ordered_bubbles = []

                dialogues: List[Dict[str, Any]] = []
                mask_rects: List[Tuple[int, int, int, int]] = []

                for t_idx in ordered_bubbles:
                    tx1, ty1, tx2, ty2 = clamp_box(raw_texts[t_idx], img_w, img_h, pad=4)
                    original_jp = runner.read_bubble(rgb_im.crop((tx1, ty1, tx2, ty2)))
                    if not original_jp:
                        continue

                    rel_x1 = max(0, tx1 - px1)
                    rel_y1 = max(0, ty1 - py1)
                    rel_x2 = min(panel_crop.width, tx2 - px1)
                    rel_y2 = min(panel_crop.height, ty2 - py1)

                    analyzed = analyzer.analyze(original_jp)
                    entry: Dict[str, Any] = {
                        "speaker_id": text_to_speaker.get(t_idx, "Narration"),
                        "spaced_kana": analyzed["spaced_kana"],
                        "original_jp": original_jp,
                        "tokens": analyzed["tokens"],
                    }
                    if panel_crop.width > 0 and panel_crop.height > 0 and rel_x2 > rel_x1 and rel_y2 > rel_y1:
                        entry["bbox"] = [
                            int(round((rel_y1 / panel_crop.height) * 1000)),
                            int(round((rel_x1 / panel_crop.width) * 1000)),
                            int(round((rel_y2 / panel_crop.height) * 1000)),
                            int(round((rel_x2 / panel_crop.width) * 1000)),
                        ]
                    if analyzed["romaji"]:
                        entry["romaji"] = analyzed["romaji"]
                    if analyzed["translation_en"]:
                        entry["translation_en"] = analyzed["translation_en"]
                    dialogues.append(entry)

                    mask_rects.append((rel_x1, rel_y1, rel_x2, rel_y2))

                if mask_bubbles and mask_rects:
                    draw = ImageDraw.Draw(panel_crop)
                    for rect in mask_rects:
                        if rect[2] > rect[0] and rect[3] > rect[1]:
                            draw.rectangle(rect, fill=(255, 255, 255))

                panel_filename = f"panel_{panel_counter:03d}.webp"
                panel_crop.save(out_chapter_dir / panel_filename, format="WEBP", quality=webp_quality, method=6)

                panels_output.append(
                    {
                        "panel_id": f"{series_slug}_{chapter_id}_p{panel_counter:03d}",
                        "page_number": page_num,
                        "panel_index": panel_counter,
                        "image_url": f"{url_prefix}/{panel_filename}",
                        "is_panel_cut": True,
                        "panel_bbox": [
                            int(round((py1 / max(1, img_h)) * 1000)),
                            int(round((px1 / max(1, img_w)) * 1000)),
                            int(round((py2 / max(1, img_h)) * 1000)),
                            int(round((px2 / max(1, img_w)) * 1000)),
                        ],
                        "dialogues": dialogues,
                    }
                )

    chapter_payload = {
        "format_version": FORMAT_VERSION,
        "chapter_id": chapter_id,
        "chapter_number": chapter_number,
        "title": title,
        "title_kana": title_kana,
        "source_uri": raw_meta.get("source_uri", ""),
        "masked_bubbles": mask_bubbles,
        "panel_split_mode": "python",
        "panels": panels_output,
    }
    out_data_path.write_text(json.dumps(chapter_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    return {
        "chapter_id": chapter_id,
        "chapter_number": chapter_number,
        "title": title,
        "title_kana": title_kana,
        "panel_count": len(panels_output),
        "data_url": f"{url_prefix}/data.json",
    }


def write_series_manifest_and_library(
    out_root: Path,
    series_slug: str,
    series_title: str,
    series_title_kana: str,
    source_url: str,
    source_site: str,
    author: str,
) -> Path:
    series_dir = out_root / series_slug
    chapters: List[Dict[str, Any]] = []
    for data_file in sorted(series_dir.glob("chapter_*/data.json")):
        payload = json.loads(data_file.read_text(encoding="utf-8"))
        cid = payload["chapter_id"]
        chapters.append(
            {
                "chapter_id": cid,
                "chapter_number": int(payload.get("chapter_number", 0)),
                "title": payload.get("title", cid),
                "title_kana": payload.get("title_kana", ""),
                "panel_count": len(payload.get("panels", [])),
                "data_url": f"/data/processed/{series_slug}/{cid}/data.json",
            }
        )

    chapters.sort(key=lambda c: (c["chapter_number"], c["chapter_id"]))
    manifest = {
        "format_version": FORMAT_VERSION,
        "series_slug": series_slug,
        "series_title": series_title,
        "series_title_kana": series_title_kana,
        "original_author": author,
        "source_url": source_url,
        "generated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "chapters": chapters,
    }
    manifest_path = series_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    # Maintain multi-manga data/processed/library.json index
    library_path = out_root / "library.json"
    if library_path.exists():
        library = json.loads(library_path.read_text(encoding="utf-8"))
    else:
        library = {"default_series": series_slug, "series": []}

    entry = {
        "series_slug": series_slug,
        "series_title": series_title,
        "series_title_kana": series_title_kana,
        "source_site": source_site,
        "start_url": source_url,
        "manifest_url": f"/data/processed/{series_slug}/manifest.json",
        "chapter_count": len(chapters),
    }
    library["series"] = [s for s in library.get("series", []) if s.get("series_slug") != series_slug]
    library["series"].append(entry)
    library_path.write_text(json.dumps(library, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest_path


def write_comic_zip(series_dir: Path) -> Path:
    """Packs one series into a single file that the KanaPanel website and app can open."""
    zip_path = series_dir.parent / f"{series_dir.name}.kanapanel.zip"
    part_path = zip_path.with_suffix(".part")
    # Stored, not compressed: WebP images do not get smaller.
    with zipfile.ZipFile(part_path, "w", zipfile.ZIP_STORED) as archive:
        archive.write(series_dir / "manifest.json", f"{series_dir.name}/manifest.json")
        for data_file in sorted(series_dir.glob("chapter_*/data.json")):
            for item in [data_file, *sorted(data_file.parent.glob("panel_*.webp"))]:
                archive.write(item, item.relative_to(series_dir.parent).as_posix())
    part_path.replace(zip_path)
    return zip_path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Multi-manga Magi v2 + MangaOCR + Spaced-Kana + Romaji pipeline.")
    parser.add_argument("--series-slug", default="my-manga", help="Series folder slug under data/raw/ and data/processed/.")
    parser.add_argument("--series-title", default="", help="Override series display title.")
    parser.add_argument("--author", default="", help="Original author, shown as the credit in KanaPanel.")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR, help="Root raw directory.")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUT_DIR, help="Root processed directory.")
    parser.add_argument("--mask-bubbles", action="store_true", help="Fill speech bubble boxes with solid white.")
    parser.add_argument("--translate", action="store_true", help="Translate dialogue sentences to English if deep-translator is installed.")
    parser.add_argument("--limit", type=int, default=0, help="Process at most N chapters (0 = all).")
    parser.add_argument("--device", choices=["auto", "cuda", "cpu"], default="auto", help="Inference device.")
    parser.add_argument("--quality", type=int, default=84, help="WebP quality (1-100).")
    parser.add_argument("--force", action="store_true", help="Re-process chapters even if data.json exists.")
    parser.add_argument("--log-file", type=Path, default=DEFAULT_LOG_FILE, help="Log output path.")
    parser.add_argument("-v", "--verbose", action="store_true", help="Verbose logging.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    logger = setup_logging(args.log_file, args.verbose)
    series_slug = re.sub(r"[^a-z0-9-]+", "-", args.series_slug.strip().lower()).strip("-")

    raw_series_dir = args.raw_dir / series_slug
    if not raw_series_dir.exists() and any(args.raw_dir.glob("chapter_*")):
        # Support legacy flat data/raw/chapter_XXXX layout cleanly
        raw_series_dir = args.raw_dir

    chapter_dirs = sorted(
        (p for p in raw_series_dir.glob("chapter_*") if p.is_dir()),
        key=natural_number_key,
    )
    if not chapter_dirs:
        logger.error("No chapter_* folders found in %s. Run scrape.py first.", raw_series_dir)
        return 1

    if args.limit > 0:
        chapter_dirs = chapter_dirs[: args.limit]

    state_file = raw_series_dir / "series_state.json"
    state = json.loads(state_file.read_text(encoding="utf-8")) if state_file.exists() else {}
    series_title = args.series_title or state.get("series_title") or series_slug
    source_url = state.get("start_url", "")
    source_site = state.get("source_site", "")

    analyzer = JapaneseAnalyzer(enable_translate=args.translate, logger=logger)
    runner = MagiV2AndOCRRunner(device=args.device, logger=logger)

    series_out_dir = args.output_dir / series_slug
    series_out_dir.mkdir(parents=True, exist_ok=True)

    for raw_ch_dir in chapter_dirs:
        process_chapter(
            series_slug=series_slug,
            raw_chapter_dir=raw_ch_dir,
            series_out_dir=series_out_dir,
            runner=runner,
            analyzer=analyzer,
            mask_bubbles=args.mask_bubbles,
            webp_quality=args.quality,
            force=args.force,
            logger=logger,
        )

    title_kana = analyzer.analyze(series_title)["spaced_kana"]
    manifest_path = write_series_manifest_and_library(
        out_root=args.output_dir,
        series_slug=series_slug,
        series_title=series_title,
        series_title_kana=title_kana,
        source_url=source_url,
        source_site=source_site,
        author=args.author.strip(),
    )
    logger.info("Updated series manifest & multi-manga library: %s", manifest_path.resolve())
    logger.info("Comic file for KanaPanel: %s", write_comic_zip(series_out_dir).resolve())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
