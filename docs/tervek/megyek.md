# A nagy cél: megyék (részletes terv)

Állapot: **terv, kód még nincs hozzá** (2026-12-27). A nagy ötlet a felhasználóé, a részleteket közösen beszéltük meg.

**Képekben: [látványterv](megyek/README.md)** (40 kép, tíz megye témája, a város lépcsői, az ünnep, a sorrend). ✅ A felhasználónak nagyon tetszik, mind a tíz megye maradhat (a számok és a sorrend még 💡 javaslatok).

Jelölések, hogy később is látszódjon, mi honnan jön:

- ✅ **eldöntve**: a felhasználó kérte, vagy jóváhagyta
- 💡 **javaslat**: Claude javaslata, a részletei még változhatnak
- ❓ **nyitott**: még dönteni kell róla (összegyűjtve a 11. pontban)
- 📏 **tény**: a mostani játékból mért vagy kiolvasott szám

## 1. A lényeg

✅ A mostani térkép egy nagy ország egyetlen **megyéje**. Minden megye megél magában, de mindegyik tud valamit, amit a többi nem. A fejlettebb városoknak már más megyék áruja is kell, ezért kialakul a nagy távolságú, nagy mennyiségű szállítás: először **vonattal**, később akár hajóval, repülővel.

A gond, amit meg kell oldani: 10 megyénél a játékos ne ugráljon folyton az üzenetek után (új ház épült, nem jutnak oda az autók, elfogyott a szén). Erre négy eszköz van:

| Eszköz | Mit old meg | Pont |
|---|---|---|
| A város csak gombnyomásra nő | magától semmi nem romlik el | 3 |
| Ünnep a fejlesztés után | van idő nyugodtan átépíteni | 4 |
| Bányamenedzser | a bánya nem kér állandó figyelmet | 5 |
| Beállt értékek | a távoli megye számokkal megy tovább | 6 |

**A játékos egy köre:** feltételek teljesítése → „Város fejlesztése” → ünnep, átépítés → újraindul az élet → ellátás igazítása → beáll → mehet a következő szint, vagy egy másik megye.

## 2. Alapelvek

- ✅ **Ha beállt, úgy marad.** Amit a játékos egyszer rendbe tett, azt nem kell őriznie.
- ✅ **A növekedés a játékos döntése.** Az igény csak akkor nő, ha ő kérte.
- ✅ **Minden megye teljesen új tartalom:** új épületek, új belsők, új áruk és szabályok, nem a mostaniak újra.
- ✅ **Moduláris:** új megye egyenként, bármikor hozzáadható. Tíz megye nem sok, több is lehet.
- 💡 **Előre látható:** a gomb előtt a játékos látja, mennyivel lesz több az igény.
- 💡 **Áru soha nem tűnik el és nem keletkezik** attól, hogy a játékos másik megyét néz.

## 3. A város gombnyomásra nő

### Lépcsők

**Képekben: [látványterv, a város szintjei](varos-szintek/README.md)** (2026-12-28, jóváhagyva; az 1–5. szint és az ünnep MEGÉPÍTVE).

✅ A felhasználó döntései (2026-12-28):

- A gombnyomásos fejlődés és az ünnep **az MVP része** („nagyon a játék magja”); a bányamenedzser a megyékkel jön.
- **10 szint.** Az első 5 a saját térképről elérhető, **ehhez soha ne kelljen másik megye**. A 6–10. szinthez kell.
- **0. szint: üres a város helye.** Az első szintet nem kapja meg a játékos, hanem deszkából és áruból ő építi fel: ez az első nagy durranás („gratula, lett egy városod”). Áram csak ezután kell.
- **10 000 fölött is működjön**, kitágul a térkép.
- Kis ízelítő a többi megyéből már az MVP-ben, a végső gratulációnál is.

💡 A szintek a meglévő nyitásokhoz igazodnak:

✅ Az első öt szint, ahogy a játékban van (`src/sim/cityLevels.ts`): ennyi kell, hogy a város **odáig** eljusson.

| Szint | Lakos | Mit nyit | Áru / hó | Deszka / hó | Benzin / hó | Ár |
|---|---|---|---|---|---|---|
| 1 | 1500 | a város belseje | összesen 60 | összesen 120 | – | – |
| 2 | 3500 | busz | 50 | 30 | – | $10 000 |
| 3 | 5500 | villamos | 70 | 40 | 15 | $25 000 |
| 4 | 8000 | metró | 90 | 50 | 25 | $50 000 |
| 5 | 10 000 | a megye célja | 110 | 60 | 35 | $80 000 |
| 6–10 | ❓ | szintenként új városrész | + egy-egy másik megye áruja | | | ❓ |

