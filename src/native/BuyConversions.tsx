import React, { useEffect, useRef, useState } from 'react';
import type { CloudQuotaStatus, CreditPackInfo } from '../types/reader';
import { buyPack, describePurchases, finishPurchases, PlayBilling, type PlayProduct } from './playBilling';
import { t } from '../i18n/messages';

interface BuyConversionsProps {
  packs: CreditPackInfo[];
  /** Whose purchase it is: the server accepts it only for this account. */
  accountId: string;
  startOpen: boolean;
  disabled: boolean;
  onQuota: (quota: CloudQuotaStatus) => void;
}

/** The packs of AI conversions that Google Play sells. Shows nothing if Google Play sells none here. */
export const BuyConversions: React.FC<BuyConversionsProps> = ({ packs, accountId, startOpen, disabled, onQuota }) => {
  const [products, setProducts] = useState<PlayProduct[]>([]);
  const [buying, setBuying] = useState(false);
  const [notice, setNotice] = useState('');
  const [open] = useState(startOpen); // Buying does not close it, or the message and the focus would be lost
  const noticeRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void PlayBilling.products({ skus: packs.map((p) => p.playSku) })
      .then((found) => {
        if (!cancelled) setProducts(found.products);
      })
      .catch((err) => console.warn('Google Play has no packs here:', err));
    void finishPurchases()
      .then((result) => {
        if (cancelled) return;
        setNotice(describePurchases(result));
        if (result.quota) onQuota(result.quota);
      })
      .catch(() => {
        // Tried again when the app starts, and when the pack is bought again
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it appears
  }, []);

  const buy = async (sku: string) => {
    setNotice('');
    setBuying(true);
    try {
      const result = await buyPack(sku, accountId);
      if (result?.quota) onQuota(result.quota);
      setNotice(
        result ? describePurchases(result) || t('These conversions are already in your account.') : t('Nothing was bought.')
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('The pack could not be bought.'));
    } finally {
      setBuying(false);
      // Google's payment sheet took the focus. Screen readers continue at the result.
      requestAnimationFrame(() => noticeRef.current?.focus());
    }
  };

  const offers = packs.flatMap((pack) => {
    const product = products.find((p) => p.sku === pack.playSku);
    return product ? [{ ...pack, price: product.price }] : [];
  });

  return (
    <>
      {offers.length > 0 && (
        <details open={open} data-testid="buy-conversions">
          <summary className="min-h-[48px] flex items-center text-base font-bold underline underline-offset-4 cursor-pointer">
            {t('Add AI conversions')}
          </summary>
          <div className="space-y-3">
            <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
              {t('We are not trying to make money, but we pay for the AI and the server each time a comic is converted. These packs help pay for that. One conversion is one chapter of up to 40 pages.')}
            </p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14ch),1fr))] gap-3">
              {offers.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  disabled={disabled || buying}
                  onClick={() => void buy(pack.playSku)}
                  data-testid={`buy-pack-${pack.credits}`}
                  className="min-h-[64px] px-4 py-2 rounded-xl border-2 text-start text-base font-bold disabled:opacity-50"
                  style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-surface)' }}
                >
                  <span className="block">{t('AI conversions: {count}', { count: pack.credits })}</span>
                  <span className="block">{pack.price}</span>
                </button>
              ))}
            </div>
          </div>
        </details>
      )}
      <p ref={noticeRef} tabIndex={-1} role="status" data-testid="buy-notice" className="text-base font-bold">
        {t(notice)}
      </p>
    </>
  );
};
