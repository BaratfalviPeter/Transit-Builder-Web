# Transit Builder Web

Magyar nyelvű, böngészős 3D logisztikai és városépítő játék. Te kötöd össze az
iparágakat és a várost: utat, sínt, állomást, raktárat építesz, járatokat
indítasz, és figyelsz a pénzre. A város üres telekkel indul: te alapítod meg, és
öt szinten át te fejleszted megyeszékhellyé (10 000 lakos). Ez a cél.

**Stack:** React 18 · React Three Fiber · drei · Three.js · Vite · TypeScript

## Futtatás

```bash
npm install
npm run dev          # fejlesztői szerver
npm run build        # típusellenőrzés + éles build (dist/)
npm run preview      # a kész build kiszolgálása

npm run typecheck    # típusellenőrzés (játék + tesztek)
npm test             # a szimuláció tesztjei (~35 mp)
npm run test:watch   # ugyanez, mentéskor újrafut
npm run smoke        # a kész buildet böngészőben is elindítja (előtte: npm run build)
npm run bot -- 3,4,5 # automata játékos: végigjátssza a megadott térképeket (egyensúly, dugók)
npm run bot -- 3 1500 15000 guide # ugyanez, az első négy fejezettel, ahogy egy új játékos kezdi
```

A `smoke` és a modellek renderelése Playwrightot használ; saját gépen egyszer:
`npx playwright install chromium`.

**Tesztelőknek:** a játék oldalán a `/teszt/` cím (`public/teszt/`) mutatja, hogyan induljanak és mit küldjenek vissza; az átküldhető üzenet: [`docs/tesztelok.md`](docs/tesztelok.md).

## Első lépések a játékban

A játék 1970-ben indul, egy nap egy másodperc. Új játéknál választhatsz:

- **Kezdjük!** – négy rövid fejezet (kb. 20–30 perc), $15 000 kezdőpénzzel: fatelep → gyár → városalapítás → áram a városnak.
  A kártya bal oldalt egyszerre egy feladatot mutat, a „Mutasd” odaviszi a kamerát. Ami később jön, azon lakat van. Minden fejezet
  végén pénzjutalom jár (összesen $35 000), és a fejezetek alatt nem lehet csődbe menni. A végén minden megnyílik.
- **Mindent nyiss meg** – $50 000 kezdőpénz, semmi nincs lezárva. (A kártyán az „átugrom” választhatóan csak az aktuális fejezetet hagyja ki, vagy az összes hátralévőt.)

A játék logikájának rövid leírása a Súgóban (H) van. A lépések sorban:

1. **Fatelep:** kijelölés (V) → kattints rá → „Belépés a fatelepre”, és indítsd be (favágó, ló, gépek, ültető): enélkül nem ad deszkát.
2. **Rakodó** (4) a fatelep és egy gyár oldalára, köztük **út** (1). A rakodó egyirányú: az egyik végén behajtanak, a másikon ki, ezért **mindkét végéhez** kell út. Sárga tábla mutatja, melyik vége nincs még bekötve.
3. **Járat** (J): kattints sorban a két megállóra, és vegyél rá kamiont.
4. **Gyár:** kijelölés → „Belépés a gyárba”, és rakd össze a gyártósort (lépésről lépésre segít): enélkül nem termel.
5. Újabb rakodó a gyár másik oldalára és a városhoz, és egy járat, ami az árut a városba viszi.
6. **Bánya:** kijelölés → „Belépés a bányába”, építsd ki, majd vidd a szenet az erőműbe.
7. **Erőmű:** kijelölés → „Belépés az erőműbe”, és rakd össze: kazán, gőzgép, generátor, csövek, fűtők. Ettől lesz áram.
8. Figyeld a pénzt (P) és a jelzéseket (🔔), és bővíts, ahol sok áru vár.

## Mi van a játékban?

### Áruláncok