A 2. szinttől az áram 80%-a és a 80% odaérés is kell. A benzin azért kevés, mert térképenként egy olajfúró van. A város ennél jóval többet is megvesz teljes áron (10 000 lakosnál havi 340 áru, 170 deszka, 255 benzin).

📏 5000 lakos fölött a kereslet szándékosan laposabb (`BIG`), mert a kinti utak nem bírnák. A más megyéből jövő áru pont ezt a hiányzó igényt pótolhatja.

📏 A lépcsők nagyok (3500 → 5500 egyszerre kb. 16 házszint), de az öt szint eldöntött; az ünnep alatt van idő átépíteni.

### Feltételek

✅ A feltételeknek **tartósan** kell teljesülniük, nem egy pillanatra. 💡 Ez egy teljes hónap (30 nap):

1. ✅ **Forgalom:** az emberek legalább 80%-a odaér, ahova menne. **Fix határ**, minden lépcsőn ugyanannyi; később a játék nehézsége emelheti vagy csökkentheti.
2. ✅ **Beszállítás:** lépcsőnként egy konkrét, kiírt igény, amit **stabilan** el kell érni, pl. „60 áru / hó” (nem százalék). ✅ Bottal kimérve, lásd fent.
3. ✅ **Áram:** legalább 80% (📏 ez a mostani határ is).
4. 💡 **Más megye áruja:** csak a magasabb lépcsőkön, és csak ha már van második megye.

💡 **Hogyan számol:** minden feltételnek saját sávja van. Amíg mind teljesül, gyűlnek a napok (0–30). Ha valamelyik kiesik, a számláló lassan visszacsúszik, nem nullázódik, hogy egy rossz nap ne vigyen el egy hónapot.

📏 **Reális-e a 80%?** Az automata városépítő 10 000 lakosnál 8 városon átlag 82%-ot ért el (63–94%), csak utakkal 29–41%-ot. Vagyis a vége kemény, és tömegközlekedés kell hozzá, az eleje könnyű. A lépcsőnként emelkedő határt (70 → 80%) a felhasználó elvetette: fix legyen.

### A gomb

💡 A városkártyán és a város belsejében: **„Város fejlesztése”**.

- Szürke, amíg nem megy, és mellette áll, melyik feltétel hiányzik és mennyi.
- Kattintásra ablak: mennyi új ember jön, mi nyílik meg, és **előtte → utána** táblázat az igényekről (áru, deszka, áram).
- Két gomb: „Mehet” és „Még várok”.
- ✅ **Pénzbe kerül**, mindenképpen. A késői nagy vagyonnak kell cél (❓ az árak lépcsőnként; 📏 a felhasználónál 990 000 $ gyűlt össze 6600 lakosnál).

### A városháza is nő

✅ A felhasználó ötlete: minden fejlesztés után **nagyobb és szebb lesz a városháza**, hogy látványos legyen, meddig jutott a város. 💡 Lépcsőnként új modell (kis községháza → … → díszes, tornyos palota), az ünnep alatt épül fel; a nagy térképen is ez jelezheti a város szintjét. 📏 A városháza most egyféle, a város belsejének közepén áll (`HALL`), körülötte utcákkal: a nagyobb modellnek a meglévő telkén kell elférnie, vagy előre helyet kell neki hagyni.

### Régi mentés és az első fejezetek

- 💡 A betöltött város megtartja a lakosait, és a következő lépcső a célja (6600 lakos → 8000).
- 💡 Az alapításig az **építésvezető** veszi át a deszkát és az árut, a szokásos áron (különben az első fejezetekben nem lenne bevétel). A fejezetek sorrendje: fatelep → gyár → **városalapítás** (ekkor nyílik a város belseje) → bánya + erőmű → a 2. szint.
- 📏 Hasonló már van: a fejezetek alatt a város egy határnál megvár (`CityDevelopment.setLimit`, „waiting”). Erre lehet építeni.

## 4. Ünnep a fejlesztés után

✅ A fejlesztés után ünnep van: az emberek pihennek, senki nem megy sehova, így könnyebb építkezni.

