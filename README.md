# Transit Builder Web

Magyar nyelvű, böngészős 3D logisztikai és városépítő játék. Te kötöd össze az
iparágakat és a várost: utat, sínt, állomást, raktárat építesz, járatokat
indítasz, és figyelsz a pénzre. A város csak akkor nő tovább, ha ellátod. A cél
5000 lakos.

**Stack:** React 18 · React Three Fiber · drei · Three.js · Vite · TypeScript

## Futtatás

```bash
npm install
npm run dev          # fejlesztői szerver
npm run build        # típusellenőrzés + éles build (dist/)
npm run preview      # a kész build kiszolgálása

npm run typecheck    # típusellenőrzés (játék + tesztek)
npm test             # a szimuláció tesztjei (~20 mp)
npm run test:watch   # ugyanez, mentéskor újrafut
npm run smoke        # a kész buildet böngészőben is elindítja (előtte: npm run build)
npm run bot -- 3,4,5 # automata játékos: végigjátssza a megadott térképeket (egyensúly, dugók)
```

A `smoke` és a modellek renderelése Playwrightot használ; saját gépen egyszer:
`npx playwright install chromium`.

## Mi van a játékban?

### Áruláncok

| Honnan | Mit | Hová |
|---|---|---|
| Bánya | szén | Erőmű → áram a városnak (vezeték nem kell) |
| Fatelep | deszka | Gyár vagy a város |
| Gyár | áru (deszkából) | Város |
| Olajfúró | olaj, csővezetéken | Olajdepó → Finomító |
| Finomító | benzin (olajból) | Város (gyorsabban nő tőle) |

- Egy ipar csak akkor termel, ha van megállója, és abban van hely. A bányát előbb belül is ki kell építeni.
- **Szintek (1–5):** ha elviszed, amit termel, fejlődik; ha nem, visszaesik.
- Szállításkor a **mennyiség, a távolság és a menetidő** számít: a lassú út kevesebbet ér.

### A bánya belseje

- Kijelölés → bányára kattintva **„Belépés a bányába”**. A bánya **üresen indul, és csak azt adja, amit bent kiépítesz**: járat a szénig → bányász → csille → kas.
- A leggyengébb láncszem dönt (fejtés, csillék, kas); a kártya mutatja, melyik az.
- **A telepek elfogynak** (kiírja, mennyi szén van még, és kb. hány hónapra elég; 🔔 előre szól). Lefelé nincs vége: területenként lehet tovább venni, a föld véletlenszerű.
- Amit egyszer megvettél, az a raktárba kerül, és **ingyen újra lerakható**.
- **Víz és kockázat:** mélyebben több szivattyú kell. Az ismeretlen üregben (❓) kristály, őslény, víz vagy semmi lehet; a próbafúrás megmondja az esélyeket. Vízbetöréskor áll a munka, amíg ki nem szivattyúzzák.
- Távoli járatba szellőző kell, a bányászok és a gépek havi bért / költséget jelentenek. Szinttel nyílik a mozdony (3), a fejtőgép (4) és a tapasztalt csapat (5).

### A gyár belseje

- Kijelölés → gyárra kattintva **„Belépés a gyárba”**: saját gyártósort építhetsz szalagokból és gépekből (fűrész → összeszerelő → festőkabin → csomagoló → rakodó).
- **Nem kötelező:** enélkül 1 deszkából 1 áru lesz; ami a te sorodon megy végig, abból 1,5, festve 2.
- A gyár szintjével nyílik a festőkabin (3), a robotok (4) és a targonca (5). Bontáskor minden visszajár.

### Utak

- **Földút, főút, autópálya:** olcsóbb és lassabb, illetve drágább és gyorsabb. A földút főúttá alakítható.
- Az utak **átlósan és ívben** is mehetnek; az úttervező kikerüli az akadályokat, a víz fölé magától hidat tesz.
- **Autópálya:** két egyirányú pálya előzéssel, felhajtókkal és kész csomóponttal.
- **Csomópontok:** ferde becsatlakozás, kis és nagy körforgalom, lámpa, elsőbbségadás és STOP tábla.
- A kamionok követési távolságot tartanak, elsőbbséget adnak, kanyar előtt fékeznek.

### Vasút

- Szabadon húzható sín ívekkel, váltókkal, kitérőkkel, szintbeli kereszteződéssel (sorompó).
- 1–6 kocsis vonatok. A vonat **nem tolat**: a végállomásra fordítóhurok kell, vagy körpálya.
- A vonat lefoglalja maga előtt a pályát; **egyirányú jelzőkkel** egy vonalon több is járhat.

### Megállók

