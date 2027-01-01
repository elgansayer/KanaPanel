import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ComicMetadataFields } from '../../src/components/ComicMetadataFields';
import { ImportQueueList } from '../../src/components/ImportReview';
import { useImportQueue, type ImportItem } from '../../src/components/useImportQueue';
import { showMenusIn } from '../../src/i18n/menus';
import type { ComicIdentificationMetadata } from '../../src/utils/identificationModel';

function ImportAccessibilityFixture() {
  const queue = useImportQueue();
  const [metadata, setMetadata] = useState<ComicIdentificationMetadata>({ publicationYear: 2024, publicationDate: '2024-02' });
  const comics: ImportItem[] = [1, 2].map((id) => ({
    id, name: 'رحلة المطر', kind: 'pages', files: [], state: 'saving', selected: true, ai: false,
    uploadSlug: `review-${id}`, operationToken: `token-${id}`, progress: { done: id, total: 9 },
  }));
  return <section data-testid="import-accessibility" data-year={metadata.publicationYear} data-date={metadata.publicationDate}>
    <ImportQueueList queue={{ ...queue, items: comics, saving: true }} duplicateWarnings={new Set()}
      onSave={() => {}} consentScope="fixture" canSave={false} />
    <ComicMetadataFields metadata={metadata} onEdit={(key, value) => setMetadata((details) => ({ ...details, [key]: value }))} />
  </section>;
}

export async function showImportAccessibility(language: string) {
  await showMenusIn(language);
  document.documentElement.style.fontSize = '32px';
  const node = document.createElement('main');
  document.body.replaceChildren(node);
  createRoot(node).render(<ImportAccessibilityFixture />);
}
