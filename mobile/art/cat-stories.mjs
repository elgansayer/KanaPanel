// More five-panel stories for the gallery. Dialogue rows follow the title language order.
// Japanese study words are surface/kana/romaji/gloss. Use | for a bubble line break.
// Thai and Chinese have word spaces in the study text, which are hidden in the bubble.
const languages = ['en', 'ja', 'zh-Hans', 'ar', 'th', 'bn', 'hi', 'es', 'ko', 'fr'];

function japanese(study) {
  const words = study.split(/(\||[、。！？…]+)/).flatMap((part) => {
    if (!part || part === '|') return [];
    if (/^[、。！？…]+$/.test(part)) return [[part]];
    return part.trim().split(' ').filter(Boolean).map((word) => word.split('/'));
  });
  const text = study.replace(/[^ |、。！？…]+/g, (word) => word.split('/')[0]).replaceAll(' ', '');
  return { text, words };
}

function story(id, titles, reading, scenes) {
  return {
    id, reading, title: Object.fromEntries(languages.map((language, i) => [language, titles[i]])),
    panels: scenes.map(([speaker, alt, ...rows]) => ({
      speaker, alt,
      ...Object.fromEntries(languages.map((language, i) => {
        if (language === 'ja') return [language, japanese(rows[i])];
        const [written, reading] = rows[i].split('~');
        const spaced = language === 'zh-Hans' || language === 'th';
        return [language, {
          text: spaced ? written.replaceAll(' ', '') : written,
          ...(spaced && { words: written.replaceAll('|', ' ') }),
          ...(reading && { reading }),
        }];
      })),
    })),
  };
}

