# Photo-to-PGN

Přepis šachového partiáře z fotky do PGN.

Na hlavní stránce (`web/index.html`) se nahoře přepíná, čím partiář přečíst. První volba je **zdarma**: text z fotky rozpozná **Google Cloud Vision** (prvních 1000 fotek měsíčně zdarma) a aplikace ho sama přiřadí k tahům a ověří podle pravidel šachu. Co nejde přečíst, doplníš ručně. Zbytek zápisu je v PGN jako komentář, takže partii dokončíš v editoru. Druhá volba je **Claude**: čte výrazně přesněji a platí ho autor aplikace, do společného denního limitu. Kdo chce, zadá v oddílu Vlastní klíče svůj klíč ke Google Cloud Vision nebo Claude API.

Starší verze s vlastním klíčem ke Claude API (`web/claude.html`) je placená (kolem 0,10 až 0,30 USD za partiář).

Novější samostatná verze jen s Claudem (jedna stránka bez sestavování, s opravami z auditu) je uložená ve větvi [`claude-verze`](../../tree/claude-verze). Na `main` se nepoužívá, je tam schovaná pro případ, že ji budeme chtít vrátit.

## Jak funguje verze zdarma (Google Cloud Vision)

1. **Příprava fotky** (`web/vision-ocr.js`): malé fotky se zvětší na 2400 px na delší straně. OCR pak čte rukopis znatelně lépe a stojí to pořád jen 1 jednotku z 1000.
2. **Rozpoznání textu** (`web/vision-ocr.js`): Google Cloud Vision, režim pro ručně psaný text (DOCUMENT_TEXT_DETECTION). Vrátí znaky a jejich polohu na fotce.
3. **Rozložení partiáře** (`web/ocr-layout.js`): podle vytištěných čísel tahů (1–40) se najdou řádky, podle nadpisů Bílý/Černý (White/Black…) sloupce. Funguje pro české formuláře i pro formuláře s číslem uprostřed. Z hlavičky se přečtou hráči, turnaj a datum, z tabulky případně „bílý vzdal“.
4. **Typické záměny OCR** (`web/scoresheet-core.js`): OCR čte například „g“ jako „9“, „b“ jako „6“, „J“ jako „√“, „d“ jako „α“. Ke každému přečtenému textu se vyzkoušejí i znění s těmito záměnami.
5. **Kontrola podle pravidel** (`web/scoresheet-core.js`): každý zápis se porovná s tahy, které jsou v pozici možné, a vybere se nejpravděpodobnější celá partie. Kde zápis neodpovídá žádnému možnému tahu (nebo je políčko prázdné), přepis se zastaví a zeptá. Po ruční opravě pokračuje dál.

Partiáře obou hráčů se dají přečíst najednou, ze dvou fotek nebo z jedné, kde leží vedle sebe (`layoutSheets` ji rozdělí, když je na obou listech stejná partie). Obě čtení se porovnají. Tah, který mají oba přesně stejně, se neoznačuje ke kontrole; se zapnutým motorem ani tah, který má jeden přesně a druhý s jednou běžnou záměnou (Se2 místo Se7).

### Společné čtení obou partiářů

Když je tabulka tahů na obou listech k nalezení (`web/sheet-grid.js`), pošlou se Claudu výřezy: hlavičky a potom stejné řádky obou partiářů vedle sebe. Model je opíše naráz a napíše, kde se liší. Na 27 partiích ze srpnového turnaje měl aspoň jeden z partiářů správně 98,9 % půltahů. Skript potom hledá i chyby, které mají oba partiáře stejně: braní, které nic nebere, a podobně psaný tah, ke kterému pokračování partie sedí lépe.

