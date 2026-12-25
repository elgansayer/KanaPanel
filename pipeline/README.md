# KanaPanel Multi-Manga Linux Conversion Pipeline

## 1. Create a Python 3.10–3.12 Virtual Environment (Linux)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
```

## 2. Install PyTorch (GPU vs CPU) & Dependencies

```bash
# NVIDIA GPU (Recommended — CUDA 12.1):
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121
# OR CPU-only Linux:
# pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu

pip install -r pipeline/requirements.txt
```

## 3. Convert All Chapters of a Series (Episode 1 -> Latest)

```bash
# Test Chapter 1 first (--limit 1):
python pipeline/scrape.py --series-slug my-manga --start-url "https://<publisher-host>/episode/<EPISODE_ID>" --limit 1
python pipeline/process.py --series-slug my-manga --limit 1 --mask-bubbles

# Convert EVERY episode from Episode 1 to the latest release (resumable):
python pipeline/scrape.py --series-slug my-manga --start-url "https://<publisher-host>/episode/<EPISODE_ID>" --delay 2.5
python pipeline/process.py --series-slug my-manga --mask-bubbles
```

## Add the Result to KanaPanel

`process.py` writes `data/processed/<series_slug>.kanapanel.zip`. Choose that one file in the app
(**Add a comic**, then **Add processed manga**) or on the website. Use `--author "Name"` to credit the author.

`manifest.json` and every `data.json` hold a `format_version`, now 1. KanaPanel opens files up to the
version it knows, treats files with no number as version 1, and asks for an update when a file is newer.

## 4. Fetch Only Latest New Chapters (`--update`)

Whenever a new chapter drops, run `--update` (or tap **Fetch Latest** inside the web reader):

```bash
python pipeline/scrape.py --series-slug my-manga --update
python pipeline/process.py --series-slug my-manga --mask-bubbles
```

## 5. Add Any Other GigaViewer Manga

Works with Tonari no Young Jump, Shonen Jump+, Comic Days, Kurage Bunch, Sunday Webry, and more:

```bash
python pipeline/scrape.py \
  --series-slug my-manga-2 \
  --series-title "作品名" \
  --start-url "https://<publisher-host>/episode/<EPISODE_ID>"

python pipeline/process.py --series-slug my-manga-2 --mask-bubbles --translate
```

## 6. Preview on Your Phone Over Local Wi-Fi

```bash
npm install
npm run dev
```

Open `http://<YOUR_LINUX_IP>:3000` on your phone over Wi-Fi. Every series in `data/processed/library.json` appears automatically in the Library drawer, and tapping **Fetch Latest** checks live GigaViewer episode feeds.