💡 Részletek:

- Megjelennek az új házak és helyek, bekötetlenül.
- Az utcákról hazamennek az autók, üres utakon lehet bontani, átkötni.
- Nincs várakozó, nem forrósodik és nem zár be semmi, a 80%-os mérés áll.
- **Meddig tart:** a játékos indítja újra („Kezdődjön az élet!”), de legkésőbb 60 nap után magától. (📏 1 nap = 1 másodperc alapsebességen. Szünet alatt is lehet építeni, úgyhogy ez nem sürget.)
- Visszaállás fokozatosan, kb. 10 nap alatt, hogy ne egyszerre induljon minden autó.
- ✅ **A városban minden teljesen megáll, mintha megfagyott volna az élet:** nincs fogyasztás, nincs forgalom, nincs igény.
- **Csak a város áll meg**, kint a kamionok, a termelés és a költségek mennek tovább (a felhasználó most erre hajlik, de még nem végleges ❓). 💡 Az áru közben a megállókban és a raktárakban gyűlik; ami nem fér be, a járművön marad.
- **Látvány:** zászlófüzérek, lampionok, emberek a téren, este tűzijáték, saját kis zene.
- **Csalás ellen:** ünnep csak fejlesztéskor van, külön nem kérhető.

## 5. Bányamenedzser

✅ A szén nem automatikus, mindig új járat kell. A menedzser ezt átveszi, kb. **$20 000 egyszer + $2000 havonta**.

💡 **Mit csinál magától:**

- Figyeli, meddig elég a szén a tényleges elszállítással, és időben nyitja a következő járatot.
- Áthelyezi az embereket és a gépeket a kifogyott telepről.
- Szivattyút és szellőzést tesz, ahol kell, felhozza a mélyben hagyott gépet, intézi a vízbetörést.

💡 **Mit nem csinál:**

- Nem bővít magától nagyobb termelésre: a beállított havi mennyiséget tartja.
- Nem ad ingyen semmit: a járatot és a gépet a játékos pénzéből veszi, a beállított **havi keretig**.
- Ha elfogy a keret vagy a pénz, megáll és szól, de nem visz mínuszba.

💡 **Beállítások:** havi cél (szén / hó), havi keret ($), be / ki. Bármikor elbocsátható, a felvételi díj nem jár vissza.

💡 **Mikor nyílik:** ha a játékos már maga nyitott néhány járatot. Előbb tanulja meg, aztán legyen kényelmes.

📏 **A kódban:** a szabályok megvannak (`src/sim/mine.ts`: `planDig`, `dig`, `add`, `addPump`, `repair`, `hauled`). A menedzser ezeket hívja, ugyanazokon az árakon. A kész berendezés (`settle`) erre NEM való, az csak a régi mentéseké és a teszteké.

❓ Később más épületnek is lehet menedzsere. 📏 A gyár, az erőmű és a finomító beállás után magától megy, a fatelepnél a parcella „automata” módja segít, ezért most csak a bányának kell.

## 6. Beállt értékek (a távoli megyék)

✅ **Csak az a megye fut részletesen, amelyikben a játékos van.** A többi, beállt megye havi számokkal megy tovább. Erre azért van szükség, mert a köd csak a rajzoláson segít: sok megye összes kamionját, autóját, vonatát kiszámolni a gépnek akkor is sok lenne, ha nem látszanak.

### Mikor számít beálltnak

💡 Ha legalább 3 teljes hónapja:

- nem épült és nem bontottak benne semmi lényegeset,
- a termelés, a fogyasztás és a kiszállítás havonta legfeljebb kb. 10%-ot ingadozik,
- nincs ünnep, és nincs olyan jelzés, ami leállást okoz (nincs út, áll a gyár, dugó).

A megye kártyáján jelvény mutatja: **„✔ Beállt”**, vagy azt, hogy mi hiányzik még hozzá.

### Mit jegyez fel

💡 A megye **havi lapja**, az utolsó 3 hónap átlagából, hogy egy kiugró hónappal ne lehessen csalni:

| Adat | Példa |
|---|---|
| Termelés árunként | 180 deszka, 210 áru |
| Saját fogyasztás árunként | 148 deszka, 190 áru |
| Kiviteli többlet | 32 deszka, 20 áru |
| Kívülről kért áru | 40 acél |
| Bevétel és költség | +$14 200 / −$9 800 |
| Lakosság, odaérés, áram | 5500 fő, 86%, 100% |
| Készletek a megállókban, raktárban | 120 deszka |
| Ami fogy (szén a bányában) | 14 hónapra elég |