- Když se partiáře rozcházejí (váhání nebo rozdíl aspoň v 10 % políček), přečte se ještě každý zvlášť, označí se i tahy, na kterých se obě čtení neshodnou, a stránka vyzve k projití celé partie.
- Fotku na boku nebo vzhůru nohama aplikace podle tabulky sama otočí, ještě než v ní uživatel schová podpisy. Když natočení nepozná, upozorní na to a fotka se otočí tlačítkem.
- Když tabulka na celé fotce není k nalezení, aplikace si fotku přiblíží na papír a hledá znovu. Když to nepomůže, řekne to ještě před čtením a poradí, jak list vyfotit.
- Když tabulka není k nalezení nebo společné čtení selže, čte se každý partiář zvlášť. Turnaj tak čte i partiáře na dvou samostatných fotkách, protože předem neví, že patří k sobě.

### Čtení vlastním modelem

Kdo není spokojený s Google Cloud Vision, zkopíruje na stránce zadání, pošle ho s fotkou svému modelu (ChatGPT, Claude, Gemini…) a odpověď vloží zpět (`web/transcript.js`). Model jen opisuje, tahy ověří aplikace stejně jako u OCR. Na 4 partiích zapsaných oběma hráči (363 půltahů) bylo po přečtení obou partiářů potřeba ručně opravit 134 půltahů s Google Cloud Vision, 42 s Claude Haiku a 10 s Claude Sonnet. Každý partiář patří do vlastního chatu: vidí-li model oba, opisuje jeden podle druhého a jeho chyby se neoznačí.

### Turnaj: hromadné zadání

`web/turnaj.html` přečte najednou všechny partiáře turnaje a doplní tahy do PGN s rozlosováním, které vygeneruje losovací program. Bez rozlosování založí partii z každého partiáře (nebo dvojice), hlavičku přečte z papíru a uživatel ji upraví ručně (turnaj, datum a kolo i hromadně):

