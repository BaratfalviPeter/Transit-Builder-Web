# Ötletek

Későbbre félretett tervek és irányok. Ami megvalósul, azt innen áthúzzuk vagy
átvisszük a README-be.

**Hol tartunk (2026-12)**

| Kész | Következik (megbeszélt sorrend) | Csak ötlet |
|---|---|---|
| utak, autópálya, vasút, raktár | pénz hangolása, külső tesztelők | munkások a városból |
| olajlánc a finomítóig | új árulánc (élelmiszer) | sokszínű ipar, épületek anyagból |
| szerződések, jelzések, forgalmi nézet | fejlesztések (kutatás), bővülő épületek | lerakható iparágak, sínépítő vonat |
| a gyár, a bánya, a fatelep, az erőmű, a finomító és a város belseje (busz, villamos, metró is) | látványosabb autópálya-csomópont | nagyobb térkép, asztali kiadás |
| a nagy térkép új tája: hegyek, vizek, ligetek, virágos rétek | | |
| új felület: csoportos eszköztár, járattáblázat, ☰ menü | | |
| az első 30 perc: négy fejezet, jutalmakkal | | |
| busz, villamos, metró: előbb a megállók, aztán a vonalak | | |
| a város szintjei: alapítás üres telekről, 5 szint gombnyomásra, ünnep, ízelítő a megyékből | | |
| hibanapló (🐞): kép, hely, megjegyzés egy fájlban | | |

## MVP (2026-12-27, a felhasználóval megbeszélve)

- A **város belseje az MVP része** („úgy a kerek”). Utána csiszolás és külső tesztelők, csak azután új tartalom.
- **A város szintjei + ünnep: KÉSZ** (2026-12-28, kipróbálásra vár). Üres telek (0. szint), amit deszkából és áruból a játékos alapít meg, aztán 5 szint gombnyomásra; mind elérhető másik megye nélkül. A végén kis ízelítő a többi megyéből.
  Terv képekben: [`docs/tervek/varos-szintek/`](docs/tervek/varos-szintek/README.md).
- **Utána a tesztelőknek:** mentés fájlba, automatikus grafikai fokozat, a városkártya nem takarja a menüt: KÉSZ. Pénz hangolása: 1. kör kész.
- **Pénz hangolása, 1. kör: KÉSZ** (2026-12-28): a nyereségadó megszűnt, helyette a bérek nőnek a város szintjével, és a gyárban, a finomítóban is van bér. A tesztek után még finomítjuk.
- **Pénz hangolása, 2. kör: KÉSZ** (2026-12-29, a felhasználó a 3. szinten csődbe ment): ünnep alatt is fizet a város, mínusznál egy gombos hitel, „Átlagos hónap” a Pénzügyekben, csőd után is menthető. 💡 Ha így is szűk: hosszabb hónap (30 → 45 mp), de az minden havi költséget harmadával könnyít.
- **Az első 20–30 perc kritikus:** egy új játékosnak se legyen túl nehéz és túl sok egyszerre.
  KÉSZ (kipróbálásra vár): 4 fejezet lakatokkal, egyszerre egy feladat, jutalom és „Gratulálunk!” ablak, „Mindent nyiss meg”. A részletek a README-ben és a `CLAUDE.md`-ben.
  Robotjátékossal mérve kb. 21–23 perc; a legszegényebb térképen (13) a 4. fejezet elhúzódik.
- **Pénz hangolása (a háttere):** az elején szűkös és lassú; ha már minden áru megy a városba, túl gyorsan gyűlik (100 000 $ is). A város belseje jó pénznyelő lehet.
  A felhasználónak 6600 lakosnál 990 000 $-ja volt: évek alatt gyűlt össze, mert nem volt mire költeni. **Városi nagyberuházások**: lásd lent, az MVP UTÁN.
- **Tesztelői csomag: KÉSZ** (2026-12-29): egyetlen link (`/teszt/`): indítás, 🐞, nyolc kérdés. Az átküldhető üzenet: `docs/tesztelok.md`. Jönnek a visszajelzések.
  - KÉSZ: „átugrom” csak az adott fejezetet ugorja át (az összes külön gomb); a rakodó bekötetlen végét sárga tábla mutatja; elsőbbségadásnál csak akkor állnak meg, ha jön valaki; a buszok, villamosok egyenletes távot tartanak.
- **Hibanapló (🐞)**: KÉSZ. Kép, hely, megjegyzés és mentés egy fájlban; a tesztelők is ezt küldhetik.
- **A város kívülről**: KÉSZ: [`docs/tervek/varos-kivulrol`](docs/tervek/varos-kivulrol/README.md) (utcák, főtér, háztömbök, öt szint).

## A város közlekedése (a „Közlekedés” fül kész, 2026-12-28: [`docs/tervek/varos-kozlekedes`](docs/tervek/varos-kozlekedes/README.md))

- 💡 **Buszsáv** (a próbavárosban KÉSZ, a sugárút közepén; a rendes játékban nincs eldöntve): a busz kikerüli a dugót, cserébe helyet vagy pénzt kér. Ez vágná el a „lassú a busz, ezért még többen autóznak” kört. Az emberek kedvét általánosan ne növeljük, mert akkor nem számít, jó-e a vonal.

## A város belseje mint fejtörő (a felhasználóval megbeszélve, 2026-12-30; mindkettő tetszik neki, még nincs elkezdve)