| Honnan | Mit | Hová |
|---|---|---|
| Bánya | szén | Erőmű → áram a városnak (vezeték nem kell) |
| Fatelep | deszka | Gyár vagy a város |
| Gyár | áru (deszkából) | Város |
| Olajfúró | olaj, csővezetéken | Olajdepó → Finomító |
| Finomító | benzin (olajból) | Város (a 3. szinttől kell neki) |

- Egy ipar csak akkor termel, ha van megállója, és abban van hely. A bányát, a fatelepet, a gyárat, az erőművet és a finomítót előbb belül is ki kell építeni.
- Egy térképen több is van a legtöbb iparból; a helyüket a térkép adja, te a szállítást építed.
- **Mennyit termel?** Amennyit bent kiépítettél. Az épület fölött 🚚 % mutatja, ennek mekkora részét viszed el; ami nem fér a megállóba, azt meg sem termeli.
- Szállításkor a **mennyiség, a távolság és a menetidő** számít: a lassú út kevesebbet ér.

### A bánya belseje

- Kijelölés → bányára kattintva **„Belépés a bányába”**. A bánya **üresen indul, és csak azt adja, amit bent kiépítesz**: járat a szénig → bányász → csille → kas.
- A leggyengébb láncszem dönt (fejtés, csillék, kas); a kártya mutatja, melyik az.
- **A telepek elfogynak** (kiírja, mennyi szén van még, és a tényleges elszállítással kb. hány hónapra elég; 🔔 előre szól). Amit nem visznek el, az a földben marad. Lefelé nincs vége: területenként lehet tovább venni, a föld véletlenszerű.
- Amit egyszer megvettél, az a raktárba kerül, és **ingyen újra lerakható**.
- **Víz és kockázat:** mélyebben több szivattyú kell. Az ismeretlen üregben (❓) kristály, őslény, víz vagy semmi lehet; a próbafúrás megmondja az esélyeket. Vízbetöréskor áll a munka, amíg ki nem szivattyúzzák.
- Távoli járatba szellőző kell. A bányászok havi bért kapnak, a gépek is havonta kerülnek pénzbe; a pihenő 10%-kal gyorsítja a munkát. Később jöhet mozdony, fejtőgép (robot: se csille, se levegő nem kell neki, a szenet saját szalag viszi) és egy tapasztalt csapat (+15%).
- Kész berendezés nincs, minden bányát neked kell kiépítened. Csak régi mentésben kapnak ilyet a már használt bányák.

### A fatelep belseje

- Kijelölés → fatelepre kattintva **„Belépés a fatelepre”**. Üresen indul, két parcellával: **favágó → ló → fűrészsor (rönkkiemelő, háncsoló, szeletelő, kötegelő) → ültető**. Kész telep nincs, a kártya lépésenként segít.
- **Az erdő visszanő, de idő kell hozzá:** csemete → fiatal → érett → öreg. Aki többet vág, mint amennyi nő, annak elfogy a fája; a kártya kiírja, hány hónap múlva, és a 🔔 is szól.
- Parcellánként beállítható, **mit ültessenek** (fenyő; nyár: gyors, vízpartra; tölgy: lassú, sokat ér), **mikor vágják ki**, és legyen-e ritkítás. Bármikor „Vágd ki most” vagy „Pihenjen”.
- **20 parcella** vehető egymás mellett, az út magától épül hozzájuk. A vízparti rönk ingyen leúszik a folyón, a távoliakhoz faszállító autó kell, a túlpartra fahíd. Van öreg tölgyes és egy óriásfa is: kivágod a pénzért, vagy hagyod, hogy magot szórjon.
- Ritkán **vihar** dönt ki fákat: szedd össze őket, mielőtt elkorhadnak.
- A gépek 6 méretig nőhetnek; pénzért nagy csarnok és gyakorlott csapat is jár (+15%). Régi mentésben a már használt fatelepek működő telepet kapnak.

### A gyár belseje