### Mi történik, amíg a játékos máshol van

💡 Havonta egyszer, minden távoli megyére:

1. Hozzáadja a termelést, levonja a fogyasztást.
2. A kiviteli többlet a **határállomás raktárába** kerül, amíg van hely. Ha tele van, a megye nem termel többet kivitelre.
3. A kívülről kért árut a határállomás készletéből veszi.
4. Könyveli a pénzt, adóval, bérekkel, fenntartással együtt.
5. Csökkenti, ami fogy. A menedzseres bánya költ és marad; menedzser nélkül visszaszámol, és **3 hónappal előtte szól**.

### Mi történik, ha gond van

- 💡 Kevés kívülről jövő áru: a város **nem zsugorodik és nem dugul be**, csak kevesebbet fizet, és nem fejleszthető.
- 💡 Elfogy a szén: áramhiány, kevesebb termelés, egyetlen jelzéssel.
- 💡 A távoli megyék üzenetei egy helyre kerülnek, megyénként **egy** összefoglaló sorral.

### Ha a megye nincs beállva, amikor a játékos elmegy

❓ Két lehetőség. 💡 Az első a javaslat:

1. Az utolsó 3 hónap **tényleges** átlagával megy tovább, sárga „nincs beállva” jelzéssel. Egyszerű és igazságos: a rossz megye rosszul termel, de nem romlik tovább.
2. Megáll, amíg vissza nem mennek. Biztonságos, de furcsa, és mindenkit várakozásra kényszerít.

### Visszatérés

💡 A megye a mentett állapotából indul (utak, épületek, járatok), a készletek és a bánya a havi lap szerint frissülnek. A járművek a megállókból indulnak, 📏 ahogy betöltéskor most is.

### Amit teszttel kell bizonyítani

- Ugyanaz a megye 6 hónapig részletesen és 6 hónapig havi lappal: a pénz és az áru legfeljebb kb. 5%-ban tér el.
- Oda-vissza váltogatással nem lehet árut vagy pénzt nyerni.
- Mentés és betöltés után a havi lapok azonosak.

## 7. A nagy térkép

✅ Egyetlen nagy térkép, két nézettel:

- **Kizoomolva:** egyszerű térképkép, ikonokkal és feliratokkal. Látszik nagyjából a terep, az épületek, az utak.
- **Bezoomolva:** a mostani méret és részletesség. Lehet jobbra-balra menni, a megyék között is.

✅ A látótávolságot egy kis **köd** takarja, és mindig csak az aktuális pár megye töltődik be.

💡 Részletek:

- **Szomszéd megye bezoomolva:** a határhoz közel a terep, az utak és az épületek látszanak, de csak képként. Amikor a játékos átlép, az a megye indul el részletesen, a régi átvált havi lapra.
- **Ne kapcsolgasson a határon:** csak akkor vált, ha a kamera jól bent van az új megyében.
- **A térképkép** megyénként egy kép, és csak akkor készül újra, ha ott építettek.
- **Megyekártya kizoomolva:** név, különlegesség, lakosság, „beállt” jelvény, mit ad és mit kér.
- **Kereskedelmi vonalak** a megyék között, vastagság = havi mennyiség, piros = nem elég.
- **Zárolt megye** szürke, ráírva, mi nyitja meg.
- **Teljesítmény:** egy megyében se legyen lassabb a játék, mint ma. A váltás legyen észrevétlen vagy nagyon rövid.

❓ A megyék mind ugyanakkorák legyenek (📏 most 121×121 mező)?

## 8. Szállítás a megyék között

✅ Nagy távolságra vonat, később hajó, repülő.

💡 Részletek:

- **Saját sín a megyék között** (a felhasználó ötlete, 2026-12-28): ne legyen kész vasút a megyék szélén, a játékos maga húzza a sínt, ahol akarja, a határon át is. A látványterv képein a széleken futó sín csak illusztráció. 💡 Hogyan működne:
  - A sín bárhol átlépheti a két **nyitott** megye határát; zárolt megyébe nem lehet építeni.
  - A vonat egyenesen a gyártól a másik megye városáig mehet, átrakás nélkül, és egy harmadik megyén át is utazhat.
  - ✅ Kötelező határállomás nincs (a felhasználó, 2026-12-28), a játékos ott tesz raktárat, ahol jónak látja. 💡 Később lehet belőle nagyobb **elosztóközpont** (a raktár bővítése vagy külön épület). A lenti határállomás és a 6. pont „határállomás raktára” helyett ilyenkor a megállók készlete számít.
  - 💡 **A vonatok mindenhol igaziak** (a felhasználó is ezt szeretné: „az lenne a jó, ha menne a vonat mindenhol rendesen”): a sínhálózat és a vonatok az egész országban számolódnak, csak a rajzolás marad el, ahol nem látszanak. Így a közös vágány, a jelző és a dugó magától jó, nem kell külön vonat / hó szabály. A távoli megyék kamionjai, gyárai és városa maradnak havi számok (6. pont). ❓ A felhasználó még nem hagyta jóvá.
  - 📏 **Mennyi számolás ez** (2026-12-28, a felhős gép egy magján, rajzolás nélkül; 1× sebességen másodpercenként 20 lépés, vagyis lépésenként 50 ms, 3× sebességen kb. 17 ms fér bele):
    - 64 vonat, 48 állomás egy 330 mezős térképen: 15 ms / lépés. Ebből 63% egyetlen pazarló keresés (`locate`, `src/sim/rail.ts`: mindig az összes sínt végignézi). ✅ Javítva: 3,6 ms, a vonatok viselkedése változatlan. (Egyszerre csak kb. 16 vonat volt mozgásban, a többi állt vagy várt.)
    - Egy zsúfolt, valódi mentés 33–42 kamionnal: 1,2–1,5 ms / lépés. Tíz ilyen megye kb. 15 ms: 1× sebességen beleférne, 3×-on már nem maradna idő a rajzolásra. Teljesen részletes országhoz külön szál (Web Worker) kellene, ezért maradnak a távoli kamionok havi számok.
    - Egy 10 000 lakosú város belseje: 2–4 ms / játékmásodperc, vagyis elenyésző.
- **Határállomás** (a régi javaslat, a fenti váltaná ki): minden megye szélén, ahol a vasút átmegy. Van raktára, ez köti össze a két megye havi lapját.
- **Miért vonat:** a kamion a megyehatáron nem megy át, így a vasút végre nélkülözhetetlen.
- **Hosszabb vonatok:** 📏 most legfeljebb 6 kocsi, kocsinként 30 egység. Távolra 10–16 kocsi kellhet.
- **Út közben:** a látható megyében a vonat igazi vonat. Azon kívül csak menetideje van, és a nagy térképen mozog.
- **Beállt járat:** ha a járat egyszer jól megy, ő is havi számmal megy tovább (egység / hó).
- **Szűk keresztmetszet:** a vágányok és a határállomás befogadóképessége, ezt lehet bővíteni.
- **Később hajó:** csak vízparti megyék között, lassú, nagyon sok fér rá. **Repülő:** kevés, de drága áru gyorsan.

## 9. A megyék tartalma

✅ Minden megye teljesen új épületeket, belsőket, árukat és mechanikákat kap. 💡 Példák, egyik sem végleges:

| Megye | Különlegesség | Új belsők | Ami miatt más |
|---|---|---|---|
| A mostani | fa, szén, áru, olaj | (megvan) | az alapok |
| Síkság | farm, malom, élelmiszer | farm, malom | évszakok, vetés, aratás |
| Havas hegyek | vasérc, acél | kohó, hengermű | meredek terep, hó, alagutak |
| Tengerpart | hal, konzerv, kikötő | kikötő, konzervgyár | hajók, árapály |
| **Kutatós megye** (a felhasználó ötlete, még nem biztos) | tudás, találmányok | egyetem, labor | **embereket kell szállítani**, nem árut: kutatókat, diákokat |
| Sivatag | homok, üveg, réz | üveghuta | kevés víz, napenergia |

💡 **A látványterv tíz témája** ([képek és részletek](megyek/README.md)), a fenti táblázat folytatása. Mindegyiknek egy olyan szabálya van, ami máshol nincs: Zöldvölgy (alapok), Aranymező (évszakok), Vashegy (hó), Kékpart (romló áru, hajók), Homokpuszta (víz), Napdomb (érlelés), Tűzhegy (kitörés), Tudásliget (embert szállítasz), Gépváros (sok alkatrész egyszerre), Csillagföld (rakéta, a végső cél). Tartalék: Jégvidék, Szigetvilág, Vidámpark-megye, Várvidék, Filmváros.