Alapgondolat: a játék arról szól, hogy **mindenen belül van még egy szint, amit te rendezel be** (megyék → megye → telep / város → …). Mérce: minden szinten van mit kitalálni, de semmit nem kell folyton pátyolgatni; amit jól megépítesz, az magától megy.

- A város magától épül és él; szintlépéskor kapsz egy fejtörőt az **áruk szállításáról**. Ha megoldottad, kész, később nem romlik el. A gyengébb megoldás is továbbenged, a jobb többet fizet. A kinti feltételek (áru, deszka, benzin, áram) maradnának, az „Odaérnek” 80% esne ki.
- **A) Elosztóközpont (💡 ez legyen az első):** szortírozó csarnok. Az áru összekeverve jön egy szalagon, a kapuknál minden furgon mást kér; szalagokkal és válogatókkal kell szétosztani. Nehézség: szűk hely, oszlopok, keresztező szalagok; a rossz helyre került áru dugót okoz; az arány is számít. Szintenként több áru, több kapu, vegyes rendelés. A gyár szalagjai és a közös csarnok (`hallView.tsx`) jó alap.
- **B) Szűk utcák:** furgonok a városképen. Egy utca csak pár furgont bír, a boltok csak adott időben vesznek át. Elindítod, lefut egy nap, látod, ki késett el. Veszély: könnyen olyan bonyolult lesz, mint a próbaváros.
- A kettő egymás alá is illik: a városban a furgonok (B), belépve az elosztóközpontba a szortírozás (A). Egyszerre csak egyet: előbb A a próbavárosban, és csak ha élvezetes, akkor B.
- **A többi megye:** ne legyen mindenhol ugyanaz a város. A pályát a játék rakja össze (és ellenőrzi, hogy megoldható), megyénként egy saját szabállyal (pl. hűtött áru, ami nem várhat a szalagon). Az első megye öt pályáját kézzel tervezzük, mert ott tanul a játékos.
- Elvetve: sima körhúzás rakodó és boltok közt („kb. pont és vonal kötögetős”, nincs benne nehézség).
- Félretéve: az egész várost a játékos építi fel házakkal együtt; a cél a tömegközlekedés minősége; nincs belső nézet (tartalék, ha a fejtörő nem válik be).
- ❓ Mi legyen a mostani városbelsővel (busz, villamos, metró), ha a fejtörő beválik.
- Látványterv (A, B és az új város): `docs/tervek/varos-fejtoro/README.md`.
- A felhasználó két ötlete a látványterv után (2026-12-30; későbbre, még megbeszéljük):
  - Egy autó többféle árut is várhat egyszerre (a tervben ez a 4. szint „vegyes rendelése”).
  - A város ne legyen ilyen szabályos, kockás.

## Bemutató videó: „Szereted a micromanagementet?” (a felhasználó ötlete, 2026-12-30; még nincs elkezdve)

Egyetlen folyamatos ráközelítés, 40–50 mp, a végén már vicc:

1. „Szereted a micromanagementet?”: a megyék térképe, köztük vonatok.
2. „Nagyon?”: egy megye, utak, kamionok, város.
3. „De tényleg nagyon?”: a fatelep belseje. Eddig a valódi játék.
4. Egyetlen fa, ugyanolyan kezelőfelülettel: „Fa #214, növekedés: 63%, fejlesztés: $400”.
5. A fa sejtjei: kis gyárak szalagokkal, „A 7-es sejt áll: nincs víz”.
6. Tápanyagok: apró kamionok hordják, dugó van.
7. Atomok: az elektron körbejár, „Járat: veszteséges”.
8. 💡 Hirtelen vissza a teljes térképig, ahol közben minden áll: „🔔 Nincs út!”

- 💡 Legyen egyértelmű, hol kezdődik a vicc. A végén egy mondat: amit jól megépítesz, az magától megy (a „micromanagement” szó sokakat elriaszt).
- A megyék még nincsenek kész: vagy megvárjuk őket, vagy az első változat egy megyéről indul.

## A város újratervezése (a felhasználó ötlete, 2026-12-29; csak a PRÓBAVÁROSBAN él)

- **VISSZAVONVA a rendes játékból** (2026-12-29, a felhasználó döntése: „még bonyolultabb lett, semmivel nem élvezetesebb”): a rendes város megint a régi, magától növő; se szünnapos tervezés, se sugárút. A próbavárosban minden maradt, „majd egyszer lesz vele valami”.
- Ha visszatérünk rá: a mostani, színes városból induljunk, elvenni kell belőle, nem hozzátenni; egyszerre egy változás, mindegyiket kipróbálja a felhasználó. Két ismert gond: a metró előtt szinte mindenki autózik; a házak össze-vissza állnak, ezért a villamos sok utat keresztez.