- Kijelölés → gyárra kattintva **„Belépés a gyárba”**. A gyár **üresen indul, és csak azt adja, ami a te gyártósorodon végigmegy**: fűrész → összeszerelő → csomagoló → rakodó, szalaggal összekötve. Kész sor nincs, neked kell összeraknod; a kártya lépésenként segít.
- **2 deszkából 3 áru** lesz, festve (festőkabin a csomagoló előtt) 4.
- Egy egyszerű sor havi 16 deszkát bír, nagyjából egy kezdő fatelepét. A kártya mutatja, melyik gép a leglassabb: tegyél mellé még egyet, elosztóval. Amit a sor nem bír, az a rakodónál gyűlik.
- Ha a gyárnak van megállója, de nincs kész a sora, a 🔔 szól. Régi mentésben a már használt gyárak kész sort kapnak; amit te építettél, az marad.
- Festőkabinnal többet ér a deszka; pénzért robotok (az összeszerelés 1,5×) és targonca (minden gép +25%) is vehető. Bontáskor minden visszajár.

### Az erőmű belseje

- Kijelölés → erőműre kattintva **„Belépés az erőműbe”**. Üresen indul, és amíg nem raktad össze, a városnak nincs árama: **kazán → gőzcső → gőzgép → generátor**, a gép oldalától pedig **vízcső** vissza a kazánhoz. A szenet **fűtők** lapátolják, később **szénszalag** hozza, és robotkar rakja a tűzre. Kész erőmű nincs, a kártya lépésenként segít.
- **Magától szabályoz:** annyi szenet éget, amennyi áramot a város kér. A nyomásmérőt nem kell figyelni, semmi nem robban fel; ha kevés az áram vagy a szén, a 🔔 szól, és megmutatja, hol a baj.
- **Csövek:** csak ott kapcsolódnak, ahová húzod őket, egymás mellett is elférnek. Csővel a kézben nyíl mutatja, hol hiányzik még; a piros sapka nyitott véget jelent.
- **Számít az elrendezés:** a szénhez közel gyorsabban etetnek, a hosszú gőzcső kihűl, egy cső pedig csak egy kazán gőzét viszi el. A kártya megmondja, mi a szűk keresztmetszet.
- **Télen kb. 30%-kal több áram kell.** A gőztartály a felesleget teszi el ilyenkorra. Fűtés: Takarék / Közepes / Teljes.
- Nagyobb erőműhöz: turbina (kétszer annyi áram ugyanabból a szénből), vastag cső, szénszalag, hűtőtorony, jobb égők. Bármelyiket megveheted, ha van rá pénzed. Bontáskor minden visszajár.
- **A város havonta fizet az áramért.** Régi mentésben a már használt erőművek kész berendezést kapnak.

### A finomító belseje

- Kijelölés → finomítóra kattintva **„Belépés a finomítóba”**. Üresen indul: **kemence → lepárlótorony → csap → tartály → kamionok**. Kész finomító nincs, a kártya lépésenként segít.
- **A torony emeletenként épül:** legalább 3 kell, és minden további emelettel több benzin jön ugyanannyi olajból. Lent a maradék, középen a középpárlat, fent a benzin gyűlik; a **csap** engedi ki.
- **Csövek:** egy eszköz van, a színes nyíltól húzd odáig, ahová menjen; amiben indul, azt viszi. Csak az azonos színűek kötődnek össze.
- **Ne vesszen kárba:** aminek nincs helye, a **fáklyán** ég el. A **keverő** a középpárlatot is a benzinbe teszi, a **krakkoló** a maradékból is benzint csinál.
- **Sima / jó / prémium benzin:** a jobbért többet fizet a város, de krakkolt benzin kell bele.
- Tovább is bővíthető: keverő, labor, krakkoló, új égők. A jó és a prémium benzinhez keverő és krakkoló kell. Régi mentésben a meglévő finomító kész berendezést kap.

### A város szintjei

A város **nem nő magától**: te emeled szintről szintre, egy gombbal a kártyáján.