A síkság jó második megye: a tanyákat és szántóföldeket már a tájfelújításkor is ide tettük félre, és az élelmiszert minden város kérheti.

💡 **Egy megye akkor jó, ha:**

- van legalább egy saját mechanikája, ami máshol nincs,
- a terep maga is feladat,
- ad valamit a többinek, és kér is valamit,
- a legelejétől a beállásig kb. ugyanolyan élmény, mint az első megye fejezetei.

**Kutatós megye bővebben** (❓ ötlet, a felhasználó: „akár egy másik megye, ahol ez fontos lehet, pl. egy kutatós megye”):

- Itt lenne fontos a munkások szállítása, a többi megyében nem kell vele foglalkozni.
- 💡 A laborokba a városból (később más megyék városaiból is) kell embert vinni: busz, vonat. Minél több ember ér oda időben, annál gyorsabb a kutatás.
- 💡 Amit ad, az nem áru, hanem **fejlesztés az összes megyének**: hosszabb vonat, gyorsabb kamion, jobb gépek. Így lenne helye a régóta tervezett kutatásnak (`ötletek.md`, „Fejlesztések”).
- 💡 Más megyék áruját kéri (áram, üveg, acél a műszerekhez), ezért inkább későbbi megye.

❓ „Az elején minden megye megél magában”: mi az, ami mindenhol van (fa, szén, áram?), és mi az, ami csak egy helyen? 💡 Az alapellátás 5500 lakosig helyben megoldható, fölötte kell a külső áru.

## 10. Megvalósítás

### Sorrend

💡 A felhasználónak bemutatott sorrend:

1. **Gombnyomásra növő város (0–5. szint) + ünnep** a mostani térképen: ✅ az MVP része.
2. **Külső tesztelők.** Kiderül, tetszik-e a kör: fejlesztés → ünnep → átépítés.
3. **Alap több megyéhez + a második megye + vasút köztük + bányamenedzser + a 6. szint.** Itt dől el, hogy a havi lap jól működik-e.
4. **További megyék egyenként**, később hajó és repülő.

A 2. és 3. lépés között érdemes megállni és dönteni.

### Ami a mostani kódban átalakítást kér (a 3. lépésnél)

- 📏 Egyetlen térkép, forgalom, termelés, város és szerződéstábla él a játékban, a gyökérben létrehozva (`src/App.tsx`), a fejezetek és a jelzések pedig egyetlen közös példányok (`guide`, `alertCenter`). Ezekből **megyénként egy** kell, a pénz és a naptár marad közös.
- 📏 Az ipartípusok (`CellType`) és az áruk (`Item`) rögzített listák, sok helyen kézzel felsorolva. Új megyéhez olyan leírás kell, amit a megye csomagja ad: épületek, áruk, receptek, belsők, generátor, fejezetek.
- 📏 A mentés a böngésző `localStorage`-ában van, ami böngészőnként pár MB. Egy megye térképe önmagában kb. 0,17 MB, ehhez jön a hálózat. Sok megyéhez **IndexedDB** kell, megyénként külön mentve, és mentésfájl letöltése.
- 📏 A mentésnek van verziója és átalakító lépése (`SAVE_VERSION`, `MIGRATIONS`): a mostani játék lesz az első megye, a régi mentés nem veszhet el.

### Amire már az 1. lépésnél figyelni kell

- A lépcső, a feltételek és az ünnep a **városhoz** tartozzon, ne az egész játékhoz.
- A menedzser a **bányához** tartozzon.
- A havi termelés, fogyasztás és pénz legyen egy helyen lekérdezhető, mert ebből lesz a havi lap.

### Kockázatok

| Kockázat | Mit teszünk ellene |
|---|---|
| Nagyon sok munka megyénként | egyenként adjuk ki, mindegyik magában is teljes |
| A havi lap mást ad, mint a részletes játék | a 6. pont tesztjei, eltérési határral |
| A gombnyomásos város unalmas lesz | az ünnep, az új nyitások és a közeli cél viszi előre; a tesztelőktől külön megkérdezzük |
| A menedzser elveszi a bánya élményét | később nyílik, pénzbe kerül, nem bővít magától |
| A 80% túl kemény vagy túl könnyű | bottal mérjük lépcsőnként, mielőtt rögzítjük |