- Szintlépéskor új, üres városrész nyílik; ünnep alatt utcát, sínt, megállót tervezel; a házak utána az utcáid köré épülnek. Új úttípus: sugárút, középen villamossal.
- A járművek mozgásának javítása (parkolóba ugrás, oldalazó busz, hirtelen fékezés, egymásba lógó buszok) is ennek a része.
- **ÚJ SZABÁLYOK, egyelőre CSAK A PRÓBAVÁROSBAN** (2026-12-29, a felhasználóval megbeszélve; KÉSZ, kipróbálásra vár): színek nélkül, három emberfajta, jelleget kapó városrészek, igényívek, buszsáv, házbontás büntetésért, nulláról induló város. Ha beválik, utána döntünk, átvegye-e a rendes játék (a régi mentések miatt külön terv kell).
- Elvetve (kipróbáltuk külön szimulációban): a magától növő, maga szélesedő úthálózat. A felhasználó döntése: a mostani, játékos által rajzolt várost javítjuk. Átvettük belőle: a városrészek jellegét, az emberfajtákat, a buszsávot.
- Terv képekben és a mérések: [`docs/tervek/varos-ujratervezes`](docs/tervek/varos-ujratervezes/README.md).
- A mentés elemzéséből, még nincs eldöntve: nagyobb (bővíthető) tároló a vasútállomáson, vonzóbb busz a metró előtt, teljes játéknapló a tesztváltozatban (minden döntés, minden hónap; a végleges játékból kivéve).

## „Odaérnek” 98% rossz úthálózattal is: KÉSZ (2026-12-29, a felhasználóval megbeszélve, kipróbálásra vár)

Az embereket most a házak küldik (nem a hely kéri a lakosság szerint), és a bekötetlen ház lakói „nem értek oda”-nak számítanak; a forgalom kicsit nagyobb. A felhasználó 6640 lakosú városa: 98% helyett 400 nap alatt 80% alá esik; csak bekötve minden házat ~76%, okosabb utakkal vagy új vonalakkal ~90%.

## A NAGY CÉL: megyék (a felhasználó ötlete, 2026-12-27; terv, még nincs elkezdve)

**A részletes terv külön dokumentumban van: [`docs/tervek/megyek.md`](docs/tervek/megyek.md).** Képekben, tíz megye témájával: [látványterv](docs/tervek/megyek/README.md) (mind a tíz téma maradhat). Röviden:

- A mostani térkép egy nagy ország egyik **megyéje**. Minden megye teljesen új épületeket, belsőket, árukat hoz; egyenként, bármikor bővíthető.
- A fejlett városoknak már más megyék áruja is kell, ezt **vonat** hozza (később hajó, repülő).
- **A város csak gombnyomásra nő**, ha egy hónapja megvannak a feltételek (80% odaér, van elég áru, deszka, áram). Utána **ünnep**: üresek az utcák, nyugodtan át lehet építeni.
- A fejlesztés pénzbe kerül, és utána **a városháza is nagyobb és szebb** lesz.
- **Bányamenedzser**: $20 000 + havi $2000, magától nyitja az új járatokat.
- **Beállt értékek**: csak a közeli megye fut részletesen, a többi havi számokkal (termel / fogyaszt / szállít) megy tovább, és úgy marad, ahogy a játékos beállította.
- **Egy nagy térkép**: kizoomolva vázlat ikonokkal, bezoomolva a mostani nézet köddel.
- Sorrend: 1) gombnyomásos város és ünnep a mostani térképen: KÉSZ, 2) külső tesztelők, 3) második megye, a vasút köztük és a bányamenedzser, 4) a többi.

## Fuvar határidővel (a felhasználó: „nagyon jó ötlet, visszatérünk rá, ez még kelleni fog”; még nincs elkezdve)

- Ha egy helyre menne valaki, a legközelebbi ház szabad autója indul (ez már így van). ÚJ: a játék tudja, mennyi idő alatt kéne odaérnie üres úton, erre jön egy kis ráhagyás; aki ezen túl ér oda, késik.
- Mérve (6600 lakos): jó úthálózaton az utak 3%-a tart 2× annyi ideig, mint üres úton, rosszon 27–43%: tehát jól megmutatja, hol rossz a város.
- Vele járna egy kis nyomás: pontos út = teljes jegyár / jókedv, sok késés = a hely forrósodik és bezár.

## Városi nagyberuházások (az MVP után; a felhasználó kérte, hogy írjuk fel)

Hogy a nagy hálózat pénzének legyen célja: kórház, park, stadion, egyetem.

- Egyenként nagyon drága (több százezer $), a játékos teszi le a város belsejében, és helyet foglal.
- Mindegyik ad valamit: valami kézzelfoghatót a városnak, és új úti cél (több forgalom!).
- Lehetne lépésekben épülő: a térképről deszkát, árut is kér hozzá, így a szállításnak is van dolga.

## Makro és mikro nézet

A játék két szinten működik:

- **Makro nézet:** a térkép. Utak, sínek, vonatok, állomások, a logisztika.
- **Mikro nézet:** egy-egy ipar belseje, ahol a termelést rakja össze a
  játékos (gépek, futószalagok, feldolgozó egységek).
- **A kettőt a csatlakozási pontok kötik össze:** a telek oldalaira illesztett
  állomások. Ahol kint állomás van, ott bent a rács szélén kapu van; ami a
  kapun kimegy, az az állomás raktárába kerül, onnan viszi el a vonat.

Az elfogadott irány (a): a belső nézet **külön, közeli nézet**, saját low-poly
modellekkel. Iparonként más: a gyár felülről látott csarnok, a bánya a föld
oldalsó metszete.

## B terv: a kinti modellt is a játékos építi fel

A belső nézet később átalakulhat úgy, hogy **a kinti, makro modell sem kész
épület**, hanem a játékos építi fel bentről:

- **A bánya egy lyukkal kezdődik** (bent már így van). A gödröt, a teraszokat, a gépeket a
  játékos ássa és építi ki.
- **Amit bent megépítesz, az látszik kint is:** darukat, később nagyobb
  darukat, tárolókat, tartályokat, futószalagokat, csöveket.
- Így minden ipar egyedi lesz, és a fejlődése kívülről is látszik.
- Ehhez a mostani kész modelleket (`MineModel`, `LumberMillModel`, …) elemekre
  kell bontani (gödör, daru, siló, szalag, cső), amelyeket a belső építés
  helyez el és fejleszt.

## Belső nézet — későbbi finomítások

> A **gyár belseje** (`src/factory/`), a **bánya belseje** (`src/mine/`), a **fatelep belseje** (`src/mill/`), az **erőmű belseje** (`src/plant/`) és a **finomító belseje** (`src/refinery/`) kész. Mind az öt kötelező:
> üresen indul, és csak azt adja, amit a játékos bent épített. Egyikben sincs egy gombos kész berendezés (a felhasználó kérte: tényleg össze kelljen rakni).
> A város belseje is kész, busszal, villamossal, metróval. Az olajfúró, az olajdepó és a raktár nem kap.

- **Minden iparnak saját, a modelljéhez illő belső tere:** ne egy általános
  rács legyen (a gyár csarnoka, a bánya metszete, a fatelep erdeje és az erőmű gépháza már ilyen).
- **Többsávos futószalagok:** egy szalagon két (vagy több) sáv, külön árukkal.

## A bánya belseje (2026-12, a felhasználóval megbeszélve; az első változat kész)

- **Üresen indul, és nem termel**, amíg a játékos ki nem építi: járat a szénig → bányász → csille → kas. Van tétje: nincs szén →
  nincs áram → a város nem nő.
- **Végtelen lefelé**, véletlenül generálva. Az új terület sok pénz, az ára egyenletesen nő; mélyebben több a szén, de hosszabb a
  lift útja, több a víz, messzebb a levegő.
- **A telepek kifogynak** (az első kb. 2 év alatt). A játék kiírja, mennyi van még és meddig elég, és 6, majd 2 hónappal előtte szól.
- **A megvett gép megmarad:** a kimerült járatból visszakerül a raktárba, és ingyen lerakható máshol. A pénz a területre, az ásásra
  és a bérekre megy.
- **Kockázat:** próbafúrás mutatja az esélyeket. Kristály, lelet = sok pénz; víz = riadó, áll a bánya, amíg ki nem szivattyúzod.
  Beomlás, baleset NINCS (a felhasználó nem kéri).
- **Finomítás később:** a kinti bányamodell is mutassa, mekkora a bánya bent; ritkább leletek gyűjteménye; mélyebben másféle érc.

## A fatelep belseje (2026-12, a felhasználóval megbeszélve; az első változat kész)

- **Üresen indul:** favágó → ló → a fűrészsor négy gépe → ültető. A kivágott fa helyén idővel új nő: a tét az, hogy ne vágj többet, mint amennyi visszanő.
- **20 parcella**, egyenként megvehető (vízpart, távoli, hegyoldal, öreg tölgyes, óriásfa); az út magától épül, a túlpartra híd kell.
- Parcellánként: mit ültessenek, mikor vágják, ritkítás, „Vágd ki most”, „Pihenjen”. Fánként kijelölni NEM kell; öntözés és nagy erdőtűz nincs (nem kell).
- **Később:** a talaj kimerül (váltogatni kell a fajtát), szúbogár; a kinti modell mutassa, mennyi parcella van.

## Az erőmű belseje (2026-12, a felhasználóval megbeszélve; az első változat kész)

- **Üresen indul:** kazán → gőzcső → gőzgép → generátor, vízcső vissza, fűtők. A csöveket a játékos húzza; hosszú cső kihűl, a cső átmérője korlátoz, kevés a hely.
- **Magától szabályoz** (a felhasználó: percenként ránézni a nyomásra „nem lenne túl jó”): nincs időre nyomkodott gomb, nincs robbanás; a mérő csak a szűk keresztmetszetet mutatja, a jelzések ritkák és előre szólnak.
- Télen több áram kell (gőztartály); turbina, szénszalag, hűtőtorony pénzért. A város fizet az áramért.
- **Később:** a kinti modell mutassa, mekkora az erőmű bent; esti hangulat; olaj / nehézolaj tüzelés; a hamu eladása.

## A finomító belseje (2026-12, látványterv alapján; az első változat kész)

- Képtervek: `docs/tervek/finomito/`. **Üresen indul:** kemence → lepárlótorony (emeletenként) → csapok → tartályok → keverő → kamionok; a felesleg a fáklyán ég el.
- Magától szabályoz, a városba csak benzin megy (sima / jó / prémium). A „+1 lepárlóoszlop” gomb megszűnt.
- **Később:** a kinti modell pontosan azt mutassa, ami bent áll (most három mérete van); melléktermékek (lásd lent); daru, ami az emeletet beemeli.

## Munkások a városból (ötlet, a felhasználó kérte, 2026-12)

**Még nincs eldöntve, legyen-e** (a felhasználó, 2026-12-27: „nem tudom, legyen-e olyan”). Ha lesz, inkább egy külön, pl. kutatós megyében, ahol ez a lényeg. Összefügg a megyék tervével: [`docs/tervek/megyek.md`](docs/tervek/megyek.md), 12. pont.