export const CAT_STORIES = [
  story('hello-cat', ['Hello, Cat!', 'ねこちゃん、こんにちは！', '你好，小猫！', 'مرحبًا يا قط!', 'สวัสดี เจ้าแมว!', 'হ্যালো, বিড়াল!', 'नमस्ते, बिल्ली!', '¡Hola, gato!', '안녕, 고양이야!', 'Bonjour, petit chat !'], 'ねこちゃん こんにちは', [
    ['Girl', 'The girl waves to the cat beside a sunny window.',
      'Good |morning!', 'おはよう/おはよう/ohayou/good-morning！', '早上 好！~zǎoshang hǎo', 'صباح الخير!~sabah al-khayr',
      'อรุณสวัสดิ์!~arun sawat', 'সুপ্রভাত!~suprobhat', 'सुप्रभात!~suprabhat', '¡Buenos |días!', '좋은 아침!~joeun achim', 'Bonjour !'],
    ['Girl', 'The girl points to herself while the cat looks up.',
      'I’m Hana.', 'はな/はな/Hana/Hana です/です/desu/am。', '我 叫 |花。~wǒ jiào Huā', 'أنا هانا.~ana Hana',
      'ฉัน ชื่อ |ฮานะ~chan chue Hana', 'আমি হানা।~ami Hana', 'मैं हाना हूँ।~main Hana hun', 'Soy Hana.', '난 하나야.~nan hanaya', 'Moi, c’est |Hana.'],
    ['Girl', 'The girl bends down toward the cat.',
      'What’s your |name?', '名前/なまえ/namae/name は/は/wa/topic？', '你 叫 |什么？~nǐ jiào shénme', 'ما اسمك؟~ma ismuka',
      'ชื่อ อะไร |เหรอ~chue arai roe', 'তোমার |নাম কী?~tomar nam ki', 'तुम्हारा नाम |क्या है?~tumhara naam kya hai', '¿Cómo te |llamas?', '이름이 뭐야?~ireumi mwoya', 'Tu t’appelles |comment ?'],
    ['Cat', 'The cat sits up proudly with its tail curled.',
      'I’m Momo!', 'もも/もも/Momo/Momo です/です/desu/am！', '我 叫 |桃桃！~wǒ jiào Táotáo', 'أنا مومو!~ana Mumu',
      'ฉัน ชื่อ |โมโมะ!~chan chue Momo', 'আমি মোমো!~ami Momo', 'मैं मोमो हूँ!~main Momo hun', '¡Soy Momo!', '난 모모야!~nan momoya', 'Moi, c’est |Momo !'],
    ['Girl', 'The girl smiles as the cat touches her hand with a paw.',
      'Nice to |meet you!', 'はじめまして/はじめまして/hajimemashite/nice-to-meet-you！', '很 高兴 |认识 你！~hěn gāoxìng rènshi nǐ', 'تشرفت |بلقائك!~tasharraftu biliqa’ika',
      'ยินดี ที่ |ได้ รู้จัก!~yindi thi dai ruchak', 'আলাপ হয়ে |ভালো লাগল!~alap hoye bhalo laglo', 'मिलकर अच्छा |लगा!~milkar achchha laga', '¡Mucho |gusto!', '만나서 |반가워!~mannaseo bangawo', 'Enchantée !'],
  ]),
  story('three-fish', ['Three Fish', '魚が三びき', '三条鱼', 'ثلاث سمكات', 'ปลาสามตัว', 'তিনটি মাছ', 'तीन मछलियाँ', 'Tres peces', '물고기 세 마리', 'Trois poissons'], 'さかな が さんびき', [
    ['Girl', 'The girl sets out a bowl with one fish. The cat stares.',
      'One fish.', '魚/さかな/sakana/fish が/が/ga/subject |一ぴき/いっぴき/ippiki/one。', '一 条 鱼。~yì tiáo yú', 'سمكة |واحدة.~samaka wahida', 'ปลา หนึ่ง ตัว~pla nueng tua', 'একটা মাছ।~ekta machh', 'एक मछली।~ek machhli', 'Un pez.', '한 마리.~han mari', 'Un poisson.'],
    ['Girl', 'The girl adds another fish beside the first.',
      'Two fish.', '二ひき/にひき/nihiki/two。', '两 条 鱼。~liǎng tiáo yú', 'سمكتان.~samakatan', 'ปลา สอง ตัว~pla song tua', 'দুটো মাছ।~duto machh', 'दो मछलियाँ।~do machhliyan', 'Dos peces.', '두 마리.~du mari', 'Deux |poissons.'],
    ['Girl', 'Three fish fan out over the bowl while the cat leans in.',
      'Three fish.', '三びき/さんびき/sanbiki/three。', '三 条 鱼。~sān tiáo yú', 'ثلاث |سمكات.~thalath samakat', 'ปลา สาม ตัว~pla sam tua', 'তিনটে মাছ।~tinte machh', 'तीन |मछलियाँ।~tin machhliyan', 'Tres peces.', '세 마리.~se mari', 'Trois |poissons.'],
    ['Girl', 'The cat sits beside the bowl. Only one fish is left.',
      'How many |are left?', 'あと/あと/ato/remaining |何びき/なんびき/nanbiki/how-many？', '还 剩 |几 条？~hái shèng jǐ tiáo', 'كم سمكة |بقيت؟~kam samaka baqiyat', 'เหลือ กี่ ตัว~luea ki tua', 'কটা বাকি?~kota baki', 'कितनी बचीं?~kitni bachin', '¿Cuántos |quedan?', '몇 마리 |남았어?~myeot mari namasseo', 'Il en reste |combien ?'],
    ['Cat', 'The cat smiles beside the bowl full of fish bones.',
      'None!', 'ゼロ/ぜろ/zero/zero！', '一 条 也 |没 了！~yì tiáo yě méi le', 'ولا واحدة!~wa-la wahida', 'ไม่ เหลือ เลย!~mai luea loei', 'একটাও না!~ektao na', 'एक भी नहीं!~ek bhi nahin', '¡Ninguno!', '한 마리도 |없어!~han marido eopseo', 'Aucun !'],
  ]),
  story('red-blue', ['The Red Ball', '赤いボール', '红色的球', 'الكرة الحمراء', 'ลูกบอลสีแดง', 'লাল বল', 'लाल गेंद', 'La pelota roja', '빨간 공', 'La balle rouge'], 'あかい ぼーる', [
    ['Girl', 'The girl sets a red ball in front of the cat.',
      'This ball |is red.', '赤い/あかい/akai/red |ボール/ぼーる/booru/ball。', '这 个 球 |是 红色 的。~zhè ge qiú shì hóngsè de', 'هذه الكرة |حمراء.~hadhihi al-kura hamra', 'ลูกบอล นี้ |สีแดง~lukbon ni sidaeng', 'এই বলটা |লাল।~ei bolta lal', 'यह गेंद |लाल है।~yah gend lal hai', 'Esta pelota |es roja.', '이 공은 |빨간색이야.~i gongeun ppalgansaegiya', 'Cette balle |est rouge.'],
    ['Girl', 'The girl puts a blue ball beside the red one.',
      'This one |is blue.', 'こっち/こっち/kocchi/this-one は/は/wa/topic |青い/あおい/aoi/blue。', '这 个 |是 蓝色 的。~zhè ge shì lánsè de', 'وهذه |زرقاء.~wa-hadhihi zarqa', 'ลูก นี้ |สีน้ำเงิน~luk ni sinamngoen', 'এটা নীল।~eta nil', 'यह नीली है।~yah nili hai', 'Esta es |azul.', '이건 |파란색이야.~igeon paransaegiya', 'Celle-ci |est bleue.'],
    ['Girl', 'The girl offers both balls to the cat.',
      'Which one |do you like?', 'どっち/どっち/docchi/which-one が/が/ga/subject |好き/すき/suki/like？', '你 喜欢 |哪 个？~nǐ xǐhuan nǎ ge', 'أيهما |تحب؟~ayyahuma tuhibb', 'ชอบ ลูก ไหน~chop luk nai', 'কোনটা |পছন্দ?~konta pochhondo', 'कौन-सी |पसंद है?~kaun-si pasand hai', '¿Cuál te |gusta?', '어느 게 |좋아?~eoneu ge joa', 'Laquelle |tu préfères ?'],
    ['Cat', 'The cat rests one paw on the red ball.',
      'I like the |red one.', '赤い/あかい/akai/red の/の/no/one が/が/ga/subject |好き/すき/suki/like！', '我 喜欢 |红色 的。~wǒ xǐhuan hóngsè de', 'أحب |الحمراء.~uhibbu al-hamra', 'ชอบ ลูก |สีแดง~chop luk sidaeng', 'লালটা |পছন্দ।~lalta pochhondo', 'लाल वाली |पसंद है।~lal wali pasand hai', 'Me gusta |la roja.', '빨간 게 |좋아.~ppalgan ge joa', 'J’aime |la rouge.'],
    ['Cat', 'The cat curls around both balls.',
      'And the |blue one!', '青い/あおい/aoi/blue の/の/no/one も/も/mo/also！', '蓝色 的 |也 喜欢！~lánsè de yě xǐhuan', 'والزرقاء |أيضًا!~waz-zarqa aydan', 'สีน้ำเงิน |ก็ ชอบ!~sinamngoen ko chop', 'নীলটাও!~niltao', 'और नीली |वाली भी!~aur nili wali bhi', '¡Y la azul |también!', '파란 것도!~paran geotdo', 'Et la bleue |aussi !'],
  ]),
  story('cat-in-box', ['In the Box', '箱の中', '在盒子里', 'داخل الصندوق', 'ในกล่อง', 'বাক্সের ভেতর', 'डिब्बे में', 'En la caja', '상자 안', 'Dans la boîte'], 'はこ の なか', [
    ['Girl', 'The girl looks around a room with an empty table and a box.',
      'Where’s |Momo?', 'もも/もも/Momo/Momo は/は/wa/topic |どこ/どこ/doko/where？', '桃桃 在 |哪儿？~Táotáo zài nǎr', 'أين مومو؟~ayna Mumu', 'โมโมะ |อยู่ ไหน~Momo yu nai', 'মোমো |কোথায়?~Momo kothay', 'मोमो कहाँ |है?~Momo kahan hai', '¿Dónde |está Momo?', '모모는 |어디 있지?~momoneun eodi itji', 'Où est |Momo ?'],
    ['Girl', 'The girl peers at the bare top of the table.',
      'On the |table?', 'テーブル/てーぶる/teeburu/table の/の/no/of |上/うえ/ue/above？', '在 桌子 |上？~zài zhuōzi shàng', 'على |الطاولة؟~ala at-tawila', 'บน โต๊ะ |เหรอ~bon to roe', 'টেবিলের |ওপরে?~tebiler opore', 'मेज़ पर?~mez par', '¿Sobre |la mesa?', '탁자 위에?~takja wie', 'Sur la |table ?'],
    ['Girl', 'The girl bends to check under the table. The space is empty.',
      'Under the |table?', 'テーブル/てーぶる/teeburu/table の/の/no/of |下/した/shita/below？', '在 桌子 |下面？~zài zhuōzi xiàmian', 'تحت |الطاولة؟~tahta at-tawila', 'ใต้ โต๊ะ |เหรอ~tai to roe', 'টেবিলের |নিচে?~tebiler niche', 'मेज़ के |नीचे?~mez ke niche', '¿Debajo de |la mesa?', '탁자 밑에?~takja mite', 'Sous la |table ?'],
    ['Cat', 'The cat’s ears peek out of the open cardboard box.',
      'I’m in |the box!', '箱/はこ/hako/box の/の/no/of |中/なか/naka/inside だ/だ/da/am よ/よ/yo/emphasis！', '我 在 |盒子 里！~wǒ zài hézi lǐ', 'أنا داخل |الصندوق!~ana dakhil as-sunduq', 'อยู่ ใน |กล่อง นี่ ไง!~yu nai klong ni ngai', 'আমি বাক্সের |ভেতরে!~ami bakser bhetore', 'मैं डिब्बे |में हूँ!~main dibbe mein hun', '¡Estoy en |la caja!', '상자 안에 |있어!~sangja ane isseo', 'Je suis dans |la boîte !'],
    ['Girl', 'The girl laughs as the cat pops up from the box.',
      'There |you are!', 'そこ/そこ/soko/there に/に/ni/at |いた/いた/ita/you-were んだ/んだ/nda/I-see！', '原来 你 |在 这儿！~yuánlái nǐ zài zhèr', 'ها أنت |ذا!~ha anta dha', 'อยู่ นี่ เอง!~yu ni eng', 'এই তো তুমি!~ei to tumi', 'अरे, तुम |यहाँ हो!~are tum yahan ho', '¡Ahí estás!', '거기 |있었구나!~geogi isseotguna', 'Te voilà !'],
  ]),
  story('water-please', ['Water, Please', 'お水をください', '请给我水', 'ماء من فضلك', 'ขอน้ำหน่อย', 'একটু জল দাও', 'पानी दीजिए', 'Agua, por favor', '물 주세요', 'De l’eau, s’il te plaît'], 'おみず を ください', [
    ['Cat', 'The cat looks into an empty bowl.',
      'I’m thirsty.', 'のど/のど/nodo/throat が/が/ga/subject |かわいた/かわいた/kawaita/became-dry。', '我 渴 了。~wǒ kě le', 'أنا عطشان.~ana atshan', 'หิว น้ำ~hio nam', 'জল তেষ্টা |পেয়েছে।~jol teshta peyeche', 'मुझे प्यास |लगी है।~mujhe pyas lagi hai', 'Tengo sed.', '목말라.~mongmalla', 'J’ai soif.'],
    ['Cat', 'The cat taps the empty bowl as the girl comes over.',
      'Water, |please.', 'お水/おみず/omizu/water を/を/o/object |ください/ください/kudasai/please-give。', '请 给 我 |水。~qǐng gěi wǒ shuǐ', 'ماء من |فضلك.~ma’ min fadlik', 'ขอ น้ำ |หน่อย~kho nam noi', 'একটু জল |দাও।~ektu jol dao', 'पानी दो, |प्लीज़।~pani do pliz', 'Agua, por |favor.', '물 주세요.~mul juseyo', 'De l’eau, |s’il te plaît.'],
    ['Girl', 'The girl pours water from a pitcher into the cat’s bowl.',
      'Here |you go.', 'どうぞ/どうぞ/douzo/here-you-go。', '给 你。~gěi nǐ', 'تفضل.~tafaddal', 'นี่ จ้ะ~ni cha', 'এই নাও।~ei nao', 'यह लो।~yah lo', 'Aquí tienes.', '여기 있어.~yeogi isseo', 'Tiens.'],
    ['Cat', 'The cat lifts its head after drinking from the bowl.',
      'Thank you!', 'ありがとう/ありがとう/arigatou/thank-you！', '谢谢！~xièxie', 'شكرًا!~shukran', 'ขอบคุณ!~khopkhun', 'ধন্যবাদ!~dhonnobad', 'शुक्रिया!~shukriya', '¡Gracias!', '고마워!~gomawo', 'Merci !'],
    ['Girl', 'The girl smiles as the cat settles next to the bowl.',
      'You’re |welcome.', 'どういたしまして/どういたしまして/douitashimashite/you-are-welcome。', '不 客气。~bú kèqi', 'عفوًا.~afwan', 'ไม่ เป็นไร~mai penrai', 'স্বাগতম।~shagotom', 'कोई बात |नहीं।~koi baat nahin', 'De nada.', '천만에.~cheonmane', 'De rien.'],
  ]),
  story('cat-clock', ['Momo’s Clock', 'ももの時計', '桃桃的钟', 'ساعة مومو', 'นาฬิกาของโมโมะ', 'মোমোর ঘড়ি', 'मोमो की घड़ी', 'El reloj de Momo', '모모의 시계', 'L’horloge de Momo'], 'もも の とけい', [
    ['Cat', 'The cat looks up at a clock showing seven.',
      'What time |is it?', '今/いま/ima/now |何時/なんじ/nanji/what-time？', '现在 |几 点？~xiànzài jǐ diǎn', 'كم الساعة؟~kam as-sa’a', 'กี่ โมง แล้ว~ki mong laeo', 'কটা বাজে?~kota baje', 'कितने बजे |हैं?~kitne baje hain', '¿Qué hora |es?', '몇 시야?~myeot siya', 'Il est |quelle heure ?'],
    ['Girl', 'The girl stands by the clock. A fish waits in the bowl.',
      'It’s seven.', '七時/しちじ/shichiji/seven-o’clock だ/だ/da/is よ/よ/yo/emphasis。', '七 点 了。~qī diǎn le', 'الساعة |السابعة.~as-sa’a as-sabi’a', 'เจ็ด โมง แล้ว~chet mong laeo', 'সাতটা |বাজে।~shatta baje', 'सात बजे हैं।~saat baje hain', 'Son las |siete.', '일곱 시야.~ilgop siya', 'Il est |sept heures.'],
    ['Cat', 'The cat beams beside the breakfast bowl.',
      'Time for |breakfast!', '朝ごはん/あさごはん/asagohan/breakfast の/の/no/for |時間/じかん/jikan/time！', '该 吃 |早饭 了！~gāi chī zǎofàn le', 'حان وقت |الفطور!~hana waqt al-futur', 'ถึง เวลา |อาหาร เช้า!~thueng wela ahan chao', 'নাশতার |সময়!~nashtar shomoy', 'नाश्ते का |समय है!~nashte ka samay hai', '¡Hora de |desayunar!', '아침 먹을 |시간이야!~achim meogeul siganiya', 'C’est l’heure |du petit-déj !'],
    ['Girl', 'At noon, the girl looks from the clock to the cat’s empty bowl.',
      'It’s noon.', 'お昼/おひる/ohiru/noon だ/だ/da/is よ/よ/yo/emphasis。', '中午 了。~zhōngwǔ le', 'حان |الظهر.~hana az-zuhr', 'เที่ยง แล้ว~thiang laeo', 'দুপুর হলো।~dupur holo', 'दोपहर हो गई।~dopahar ho gai', 'Es mediodía.', '정오야.~jeongoya', 'Il est midi.'],
    ['Cat', 'The cat sits up eagerly beside the bowl at noon.',
      'Time for |lunch!', 'お昼ごはん/おひるごはん/ohirugohan/lunch の/の/no/for |時間/じかん/jikan/time！', '该 吃 |午饭 了！~gāi chī wǔfàn le', 'حان وقت |الغداء!~hana waqt al-ghada’', 'ถึง เวลา |อาหาร กลาง วัน!~thueng wela ahan klang wan', 'দুপুরের |খাবারের সময়!~dupurer khabarer shomoy', 'खाने का |समय है!~khane ka samay hai', '¡Hora de |almorzar!', '점심 먹을 |시간이야!~jeomsim meogeul siganiya', 'C’est l’heure |du déjeuner !'],
  ]),
  story('cat-goes-left', ['Left, Right, Fish!', '左、右、魚！', '左转，右转，有鱼！', 'يسار، يمين، سمكة!', 'ซ้าย ขวา เจอปลา!', 'বাঁ, ডান, মাছ!', 'बाएँ, दाएँ, मछली!', '¡Izquierda, derecha, pescado!', '왼쪽, 오른쪽, 생선!', 'À gauche, à droite, du poisson !'], 'ひだり みぎ さかな', [
    ['Cat', 'The cat stands at the start of a hallway with two doors.',
      'Where’s |the kitchen?', '台所/だいどころ/daidokoro/kitchen は/は/wa/topic |どこ/どこ/doko/where？', '厨房 在 |哪儿？~chúfáng zài nǎr', 'أين |المطبخ؟~ayna al-matbakh', 'ครัว อยู่ ไหน~khrua yu nai', 'রান্নাঘর |কোথায়?~rannaghor kothay', 'रसोई कहाँ |है?~rasoi kahan hai', '¿Dónde está |la cocina?', '부엌이 |어디야?~bueogi eodiya', 'Où est la |cuisine ?'],
    ['Girl', 'The girl waves the cat straight down the hallway.',
      'Go straight.', 'まっすぐ/まっすぐ/massugu/straight |行って/いって/itte/go。', '一直 走。~yìzhí zǒu', 'اذهب إلى |الأمام.~idhhab ila al-amam', 'ตรง ไป~trong pai', 'সোজা যাও।~shoja jao', 'सीधे जाओ।~sidhe jao', 'Sigue recto.', '쭉 가.~jjuk ga', 'Va tout droit.'],
    ['Girl', 'The cat faces a closed door toward the left.',
      'Turn left.', '左/ひだり/hidari/left に/に/ni/to |曲がって/まがって/magatte/turn。', '向 左 转。~xiàng zuǒ zhuǎn', 'انعطف |يسارًا.~in’atif yasaran', 'เลี้ยว ซ้าย~liao sai', 'বাঁয়ে ঘোরো।~baye ghoro', 'बाएँ मुड़ो।~baen muro', 'Gira a la |izquierda.', '왼쪽으로 |돌아.~oenjjogeuro dora', 'Tourne à |gauche.'],
    ['Girl', 'The girl points right toward the open kitchen door.',
      'Now turn |right.', '今度/こんど/kondo/this-time は/は/wa/topic |右/みぎ/migi/right に/に/ni/to！', '现在 |向 右 转。~xiànzài xiàng yòu zhuǎn', 'والآن |انعطف يمينًا.~wal-an in’atif yaminan', 'ทีนี้ |เลี้ยว ขวา~thini liao khwa', 'এবার ডানে |ঘোরো।~ebar dane ghoro', 'अब दाएँ |मुड़ो।~ab daen muro', 'Ahora gira |a la derecha.', '이제 |오른쪽으로!~ije oreunjjogeuro', 'Maintenant, |à droite.'],
    ['Cat', 'The cat finds a bowl of fish in the kitchen.',
      'I found it!', '見つけた/みつけた/mitsuketa/found-it！', '找到 了！~zhǎodào le', 'وجدته!~wajadtuhu', 'เจอ แล้ว!~choe laeo', 'পেয়েছি!~peyechhi', 'मिल गई!~mil gai', '¡La encontré!', '찾았다!~chajatda', 'J’ai trouvé !'],
  ]),
  story('fish-shop', ['Fish for Sale', '魚屋さん', '鱼店', 'متجر السمك', 'ร้านขายปลา', 'মাছের দোকান', 'मछली की दुकान', 'La pescadería', '생선 가게', 'La poissonnerie'], 'さかなやさん', [
    ['Cat', 'The cat peers over a stall counter at a fish.',
      'I want |that fish.', 'あの/あの/ano/that |魚/さかな/sakana/fish が/が/ga/subject |ほしい/ほしい/hoshii/want。', '我 想 要 |那 条 鱼。~wǒ xiǎng yào nà tiáo yú', 'أريد تلك |السمكة.~urid tilka as-samaka', 'อยาก ได้ |ปลา ตัว นั้น~yak dai pla tua nan', 'ওই মাছটা |চাই।~oi machhta chai', 'वह मछली |चाहिए।~vah machhli chahiye', 'Quiero |ese pez.', '저 생선 |갖고 싶어.~jeo saengseon gatgo sipeo', 'Je veux |ce poisson.'],
    ['Girl', 'The girl holds her purse next to the stall counter.',
      'How much |is it?', 'いくら/いくら/ikura/how-much |です/です/desu/is か/か/ka/question？', '多少 钱？~duōshao qián', 'كم سعرها؟~kam si’ruha', 'ราคา เท่าไร~rakha thaorai', 'দাম কত?~dam koto', 'कितने की |है?~kitne ki hai', '¿Cuánto |cuesta?', '얼마예요?~eolmayeyo', 'C’est |combien ?'],
    ['Girl', 'The girl reads the price tag marked 3 next to the fish.',
      'Three coins.', 'コイン/こいん/koin/coin |三まい/さんまい/sanmai/three。', '三 枚 |硬币。~sān méi yìngbì', 'ثلاث |عملات.~thalath umulat', 'สาม เหรียญ~sam rian', 'তিনটে |মুদ্রা।~tinte mudra', 'तीन सिक्के।~tin sikke', 'Tres |monedas.', '동전 세 |개야.~dongjeon se gaeya', 'Trois pièces.'],
    ['Girl', 'The girl lays three coins on the counter beside the fish.',
      'I’ll take it.', 'これ/これ/kore/this を/を/o/object |ください/ください/kudasai/please-give。', '我 就 买 |这 条。~wǒ jiù mǎi zhè tiáo', 'سآخذها.~sa’akhudhuha', 'เอา ตัว นี้ ค่ะ~ao tua ni kha', 'এটা নেব।~eta nebo', 'मैं इसे |लूँगी।~main ise lungi', 'Me lo llevo.', '이걸로 |주세요.~igeollo juseyo', 'Je le prends.'],
    ['Cat', 'The cat sits by its fish with an empty coin purse beside the bowl.',
      'Worth every |coin!', '買って/かって/katte/bought |よかった/よかった/yokatta/glad！', '真 值！~zhēn zhí', 'إنها تستحق |الثمن!~innaha tastahiqq ath-thaman', 'คุ้ม ทุก |เหรียญ!~khum thuk rian', 'পয়সা উসুল!~poysha ushul', 'पैसे वसूल!~paise vasool', '¡Valió cada |moneda!', '돈이 안 |아까워!~doni an akkawo', 'Ça valait |le coup !'],
  ]),
  story('windy-day-cat', ['The Cat on a Windy Day', '風の日のねこ', '刮风天的小猫', 'القط في يوم عاصف', 'แมวในวันลมแรง', 'ঝোড়ো দিনের বিড়াল', 'तेज़ हवा में बिल्ली', 'El gato en un día de viento', '바람 부는 날의 고양이', 'Le chat un jour de vent'], 'かぜ の ひ の ねこ', [
    ['Girl', 'The girl and the cat watch bright sunlight through the window.',
      'It’s sunny.', '晴れ/はれ/hare/sunny だ/だ/da/is ね/ね/ne/isn’t-it。', '天 晴 了。~tiān qíng le', 'الجو مشمس.~al-jaww mushmis', 'แดด ออก~daet ok', 'রোদ উঠেছে।~rod uthechhe', 'धूप निकली |है।~dhup nikli hai', 'Hace sol.', '날이 맑아.~nari malga', 'Il fait beau.'],
    ['Cat', 'Outside, the cat watches leaves blow past.',
      'It’s windy!', '風/かぜ/kaze/wind が/が/ga/subject |強い/つよい/tsuyoi/strong！', '风 好 大！~fēng hǎo dà', 'الرياح |قوية!~ar-riyah qawiyya', 'ลม แรง!~lom raeng', 'খুব হাওয়া |দিচ্ছে!~khub hawa dichhe', 'तेज़ हवा |चल रही है!~tez hawa chal rahi hai', '¡Hace |viento!', '바람이 |세게 불어!~barami sege bureo', 'Il y a du |vent !'],
    ['Girl', 'The girl holds on to her hat as leaves blow past.',
      'Are you |cold?', '寒い/さむい/samui/cold？', '你 冷 吗？~nǐ lěng ma', 'هل تشعر |بالبرد؟~hal tash’ur bil-bard', 'หนาว ไหม~nao mai', 'ঠান্ডা |লাগছে?~thanda lagchhe', 'ठंड लग रही |है?~thand lag rahi hai', '¿Tienes frío?', '추워?~chuwo', 'Tu as froid ?'],
    ['Cat', 'The cat huddles low with its ears back as the wind blows.',
      'Yes, I’m |cold.', 'うん/うん/un/yes、|寒い/さむい/samui/cold。', '嗯，|我 冷。~en wǒ lěng', 'نعم، أشعر |بالبرد.~na’am ash’ur bil-bard', 'อือ หนาว~ue nao', 'হ্যাঁ, ঠান্ডা |লাগছে।~hyan thanda lagchhe', 'हाँ, ठंड लग |रही है।~han thand lag rahi hai', 'Sí, tengo |frío.', '응, 추워.~eung chuwo', 'Oui, j’ai |froid.'],
    ['Cat', 'Back inside, the cat naps on a cushion in a patch of sunlight.',
      'It’s warm |in here.', 'ここ/ここ/koko/here は/は/wa/topic |あったかい/あったかい/attakai/warm。', '这里 |很 暖和。~zhèlǐ hěn nuǎnhuo', 'الجو دافئ |هنا.~al-jaww dafi’ huna', 'ใน นี้ อุ่น จัง~nai ni un chang', 'এখানে বেশ |গরম।~ekhane besh gorom', 'यहाँ गरम |है।~yahan garam hai', 'Aquí se |está calentito.', '여긴 |따뜻해.~yeogin ttatteuthae', 'Il fait bon |ici.'],
  ]),
  story('sleepy-cat', ['Momo’s Day', 'ももの一日', '桃桃的一天', 'يوم مومو', 'หนึ่งวันของโมโมะ', 'মোমোর একদিন', 'मोमो का दिन', 'El día de Momo', '모모의 하루', 'La journée de Momo'], 'もも の いちにち', [
    ['Girl', 'The girl looks at the cat on a cushion in the morning sun.',
      'Time to |get up!', '起きる/おきる/okiru/get-up |時間/じかん/jikan/time だ/だ/da/is よ/よ/yo/emphasis！', '该 起床 了！~gāi qǐchuáng le', 'حان وقت |النهوض!~hana waqt an-nuhud', 'ถึง เวลา |ตื่น แล้ว!~thueng wela tuen laeo', 'ওঠার সময়!~othar shomoy', 'उठने का |समय है!~uthne ka samay hai', '¡Hora de |levantarse!', '일어날 |시간이야!~ireonal siganiya', 'Debout !'],
    ['Cat', 'The cat opens its eyes at the sight of a breakfast bowl.',
      'First, |I eat.', 'まず/まず/mazu/first |食べる/たべる/taberu/eat。', '先 吃饭。~xiān chīfàn', 'آكل أولًا.~akul awwalan', 'กิน ก่อน~kin kon', 'আগে খাই।~age khai', 'पहले खाऊँ।~pahle khaun', 'Primero |como.', '먼저 먹어.~meonjeo meogeo', 'D’abord, |je mange.'],
    ['Cat', 'The cat bats a red ball across the floor.',
      'Then I play.', '次/つぎ/tsugi/next は/は/wa/topic |遊ぶ/あそぶ/asobu/play。', '然后 玩。~ránhòu wán', 'ثم ألعب.~thumma al’ab', 'แล้ว ค่อย เล่น~laeo khoi len', 'তারপর খেলি।~tarpor kheli', 'फिर खेलूँ।~phir khelun', 'Luego juego.', '그다음엔 |놀아.~geudaeumen nora', 'Ensuite, |je joue.'],
    ['Cat', 'The cat closes its eyes on its cushion as the sun sets.',
      'Now I sleep.', 'もう/もう/mou/now |寝る/ねる/neru/sleep。', '现在 睡觉。~xiànzài shuìjiào', 'الآن أنام.~al-an anam', 'ตอนนี้ นอน~tonni non', 'এবার ঘুমাই।~ebar ghumai', 'अब सोऊँ।~ab soun', 'Ahora |duermo.', '이제 자.~ije ja', 'Maintenant, |je dors.'],
    ['Cat', 'At night, the cat sits wide awake beside its empty bowl while the girl sleeps.',
      'Can I eat |again?', 'また/また/mata/again |食べて/たべて/tabete/eat いい/いい/ii/may-I？', '可以 再 |吃 吗？~kěyǐ zài chī ma', 'هل يمكنني |الأكل ثانية؟~hal yumkinuni al-akl thaniya', 'กิน อีก |ได้ ไหม~kin ik dai mai', 'আবার |খেতে পারি?~abar khete pari', 'फिर से खा |सकता हूँ?~phir se kha sakta hun', '¿Puedo |comer otra |vez?', '또 먹어도 |돼?~tto meogeodo dwae', 'Je peux |remanger ?'],
  ]),
  story('mountain-camping-cat', ['Camping on the Mountain', '山でキャンプ', '山上露营', 'التخييم في الجبل', 'ตั้งแคมป์บนภูเขา', 'পাহাড়ে ক্যাম্পিং', 'पहाड़ पर कैंपिंग', 'De acampada en la montaña', '산에서 캠핑', 'Camping à la montagne'], 'やま で きゃんぷ', [
    ['Girl', 'Hana puts on a green backpack and points up the trail to a snowy mountain.',
      'Let’s go to |the mountain!', '山/やま/yama/mountain へ/へ/e/to |行こう/いこう/ikou/let’s-go！', '我们 去 |山上 吧！~wǒmen qù shānshàng ba', 'هيا نذهب |إلى الجبل!~hayya nadhhab ila al-jabal',
      'ไป ภูเขา |กัน เถอะ!~pai phukhao kan thoe', 'চলো পাহাড়ে |যাই!~cholo pahare jai', 'चलो पहाड़ |पर चलें!~chalo pahad par chalen', '¡Vamos a |la montaña!', '산에 가자!~sane gaja', 'Allons à |la montagne !'],
    ['Cat', 'Momo pauses on the uphill trail and looks up at the snowy peaks.',
      'It’s so high!', '高い/たかい/takai/high ね/ね/ne/isn’t-it！', '好 高 啊！~hǎo gāo a', 'إنه مرتفع |جدًا!~innahu murtafi’ jiddan',
      'สูง จัง!~sung chang', 'কত উঁচু!~koto unchu', 'कितना |ऊँचा है!~kitna uncha hai', '¡Qué alta!', '정말 높아!~jeongmal nopa', 'Qu’elle |est haute !'],
    ['Girl', 'Hana puts up a red tent on a flat spot high on the mountain while Momo watches.',
      'Let’s put up |the tent here.', 'ここ/ここ/koko/here に/に/ni/at |テント/てんと/tento/tent を/を/o/object |張ろう/はろう/harou/let’s-pitch。', '我们 在 |这里 搭 |帐篷 吧。~wǒmen zài zhèlǐ dā zhàngpeng ba', 'لننصب |الخيمة هنا.~linansib al-khayma huna',
      'กาง เต็นท์ |ตรง นี้ กัน~kang ten trong ni kan', 'এখানে তাঁবু |খাটাই চলো।~ekhane tambu khatai cholo', 'यहाँ तंबू |लगाते हैं।~yahan tambu lagate hain', 'Montemos |la tienda |aquí.', '여기에 |텐트를 치자.~yeogie tenteureul chija', 'Plantons |la tente ici.'],
    ['Cat', 'Momo sits outside the tent at night under a sky full of stars.',
      'Look at |the stars!', '星/ほし/hoshi/stars を/を/o/object |見て/みて/mite/look！', '看 星星！~kàn xīngxing', 'انظري إلى |النجوم!~unzuri ila an-nujum',
      'ดู ดาว สิ!~du dao si', 'তারাগুলো |দেখো!~taragulo dekho', 'तारे देखो!~tare dekho', '¡Mira las |estrellas!', '별 좀 봐!~byeol jom bwa', 'Regarde |les étoiles !'],
    ['Cat', 'Inside the tent, Momo has tucked into Hana’s green sleeping bag. Hana smiles.',
      'Your sleeping |bag is warm!', 'はな/はな/Hana/Hana の/の/no/of |寝袋/ねぶくろ/nebukuro/sleeping-bag、|あったかい/あったかい/attakai/warm！', '你 的 |睡袋 真 暖！~nǐ de shuìdài zhēn nuǎn', 'كيس نومك |دافئ!~kis nawmiki dafi’',
      'ถุงนอน ของ เธอ |อุ่น จัง!~thungnon khong thoe un chang', 'তোমার |ঘুমের ব্যাগটা |বেশ গরম!~tomar ghumer bagta besh gorom', 'तुम्हारा |स्लीपिंग बैग |गरम है!~tumhara sleeping bag garam hai', '¡Tu saco |de dormir |está calentito!', '네 침낭 |따뜻하다!~ne chimnang ttatteuthada', 'Ton sac de |couchage |est chaud !'],
  ]),
  story('cafe-cat', ['Momo at the Café', 'もものカフェ', '桃桃去咖啡馆', 'مومو في المقهى', 'โมโมะไปคาเฟ่', 'ক্যাফেতে মোমো', 'कैफ़े में मोमो', 'Momo en el café', '카페에 간 모모', 'Momo au café'], 'もも の かふぇ', [
    ['Girl', 'Hana and Momo arrive at a café with a striped awning.',
      'Let’s go to |the café!', 'カフェ/かふぇ/kafe/café に/に/ni/to |行こう/いこう/ikou/let’s-go！', '我们 去 |咖啡馆 吧！~wǒmen qù kāfēiguǎn ba', 'هيا نذهب |إلى المقهى!~hayya nadhhab ila al-maqha',
      'ไป คาเฟ่ |กัน เถอะ!~pai khafe kan thoe', 'চলো ক্যাফেতে |যাই!~cholo kafete jai', 'चलो कैफ़े |चलें!~chalo kaife chalen', '¡Vamos |al café!', '카페에 가자!~kapee gaja', 'Allons |au café !'],
    ['Girl', 'Hana orders at the counter beside a red teapot.',
      'Tea, please.', '紅茶/こうちゃ/koucha/black-tea を/を/o/object |ください/ください/kudasai/please-give。', '请 给 我 |一 杯 茶。~qǐng gěi wǒ yì bēi chá', 'شاي من |فضلك.~shay min fadlik',
      'ขอ ชา |หน่อย ค่ะ~kho cha noi kha', 'এক কাপ চা |দিন।~ek kap cha din', 'एक चाय |दीजिए।~ek chay dijiye', 'Un té, |por favor.', '차 주세요.~cha juseyo', 'Un thé, |s’il vous plaît.'],
    ['Cat', 'Momo asks for water beside the café table.',
      'Water, |please.', 'お水/おみず/omizu/water を/を/o/object |ください/ください/kudasai/please-give。', '请 给 我 |一 杯 水。~qǐng gěi wǒ yì bēi shuǐ', 'ماء من |فضلك.~ma’ min fadlik',
      'ขอ น้ำ |หน่อย~kho nam noi', 'একটু জল |দিন।~ektu jol din', 'पानी |दीजिए।~pani dijiye', 'Agua, |por favor.', '물 주세요.~mul juseyo', 'De l’eau, |s’il vous plaît.'],
    ['Girl', 'Hana sets a blue cup of water on the table for Momo.',
      'Here |you go.', 'どうぞ/どうぞ/douzo/here-you-go。', '给 你。~gěi nǐ', 'تفضل.~tafaddal',
      'นี่ จ้ะ~ni cha', 'এই নাও।~ei nao', 'यह लो।~yah lo', 'Aquí tienes.', '여기 있어.~yeogi isseo', 'Tiens.'],
    ['Cat', 'Momo sits in Hana’s chair with both cups on the table.',
      'This is my |seat now!', 'ここ/ここ/koko/here は/は/wa/topic |ぼく/ぼく/boku/I の/の/no/my |席/せき/seki/seat！', '现在 这 是 |我 的 座位！~xiànzài zhè shì wǒ de zuòwèi', 'هذا مقعدي |الآن!~hadha maq’adi al-an',
      'ตอนนี้ นี่ คือ |ที่นั่ง ของ ฉัน!~tonni ni khue thinang khong chan', 'এখন এটা |আমার সিট!~ekhon eta amar sit', 'अब यह |मेरी सीट है!~ab yah meri sit hai', '¡Ahora es |mi sitio!', '이제 내 |자리야!~ije nae jariya', 'C’est ma |place, |maintenant !'],
  ]),
];
