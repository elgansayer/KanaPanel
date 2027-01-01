import React, { useId, useMemo, useState } from 'react';
import { Check, CloudUpload, Copy, Download, ExternalLink, GitBranch } from 'lucide-react';
import scrapePySource from '../../pipeline/scrape.py?raw';
import processPySource from '../../pipeline/process.py?raw';
import requirementsTxtSource from '../../pipeline/requirements.txt?raw';
import pipelineReadmeSource from '../../pipeline/README.md?raw';
import { sanitizeAttributionUrl } from '../utils/pdfUploadHelper';
import { msg, t } from '../i18n/messages';
import { Button, Tab, TabList } from '../ui/components';

type FileKey = 'readme' | 'requirements' | 'scrape' | 'process';

const DEFAULT_GITHUB_REPO_URL = 'https://github.com/elgansayer/KanaPanel';

interface PipelineGuideViewProps {
  onOpenMyComics: () => void;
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
    label: msg('Instructions'),
    filename: 'pipeline/README.md',
    description: msg('Every step, with or without a graphics card.'),
    content: pipelineReadmeSource,
  },
  {
    id: 'requirements',
    label: 'requirements.txt',
    filename: 'pipeline/requirements.txt',
    description: msg('What Python needs to install.'),
    content: requirementsTxtSource,
  },
  {
    id: 'scrape',
    label: 'scrape.py',
    filename: 'pipeline/scrape.py',
    description: msg('Gets the free chapters of a comic. If it stops, it continues where it was.'),
    content: scrapePySource,
  },
  {
    id: 'process',
    label: 'process.py',
    filename: 'pipeline/process.py',
    description: msg('Finds the panels and bubbles, reads the text and marks its words.'),
    content: processPySource,
  },
];

export const PipelineGuideView: React.FC<PipelineGuideViewProps> = ({ onOpenMyComics }) => {
  const tabsId = useId();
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
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-8">
      <section className="space-y-3">
        <h1 className="text-2xl sm:text-3xl font-bold ltr:tracking-tight" style={{ textWrap: 'balance' }}>
          {t('Make comics on a computer')}
        </h1>
        <p className="text-base leading-relaxed max-w-3xl" style={{ color: 'var(--reader-text-muted)' }}>
          {t('You do not need this for most comics: add a PDF, page images or a link in My comics, and KanaPanel reads the text for you. This guide is for people who use Python and want to do it on their own Linux computer or in Google Colab. It is free and has no limit.')}
        </p>

        <div className="pt-1 flex flex-wrap items-center gap-2.5">
            <Button variant="primary"
              type="button"
              onClick={onOpenMyComics}
            >
              <CloudUpload aria-hidden="true" />
              <span>{t('Add a comic')}</span>
            </Button>
          <a
            href={githubRepoUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pipeline-github-link"
            className="button"
          >
            <GitBranch aria-hidden="true" />
            <span>{t('Source code on GitHub')}</span>
            <ExternalLink aria-hidden="true" />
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
            {t('The commands')}
          </h2>
          <Button
            type="button"
            onClick={() =>
              void handleCopy(
                `python3 -m venv .venv && source .venv/bin/activate\npip install -r pipeline/requirements.txt\npython pipeline/scrape.py --series-slug my-manga --start-url "https://<publisher-host>/episode/<EPISODE_ID>" --update\npython pipeline/process.py --series-slug my-manga --mask-bubbles --translate`,
                'quickstart'
              )
            }
          >
            {copiedId === 'quickstart' ? (
              <>
                <Check aria-hidden="true" />
                <span>{t('Copied')}</span>
              </>
            ) : (
              <>
                <Copy aria-hidden="true" />
                <span>{t('Copy commands')}</span>
              </>
            )}
          </Button>
        </div>

        <pre
          lang="en"
          dir="ltr"
          className="font-mono-code text-sm overflow-x-auto p-4 rounded-xl border leading-relaxed"
          style={{
            backgroundColor: 'var(--reader-code-bg)',
            borderColor: 'var(--reader-border)',
            color: 'var(--reader-text)',
          }}
        >
{`# 1. Download the four files below into a folder named pipeline
python3 -m venv .venv && source .venv/bin/activate
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121  # or /cpu
pip install -r pipeline/requirements.txt

# 2. Get the free chapters and convert them. Run it again later for new ones
python pipeline/scrape.py --series-slug my-manga \\
  --start-url "https://<publisher-host>/episode/<EPISODE_ID>" --update
python pipeline/process.py --series-slug my-manga --mask-bubbles --translate

# 3. Add data/processed/my-manga.kanapanel.zip to KanaPanel,
#    on the website or in the app`}
        </pre>
      </section>

      {/* Full pipeline source code viewer */}
      <section aria-labelledby="sources-heading" className="space-y-4">
        <h2 id="sources-heading" className="text-lg font-bold">
          {t('The files')}
        </h2>

        <TabList className="flex flex-wrap gap-2" aria-label={t('Pipeline source files')}>
          {PIPELINE_FILES.map((file) => {
            const active = file.id === activeFile;
            return (
              <Tab
                key={file.id}
                type="button"
                selected={active}
                id={`${tabsId}-${file.id}`}
                aria-controls={active ? `${tabsId}-content` : undefined}
                onClick={() => setActiveFile(file.id)}
                className="min-h-[48px] px-4 rounded-xl border text-sm font-semibold en:whitespace-nowrap"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                }}
              >
                {t(file.label)}
              </Tab>
            );
          })}
        </TabList>

        <div
          role="tabpanel"
          tabIndex={0}
          id={`${tabsId}-content`}
          aria-labelledby={`${tabsId}-${activeFile}`}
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
              <p className="text-sm mt-0.5" style={{ color: 'var(--reader-text-muted)' }}>
                {t(selected.description)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={() => void handleCopy(selected.content, selected.id)}

              >
                {copiedId === selected.id ? (
                  <>
                    <Check aria-hidden="true" />
                    <span>{t('Copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy aria-hidden="true" />
                    <span>{t('Copy')}</span>
                  </>
                )}
              </Button>
              <Button
                type="button"
                onClick={() => handleDownload(selected.filename, selected.content)}

              >
                <Download aria-hidden="true" />
                <span>{t('Download')}</span>
              </Button>
            </div>
          </div>

          <pre
            lang="en"
            dir="ltr"
            className="font-mono-code text-sm overflow-x-auto max-h-[540px] p-4 leading-relaxed"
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
