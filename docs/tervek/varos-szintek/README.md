# Látványterv: a város szintjei

A város nem magától nő, hanem **szintenként, a te gombnyomásodra**. Üres telekkel indul a játék, és az első nagy pillanat az, amikor megalapítod a várost.

A képek a játék saját modelljeiből készültek, ez volt a terv. **Jóváhagyva és MEGÉPÍTVE (2026-12-28)**: a játékban van, a pontos számok a `src/sim/cityLevels.ts`-ben. A háttér: [`megyek.md`](../megyek.md), 3–4. pont.

## A tíz szint

![Áttekintés](00-attekintes.jpg)

- **1–5. szint: az MVP.** Mind elérhető a saját térképedről, egyikhez sem kell soha másik megye.
- **6–10. szint: később, a megyékkel.** Szintenként egy új áru és egy új városrész. Hogy melyik szint mit kér, az még csak példa.

## Az első nagy pillanat: a városalapítás

### 0. szint: üres telek

![Üres telek](01-ures-telek.jpg)

Kitűzött házhelyek, egy tábla, az építésvezető bódéja. Nincs lakó, nincs igény, áram sem kell.

![A nagy térképen](02-nagy-terkep.jpg)

A nagy térképen is üres a város helye. A bánya és az erőmű zárva, amíg nincs, akinek áram kellene.

### Gyűlik az anyag

![Gyűlik](03-gyulik.jpg)

💡 120 deszka és 60 áru kell. Minden kamionnal nő a halom, és épülnek a házak. **Az építésvezető fizet minden szállítmányért**, különben az elején nem lenne bevételed.

### Te nyomod meg a gombot

![Gomb](04-gomb.jpg)

![Gratulálunk](05-gratula.jpg)

Ünnep, konfetti, és innentől **van egy városod**. Ekkor nyílik meg a város belseje, a bánya és az erőmű.

![Az első falu](06-elso-falu.jpg)

💡 1500 lakos, 12 ház, egy piac, egy irodaház: a mostani játék kezdő városa.

### Most jön az áram

![Áram](07-megjon-az-aram.jpg)

Az első este sötét. Az első szén után kigyulladnak a lámpák: ez a második jutalom, nem csak egy szám.

## Szintről szintre

![Hat szint](08-hat-szint.jpg)

![Városházák](09-varoshazak.jpg)

Szintenként új, nagyobb városháza.

![Feltételek](10-feltetelek.jpg)

A feltételek ugyanazok, mint amiket megbeszéltünk: konkrét havi mennyiségek, áram, 80% odaér, mindez 30 napig, és pénzbe kerül.

![Szintlépés](11-szintlepes.jpg)

Minden szintlépés ünnep: megáll az élet a városban, közben nyugodtan átépíted az utakat.

## A vége, és ami utána jöhet

![Kész a megye](12-kesz-a-megye.jpg)

![Hamarosan](13-hamarosan.jpg)

A végső gratulációban egy mondat utal a többi megyére, és megnyitható egy szürke, lakatos térkép.

![6. szint](14-hatodik-szint.jpg)

A 6. szint látszik, de zárva van. A városod nem áll le, és semmi nem romlik el, ha sosem lépsz tovább.

![Kitágul](15-kitagul.jpg)

10 000 fölött **kitágul a térkép**: a széle arrébb megy, és új városrész nyílik (felül előtte, alul utána). A régi utcáid a helyükön maradnak.

## Hogyan változna az első fél óra

| | Most | Így lenne (💡) |
|---|---|---|
| 1. | fatelep, deszka a városba | fatelep, **deszka az építkezésre** |
| 2. | gyár, áru a városba | gyár, **áru az építkezésre** |
| 3. | bánya + erőmű | **🎉 városalapítás**, a város belseje |
| 4. | a város belseje | bánya + erőmű: megjön az áram |
| 5. | szabad játék | a 2. szint felé, szabad játék |

## Eldöntve

1. ✅ A **város belseje rögtön az alapításnál** megnyílik.
2. ✅ **Régi mentés:** a lakosszám marad, a város a neki megfelelő szintre kerül, és a következő szint lesz a célja (6600 lakos → 3. szint, cél a 4.).
3. ✅ A **80% odaér** már a 2. szinthez is kell (a felhasználó kérése), és onnantól végig.
4. ✅ A szintek ára és a havi mennyiségek: a bottal kimérve, lásd a README táblázatát.
5. ✅ A **nyereségadó** megszűnt (2026-12-28), helyette a bérek nőnek a város szintjével.