- **Vasútállomás** és **kamionrakodó** az iparágak és a város oldalára. A rakodó egyik végén be, a másikon ki: mindkettőhöz kell út.
- **Raktár:** átrakóhely több járat közé. Árufajtánként korlátozható, mennyi lehet benne. Ha tele van, a jármű ❗ jelet kap és továbbmegy; áru nem tűnik el.
- **Olajdepó** és **finomító:** bővíthető (töltőállás, vágány, lepárlóoszlop).
- **Híd, alagút, aluljáró** úthoz és sínhez.

### Járatok, pénz, város

- **Járatok** (J): kattints sorban a megállókra. Állítható a járművek száma, a vonat hossza, hogy csak tele induljon-e, és hogy mit vigyen.
- **Szerződések** (I): havonta ajánlatok; időre teljesítve jutalom, késve kötbér. **Jelzések** (🔔): szól, ha valami áll, és megmutatja, hol.
- **Pénzügyek** (P) és **Statisztika** (K): havi fenntartás és üzemeltetés, hitel, járatonkénti haszon. Hat mínuszos hónap után csőd.
- **Város:** árut, deszkát és benzint kér; 40-es méret fölött csak ellátva és árammal nő.
- **Mentés:** percenként és a lap bezárásakor magától a böngészőbe; a Játék panelen (M) kézzel is.

## Vezérlés

| Billentyű | Mit csinál |
|---|---|
| Bal gomb | építés (kattintva vagy húzva), kijelölés |
| Jobb gomb húzva / görgő | forgatás / zoom |
| WASD, nyilak | kamera mozgatása |
| Shift | egyenes út / sín |
| Q | az eszköz változata (forgatás, peronhossz, íves / derékszögű) |
| Ctrl / Cmd + Z | az utolsó út vagy sín visszavonása |
| V, Esc | kijelölés, mégse |
| R / F / B | emelés / süllyesztés / bontás |
| E / 1 / X | földút / főút / autópálya |
| C / L | felhajtó / autópálya-csomópont |
| 2 / 3 / 4 / 9 | sín / vasútállomás / kamionrakodó / raktár |
| 5 / 6 / 7 / 8 / O | elsőbbségadás / STOP / lámpa / körforgalom / nagy körforgalom |
| G / N / U | vasúti jelző / híd / alagút |
| Szóköz / T | szünet / gyorsítás |
| J / P / I / K / M / H | járatok / pénzügyek / szerződések / statisztika / játék / súgó |

## Felépítés

A szimuláció tiszta TypeScript, nem tud a megjelenítésről; ezért futtatható
böngésző nélkül is a tesztekben.

```
src/
  sim/       a játék szabályai: térkép, utak, sínek, járatok, termelés, város, pénz, mentés
             (a use*.ts fájlok kötik a React-hez)
  render/    3D megjelenítés: terep, utak, épület- és járműmodellek, kamera
  ui/        felület: eszköztár, panelek, bemutató, statisztika
  audio/     hangok és zene, mind kódból készül
  factory/   a gyár belseje: 3D-s csarnok, gépek, építés
  mine/      a bánya belseje: a föld metszete, járatok, gépek, kiépítés
  dev/       fejlesztői eszközök: modellnéző, modellszerkesztő, teljesítménymérő
tests/       a szimuláció tesztjei
scripts/     modellek renderelése, böngészős próba
docs/        a 3D modellek stílusa
```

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
- mentés és visszatöltés után ugyanaz-e a játék.

A GitHub minden PR-en lefuttatja ezeket (`checks.yml`), és a `main` ágról csak
akkor kerül ki a játék (`deploy-pages.yml`), ha minden rendben van.

### Ha változik a mentés formátuma

1. Emeld a `SAVE_VERSION`-t (`src/sim/save.ts`).
2. Írd meg a `MIGRATIONS`-ben, hogyan lesz a régiből új.
3. Tegyél az új formátumból is mintát a `tests/fixtures` mappába. A régi mintákat ne töröld: ezek bizonyítják, hogy a játékosok régi mentései is betöltődnek.

Új, elhagyható mezőhöz nem kell verziót emelni.

## Fejlesztői eszközök

A Dev panel a **0** billentyűvel nyílik.

- **Modellnéző:** `/?model=MineModel&view=iso` — egy modell közelről, fix nézetekkel.
- **Modellszerkesztő** (csak `npm run dev` alatt): a kijelölt elem mozgatható, és a változás a `.tsx` forrásba íródik. Az összevont (`modelKit`) modelleknél nem működik.
- **Modell képei:** `node scripts/render-model.mjs MineModel`.