- Az üzemekbe (először a bányába) **a városból kell embert szállítani**: busz, később vonat. A lakosság adja a munkaerőt, így a város
  növekedése és az ipar egymásra épül.
- Fejlesztésekkel később **automatizálható**: gépek a bányászok helyett, automata járatok.
- Előkészítve: a bánya bányászonként és gépenként havi bért fizet (`MineSim.wages`); ebből lehet majd a „jelen van-e a műszak”.
- Előtte kell: utasszállítás (megálló a városnál, busz mint jármű).

## Fejlesztések és bővülő épületek (javaslat, még nincs eldöntve)

- **Fejlesztések pénzért / teljesítményért:** főút, autópálya, hosszabb vonat, finomító megnyitása; később automatizálás. Évszámhoz ne legyen kötve (a felhasználó kérte).
- **Az ipari épületek láthatóan bővüljenek** a saját telkükön aszerint, mit építettek bent (az ipari szintek 2026-12-27-én megszűntek). A rakodó külön marad, mert az oldalát és a számát a játékos választja.

## További irányok (a megbeszélt sorrend után)

- A város növekedése függjön az utasoktól is (az árutól, deszkától, áramtól már függ).
- Új járműtípusok az évek múlásával (a játék 1970-ben indul).

## Feltételes ötlet: lerakható iparágak, fix lelőhelyekkel

> A felhasználó jónak tartja, de **még csak ötlet** — a város és a gazdasági
> nyomás után döntünk róla.

- A gyárakat, bányákat, erőműveket a **játékos rakja le** (ár + fenntartás),
  nem a térképgenerátor.
- Fixek csak a **lelőhelyek** maradnak: ércmező, olajmező, erdő (látható jelöléssel).
  Kitermelő (bánya, olajkút, fatelep) csak lelőhelyre kerülhet, feldolgozó
  (gyár, erőmű, raktár) bárhová — így a távolság és a szállítás kihívás marad.
- Opcionálisan: a lelőhely kimerülhet / lassulhat.
- A városok fixek maradnak (ők a fogyasztók).
- Jól illik a mikro nézethez és a „lyukból induló bánya” B tervhez: a saját
  gyáradat rendezed be belülről.

## Terv: a város belső (mikro) nézete

> **Az első fele KÉSZ (2026-12-27):** épületek maguktól, útrajzolás, autók, dugó, lámpa, körforgalom, híd, gyorsút, furgonok a kapuktól; 2000 lakosnál nyílik (a felhasználó döntése). **A második fele is KÉSZ (2026-12-27):** busz 3500, villamos 5500, metró 8000 lakostól.
>
> 2026-12: látványterv is készült. Képek: `docs/tervek/varos/` (vonalrajzoló „papírváros” nézet, elosztóraktár, metró a föld metszetében).

**Irány a felhasználó visszajelzése után (2026-12; ahol eltér a lenti régebbi leírástól, ez számít):**

- **Mini Motorways-hangulat, nehezebb:** az épületek maguktól jelennek meg, szétszórtan, nem rácsban; minden utat a játékos húz hozzájuk. Amelyik nincs bekötve, nem számít a lakosságba.
- **Később nyílik meg, nagy durranásként** (a felhasználó kérte). ELDÖNTVE: 2000 lakosnál; az addigi város az óváros, kész utcákkal. A cél azóta 10 000 lakos, az 5000 a félidő.
- Javaslat a nehezítésre: havonta kevés útelem + választás kettőből (híd / körforgalom / lámpa / több út); a kiszolgálatlan épület fölött gyűlnek a pöttyök, ha betelik, bezár (nincs azonnali vereség); az út ingyen áthelyezhető; lassú tempó, előre szóló jelzés, szünetben is lehet építeni.
- **Utasok, lépésről lépésre (a felhasználó íve):** 1) csak utak; 2) nő a város, sok az autó, az utak nem bírják; 3) busz: kevesebb autó, de a dugóban ő is áll; 4) villamos: saját pálya, csak a kereszteződésben vár; 5) metró: nincs késés, sokat visz, nagyon drága.
  - Javaslat: mindenki a leggyorsabbat választja (gyalog / autó / tömegközlekedés, a sétát és a várakozást is beleszámolva); a vonal akkor jó, ha közel a megálló, sűrűn jár, és nincs tele. A metró korlátja a férőhely és az ár, a busz és a villamos hordja rá az utasokat.
  - Nyitás (a bottal hangolva): 2000 utak, 3500 busz, 5500 villamos, 8000 metró. A mostani utak 5000–6000 lakos körül telnek meg, a busznak akkorra kell jönnie.
  - LÁTVÁNYTERV (2026-12-27, jóváhagyva, megépítve): `docs/tervek/varos/k1-busz.jpg` … `k5-dontes.jpg`, a kész belső város stílusában. Busz a mostani utcákon (beáll a dugóba), villamos füves, kettős sínen az út mellett (a kereszteződésben ő kap zöldet), metrónézet (a város elhalványul, a vonalak és szerelvények világosak), vonal húzása megállótól megállóig + járműszám.
  - PÉNZ ÉS KIHÍVÁS (megépítve): az út 2026-12-28 óta mezőnként pénzbe kerül (előtte véges készlet volt), a pénz nagyobb része a tömegközlekedésre megy: jármű, sín, alagút és havi fenntartás, amit a jegyek csak részben hoznak vissza. A végső cél 10 000 lakos (12 000 volt a terv, de azt az automata játékos sem érte el), az 5000 félidő. 5000 fölött a kereslet és az áramigény laposabban nő, különben kint nem lehetne ellátni.
  - KÉSŐBBI ÖTLET: látszódjon, melyik ház melyik vonallal jár; éjszakai járat; végállomás-hurok; a villamos sínje az utca közepén.