| Szint | Lakos | Ami kell hozzá | Ára | Mit hoz |
|---|---|---|---|---|
| 0. Üres telek | – | – | – | tábla, kitűzött házhelyek |
| 1. Falu | 1500 | összesen 120 deszka, 60 áru | – | a város belseje |
| 2. Kisváros | 3500 | havi 50 áru, 30 deszka | $10 000 | busz |
| 3. Város | 5500 | havi 70 áru, 40 deszka, 15 benzin | $25 000 | villamos |
| 4. Nagyváros | 8000 | havi 90 áru, 50 deszka, 25 benzin | $50 000 | metró |
| 5. Megyeszékhely | 10 000 | havi 110 áru, 60 deszka, 35 benzin | $80 000 | 🏆 kész a megye |

- A 2. szinttől az **áram 80%-a** is kell, és hogy bent az **emberek 80%-a odaérjen**, ahova menne.
- Mindennek **egyszerre, 30 napig** kell meglennie. Ha valami elmarad, a napok lassan visszacsúsznak; ha megvolt, a gomb ott marad, amíg meg nem nyomod.
- **A térképen is látszik:** minden szinten más a város, a faluból tornyos megyeszékhely lesz. Szintlépés után a házak egymás után épülnek fel, áramhiánynál sötétek az ablakok, és ha bent van busz vagy villamos, kint is jár.
- **Ünnep:** minden szintlépés után megáll az élet a városban (kint minden megy tovább). Nem kér semmit, a szállítmányokat viszont rögtön kifizeti, te pedig ilyenkor **tervezel** (lásd: A város belseje). A „▶ Kezdődjön az élet!” indítja újra, ha kész a terv; az ünnep magától nem jár le, de közben nincs jegybevétel, és a következő szint sem halad.
- Régi mentésben a lakók maradnak, a város a nekik megfelelő szintet kapja.

### A város belseje

- **Az alapításkor nyílik meg**, de az üres telket és az építkezést is megnézheted belülről. Kijelölés → városra kattintva **„Belépés a városba”**. A főtér kész utcákkal és házakkal fogad, onnantól minden utat te húzol.
- **Szintenként új városháza** épül a főtéren, és amíg nincs áram, sötét a város.
- **Szintenként új, üres városrész nyílik**, összesen öt; a két utolsó a folyó túlpartján, oda híd kell. Az ünnep alatt te húzod meg az utcáit, síneit. A **zászlók** mutatják, hova jön nagy épület (mindegyikhez vezessen út), a **karók**, hova épülhet ház.
- **A házak az utcáid köré épülnek**, egymás után, magától bekötve, amikor elindítod az életet. Csak akkor derül ki, melyik milyen színű.
- **🌳 Sugárút** (2. szinttől): egyenesen húzva két út, köztük szabad sáv. Utca csak ott keresztezi, ahol te átvezeted, így a közepén a villamos végig egyenesen mehet.
- A korábban elkezdett városokban a házak továbbra is maguktól, bárhol bukkannak fel.
- **Minden háznak színe van**, és a lakói a hozzá illő helyre járnak: piros tető → piac, kék → irodaház, sárga → üzem, zöld → iskola, lila → mozi. Kösd össze őket!
- **Mindent mezőnként, pénzért építesz,** készlet nincs. Az ár nem emelkedik, és bontáskor a teljes árat visszakapod: nyugodtan próbálgasd. Havonta fenntartása is van. A főtér első utcái ingyen vannak.

  | | Ár | Fenntartás / hó |
  |---|---|---|
  | 🛣️ Út, mezőnként | $100 | $2 |
  | 🌳 Sugárút, mezőnként | $260 | $6 |
  | 🌉 Híd | $4000 | $40 |
  | 🚦 Lámpa | $1500 | $30 |
  | 🔄 Körforgalom | $4000 | $40 |
  | 🏎️ Gyorsút | $15 000 | $150 |

