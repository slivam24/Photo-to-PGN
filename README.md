# Photo-to-PGN

Přepis šachového partiáře z fotky do PGN.

Na hlavní stránce (`web/index.html`) se nahoře přepíná, čím partiář přečíst. První volba je **zdarma**: tahy přečte vlastní čtečka přímo v prohlížeči, fotka zařízení neopustí, a aplikace je ověří podle pravidel šachu. Co nejde přečíst, doplníš ručně. Zbytek zápisu je v PGN jako komentář, takže partii dokončíš v editoru. Druhá volba je **Claude**: čte výrazně přesněji a platí ho autor aplikace, do společného denního limitu. Kdo chce, zadá v oddílu Vlastní klíč svůj klíč ke Claude API.

Samostatná verze jen s Claudem (jedna stránka bez sestavování, s opravami z auditu) je uložená ve větvi [`claude-verze`](../../tree/claude-verze). Na `main` se nepoužívá, je tam schovaná pro případ, že ji budeme chtít vrátit.

## Jak funguje verze zdarma (vlastní čtečka)

1. **Hledání tabulky** (`findSheets` ve `web/ctecka/ctecka.mjs`, `web/sheet-grid.js`): podle linek se najde tabulka tahů, fotka se sama otočí, a když na ní leží dva listy vedle sebe, rozdělí se. Na 151 původních fotkách z telefonu to vyšlo správně u 149. Vybledlé linky se hledají citlivěji, jen když jsou bledá i vytištěná čísla řádků. Bez viditelné tabulky (zmačkaný list) nebo bez tahu v prvním řádku (ustřižená tabulka) čtečka nečte a poradí, jak list vyfotit.
2. **Čtení políček** (`readSheet`): každé políčko se vyřízne a přečte ho malá naučená síť (`web/ctecka/ctecka.onnx`, spouští ji onnxruntime-web). Poprvé se stáhne asi 15 MB (s odhadem obvyklých tahů 19 MB). Jeden list trvá na počítači asi 10 s, na telefonu s Androidem 15 s.
3. **Jistota:** čtečka dá ke každému políčku až 16 možných čtení s pravděpodobností. U dvou partiářů se pravděpodobnosti obou čtení násobí. Hlavičku (jména, datum) čtečka neumí, doplní se ručně.
4. **Skládání partie** (`web/tahy/skladani.mjs`): u každého půltahu se porovnají všechny možné tahy podle toho, jak sedí na přečtené políčko, a podle toho, jak často by je v té pozici zahrál člověk. To druhé odhaduje malá síť (4,8 MB) naučená na partiích ze soutěží družstev ŠSČR podle pozice a posledních čtyř půltahů. Odhad zpřesní Stockfish: tah, který hodně kazí pozici, je méně obvyklý. Když se motor nenačte, skládá se bez něj. Ke kontrole se nabídne tah, který nad ostatními možnými nevede úplně jasně. Čtení od Clauda se takhle neskládá, je přesnější a obvyklejší tah by ho kazil.
5. **Kontrola podle pravidel** (`web/scoresheet-core.js`), když se síť nestáhne, a vždy u Clauda: každý zápis se porovná s tahy, které jsou v pozici možné, a vybere se nejpravděpodobnější celá partie. Kde zápis neodpovídá žádnému možnému tahu (nebo je políčko prázdné), přepis se zastaví a zeptá. Po ruční opravě pokračuje dál.

Partiáře obou hráčů se dají přečíst najednou, ze dvou fotek nebo z jedné, kde leží vedle sebe. Když je na druhém listu pokračování partie, připojí se: na jedné fotce to pozná `photoSheets`, na dvou fotkách `Tournament.nextOf`. Z 57 srpnových dvojic listů obou hráčů se omylem nepřipojila žádná, z 293 partií uměle rozdělených na dva listy se připojilo 290. U dvou fotek pro Clauda to uživatel vybere sám. Jiná partie na téže fotce se vynechá. Obě čtení se porovnají. Tah, který mají oba přesně stejně, se neoznačuje ke kontrole; se zapnutým motorem ani tah, který má jeden přesně a druhý s jednou běžnou záměnou (Se2 místo Se7).

### Společné čtení obou partiářů