> A felhasználó jóváhagyta irányként („ez mehet a tervekbe”). Kint Transport
> Tycoon, bent egy kicsi, letisztult Cities: Skylines / Mini Motorways.

- **Kint a város csak bemeneti pont:** a városközpont oldalaira épített állomások /
  rakodók a belső város **kapui** (teherpályaudvar a város szélén).
- **Bent a város organikusan nő** (utcák, körzetek: lakó, bolt, munkahely) — nincs
  zónázás, nincs épületlerakás. A játékos a **hálózatot** építi: utak,
  kereszteződések, lámpák, körforgalmak, egyirányú utcák, megállók, sínek.
- **Áru: automatikus** (Mini Motorways-szerű): a kapuból kis teherautók maguktól
  viszik oda, ahol hiány van (boltok, üzemek; a deszka az építkezésekre). Nincs járat.
  Elosztóraktárak a körzetekben. Ellátatlan bolt bezár; az építkezés csak deszkával halad.
- **Utasok:** körzetek közötti forgalmi igény (nem egyenkénti emberek — gyors marad).
  Gyalog / tömegközlekedés / autó: a „legolcsóbbat” választják (gyalog + várakozás +
  utazás); az autók dugót okoznak, ami a teherautókat és a buszokat is lassítja.
  Tömegközlekedés **egyszerű vonalhúzással** (Mini Metro-szerű): busz (olcsó, dugóban
  ragad) → villamos (sín az utcában) → metró (föld alatt, drága, évekkel nyílik).
  Jegybevétel + üzemeltetés. Mérőszámok: lefedettség, utazási idő, zsúfoltság.
- **Kapcsolat a kinti játékkal:** elégedettség = áruellátás + közlekedés → növekedés →
  nagyobb kereslet a kapuknál. Később városok közti személyvonat (átszállás bent).
- **Sorrend (jóval később):** 1) belső város: utcák, körzetek, növekedés; 2) áruelosztás;
  3) utasigény + autóforgalom; 4) busz → villamos → metró. Az iparági belső nézettel
  együtt fejlődhet (közös rács / kapuk).

## Félretett apróságok (a bétateszt után, a felhasználó kérte, hogy maradjanak ötletnek)

- Városkártya mérete, mentés fájlba / fájlból, automatikus grafikai fokozat: KÉSZ (2026-12-28).

## Sokszínű ipar: alapanyagok, áruk, láncok (ötlet, 2026-11)

Cél: sok áru, de **nem egyszerre** — a város növekedésével nyílnak az új láncok, a járművek
**rakománycsoportokat** visznek (nem egyes árukat), és van egy „mi miből lesz” lánctérkép.
Kb. 12–20 áru a felső határ.

**Rakománycsoportok (= kocsi / pótkocsi típus):**
- 🪨 ömlesztett (garatos kocsi, billencs): szén, érc, homok / kavics, mészkő, gabona
- 🛢️ folyékony (tartály): olaj, üzemanyag, víz?, tej?
- 🪵 rönk / hosszú (pőre kocsi): rönk, acél(rúd), cső
- 📦 darabáru (fedett kocsi, dobozos kamion): deszka, áru, élelmiszer, ruha, bútor, elektronika
- (később) 👥 utas — a város belső nézetével

**Alapanyagok (lelőhelyek a térképen):**
- Szén (bánya) · Vasérc (érc bánya) · Homok / kavics (bánya a folyónál) · Mészkő (kőfejtő, hegyen)
- A nagy térkép látványtervében volt tanya, szántóföld, szélmalom, siló és tehén: a tájba nem kerültek be, ehhez a lánchoz lesznek a modellek.
- Rönk (erdő → fatelep) · Gabona (farm) · Állat / tej (farm) · Gyapot? (farm)
- Olaj (olajfúró, tó / tenger)

**Láncok, lépcsőzetesen nyílnak (a város igényei hozzák):**
1. KEZDET (most is ez van): szén → erőmű → ⚡ áram · rönk → fatelep → deszka → város / gyár → áru
2. ÉLELEM: gabona → malom → liszt → pékség / élelmiszergyár → 🍞 élelmiszer → város;
   állat → vágóhíd → élelmiszer
3. ÉPÍTŐANYAG: mészkő + homok → cementgyár → cement → betonüzem → beton;
   vasérc + szén → kohó / acélmű → 🔩 acél (a város építkezései és az épületek építése kéri)
4. ÜZEMANYAG: olaj → finomító → ⛽ üzemanyag (a város kéri; később a járműveknek is) + műanyag
5. KÉSZÁRU: deszka + acél → bútorgyár → 🪑 bútor; gyapot → textilgyár → 👕 ruha;
   műanyag + acél (+ réz?) → elektronikai gyár → 📺 elektronika (a nagy városnak)