- **Egyre több az autó.** Ha valahová túl sokan várnak hiába, megtelik a piros kör, és egy időre bezár. Segít a második út, a lámpa, a körforgalom és a házak fölött futó gyorsút.
- **Ki hova megy?** Minden ház a tetője színének megfelelő helyre jár, és amelyik helyen várnak, oda mindig a legközelebbi szabad autó indul. Vidd az egeret egy házra vagy helyre: kirajzolja az útjukat. Jó szabály: a színek minél kevesebb közös úton menjenek.
- **Busz, villamos, metró** oldja meg, amit az utak már nem bírnak. Egy vonal járművei maguktól tartják a távot: aki utolérte az előtte járót, picit tovább áll a megállóban. Válaszd ki lent: **1. Megálló** – leteszed, hol álljon meg (buszmegálló csak egyenes utcára kerülhet; villamosnál Q fordítja a sín irányát), **2. Vonal** – megállóról megállóra húzod a járatot (E vált a kettő közt). A megálló a vonal megszüntetése után is megmarad, a Bontás szedi le; a vonal végéről indulva később meghosszabbíthatod. A „Vonalak” kártyán állítod, hány jármű járjon.

  | | Mikortól | Férőhely | Jellemzője |
  |---|---|---|---|
  | 🚌 Busz | 3500 lakos | 24 | olcsó, az utcáidon jár, a dugóban ő is áll |
  | 🚋 Villamos | 5500 lakos | 60 | saját füves sín szabad mezőkön, elmegy a dugó mellett |
  | 🚇 Metró | 8000 lakos | 150 | a föld alatt, bármi alatt átmegy, nagyon drága |

- **Az emberek maguk döntenek:** ha a vonallal gyorsabb (a sétát és a várakozást is számolva), otthon hagyják az autót. Átszállni is tudnak. A jegyek a fenntartásnak csak egy részét hozzák vissza: a haszon a kevesebb dugó.
- **📊 Közlekedés** (K): ki mivel jár, helyenként mennyi idő odaérni autóval és tömegközlekedéssel, miből áll össze, és miért. Az okot megmondja, a megoldást neked kell kitalálni. A „Hogyan működik?” nyolc rövid oldalon leírja a szabályokat.
- **Az árut furgonok hordják** a kapuktól a piacokra. Kapu ott van, ahol kint megálló áll a város oldalán.
- **Visszahat a térképre:** a következő szinthez az emberek 80%-ának oda kell érnie, ahova menne. Az embereket a házak küldik: több ház, nagyobb forgalom, és akinek a háza nincs bekötve, az sehova nem ér oda. A lakók utazásai pénzt is hoznak.

### Utak

- **Három úttípus**, a földút később főúttá alakítható:

  | Út | Ár / mező | Sebesség | Megjegyzés |
  |---|---|---|---|
  | Földút | $4 | 0,7× | olcsó fenntartás, de a kamion jobban kopik rajta |
  | Főút | $10 | 1× | |
  | Autópálya | $40 | 1,5× | csak felhajtóval vagy csomóponttal csatlakozik |

- Az utak **átlósan és ívben** is mehetnek; az úttervező kikerüli az akadályokat, a víz fölé magától hidat, az autópálya alá aluljárót tesz.
- **Autópálya:** egy széles út, két egyirányú pályával és előzéssel, felhajtókkal és kész csomóponttal.
- **Csomópontok:** ferde becsatlakozás, kis és nagy körforgalom, lámpa, elsőbbségadás és STOP tábla. (Az elsőbbségadásnál csak akkor állnak meg, ha jön valaki, a STOP-nál mindig.)
- A kamionok követési távolságot tartanak, elsőbbséget adnak, kanyar előtt fékeznek.
- **A sor nem áll bele a kereszteződésbe:** aki túl rajta nem férne el, az előtte vár, így a kikanyarodó kifér.

### Vasút

- Szabadon húzható sín ívekkel, váltókkal, kitérőkkel, szintbeli kereszteződéssel (sorompó).
- 1–6 kocsis vonatok, kocsinként 30 egységgel (egy kamion 20-at visz). A vonat **nem tolat**: a végállomásra fordítóhurok kell, vagy körpálya.
- A vonat lefoglalja maga előtt a pályát; **egyirányú jelzőkkel** egy vonalon több is járhat.

### Megállók

