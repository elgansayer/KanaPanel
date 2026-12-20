import React, { useMemo, useState } from 'react';
import { Check, CloudUpload, Copy, Download, ExternalLink, GitBranch } from 'lucide-react';
import scrapePySource from '../../pipeline/scrape.py?raw';
import processPySource from '../../pipeline/process.py?raw';
import requirementsTxtSource from '../../pipeline/requirements.txt?raw';
import pipelineReadmeSource from '../../pipeline/README.md?raw';
import { sanitizeAttributionUrl } from '../utils/pdfUploadHelper';

type FileKey = 'readme' | 'requirements' | 'scrape' | 'process';

const DEFAULT_GITHUB_REPO_URL = 'https://github.com/elgansayer/KanaPanel';

interface PipelineGuideViewProps {
  onOpenUploadModal?: () => void;
}

const PIPELINE_FILES: {
  id: FileKey;
  label: string;
  filename: string;
  description: string;
  content: string;
}[] = [
  {
    id: 'readme',
    label: 'Linux Setup',
    filename: 'pipeline/README.md',
    description: 'Linux virtualenv, GPU vs CPU PyTorch install, --limit 1 test, and Wi-Fi preview command.',
    content: pipelineReadmeSource,
  },
  {
    id: 'requirements',
    label: 'requirements.txt',
    filename: 'pipeline/requirements.txt',
    description: 'Python dependencies for getjump/GigaViewer, Magi v2, MangaOCR, and fugashi + unidic-lite.',
    content: requirementsTxtSource,
  },
  {
    id: 'scrape',
    label: 'scrape.py',
    filename: 'pipeline/scrape.py',
    description: 'Resumable Tonari no Young Jump scraper & 4x4 GigaViewer tile descrambler following next_uri.',
    content: scrapePySource,
  },
  {
    id: 'process',
    label: 'process.py',
    filename: 'pipeline/process.py',
    description: 'Magi v2 panel/bubble detection, Japanese reading order, MangaOCR, --mask-bubbles, and spaced kana.',
    content: processPySource,
  },
];

const PROJECT_TREE = `kanapanel/
├── pipeline/
│   ├── requirements.txt        # Linux Python deps (Magi v2, MangaOCR, fugashi)
│   ├── scrape.py               # Resumable GigaViewer scraper & tile descrambler (--limit 1)
│   ├── process.py              # Panel slicer, RTL order, OCR, --mask-bubbles, wakachigaki
│   └── README.md               # GPU/CPU setup and Wi-Fi preview instructions
├── data/
│   ├── raw/                    # Raw descrambled pages from scrape.py
│   ├── processed/              # Processed spaced-kana chapters from process.py
│   ├── scraped/                # Live Node.js auto-scraped episode manifests
│   └── uploads/                # Uploaded PDF/image & Python pipeline folders
└── src/                        # Accessible mobile-first React + TypeScript + Firebase PWA`;