**A város igényei szintenként:** kisváros: áru, deszka, áram → közepes: + élelmiszer, üzemanyag,
cement / acél (építkezés) → nagy: + bútor, ruha, elektronika. Egy ellátatlan igény lassítja / megállítja
a növekedést (mint most az áram).

## Épületek anyagból (ötlet)

- Az iparág / állomás / raktár **tervét** veszed meg pénzért, az **anyagot oda kell szállítani**
  (deszka, cement / beton, acél) — az építkezés is szállítási feladat (Workers & Resources-szerű).
- Holtpont ellen: az első pár épület kész / van kezdő anyagkészlet; utak és sínek pénzből épülnek.
- Építési terület a térképen: állványzat, a készültség százalékban.

## Sínépítő vonat (ötlet, választható)

- Depóból induló sárga munkavonat a terven végigmegy és megépíti a sínt; az anyagot (sín, talpfa,
  zúzottkő) a depóba kell szállítani. Lassú → csak „valósághű építés” módban, vagy csak a nagy
  munkáknál (híd, alagút, hosszú vonal); a munkagép inkább látvány.

## Iparági rakodók a peron helyett (a felhasználó választotta: A irány, 2026-11)

Gond: a 6 széles gyár mellé tett 12 hosszú peron furán néz ki. Körzetes (vonzáskörzet) rendszer NEM kell.

- Minden iparágnak **saját, a modellbe épített rakodója** van: bánya = szénsiló garattal, fatelep =
  rönkdaru, gyár = rakodórámpák, erőmű = szénbuktató, olajfúró = töltőkar.
- A játékos csak a sínt / utat vezeti a rakodó alá, nincs külön kilógó peron.
- A vonat a rakodó alatt **lassan áthalad, és kocsinként tölt** (mint a valódi szénrakodóknál); a sín
  a telken túl is mehet (iparvágány), így mindegy, hány kocsis a vonat.
- A kamion a telekre hajt be a saját rakodóállásához (mint a raktárnál).
- A mikro nézettel összeillik: a rakodó maga a kapu, kint és bent ugyanaz a pont.
- Nyitott kérdés: fix oldal (a modell része) vagy választható oldal. Kidolgozás: előbb egy iparággal
  (pl. bánya) mintának.
- Kiegészítésnek később: futószalag / csővezeték egy szabadon lerakott állomáshoz (nagy hálózatokhoz).
- **Bővíthető rakodó** (a felhasználó ötlete, jóváhagyva): 1. szinten 1 garat / töltőcső = egyszerre
  1 kocsi; pénzért 2–3 garat egymás mellett = ennyi kocsi tölt egyszerre (kamionnál 1–3 rakodóállás).
  A rakodó a TÖLTÉS sebessége, az épület belseje a TERMELÉS — két külön fejlesztés. Nyitott: a garatsor a
  telken belül marad (max. 3) vagy kilóghat.
- **Rakodótábla**: a vonat úgy áll meg, hogy az első kocsi a garat alá kerüljön, onnan kocsinként
  gördül tovább. Előbb automatikusan (a rakodó része); később lerakható tábla, ha egy vonalon több
  rakodó is van (pl. szén + fa ugyanarra a vonatra).

## Technika: motor, kiadás, teljesítmény (megbeszélve, 2026-11)

- **Marad a web** (nincs Godot / Unity: minden újraírandó lenne). Béta weben; kiadáskor asztali
  csomag **Electronnal** (ugyanaz a Chromium, amin tesztelünk; a Tauri Macen Safari, Windowson Edge
  motorral futna). Electronban levehetők a böngészős fékek (háttér-lassítás, GPU-tiltólista, erősebb
  GPU kérése), több RAM állítható; nehéz számítás natív (C++ / Rust) modulba tehető.
- **Sorrend:** 1) béta tartalom (rakodók, úttípusok…) → 2) **szimuláció Web Workerbe** (külön magon;
  ez hozza a legtöbbet, ha a sok jármű lassít, a böngészőben is működik) → 3) **könyvtárfrissítés +
  WebGPU** kiadás előtt.
- **WebGPU-próba KÜLÖN ÁGON** (pl. `claude/webgpu-proba`, draft PR; a `main` nem sérül, ha elromlik,
  eldobjuk). Lépések, külön commitokban: (1) React 18 → 19, R3F 8 → 9, drei 9 → 10, three r169 →
  legújabb (2026-11: React 19.3, R3F 9.8, drei 10.7, three r187 — mind stabil), még WebGL-lel,
  ugyanúgy kell kinéznie; (2) felhőárnyék (`cloudShadows.ts`, `onBeforeCompile`) átírása TSL-re;
  (3) `three/webgpu` renderelő bekapcsolása (magától WebGL2-re vált, ha nincs WebGPU); a besütött
  árnyék (`shadowMap.needsUpdate`) ellenőrzése. A szimulációhoz (`src/sim/`) nem kell nyúlni.
  Tesztelni a felhasználó Macén kell (itt nincs GPU). Az (1) lépés önmagában is előbb jöhet.

## Olaj a partra: csővezeték + olajterminál (KÉSZ: cső, olajdepó, finomító; a többi ötlet)

