import { EnglishText } from '../i18n/EnglishText';
import { t } from '../i18n/messages';

export function PronunciationAcknowledgements() {
  return (
    <EnglishText label={t('Acknowledgements')}>
      <section data-testid="pronunciation-acknowledgements" className="space-y-4">
        <h3 className="text-base font-bold">Pronunciation acknowledgements</h3>
        <ul role="list" className="space-y-4">
          <li className="space-y-1">
            <a className="font-bold underline" href="https://github.com/mifunetoshiro/kanjium/tree/9ebca4589565c696e7c39e089e2e928ad65f678c" target="_blank" rel="noreferrer">
              Uros O. (Kanjium)
            </a>
            <p>KanaPanel uses selected entries from Kanjium’s unchanged pitch accent data to draw Japanese pitch diagrams.</p>
            <a className="underline" href="/licenses/kanjium-LICENSE.txt">CC BY-SA 4.0</a>
          </li>
          <li className="space-y-1">
            <a className="font-bold underline" href="https://github.com/cmusphinx/cmudict/tree/74790861f652b15e4ac49015a90074ad62a27690" target="_blank" rel="noreferrer">
              Carnegie Mellon University (CMUdict)
            </a>
            <p>KanaPanel uses the unchanged CMU Pronouncing Dictionary to show vowels and stress in US English.</p>
            <a className="underline" href="/licenses/cmudict-LICENSE.txt">CMUdict license</a>
          </li>
        </ul>
        <a className="underline" href="https://github.com/elgansayer/KanaPanel/blob/main/src/data/pronunciation/README.md" target="_blank" rel="noreferrer">
          Sources for other pronunciation guides
        </a>
      </section>
    </EnglishText>
  );
}