1. **Fotky a podpisy:** podpisy se přikryjí už při focení, nebo se na stránce přetáhne obdélník přes každý z nich. Do té doby se fotka nikam neukládá ani neposílá. Zakrytí se do fotky zapíše natrvalo a původní soubor se zahodí. Fotka se dvěma partiáři vedle sebe se rozřízne.
2. **Čtení:** Claude Sonnet, klíčem autora, nebo vlastním klíčem pořadatele. Oba partiáře z jedné fotky čte naráz, viz [Společné čtení](#společné-čtení-obou-partiářů). Pod „Levnější čtení s čekáním“ je čtení za poloviční cenu v dávce (Message Batches): výsledek bývá do hodiny, nejdéle za 24 hodin, a vyzvedne se tlačítkem. Jde jen klíčem autora přes Apps Script, z prohlížeče Claude API dávky nepovoluje.
3. **Přiřazení** (`web/tournament.js`): podle dvojice jmen, a když nestačí, podle shody tahů s jiným partiářem. Na 8 partiářích přečtených Sonnetem se mezi 13 partiemi přiřadily správně všechny. Nejistý partiář čeká na výběr. Bez rozlosování se spojí partiáře z jedné fotky nebo se stejnými tahy. Pokračování partie na dalším listu (čísla zase od 1) se pozná podle toho, že jeho tahy nejdou zahrát ze základního postavení, a připojí se k partii z předchozí fotky.
4. **Kontrola a PGN:** stejná kontrola tahů jako u jedné partie. Z partiáře na více listech je u každého hráče vidět jen ten s kontrolovaným tahem. Hlavičky z rozlosování zůstanou, doplní se tahy, výsledek a počet půltahů.

Rozdělaná práce je v prohlížeči (IndexedDB), po turnaji ji smaž tlačítkem na stránce.

### Kontrola jediného partiáře

Když chybí partiář soupeře, označí se ke kontrole navíc tah s křížkem, který nic nebere, podobně psaný tah, který líp sedí s pokračováním, a tah, proti kterému je častá záměna (Jc6 a Sc6, a4 a g4) podle motoru aspoň o pěšce lepší. Zadání, ve kterém si model hlídá pozici jako u společného čtení, se u jediného partiáře neosvědčilo: s effort medium se těžší list nevejde do 8 000 tokenů odpovědi.

Druhá kontrola (`secondLook`): když už v partii není nic nejistého, projde se ještě jednou a podezřelé tahy se vrátí uživateli, i ty potvrzené. Podezřelý je tah, který nesedí na žádný partiář, i když tah na papíře jde zahrát i se zbytkem partie, tah, místo kterého je podobně psaný tah aspoň o pěšce lepší a zbytek partie jde zahrát i s ním, hrubá chyba, kterou soupeř přehlédl, a tah bez šachu, u kterého aspoň jeden hráč šach napsal. Na 87 správných partiích to je asi jedno zbytečné upozornění na partii, z 522 podstrčených záměn najde víc než polovinu. V turnaji motor na pozadí projde i partie, které nikdo neotevřel, a podezřelé tahy ze všech partií jsou v přehledu, ze kterého jdou rozhodnout jeden po druhém (šachovnice, výřezy z partiářů, „Platí…“ nebo „Nevím“).

Vynechaný tah a řádek navíc: když se zápisy obou hráčů rozejdou, `alignSheets` vloží do jednoho prázdné místo, nebo z druhého vynechá řádek, podle toho, s čím jde partie líp dohrát. Chybí-li jeden tah na obou listech nebo na jediném listu, `fillGaps` najde místo, kde chybí, a nechá tam prázdné políčko k doplnění. Celý vynechaný řádek na jediném listu nepozná.

### Statistika chyb OCR

Do složky `testdata/` dej fotku partiáře a správnou partii se stejným názvem (`partie.jpg` + `partie.pgn`) a spusť:

```bash
node scripts/chyby.mjs
```

Nástroj pošle nové fotky do Google Cloud Vision (upravené stejně jako v aplikaci, klíč v proměnné `GOOGLE_VISION_KEY`; odpověď uloží, takže každá fotka stojí 1 jednotku jen jednou), vypíše nejčastější záměny znaků a změří, kolik tahů by bylo nutné v aplikaci opravit ručně a kolik z nich stačí vybrat jedním klepnutím mezi návrhy. (Tabulka záměn spočtená z fotek se zkoušela, ale přidávala ruční opravy.) Kromě fotek bere i testovací partie z oprav od uživatelů (`scripts/opravy-testy.mjs`). Stejně jako aplikace bere v úvahu šachový motor Stockfish (ohodnocení pozic se ukládá do `scripts/out/stockfish.json`, první běh trvá asi 2 minuty na fotku; `--bez-motoru` ho vypne). Fotky a odpovědi OCR se do repozitáře nedávají, jen PGN.

Výsledek na partiáři Pachman – Vichorec (1963, úhledné písmo, 60 půltahů): OCR přečetlo přesně 27 tahů, ručně je potřeba opravit 10 tahů, všechny jedním klepnutím na návrh. U hůř čitelného rukopisu je ručních oprav výrazně víc: na 12 fotkách turnajových partií (1 100 půltahů) Google Cloud Vision přečte přesně jen 10 % tahů a ručně je potřeba opravit 48 % půltahů, z toho 93 % jedním klepnutím na návrh. Měření opravuje tahy jako uživatel, dokud není celá partie správně; 9 špatných tahů z 1 160 aplikace neoznačí k ověření (OCR je přečetlo zřetelně, ale špatně, třeba „De7“ místo Dc7).

## Jak funguje verze s Claudem

1. **Příprava fotky** (`web/scoresheet-reader.js`): fotka se zmenší na nejvyšší rozlišení, které model využije (2576 px na delší straně), PDF se pošle beze změny. Až 4 strany najednou.
2. **Čtení** (`web/scoresheet-reader.js`): Claude dostane fotku a návod a vrátí strukturovanou odpověď (JSON schema): hlavičku (hráči, turnaj, datum, kolo, výsledek), jazyk notace a pro každý půltah
   - `written` – přesně co je napsané (česky `Jf3`, `S:c4`, `0-0`…),
   - `san` – Claudův výklad v anglické notaci, ověřený přehráním partie,
   - `alternatives` – jiná možná čtení rukopisu,
   - `confidence` – jak jisté čtení je.
3. **Kontrola podle pravidel** (`web/scoresheet-core.js`): pro každý půltah se ohodnotí všechny legální tahy podle podobnosti se zápisem (zná české, slovenské, anglické, německé, polské, maďarské, francouzské, španělské, italské, nizozemské a ruské značky figur, figurky ♘, dlouhou notaci `e2-e4`, zkrácené braní `ed`, chybějící rozlišení `Jd7` × `Jbd7`, typické záměny znaků v rukopisu). Prohledávání s několika souběžnými variantami (beam search) pak vybere nejpravděpodobnější celou partii. Když zápis neodpovídá žádnému možnému tahu, přepis se zastaví a zeptá se – nevymýšlí si. Když se podle zápisu hrálo jednou ze dvou stejných figur, které mohly na totéž pole, a pozdější braní pak nemá co vzít nebo se přepis zastaví, zkusí se ta druhá (`fixTwins`); vybraný tah se ukáže ke kontrole. Notace se poznává u každého listu zvlášť podle písmen figur (`asCzech`); zvolená platí, dokud jiná neodpovídá výrazně líp. Dál se počítá i ukazuje s českými písmeny.
4. **Oprava** (`web/scoresheet-review.js`): seznam tahů se zvýrazněnými nejistými místy. Po klepnutí na tah se ukáže pozice před tahem, co je na papíře a možné tahy k výběru; figuru jde i přetáhnout. Na telefonu tlačítko Partiář vysune fotku nad šachovnici a zase ji schová. Každá oprava znovu přepočítá zbytek partie.

Příklad z testu: Claude přečte 7. tah bílého jako `Dh3` (s nízkou jistotou, alternativa `Db3`). Oba tahy jsou možné, ale v 16. tahu `Db8+` se dáma z h3 na b8 nedostane, takže kontrola sama vybere `Db3` a tah označí k ověření.

## Použití

Stránky jsou ve složce `web/` (stačí je otevřít přes libovolný webový server, třeba GitHub Pages).

- `web/index.html` potřebuje klíč ke Google Cloud Vision (Google Cloud: projekt s platebním účtem, zapnuté Cloud Vision API, API klíč omezený na Cloud Vision API a na adresu stránky, tedy „HTTP referrers“ třeba `https://slivam24.github.io/Photo-to-PGN/*`). Prvních 1000 fotek měsíčně je zdarma.
- `web/claude.html` potřebuje klíč k Claude API ([platform.claude.com](https://platform.claude.com/settings/keys)).

### Společný klíč pro všechny návštěvníky

Návštěvníci bez vlastního klíče čtou fotky přes Google Apps Script (`scripts/opravy-apps-script.gs`, stejný jako pro opravy). Ten drží klíč aplikace a pustí nejvýš 100 fotek denně (`VISION_DAY_LIMIT`). Cloud Vision sám denní limit nemá a strop útraty pro něj Google nenabízí, proto ho hlídá skript. Klíč tak není ve veřejné stránce.

Nastavení:

1. V Google Cloud vytvoř klíč omezený jen na Cloud Vision API (bez omezení na web, Apps Script volá ze serveru).
2. V Apps Scriptu: Nastavení projektu → Vlastnosti skriptu → `VISION_KEY` = klíč.
3. Nasaď novou verzi skriptu a potvrď oprávnění volat externí služby.

Stejný skript umí číst i přes Claude Sonnet klíčem autora (`CLAUDE_KEY`), pro hlavní stránku i turnaj. Denní limit je 200 partiářů pro všechny dohromady (`CLAUDE_DAY_LIMIT`). Po jeho naplnění se stránka zeptá, jestli to uživatel nutně potřebuje, a pustí ho dál až do denního maxima 400 (`CLAUDE_DAY_MAX`). Jeden partiář stojí odhadem 0,75 Kč, oba partiáře partie naráz 1,20 Kč s DPH (do limitu se počítají dva), jako druhá pojistka slouží předplacený kredit bez automatického dobíjení. Zadání pro model je napevno ve skriptu a musí se shodovat s `web/transcript.js` (hlídá test). Skript nasaď dřív než stránku. Po čtení se ukáže cena a QR kód pro dobrovolný příspěvek (`web/qr-prispevek.svg`).

Stránka se nasazuje přes GitHub Actions (`.github/workflows/pages.yml`): Settings → Pages → Source: **GitHub Actions**.

Vlastní klíče návštěvníků zůstávají jen v jejich prohlížeči.

## Vývoj

```bash
npm install
```

```bash
npm test
```

```bash
npm run build
```

```bash
npx playwright install chromium   # jednou, prohlížeč pro zkoušky
node scripts/e2e-mock.mjs
```

- `npm test` – testy kontroly tahů (Node.js, bez internetu).
- `npm run build` – sestaví `web/anthropic-sdk.js` (Anthropic TypeScript SDK pro prohlížeč, globální `AnthropicSDK`) a zkopíruje soubory do `web/`.
- `scripts/e2e-vision.mjs` – zkouška hlavní stránky v prohlížeči (Playwright) s uloženou odpovědí Google Cloud Vision k `testdata/fotka-12` (fotka jen lokálně), s vlastním klíčem i přes Apps Script, a přepisu od vlastního modelu.
- `scripts/e2e-mock.mjs` – zkouška stránky s Claudem, odpověď API je napodobená.
- `scripts/e2e-turnaj.mjs` – zkouška stránky turnaje s umělými fotkami a napodobenou odpovědí API; hlídá hlavně, že se podpis neodešle ani neuloží.
- `scripts/chyby.mjs` – statistika chyb OCR (viz výše).

| Soubor | K čemu je |
|---|---|
| `web/scoresheet-core.js` | převod zápisu na legální tahy, typické záměny OCR, hledání nejlepší partie, PGN |
| `web/vision-ocr.js` | příprava fotky a volání Google Cloud Vision |
| `web/ocr-layout.js` | rozložení partiáře z výsledku OCR (řádky, sloupce, hlavička) |
| `web/tournament.js` | turnaj: přiřazení partiářů k partiím, doplnění tahů do PGN |
| `web/sheet-grid.js` | najde na fotce tabulku tahů, vyřízne řádek kontrolovaného tahu a složí výřezy pro společné čtení |
| `web/signatures.js` | schování podpisů na fotce, rozdělení dvou partiářů |
| `web/compute.js` | skládání partie na pozadí (worker), aby stránka při přepočtu nezamrzla |
| `web/engine.js` | šachový motor Stockfish ve workeru |
| `web/transcript.js` | zadání pro vlastní model a čtení jeho odpovědi |
| `testdata/` | správné partie k testovacím fotkám (fotky jen lokálně) |
| `web/scoresheet-reader.js` | příprava fotek a volání Claude API |
| `web/scoresheet-review.js` | kontrola a oprava přečtených tahů (komponenta pro stránku) |
| `web/anthropic-sdk.js` | Anthropic TypeScript SDK 1.3.0 sestavené pro prohlížeč |
| `web/` | stránky (`index.html` Google Cloud Vision, `turnaj.html` hromadné zadání, `claude.html` Claude API) |
| `test/` | testy |

## Licence

GNU GPL 3 nebo novější. Přibalené knihovny ve `web/`:

- šachový motor Stockfish.js 19.0.2 – GNU GPL 3, převzatý beze změny, zdrojový kód na https://github.com/nmrugg/stockfish.js/tree/v19.0.2 (`vendor/stockfish-NOTICE.txt`),
- chess.js 0.10.3 – licence BSD (`vendor/chess.js-LICENSE.txt`),
- Anthropic TypeScript SDK 1.3.0 – Apache 2.0, starší části MIT (`vendor/anthropic-sdk-LICENSE.txt`, `vendor/anthropic-sdk-LICENSE-MIT.txt`).
