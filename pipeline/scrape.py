#!/usr/bin/env python3
"""
scrape.py — Multi-Manga Resumable GigaViewer Chapter Scraper & Incremental Updater.

Supports Tonari no Young Jump, Shonen Jump+, Comic Days, Kurage Bunch, Sunday Webry,
and other GigaViewer publishers.

Starts at Episode 1 and follows the entire `next_uri` chain through the latest chapter
by default (`--limit 0`). Supports `--update` to jump straight to the last downloaded
episode and fetch only newly published chapters.

Usage:
    # Scrape EVERY episode from Episode 1 to latest:
    python pipeline/scrape.py \\
      --series-slug my-manga \\
      --series-title "サンプル作品" \\
      --start-url "https://<publisher-host>/episode/<EPISODE_ID>"

    # Check & fetch only the latest new episodes:
    python pipeline/scrape.py --series-slug my-manga --update

    # Quick test on Chapter 1 only:
    python pipeline/scrape.py --series-slug my-manga --start-url "https://<publisher-host>/episode/<EPISODE_ID>" --limit 1
"""

from __future__ import annotations

import argparse
import io
import json
import logging
import math
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlparse

import requests
from PIL import Image
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

DEFAULT_SERIES_SLUG = "my-manga"
DEFAULT_SERIES_TITLE = "My Manga"
DEFAULT_START_URL = ""
DEFAULT_OUTPUT_DIR = Path("data/raw")
DEFAULT_LOG_FILE = Path("data/scrape.log")
GIGAVIEWER_DIVIDE_NUM = 4
GIGAVIEWER_MULTIPLE = 8

ALLOWED_HOSTS = {
    "tonarinoyj.jp",
    "shonenjumpplus.com",
    "comic-days.com",
    "kuragebunch.com",
    "sunday-webry.com",
    "comic-action.com",
    "comic-gardo.com",
    "viewer.heros-web.com",
    "pocket.shonenmagazine.com",
    "comic-zenon.com",
    "magcomi.com",
}

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)


def setup_logging(log_file: Path, verbose: bool = False) -> logging.Logger:
    log_file.parent.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger("kanapanel.scrape")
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


def validate_series_slug(slug: str) -> str:
    clean = re.sub(r"[^a-z0-9-]+", "-", slug.strip().lower()).strip("-")
    if len(clean) < 2:
        raise ValueError(f"Invalid --series-slug: {slug!r}")
    return clean


def validate_episode_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
        raise ValueError(
            f"Unsupported URL host {parsed.hostname!r}. Allowed GigaViewer hosts: {sorted(ALLOWED_HOSTS)}"
        )
    return url


def build_session(referer: str) -> requests.Session:
    session = requests.Session()
    retries = Retry(
        total=5,
        backoff_factor=1.5,
        status_forcelist=[429, 500, 502, 503, 504],
        allowed_methods=["GET"],
        raise_on_status=False,
    )
    adapter = HTTPAdapter(max_retries=retries)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    session.headers.update(
        {
            "User-Agent": USER_AGENT,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
            "Referer": referer,
        }
    )
    return session


def episode_json_url(episode_url: str) -> str:
    clean = episode_url.split("?")[0].rstrip("/")
    return clean if clean.endswith(".json") else f"{clean}.json"


def descramble_gigaviewer_image(
    img: Image.Image,
    divide_num: int = GIGAVIEWER_DIVIDE_NUM,
    multiple: int = GIGAVIEWER_MULTIPLE,
) -> Image.Image:
    width, height = img.size
    cell_width = math.floor(width / (divide_num * multiple)) * multiple
    cell_height = math.floor(height / (divide_num * multiple)) * multiple
    if cell_width <= 0 or cell_height <= 0:
        return img.copy()

    out = img.copy()
    for row in range(divide_num):
        for col in range(divide_num):
            src_box = (
                col * cell_width,
                row * cell_height,
                (col + 1) * cell_width,
                (row + 1) * cell_height,
            )
            dst_pos = (row * cell_width, col * cell_height)
            out.paste(img.crop(src_box), dst_pos)
    return out


def parse_episode_payload(payload: Dict[str, Any], base_url: str) -> Tuple[str, List[Dict[str, Any]], Optional[str]]:
    readable = payload.get("readableProduct") or payload
    title = readable.get("title") or payload.get("title") or "Untitled Chapter"

    page_structure = readable.get("pageStructure") or {}
    raw_pages = page_structure.get("pages") or []
    image_pages = [
        p for p in raw_pages if isinstance(p, dict) and p.get("src") and p.get("type", "main") in ("main", "image")
    ]

    next_uri: Optional[str] = (
        readable.get("nextReadableProductUri")
        or payload.get("next_uri")
        or (readable.get("next") or {}).get("uri")
    )
    if next_uri:
        parsed = urlparse(next_uri)
        if not parsed.scheme:
            next_uri = urljoin(base_url, next_uri)

    return title, image_pages, next_uri