- **Vasútállomás** és **kamionrakodó** az iparágak és a város oldalára. A rakodó egyik végén be, a másikon ki: mindkettőhöz kell út.
- **Raktár:** átrakóhely több járat közé. Árufajtánként korlátozható, mennyi lehet benne. Ha tele van, a jármű ❗ jelet kap és továbbmegy; áru nem tűnik el.
- **Olajdepó**, **csővezetékkel** az olajfúróhoz kötve, és **finomító**. Mindkettőhöz kamion és vonat is mehet, és bővíthetők (töltőállás, vágány).
- **Megálló szerepe:** kijelöléssel az épületre kattintva megállónként beállítható, hogy oda csak érkezzen (Be), csak onnan menjen el (Ki) áru, vagy mindkettő, és milyen arányban kapjon a termelésből.
- **Híd, alagút, aluljáró** úthoz és sínhez.

### Járatok, pénz, város

- **Járatok** (J): táblázat, soronként egy járat: honnan hová megy, hány járműve van, mennyit hozott múlt hónapban, és mi a baja. A leggyengébbek vannak fent. Egy sorra kattintva nyílnak a részletek, és a térkép kiemeli a vonalat. Új járathoz kattints sorban a megállókra, vagy indítsd egy épület paneljéről. Állítható a járművek száma, a vonat hossza, hogy csak tele induljon-e, és hogy mit vigyen.
- **Kihasználtság és forgalom:** járatonként látszik, mennyire van tele, mennyit vár és áll dugóban, tanáccsal együtt. A „Forgalom” nézet zöldtől pirosig színezett vonallal mutatja a dugókat az utakon.
- **Szerződések** (I): havonta ajánlatok; időre teljesítve jutalom, késve kötbér. **Jelzések** (🔔): szól, ha valami áll, és megmutatja, hol.
- **Pénzügyek** (P) és **Statisztika** (K): havi fenntartás és üzemeltetés, hitel, járatonkénti haszon. A telepek embereinek **bér** jár (gyár, finomító is), és nagyobb városban többet kérnek: faluban 1×, megyeszékhelyen 3×. Ezért egyre jobban megéri gépesíteni.
- **Ha elfogy a pénz:** mínuszba érve ablak szól, ahol egy gombbal hitelt kérhetsz. A Pénzügyekben az „Átlagos hónap” megmutatja, mennyi marad építkezésre. Csőd után is lementheted a játékot egy fájlba.
- **Város:** árut, deszkát és benzint vesz. A kártyája **havonta** számol (az utolsó két hónap átlaga). Ami a teljes áron vett havi mennyiség fölött van, azért csak a negyed ár jár. 5000 lakos fölött a kereslet és az áramigény már lassabban nő.
- **Áram:** az erőmű a szenet égeti, a városba vezeték nélkül jut el, és a város havonta fizet érte. Minél nagyobb a város, annál több szén és nagyobb erőmű kell, télen még több.
- **Hangok és zene**, **grafikai fokozat** (Automatikus / Energiatakarékos / Kiegyensúlyozott / Maximum; az automatikus magától könnyebbre vált, és szól, ha tartósan akad a kép) és **kamera-érzékenység** a Játék panelen (M). Ezt, a statisztikát, a súgót és a visszajelzést a jobb felső ☰ menüben találod.
- **Próbaváros** (0 → Dev): csak a város belseje, végtelen pénzzel, árammal és áruval; gombnyomásra jön a következő szint. Külön mentése van, a játékod közben változatlanul vár. Itt próbáljuk ki a város ÚJ SZABÁLYAIT: nulláról indul (csak a városháza, a piac és az irodaház áll), a házaknak nincs színük, minden városrésznek más a jellege, háromféle ember lakik benne, a sugárút közepén buszsáv lehet, és büntetésért házat is lehet bontani. „Ki hova járna?” (M): a városrészek közti nagy áramlás.
- **Mentés:** percenként és a lap bezárásakor magától a böngészőbe; a Játék panelen (M) kézzel is. Ugyanott **fájlba is mentheted**, és onnan vissza is töltheted: így másik gépen is folytathatod, vagy elküldheted valakinek.

## Vezérlés

