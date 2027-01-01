# Pronunciation data

KanaPanel's guides describe lexical readings. A full sentence can be played aloud, but a word's dictionary pitch or tone does not give its position in a sentence contour. Diagrams are schematic, with a relative height from 0 to 4.

| Data | Source and license | Coverage |
| --- | --- | --- |
| Japanese | [Uros O. (Kanjium)](https://github.com/mifunetoshiro/kanjium/tree/9ebca4589565c696e7c39e089e2e928ad65f678c), [CC BY-SA 4.0](../../../public/licenses/kanjium-LICENSE.txt) | Unmodified accents.txt, 124,137 source rows. KanaPanel reads entries with valid numeric accent positions and looks up the exact spelling and kana. Rows with part-of-speech restrictions are omitted. Readings with multiple numeric variants show each one. Following pitch remains visible after the last mora. Vetted nouns have an example with が, and the ellipsis indicates a schematic continuation for other words. |
| US English | [Carnegie Mellon University (CMUdict)](https://github.com/cmusphinx/cmudict/tree/74790861f652b15e4ac49015a90074ad62a27690), [CMUdict license](../../../public/licenses/cmudict-LICENSE.txt) | Unmodified cmudict.dict. KanaPanel shows the vowel nuclei and stress levels of matching dictionary forms. |
| Mandarin and Cantonese | [Hanyu Pinyin](https://pinyin.info/rules/where.html), [Jyutping](https://lshk.org/jyutping-scheme/) | Extract lexical tones from available Pinyin and Jyutping. Pinyin needs a tone-marked or numbered reading with an unambiguous syllable split. Jyutping needs all syllables numbered. Missing or ambiguous readings receive no contour. |
| Central Thai | [Thai Essential Grammar, tone chapter](https://www.electronicsandbooks.com/edt/manual/Language/25%20Language%20Learning%20Packs%20Collection/06.Thai/09.Thai%20An%20essential%20grammar.pdf#page=31) | Regular written syllables with explicit vowels and a few common lexical examples. Ambiguous segmentation and silent letters require a dictionary. |
| Northern Vietnamese | [Kirby, Hanoi Vietnamese](https://www.phonetik.uni-muenchen.de/~jkirby/docs/kirby2011vietnamese.pdf) | Written tone categories with illustrative Hanoi citation contours and annotations for glottalization. Other dialects and contextual variants differ. |
| Spanish | [RAE and ASALE, tilde](https://www.rae.es/dpd/tilde) | Written stress and common regular stress positions. |
| Russian | [Gramota, Russian lexical stress](https://gramota.ru/biblioteka/slovari/russkoe-slovesnoe-udarenie/udareniya) | Explicit primary and secondary stress marks or an unambiguous ё. A Russian word with no stress information receives no guide. |
| Arabic | [National Open University of Nigeria, Basic Arabic](https://nou.edu.ng/coursewarecontent/ARA181_BASIC%20Arabic%20%5BReviewed%5D.pdf#page=17) | Explicit short vowels and their matching long vowel carriers. Undiacritized text receives no inferred vowels. |
| Korean | [National Institute of Korean Language, sound assimilation](https://www.korean.go.kr/nkview/nknews/200501/78_6.html) and [teacher-training materials](https://www.korean.go.kr/common/download.do?c_file_name=944316a8-71fe-4392-b5bb-91ece4657cf6_0.pdf&file_path=etcData) | Selected verified spelling-to-sound examples. General Hangul sound change needs broader lexical and morphological coverage. |

Japanese and English dictionaries load from the app bundle when readers first request a guide. Lookups run locally. Both license notices ship with the website and store app and are linked from the guides.

The SHA-256 of `kanjium-accents.txt` is `8bd0dd127dab32ceec94cb03ab1ba6b68858ea73421dfa1731af2f373deb4f20`. The SHA-256 of `cmudict.txt` is `81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22`.