Když je tabulka tahů na obou listech k nalezení (`web/sheet-grid.js`), pošlou se Claudu výřezy: hlavičky a potom stejné řádky obou partiářů vedle sebe. Model je opíše naráz a napíše, kde se liší. Na 27 partiích ze srpnového turnaje měl aspoň jeden z partiářů správně 98,9 % půltahů. Skript potom hledá i chyby, které mají oba partiáře stejně: braní, které nic nebere, a podobně psaný tah, ke kterému pokračování partie sedí lépe.

- Když se partiáře rozcházejí (váhání nebo rozdíl aspoň v 10 % políček), přečte se ještě každý zvlášť, označí se i tahy, na kterých se obě čtení neshodnou, a stránka vyzve k projití celé partie.
- Fotku na boku nebo vzhůru nohama aplikace podle tabulky sama otočí, ještě než v ní uživatel schová podpisy. Když natočení nepozná, upozorní na to a fotka se otočí tlačítkem.
- Když tabulka na celé fotce není k nalezení, aplikace si fotku přiblíží na papír a hledá znovu. Když to nepomůže, řekne to ještě před čtením a poradí, jak list vyfotit.
- Když tabulka není k nalezení nebo společné čtení selže, čte se každý partiář zvlášť. Turnaj tak čte i partiáře na dvou samostatných fotkách, protože předem neví, že patří k sobě.

### Čtení vlastním modelem

Kdo není spokojený s vlastní čtečkou, zkopíruje na stránce zadání, pošle ho s fotkou svému modelu (ChatGPT, Claude, Gemini…) a odpověď vloží zpět (`web/transcript.js`). Model jen opisuje, tahy ověří aplikace stejně jako u čtečky. Na 4 partiích zapsaných oběma hráči (363 půltahů) bylo po přečtení obou partiářů potřeba ručně opravit 50 půltahů s vlastní čtečkou, 42 s Claude Haiku a 10 s Claude Sonnet (134 s Google Cloud Vision, který aplikace používala dřív). Každý partiář patří do vlastního chatu: vidí-li model oba, opisuje jeden podle druhého a jeho chyby se neoznačí.

### Turnaj: hromadné zadání

`web/turnaj.html` přečte najednou všechny partiáře turnaje a doplní tahy do PGN s rozlosováním, které vygeneruje losovací program. Bez rozlosování založí partii z každého partiáře (nebo dvojice), hlavičku přečte z papíru a uživatel ji upraví ručně (turnaj, datum a kolo i hromadně):