| Billentyű | Mit csinál |
|---|---|
| Bal gomb | építés (kattintva vagy húzva), kijelölés |
| Jobb gomb húzva / görgő | forgatás / zoom |
| WASD, nyilak | kamera mozgatása |
| alsó sáv | eszközök csoportban: Út, Vasút, Megállók, Olaj, Forgalom, Terep |
| Shift | egyenes út / sín |
| Q | az eszköz változata (forgatás, peronhossz, íves / derékszögű) |
| Ctrl / Cmd + Z | az utolsó út vagy sín visszavonása |
| V, Esc | kijelölés, mégse |
| Bontás húzva | az egész út eltűnik (lámpával, táblával); a keresztező sín marad, és fordítva |
| R / F / B | emelés / süllyesztés / bontás |
| E / 1 / X | földút / főút / autópálya |
| C / L | felhajtó / autópálya-csomópont |
| az Olaj csoportból | olajvezeték, olajdepó, finomító |
| 2 / 3 / 4 / 9 | sín / vasútállomás / kamionrakodó / raktár |
| 5 / 6 / 7 / 8 / O | elsőbbségadás / STOP / lámpa / körforgalom / nagy körforgalom |
| G / N / U | vasúti jelző / híd / alagút |
| Szóköz / T | szünet / gyorsítás |
| J / P / I / K / M / H | járatok / pénzügyek / szerződések / statisztika / játék / súgó |

**Bent a városban és az iparágakban** a szünet, a gyorsítás, a WASD, a görgő és az Esc (mégse, majd vissza a térképre) ugyanúgy működik, a többi billentyű mást jelent:

| Billentyű | Bánya, fatelep, város | Gyár, erőmű, finomító |
|---|---|---|
| számok | az alsó eszköztár gombjai sorban | az alsó eszköztár gombjai sorban |
| V | kijelölés | kijelölés |
| K | Közlekedés (csak a városban) | – |
| Q, R | – | a lerakandó gép forgatása |
| B / Delete | bontás (csak a városban) | bontás / a kijelölt gép bontása |
| Ctrl / Cmd + Z | – | visszavonás |

## Felépítés

A szimuláció tiszta TypeScript, nem tud a megjelenítésről; ezért futtatható
böngésző nélkül is a tesztekben.

```
src/
  sim/       a játék szabályai: térkép, utak, sínek, járatok, termelés, város, pénz, mentés
             (a use*.ts fájlok kötik a React-hez)
  render/    3D megjelenítés: táj (`land/`: talaj, víz, növények), utak, épület- és járműmodellek, kamera
  ui/        felület: eszköztár, panelek, bemutató, statisztika
  audio/     hangok és zene, mind kódból készül
  factory/   a gyár belseje: 3D-s csarnok, gépek, építés
  mine/      a bánya belseje: a föld metszete, járatok, gépek, kiépítés
  mill/      a fatelep belseje: ültetett erdő, folyó, fűrészcsarnok
  plant/     az erőmű belseje: gépház, kazánok, csövek, gépek
  refinery/  a finomító belseje: torony, kemencék, csövek, keverő, fáklya
  town/      a város belseje: házak, utcák, autók, útrajzolás
  report/    hibanapló (🐞): kép, hely, megjegyzés, egy fájlba
  dev/       fejlesztői eszközök: modellnéző, modellszerkesztő, teljesítménymérő
tests/       a szimuláció tesztjei
scripts/     modellek renderelése, böngészős próba, automata játékos
docs/        a 3D modellek stílusa
ref/         referenciaképek a modellekhez
dev/         Vite-bővítmény a modellszerkesztőhöz
.claude/     modellkészítő parancs és ágensek (Claude Code)
```