Az eredeti terv; ebből még nincs meg a vastagabb cső, a közvetlen cső a finomítóig és a kikötő.
- Új eszköz: **Cső**. A vízen **víz alatt** fut (csak bóják / halvány vonal jelzi, élethű: a tengeri
  fúrókból is a mederben megy a cső), a partra érve a föld alatt (jelzőoszlopok), utat / sínt alatta
  keresztez (nincs ütközés).
- A parton **olajterminál** (tartálypark) — ennek van rakodója: tartálykocsis vonat / tartálykamion
  viszi tovább (finomítóba, később városba).
- **Bővíthető cső**: vékony = kevés olaj / s, vastagabb = több (mint a garatok a rakodónál).
- Csak folyadékra (olaj, később üzemanyag a finomítóból); a szilárd árut nem váltja ki.
- Nyitott: a cső csak a terminálig, vagy közvetlenül a finomítóig is húzható.
- Később: **kikötő + tankhajó** külön szállítási módként, ha lesz nagyobb víz (folyó / tenger).

## Térképméret (becslés, mérés nélkül, 2026-11)

Most 121×121. Kiadáskor választható méret: kicsi 121, közepes ~180, nagy ~256.
- ~180: szinte semmi teendő (árnyék finomítása).
- ~256: árnyék régiókra bontva (most egyetlen árnyéktérkép fedi a térképet, `SHADOW_EXTENT`), mentés
  tömörítve / IndexedDB (a localStorage kb. 5 MB), a sín-tervező `MAX_EXPAND` emelése.
- ~512 („óriás”, később): terep darabokra bontva + LOD + takarás, szimuláció Web Workerben.
- A valódi korlát a járművek száma / útkeresés és a mentés mérete, nem a terep. Előtte mérés a
  felhasználó Macén (ideiglenesen nagyobb térkép, rajzolási hívások, sebesség).

## Bővíthető épületek paraméteres modellel (az olajdepónál és a finomítónál KÉSZ)

- A fejlesztés NEM külön ráilleszthető darab, hanem ugyanaz a modell nagyobb paraméterekkel (nincs varrat,
  bármilyen keverés működik); a telek a bővítés irányába nő (szabad hely kell, pénzbe kerül).
- Olajdepó, finomító: töltőállás max. 5, vágány max. 3, a kijelölő panel gombjaival. Külön bővíthető tartály nincs.
- Vonattöltés „előreállós”: a vonat kocsinként gördül a töltőkarok alá, a vágány hossza nem számít.
- Később ugyanez a többi iparágra (garatok a bányánál, rakodók a fatelepnél).


## Finomító melléktermékei (megbeszélve, 2026-11)

A finomító most CSAK benzint gyárt (a városba megy). A valóságban a lepárlóoszlop egyszerre több frakciót ad;
ezek akkor jöhetnek, ha lesz átvevőjük (különben csak felhalmozódnak):
- **Fűtőolaj / nehézolaj** → erőmű (az erőmű most csak szenet vesz át; jó melléktermék-lánc lenne).
- **Dízel** → kamion- és vonatflotta üzemanyaga, vagy új ipar (mezőgazdaság, bánya).
- **Kerozin** → reptér, ha egyszer lesz.
- **Bitumen** → útépítés alapanyaga az úttípusoknál (főút, autópálya).
- Ha több termék lesz: a finomító csak akkor dolgozik teljes gőzzel, ha mindegyiket elviszik.
- A finomító és a későbbi feldolgozó egységek lerakhatók, paraméteres modellel bővülnek (mint az olajdepó);
  a nyersanyag-lelőhelyek (bánya, fúró, erdő) maradnak fixek a térképen.

## „Csak tele induljon” — engedjen-e utat a sorban állóknak? (a felhasználó kérte, maradjon ötletnek, 2026-11)

- Most (#116): a teli rakományra váró kamion elindul azzal, amije van, ha egy mögötte sorban álló kamion
  `FULL_LOAD_YIELD` (4 s) óta rá vár — így nem lesz holtpont (gyár → város kamion vár az árura, a deszkát hozó
  kamionok mögötte nem tudnak lerakodni).
- A felhasználó szerint a régi viselkedés (nincs elengedés, dugó lehet) is jó lehet: nehezítés, a játékosnak kell
  megoldania (külön megálló a be- és kirakodásnak, Be / Ki szerep, több állás).
- Lehetőségek: visszaállítani a régit; vagy beállítás / nehézség („mester”: nincs elengedés); vagy figyelmeztetés a
  Járatok panelen, ha egy teli rakományra váró kamion másokat feltart. Döntés később.

## Úttípusok — folytatás (a földút + főút + felújítás után)

- KÉSZ: földúton drágább üzemeltetés (`DIRT_WEAR`), bontás → előbb földút.
- A főút megnyitása FEJLESZTÉSSEL (nem évszámhoz kötve — a felhasználó kérte, 2026-11): pl. kutatás / fejlesztési fa,
  ahol a főút (később autópálya, jobb járművek) pénzért / teljesítményért nyílik meg. Addig az elejétől építhető.
- Valódi járműkopás / szerviz (a kamion állapota, javítás) később.
- Autópálya KÉSZ: 1,5× sebesség, előzés, ívek, magától épülő híd / alagút, hosszú felhajtó, kész (rombusz) csomópont.
  Később: látványosabb csomópont (pl. lóhere), a felhajtó külön rámpa-modellel.