1. **Fotky a podpisy:** podpisy se přikryjí už při focení, nebo se na stránce přetáhne obdélník přes každý z nich. Do té doby se fotka nikam neukládá ani neposílá. Zakrytí se do fotky zapíše natrvalo a původní soubor se zahodí. Fotka se dvěma partiáři vedle sebe se rozřízne; když je jich na ní nejspíš víc, stránka upozorní.
2. **Čtení:** vlastní čtečka v prohlížeči (první volba, zdarma, fotky se neodesílají, asi 10 až 20 s na partiář), nebo Claude Sonnet, klíčem autora, nebo vlastním klíčem pořadatele. Oba partiáře z jedné fotky čte naráz, viz [Společné čtení](#společné-čtení-obou-partiářů). Pod „Levnější čtení s čekáním“ je čtení za poloviční cenu v dávce (Message Batches): výsledek bývá do hodiny, nejdéle za 24 hodin, a vyzvedne se tlačítkem. Jde jen klíčem autora přes Apps Script, z prohlížeče Claude API dávky nepovoluje.
3. **Přiřazení** (`web/tournament.js`): podle dvojice jmen, a když nestačí, podle shody tahů s jiným partiářem. Na 8 partiářích přečtených Sonnetem se mezi 13 partiemi přiřadily správně všechny. Nejistý partiář čeká na výběr. Bez rozlosování se spojí partiáře z jedné fotky nebo se stejnými tahy. Pokračování partie na dalším listu (čísla zase od 1) se pozná podle toho, že jeho tahy nejdou zahrát ze základního postavení, a připojí se k partii z předchozí fotky. Vlastní čtečka jména nečte: s rozlosováním stránka navrhne partie podle pořadí fotek, pořadatel je porovná s fotkami a potvrdí naráz; po opravě jednoho návrhu se posunou i další. V 5. kole srpnového turnaje seděly návrhy u všech 15 fotek. Listy z různých fotek spojí podle tahů (50 z 56 dvojic srpnového turnaje, žádnou špatně z 10 822).
4. **Kontrola a PGN:** stejná kontrola tahů jako u jedné partie, jen se tu procházejí pouze označené tahy (všechny jdou zapnout). Výsledek vlastní čtečka nečte: u posledního tahu je ve výřezu i místo pod ním, kde bývá napsaný, a zadá se klepnutím; po matu se doplní sám. Z partiáře na více listech je u každého hráče vidět jen ten s kontrolovaným tahem. Hlavičky z rozlosování zůstanou, doplní se tahy, výsledek a počet půltahů.

Rozdělaná práce je v prohlížeči (IndexedDB), po turnaji ji smaž tlačítkem na stránce.

### Kontrola jediného partiáře

Když chybí partiář soupeře, označí se ke kontrole navíc tah s křížkem, který nic nebere, podobně psaný tah, který líp sedí s pokračováním, a tah, proti kterému je častá záměna (Jc6 a Sc6, a4 a g4) podle motoru aspoň o pěšce lepší. Zadání, ve kterém si model hlídá pozici jako u společného čtení, se u jediného partiáře neosvědčilo: s effort medium se těžší list nevejde do 8 000 tokenů odpovědi.

Druhá kontrola (`secondLook`): když už v partii není nic nejistého, projde se ještě jednou a podezřelé tahy se vrátí uživateli, i ty potvrzené. Podezřelý je tah, který nesedí na žádný partiář, i když tah na papíře jde zahrát i se zbytkem partie, tah, místo kterého je podobně psaný tah aspoň o pěšce lepší a zbytek partie jde zahrát i s ním, hrubá chyba, kterou soupeř přehlédl, a tah bez šachu, u kterého aspoň jeden hráč šach napsal. Na 87 správných partiích to je asi jedno zbytečné upozornění na partii, z 522 podstrčených záměn najde víc než polovinu. V turnaji motor na pozadí projde i partie, které nikdo neotevřel, a podezřelé tahy ze všech partií jsou v přehledu, ze kterého jdou rozhodnout jeden po druhém (šachovnice, výřezy z partiářů, „Platí…“ nebo „Nevím“).

U jediného partiáře z vlastní čtečky posunutý řádek pozná skládání (`SHIFT` ve `web/tahy/skladani.mjs`): na 18 posunutých listech ubylo oprav z 371 na 140, na ostatních se skoro nic nezměnilo.

Vynechaný tah a řádek navíc u dvou partiářů: když se zápisy obou hráčů rozejdou, `alignSheets` vloží do jednoho prázdné místo, nebo z druhého vynechá řádek, podle toho, s čím jde partie líp dohrát. Chybí-li jeden tah na obou listech nebo na jediném listu, `fillGaps` najde místo, kde chybí, a nechá tam prázdné políčko k doplnění. Celý vynechaný řádek na jediném listu nepozná.

### Statistika chyb čtečky

Do složky `testdata/` dej fotku partiáře a správnou partii se stejným názvem (`partie.jpg` + `partie.pgn`) a spusť:

```bash
node scripts/chyby.mjs
```

Nástroj přečte fotky vlastní čtečkou v prohlížeči stejně jako aplikace (výsledek uloží do `testdata/<název>.ctecka.json`, `--znovu` je přečte znovu), vypíše nejčastější záměny znaků a změří, kolik tahů by bylo nutné v aplikaci opravit ručně a kolik z nich stačí vybrat jedním klepnutím mezi návrhy. Názvem jde vybrat jen některé fotky: `node scripts/chyby.mjs fotka-01`. Stejně jako aplikace bere v úvahu šachový motor Stockfish (ohodnocení pozic se ukládá do `scripts/out/stockfish.json`, první běh trvá asi 2 minuty na fotku; `--bez-motoru` ho vypne). Fotky a přečtené tahy se do repozitáře nedávají, jen PGN.

Výsledek na 11 fotkách turnajových partií od cizích hráčů (1 038 půltahů): čtečka přečte přesně 65 % tahů a ručně je potřeba opravit 91 půltahů (9 %). K ověření nabídne navíc 370 správných tahů. Bez odhadu obvyklých tahů to bylo 168 oprav; tak pořád skládá nástroj `chyby.mjs`, který `web/tahy/` nepoužívá. U 56 srpnových partií s oběma partiáři (4 223 půltahů) je potřeba opravit 51 půltahů a neoznačená zůstala 1 chyba. S Google Cloud Vision to bylo 492 oprav a 12 % přesně. Měření opravuje tahy jako uživatel, dokud není celá partie správně; 2 špatné tahy aplikace neoznačí k ověření. Bez dalších možných čtení to bylo 258 oprav a 11 neoznačených chyb. Správnou délku partie zná měření předem; v aplikaci můžou za koncem partie zbýt tahy navíc, které ukončí tlačítko „Partie skončila tímto tahem“. Slabiny: anglický zápis, slabá tužka a zápis samými velkými písmeny.

## Jak funguje čtení přes Claude

1. **Příprava fotky** (`web/scoresheet-reader.js`): fotka se zmenší na nejvyšší rozlišení, které model využije (2576 px na delší straně).
2. **Čtení** (`web/scoresheet-reader.js`, `web/transcript.js`): Claude Sonnet dostane fotku a zadání a opíše hlavičku a tahy po řádcích. Tah, kterým si není jistý, označí otazníkem a může přidat i druhé možné čtení.
3. **Kontrola podle pravidel** (`web/scoresheet-core.js`): pro každý půltah se ohodnotí všechny legální tahy podle podobnosti se zápisem (zná české, slovenské, anglické, německé, polské, maďarské, francouzské, španělské, italské, nizozemské a ruské značky figur, figurky ♘, dlouhou notaci `e2-e4`, zkrácené braní `ed`, chybějící rozlišení `Jd7` × `Jbd7`, typické záměny znaků v rukopisu). Prohledávání s několika souběžnými variantami (beam search) pak vybere nejpravděpodobnější celou partii. Když zápis neodpovídá žádnému možnému tahu, přepis se zastaví a zeptá se – nevymýšlí si. Když se podle zápisu hrálo jednou ze dvou stejných figur, které mohly na totéž pole, a pozdější braní pak nemá co vzít nebo se přepis zastaví, zkusí se ta druhá (`fixTwins`); vybraný tah se ukáže ke kontrole. Notace se poznává u každého listu zvlášť podle písmen figur (`asCzech`); zvolená platí, dokud jiná neodpovídá výrazně líp. Dál se počítá i ukazuje s českými písmeny.
4. **Oprava** (`web/scoresheet-review.js`): seznam tahů se zvýrazněnými nejistými místy. Po klepnutí na tah se ukáže pozice před tahem, co je na papíře a možné tahy k výběru; figuru jde i přetáhnout. Od šířky 1280 px jsou vedle sebe šachovnice, tahy a fotky s přiblíženým tahem a všechno má pevné místo. Na telefonu tlačítko Partiář vysune fotku nad šachovnici a zase ji schová. Každá oprava znovu přepočítá zbytek partie.

Příklad z testu: Claude přečte 7. tah bílého jako `Dh3` (s nízkou jistotou, alternativa `Db3`). Oba tahy jsou možné, ale v 16. tahu `Db8+` se dáma z h3 na b8 nedostane, takže kontrola sama vybere `Db3` a tah označí k ověření.

## Použití

Stránky jsou ve složce `web/` (stačí je otevřít přes libovolný webový server, třeba GitHub Pages).

- `web/index.html` čte vlastní čtečkou bez klíče a bez serveru.

### Společný klíč ke Claude pro všechny návštěvníky

Návštěvníci bez vlastního klíče čtou přes Claude Sonnet klíčem autora. Drží ho Google Apps Script (`scripts/opravy-apps-script.gs`, stejný jako pro opravy) ve vlastnosti skriptu `CLAUDE_KEY`, ve veřejné stránce tak není. Platí to pro hlavní stránku i turnaj. Denní limit je 200 partiářů pro všechny dohromady (`CLAUDE_DAY_LIMIT`). Po jeho naplnění se stránka zeptá, jestli to uživatel nutně potřebuje, a pustí ho dál až do denního maxima 400 (`CLAUDE_DAY_MAX`). Jeden partiář stojí odhadem 0,75 Kč, oba partiáře partie naráz 1,20 Kč s DPH (do limitu se počítají dva), jako druhá pojistka slouží předplacený kredit bez automatického dobíjení. Zadání pro model je napevno ve skriptu a musí se shodovat s `web/transcript.js` (hlídá test). Skript nasaď dřív než stránku. Po čtení se ukáže cena a QR kód pro dobrovolný příspěvek (`web/qr-prispevek.svg`).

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
node scripts/e2e-kontrola.mjs
```

- `npm test` – testy kontroly tahů (Node.js, bez internetu).
- `npm run build` – sestaví `web/anthropic-sdk.js` (Anthropic TypeScript SDK pro prohlížeč, globální `AnthropicSDK`) a zkopíruje soubory do `web/`.
- `scripts/e2e-ctecka.mjs` – zkouška hlavní stránky v prohlížeči (Playwright) s vlastní čtečkou na skutečných fotkách z `testdata/` (jen lokálně) a přepisu od vlastního modelu.
- `scripts/e2e-kontrola.mjs` – zkouška kontroly tahů v prohlížeči (vložený přepis, bez placeného čtení), nakresleného partiáře přečteného vlastní čtečkou (na hlavní stránce i v turnaji), hledání řezu a otočení na nakreslených tabulkách, výpadku motoru a turnaje ve dvou kartách.
- `scripts/e2e-turnaj.mjs` – zkouška stránky turnaje s umělými fotkami a napodobenou odpovědí API; hlídá hlavně, že se podpis neodešle ani neuloží.
- `scripts/chyby.mjs` – statistika chyb čtečky (viz výše).

| Soubor | K čemu je |
|---|---|
| `web/scoresheet-core.js` | převod zápisu na legální tahy, typické záměny OCR, hledání nejlepší partie, PGN |
| `web/ctecka/` | vlastní čtečka: naučená síť, její spuštění a hledání listů na fotce |
| `web/tahy/` | skládání partie z vlastní čtečky a síť, která odhaduje obvyklé tahy |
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
| `web/` | stránky (`index.html` jedna partie, `turnaj.html` hromadné zadání) |
| `test/` | testy |

## Licence

GNU GPL 3 nebo novější. Přibalené knihovny ve `web/`:

- šachový motor Stockfish.js 19.0.2 – GNU GPL 3, převzatý beze změny, zdrojový kód na https://github.com/nmrugg/stockfish.js/tree/v19.0.2 (`vendor/stockfish-NOTICE.txt`),
- čtečka partiářů (`web/ctecka/`) – GNU GPL 3, učená mimo jiné na sadě Handwritten Chess Scoresheet: Eicher, O.; Farmer, D.; Li, Y.; Majid, N. Handwritten Chess Scoresheet Recognition Using a Convolutional BiLSTM Network. ICDAR Workshops, Springer, 2021, s. 245–259 (https://sites.google.com/view/chess-scoresheet-dataset) a na slovenských partiářích z bakalářské práce Krištofa Šišky, VUT v Brně, 2023 a na brazilských partiářích z práce Sergia Hayashiho, Universidade de São Paulo, 2021 (`web/ctecka/HCS-citace.txt`),
- odhad obvyklých tahů (`web/tahy/tahy.onnx`) – Apache 2.0, model chess-move-prior od Gerharda Trippena (projekt Zugwise, https://huggingface.co/GerhardTrippen/chess-move-prior), doučený na [databázi partií ze soutěží družstev ŠSČR](https://www.chess.cz/mistrovske-souteze/databaze-partii-ze-soutezi-druzstev-sscr/) (`web/tahy/LICENSE.txt`),
- onnxruntime-web 1.31.1 – licence MIT (`web/ctecka/onnxruntime-LICENSE.txt`),
- chess.js 0.10.3 – licence BSD (`vendor/chess.js-LICENSE.txt`),
- Anthropic TypeScript SDK 1.3.0 – Apache 2.0, starší části MIT (`vendor/anthropic-sdk-LICENSE.txt`, `vendor/anthropic-sdk-LICENSE-MIT.txt`).