- `sim/mine.ts`, `sim/mill.ts`, `sim/factory.ts`, `sim/plant.ts` és `sim/refinery.ts`: a bánya, a fatelep, a gyár, az erőmű és a finomító belsejének szabályai; az azonos nevű mappák (`src/mine/`, `src/refinery/`…) csak kirajzolja és kezeli őket.
- `sim/CityDevelopment.ts` és `sim/cityLevels.ts`: a város szintjei, igényei, az ünnep (az ablakok: `src/ui/CityCard.tsx`, `CityWindows.tsx`).
- `sim/town.ts`, `sim/townTraffic.ts` és `sim/transit.ts`: a város belsejének szabályai, forgalma és tömegközlekedése (`src/town/` rajzolja).
- `sim/transport.ts`: a kamionok és vonatok mozgása; a legnagyobb és legkényesebb fájl.
- Az állapotot megfigyelhető tárolók tartják (`TerrainStore`, `GameState`, `TransportSim`…), a React `useSyncExternalStore`-ral olvassa őket.
- A járművek nem React-frissítéssel, hanem képkockánként (`useFrame`) mozognak.
- A sok apró alkatrész összevonva, kevés rajzolási hívással jelenik meg.
- Részletes technikai jegyzet: [`CLAUDE.md`](CLAUDE.md). Félretett ötletek: [`ötletek.md`](ötletek.md).

## Tesztek

A `tests/` kis, sík próbapályákat és valódi térképeket épít a játék saját
eszközeivel, percekig futtatja rajtuk a szimulációt, és azt nézi, hogy:

- nincs-e ütközés, ugrás, úton kívül járó vagy túlterhelt jármű;
- eljut-e az áru a céljáig, nem ragad-e be a forgalom;
- betartja-e a raktár a korlátokat, és nem tűnik-e el semmi;
- járható-e minden, amit az úttervező megépített;
- azt adja-e a bánya, a fatelep, a gyár, az erőmű és a finomító, amit bent kiépítettek, elfogynak-e a telepek, visszanő-e az erdő;
- a város szintjei: alapítás, feltételek, ünnep, régi mentés;
- a városrészek tervezése, a házak helye, a sugárút;
- célba érnek-e a város lakói, nem ragad-e be a belső forgalom, segít-e a lámpa és a körforgalom;
- jól szólnak-e a jelzések, számolnak-e a szerződések;
- mentés és visszatöltés után ugyanaz-e a játék.

A GitHub minden PR-en lefuttatja ezeket (`checks.yml`), és a `main` ágról csak
akkor kerül ki a játék (`deploy-pages.yml`), ha minden rendben van.

### Ha változik a mentés formátuma

1. Emeld a `SAVE_VERSION`-t (`src/sim/save.ts`).
2. Írd meg a `MIGRATIONS`-ben, hogyan lesz a régiből új.
3. Tegyél az új formátumból is mintát a `tests/fixtures` mappába. A régi mintákat ne töröld: ezek bizonyítják, hogy a játékosok régi mentései is betöltődnek.

Új, elhagyható mezőhöz nem kell verziót emelni.

## Fejlesztői eszközök

A Dev panel a **0** billentyűvel nyílik. A tetején a **játékidő** látszik: csak akkor megy, ha az ablakot tényleg használod.

### Hibanapló

A bal szélen lévő 🐞 gomb (vagy a **vessző** billentyű) minden nézetben feljegyzi, amit látsz: kép, hogy hol vagy, a játék adatai és a mentése. Te csak odaírod, mi a gond, és a képre kattintva bekarikázod. A gomb alatti számmal nyílik a lista, onnan az összes hiba egy fájlban letölthető és elküldhető; a fájl böngészőben megnézhető.

`npm run reports -- <fájl.html>` szétszedi: kiírja a hibákat, a képeket és a mentéseket a `renders/reports/` mappába teszi.


- **Modellnéző:** `/?model=MineModel&view=iso` — egy modell közelről, fix nézetekkel.
- **Modellszerkesztő** (csak `npm run dev` alatt): a kijelölt elem mozgatható, és a változás a `.tsx` forrásba íródik. Az összevont (`modelKit`) modelleknél nem működik.
- **Látvány és teljesítmény:** a látvány finomhangolása (napszakváltás is), képkockaidő és rajzolási hívások.
- **Modell képei:** `node scripts/render-model.mjs MineModel`.