### Teljesítmény: mi van meg, mi kell még

A felhasználó két kutatási összefoglalót hozott a Voxel Tycoonról (2026-12-28). A belső működését a fejlesztők nem írták le, ezért ezek nagyrészt általános elvek. A mostani kóddal összevetve:

- 📏 **Megvan:** a szimuláció külön fut a rajzolástól (`src/sim/`, Three.js nélkül), fix lépésekkel (jármű 50 ms, termelés és város belseje 100 ms), a rajz a lépések között simít; a kamionok útvonala gyorsítótárazva (`routeCache`, csak térképváltozáskor számol újra); a táj 24×24-es blokkokban, csak a szerkesztett rész épül újra; fák, városi házak instancolva, távol egyszerűbb fa; az utasok hármas csoportokban.
- 💡 **Kell a megyékhez, ebben a sorrendben, mindig méréssel:**
  1. ✅ a sínkeresés (`locate`) gyorsítása: KÉSZ (2026-12-28), a játékban van;
  2. ✅ a kamionok csak a közelükben lévőket nézik (négyzetrácsos nyilvántartás, `src/sim/poseGrid.ts`): KÉSZ (2026-12-28). 📏 192 kamion: 22 → 2,5 ms / lépés, a zsúfolt, valódi mentés 1,0 → 0,5 ms, ugyanazzal a mozgással;
  3. ✅ a pirosnál álló vonat alszik, és csak akkor próbál újra, ha a sín, amire vár, felszabadult: KÉSZ (2026-12-28). 📏 32 vonat: 1,8 → 0,13 ms / lépés;
  4. a távoli megyék kamionjai, gyárai, városa havi számok (6. pont);
  5. a kamionok és vonatok instancolt rajzolása (📏 most egy kamion kb. 6 rajzolási hívás), kizoomolva csak ikonok;
  6. ha ez kevés: a szimuláció külön szálon (Web Worker). Nagy munka, mert a felület és a rajz most közvetlenül olvassa a szimulációt.
- **Nem kell most:** számtömbök objektumok helyett (`Float32Array`), új mappaszerkezet, végtelen világ. Nincs mérés, ami szerint ezek fognák a játékot.

## 11. Nyitott kérdések

**Az 1. lépés előtt kell eldönteni:**

1. ✅ Öt szint a saját térképen (+ öt a megyékkel), és előtte a 0. szint: üres telek.
2. ✅ Pénzbe kerül a fejlesztés: igen, mindenképpen.
3. ✅ Beszállítás: konkrét igény lépcsőnként, stabilan (pl. 60 áru / hó).
4. ✅ Odaérés: fix 80%; később a nehézség állíthatja.
5. ✅ Ünnep: a városban minden megáll, mintha megfagyott volna az élet. Kint megy tovább az élet (még nem végleges ❓).

**A 3. lépés előtt:**

6. Mi történjen a be nem állt megyével, ha a játékos elmegy? (javaslat: a tényleges átlagával megy tovább)
7. Melyik legyen a második megye? (javaslat: síkság)
8. Mi legyen meg minden megyében, és mi csak egyben?
9. Mi nyissa meg a következő megyét: pénz, lakosság vagy feladat?
10. Mi a játék végső célja, ha minden megye kész? (javaslat a látványtervből: rakéta, amihez minden megye ad valamit)

## 12. Kapcsolódó ötletek

- ❓ **Munkások szállítása** (`ötletek.md`, „Munkások a városból”): kelljen-e embert vinni a gyárakba, bányákba. A felhasználó még nem tudja, legyen-e; ha igen, inkább egy külön megyében, ahol ez a lényeg (9. pont, kutatós megye), és nem mindenhol. Ha lesz, két dolgot itt is el kell dönteni: az ünnep alatt dolgoznak-e (ha a város megáll, nem jön munkás), és a havi lapon a munkások száma is szerepeljen.
- **Fuvar határidővel** (`ötletek.md`): a „80% odaér” helyett később „80% **időben** odaér” lehet a feltétel.
- **Városi nagyberuházások** (`ötletek.md`): kórház, park, stadion, egyetem. Egy-egy magas lépcső feltétele is lehet.
- **Sokszínű ipar** (`ötletek.md`): a rakománycsoportok és láncok a megyék áruihoz is jók.
