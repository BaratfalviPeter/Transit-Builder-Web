# A város kívülről

A nagy térképen a város régen szétszórt házakból állt egy üres négyzeten. Most **igazi város utcákkal, főtérrel és háztömbökkel, ami szintenként láthatóan más**.

**Jóváhagyva és MEGÉPÍTVE (2026-12-28).** A képek a kész játékból valók. A kód: `src/render/city/`.

![Régen és most](01-regen-es-most.jpg)

## Az öt szint

![Áttekintés](00-attekintes.jpg)

A telek mérete nem változott. Az utcák és a főtér végig a helyükön vannak, köré nő a város.

![Falu](02-falu.jpg)

![Kisváros](03-kisvaros.jpg)

![Város](04-varos.jpg)

![Nagyváros](05-nagyvaros.jpg)

![Megyeszékhely](06-megyeszekhely.jpg)

A főtéren mindig az a városháza áll, amit a város belsejében is látsz.

![Messziről](07-messzirol.jpg)

✅ **Semmi nem ér egybe** (a felhasználó kérése): minden épület külön telken áll, a szomszédok között sikátor van. Teszt méri a kész modelleken.

## Kint is látszik, mi van bent

![Villamos](08-villamos.jpg)

- **Busz, villamos:** akkor jár kint, ha bent van vonala. A főtér körül mennek körbe, nem a te vonaladon.

![Ünnep](09-unnep.jpg)

- **Ünnep:** szintlépéskor kint is füzérek, tömeg, léggömbök.

![Áram](10-aram.jpg)

- **Áram:** amennyi hiányzik, annyi ablak sötét. Nappal is látszik, este jobban.

![Este](11-este.jpg)

- **Építkezés:** szintlépés után a házak nagyjából egy hónap alatt, egymás után épülnek fel. (A tervben a lakók számával teltek volna meg a telkek, de a lakosság szintlépéskor egyszerre ugrik.)

## Mi változott, és mi nem

- **Csak a rajz.** A szabályok, a megállók helye és a mentések maradtak.
- **A bent megrajzolt utcáid nem látszanak kint:** 48×30 mező 11×11-en olvashatatlanul apró lenne.
- **Teljesítmény, 5. szint:** a város távolról kb. 41 ezer háromszög, 2 rajzolási hívás; közelről az emberekkel, autókkal kb. 90 ezer, legfeljebb 6 hívás. A régi legfeljebb 90 ezer volt, minden távolságból.