export const PipelineGuideView: React.FC<PipelineGuideViewProps> = ({ onOpenUploadModal }) => {
  const [activeFile, setActiveFile] = useState<FileKey>('readme');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const githubRepoUrl = useMemo(() => {
    const configured = (import.meta.env?.VITE_GITHUB_REPO_URL as string | undefined) || '';
    return sanitizeAttributionUrl(configured) || DEFAULT_GITHUB_REPO_URL;
  }, []);

  const selected = PIPELINE_FILES.find((f) => f.id === activeFile) || PIPELINE_FILES[0];

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.split('/').pop() || filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <section className="space-y-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ textWrap: 'balance' }}>
          Cloud PDF Processing &amp; Optional Python OCR Pipeline
        </h1>
        <p className="text-base leading-relaxed max-w-3xl" style={{ color: 'var(--reader-text-muted)' }}>
          <strong>No Python required for most manga:</strong> upload a <strong>.pdf</strong> chapter or raw page images
          directly from the upload dialog and KanaPanel&apos;s Google Cloud backend will rasterize pages and generate
          spaced-kana dialogue automatically. If you prefer offline GPU panel-cropping and Magi v2 + MangaOCR on your
          own Linux PC or Google Colab, follow the optional Python pipeline instructions below.
        </p>

        <div className="pt-1 flex flex-wrap items-center gap-2.5">
          {onOpenUploadModal && (
            <button
              type="button"
              onClick={onOpenUploadModal}
              className="min-h-[48px] px-5 rounded-xl font-bold text-sm inline-flex items-center gap-2"
              style={{
                backgroundColor: 'var(--reader-accent)',
                color: 'var(--reader-accent-fg)',
              }}
            >
              <CloudUpload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Upload PDF / Images or Python Folder</span>
            </button>
          )}
          <a
            href={githubRepoUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pipeline-github-link"
            className="min-h-[48px] px-5 rounded-xl border font-bold text-sm inline-flex items-center gap-2"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            <GitBranch className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>View Source on GitHub</span>
            <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </section>

      {/* Quickstart commands */}
      <section
        aria-labelledby="quickstart-heading"
        className="rounded-2xl border p-5 sm:p-6 space-y-4"
        style={{
          borderColor: 'var(--reader-border)',
          backgroundColor: 'var(--reader-surface)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="quickstart-heading" className="text-lg font-bold">
            01. Run on Linux / GPU Machine &amp; Upload to Published App
          </h2>
          <button
            type="button"
            onClick={() =>
              void handleCopy(
                `python3 -m venv .venv && source .venv/bin/activate\npip install -r pipeline/requirements.txt\npython pipeline/scrape.py --series-slug one-punch-man --start-url "https://tonarinoyj.jp/episode/13932016480028985383" --update\npython pipeline/process.py --series-slug one-punch-man --mask-bubbles --translate`,
                'quickstart'
              )
            }
            className="min-h-[44px] px-4 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-bg)',
              color: 'var(--reader-text)',
            }}
          >
            {copiedId === 'quickstart' ? (
              <>
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" aria-hidden="true" />
                <span>Copy Commands</span>
              </>
            )}
          </button>
        </div>

        <pre
          className="font-mono-code text-xs sm:text-sm overflow-x-auto p-4 rounded-xl border leading-relaxed"
          style={{
            backgroundColor: 'var(--reader-code-bg)',
            borderColor: 'var(--reader-border)',
            color: 'var(--reader-text)',
          }}
        >
{`# 1. Download pipeline files below onto your Linux PC or Colab GPU notebook
python3 -m venv .venv && source .venv/bin/activate
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121  # or /cpu
pip install -r pipeline/requirements.txt

# 2. Scrape & convert EVERY One-Punch Man episode (or incremental --update)
python pipeline/scrape.py --series-slug one-punch-man \\
  --start-url "https://tonarinoyj.jp/episode/13932016480028985383" --update
python pipeline/process.py --series-slug one-punch-man --mask-bubbles --translate

# 3. Upload the generated data/processed/one-punch-man/ folder
#    using "Upload Python Results" in the Manga Gallery to publish to everyone!`}
        </pre>
      </section>

      {/* Project directory structure */}
      <section aria-labelledby="tree-heading" className="space-y-3">
        <h2 id="tree-heading" className="text-lg font-bold">
          02. Project Directory Structure
        </h2>
        <pre
          className="font-mono-code text-xs sm:text-sm overflow-x-auto p-4 rounded-xl border leading-relaxed"
          style={{
            backgroundColor: 'var(--reader-code-bg)',
            borderColor: 'var(--reader-border)',
            color: 'var(--reader-text)',
          }}
        >
          {PROJECT_TREE}
        </pre>
      </section>

      {/* Full pipeline source code viewer */}
      <section aria-labelledby="sources-heading" className="space-y-4">
        <h2 id="sources-heading" className="text-lg font-bold">
          03. Pipeline Source Files (Download for Linux / Colab)
        </h2>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Pipeline source files">
          {PIPELINE_FILES.map((file) => {
            const active = file.id === activeFile;
            return (
              <button
                key={file.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveFile(file.id)}
                className="min-h-[44px] px-4 rounded-xl border text-sm font-semibold whitespace-nowrap"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                }}
              >
                {file.label}
              </button>
            );
          })}
        </div>

        <div
          className="rounded-2xl border overflow-hidden"
          style={{
            borderColor: 'var(--reader-border)',
            backgroundColor: 'var(--reader-surface)',
          }}
        >
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b"
            style={{ borderColor: 'var(--reader-border)' }}
          >
            <div className="min-w-0">
              <div className="font-mono-code text-sm font-bold">{selected.filename}</div>
              <p className="text-xs mt-0.5" style={{ color: 'var(--reader-text-muted)' }}>
                {selected.description}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopy(selected.content, selected.id)}
                className="min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-bg)',
                  color: 'var(--reader-text)',
                }}
              >
                {copiedId === selected.id ? (
                  <>
                    <Check className="w-4 h-4" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleDownload(selected.filename, selected.content)}
                className="min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-bg)',
                  color: 'var(--reader-text)',
                }}
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Download</span>
              </button>
            </div>
          </div>

          <pre
            className="font-mono-code text-xs sm:text-sm overflow-x-auto max-h-[540px] p-4 leading-relaxed"
            style={{
              backgroundColor: 'var(--reader-code-bg)',
              color: 'var(--reader-text)',
            }}
          >
            <code>{selected.content}</code>
          </pre>
        </div>
      </section>
    </div>
  );
};