def fetch_episode_next_uri(session: requests.Session, episode_url: str, logger: logging.Logger) -> Optional[str]:
    """Re-checks a previously downloaded episode's JSON to see if a newer next_uri is now live."""
    json_url = episode_json_url(episode_url)
    try:
        resp = session.get(json_url, timeout=30)
        resp.raise_for_status()
        _title, _pages, next_uri = parse_episode_payload(resp.json(), episode_url)
        return next_uri
    except Exception as exc:
        logger.warning("Could not refresh next_uri for %s: %s", episode_url, exc)
        return None


def scrape_chapter(
    session: requests.Session,
    episode_url: str,
    chapter_index: int,
    series_dir: Path,
    page_delay: float,
    force: bool,
    logger: logging.Logger,
) -> Tuple[Optional[str], bool, str]:
    chapter_id = f"chapter_{chapter_index:04d}"
    chapter_dir = series_dir / chapter_id
    meta_path = chapter_dir / "meta.json"
    done_marker = chapter_dir / ".complete"

    if not force and done_marker.exists() and meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            cached_next = meta.get("next_uri")
            # If the chapter previously sat at the tip (next_uri was null), refresh live JSON once
            if not cached_next:
                live_next = fetch_episode_next_uri(session, episode_url, logger)
                if live_next:
                    meta["next_uri"] = live_next
                    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
                    cached_next = live_next
            logger.info("[SKIP] %s/%s (%s) already complete.", series_dir.name, chapter_id, meta.get("title", ""))
            return cached_next, True, meta.get("title", chapter_id)
        except Exception:
            logger.warning("Corrupt meta.json in %s; re-verifying episode.", chapter_id)

    json_url = episode_json_url(episode_url)
    logger.info("Fetching %s chapter %d: %s", series_dir.name, chapter_index, json_url)

    try:
        resp = session.get(json_url, timeout=30)
        if resp.status_code == 404:
            logger.warning("Episode JSON returned 404 for %s; stopping chain.", json_url)
            return None, False, chapter_id
        resp.raise_for_status()
        payload = resp.json()
    except Exception as exc:
        logger.error("Failed fetching episode JSON %s: %s", json_url, exc)
        return None, False, chapter_id

    title, pages, next_uri = parse_episode_payload(payload, episode_url)
    chapter_dir.mkdir(parents=True, exist_ok=True)

    if not pages:
        logger.warning("Chapter %d (%s) has 0 readable image pages (may require login/ticket).", chapter_index, title)
        meta = {
            "chapter_id": chapter_id,
            "chapter_number": chapter_index,
            "title": title,
            "source_uri": episode_url,
            "next_uri": next_uri,
            "page_count": 0,
            "skipped_empty": True,
        }
        meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        return next_uri, False, title

    downloaded_count = 0
    for page_num, page_info in enumerate(pages, start=1):
        out_file = chapter_dir / f"page_{page_num:03d}.jpg"
        if not force and out_file.exists() and out_file.stat().st_size > 1024:
            downloaded_count += 1
            continue

        img_src = page_info["src"]
        try:
            img_resp = session.get(img_src, timeout=30)
            img_resp.raise_for_status()
            with Image.open(io.BytesIO(img_resp.content)) as raw_im:
                rgb_im = raw_im.convert("RGB")
                is_scrambled = page_info.get("scramble", True)
                final_im = descramble_gigaviewer_image(rgb_im) if is_scrambled else rgb_im
                final_im.save(out_file, format="JPEG", quality=94, optimize=True)
            downloaded_count += 1
        except Exception as exc:
            logger.error("Failed downloading page %d of %s: %s", page_num, chapter_id, exc)
            return next_uri, False, title

        if page_delay > 0:
            time.sleep(page_delay)

    meta = {
        "chapter_id": chapter_id,
        "chapter_number": chapter_index,
        "title": title,
        "source_uri": episode_url,
        "next_uri": next_uri,
        "page_count": downloaded_count,
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    done_marker.write_text("ok\n", encoding="utf-8")
    logger.info("[DONE] %s/%s — %s (%d pages)", series_dir.name, chapter_id, title, downloaded_count)
    return next_uri, True, title


def save_series_state(
    series_dir: Path,
    series_slug: str,
    series_title: str,
    start_url: str,
    last_chapter_number: int,
    last_episode_url: str,
    last_title: str,
    next_uri: Optional[str],
) -> None:
    state = {
        "series_slug": series_slug,
        "series_title": series_title,
        "source_site": urlparse(start_url).hostname or "",
        "start_url": start_url,
        "last_chapter_number": last_chapter_number,
        "last_episode_url": last_episode_url,
        "last_title": last_title,
        "next_uri": next_uri,
        "updated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }
    (series_dir / "series_state.json").write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Multi-manga resumable GigaViewer scraper (Episode 1 -> latest) with --update incremental sync."
    )
    parser.add_argument("--series-slug", default=DEFAULT_SERIES_SLUG, help="URL-safe series folder name (default: my-manga).")
    parser.add_argument("--series-title", default=DEFAULT_SERIES_TITLE, help="Display title for the manga series.")
    parser.add_argument("--start-url", default=DEFAULT_START_URL, help="Episode 1 URL on a supported GigaViewer site (required on first run).")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR, help="Root raw data folder (default: data/raw).")
    parser.add_argument(
        "--update",
        action="store_true",
        help="Jump directly to the last downloaded episode and fetch only newly published chapters.",
    )
    parser.add_argument("--limit", type=int, default=0, help="Max chapters to download (0 = ALL episodes from 1 to latest).")
    parser.add_argument("--delay", type=float, default=2.0, help="Polite delay in seconds between chapters.")
    parser.add_argument("--page-delay", type=float, default=0.35, help="Polite delay in seconds between page images.")
    parser.add_argument("--force", action="store_true", help="Re-download chapters even if complete.")
    parser.add_argument("--log-file", type=Path, default=DEFAULT_LOG_FILE, help="Log file path.")
    parser.add_argument("-v", "--verbose", action="store_true", help="Verbose logging.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    logger = setup_logging(args.log_file, args.verbose)
    series_slug = validate_series_slug(args.series_slug)
    series_dir = args.output_dir / series_slug
    series_dir.mkdir(parents=True, exist_ok=True)
    state_path = series_dir / "series_state.json"

    raw_start_url = args.start_url.strip()
    if not raw_start_url and state_path.exists():
        saved_state = json.loads(state_path.read_text(encoding="utf-8"))
        raw_start_url = str(saved_state.get("start_url") or "").strip()
    if not raw_start_url:
        logger.error("Missing --start-url. Provide the Episode 1 URL for this series.")
        return 1
    start_url = validate_episode_url(raw_start_url)

    parsed_start = urlparse(start_url)
    session = build_session(referer=f"{parsed_start.scheme}://{parsed_start.hostname}/")

    current_url: Optional[str] = start_url
    chapter_num = 1
    series_title = args.series_title

    if args.update and state_path.exists():
        state = json.loads(state_path.read_text(encoding="utf-8"))
        series_title = state.get("series_title", series_title)
        last_ep_url = state.get("last_episode_url") or start_url
        last_ch_num = int(state.get("last_chapter_number", 0))
        logger.info("Checking for latest episodes of %s starting after chapter %d ...", series_slug, last_ch_num)
        live_next = fetch_episode_next_uri(session, last_ep_url, logger)
        if not live_next:
            logger.info("Series %s is already up to date at chapter %d.", series_slug, last_ch_num)
            return 0
        current_url = live_next
        chapter_num = last_ch_num + 1

    processed = 0
    visited = set()

    logger.info("Scraping %s (%s) from %s (limit=%s)", series_slug, series_title, current_url, args.limit or "ALL")

    while current_url:
        if current_url in visited:
            logger.warning("Loop detected at %s; halting.", current_url)
            break
        visited.add(current_url)

        next_uri, _ok, title = scrape_chapter(
            session=session,
            episode_url=current_url,
            chapter_index=chapter_num,
            series_dir=series_dir,
            page_delay=args.page_delay,
            force=args.force,
            logger=logger,
        )

        save_series_state(
            series_dir=series_dir,
            series_slug=series_slug,
            series_title=series_title,
            start_url=start_url,
            last_chapter_number=chapter_num,
            last_episode_url=current_url,
            last_title=title,
            next_uri=next_uri,
        )

        processed += 1
        chapter_num += 1

        if args.limit > 0 and processed >= args.limit:
            logger.info("Reached --limit %d; stopping cleanly.", args.limit)
            break

        if not next_uri:
            logger.info("Reached latest available episode of %s after %d chapters.", series_slug, processed)
            break

        current_url = next_uri
        if args.delay > 0:
            time.sleep(args.delay)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
