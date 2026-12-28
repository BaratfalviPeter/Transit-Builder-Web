# Látványterv: a „Közlekedés” fül

A város elmondja, **mi miért történik**, de azt nem, hogy mit csinálj. A megoldást a játékos találja ki.

**Állapot: jóváhagyva és MEGÉPÍTVE (2026-12-28).** A képek még a terv rajzai, valódi játékképre téve. Eltérés a tervtől: egy hely sorában az is látszik, hogy oda ténylegesen hányan jöttek autóval és tömegközlekedéssel, és hány háznál gyorsabb a tömegközlekedés.

## 1. A városban kevesebb a szöveg, mint most

![Kis kártya](01-kartya.jpg)

A kártyán két dolog marad: hányan érnek oda, és **egy sor** a legnagyobb gondról. A tetőszínek magyarázata átkerül a leírásba.

## 2. Mennyi idő odaérni?

![Most](02-most.jpg)

- Fent: ki mivel ment.
- Alatta minden hely egy sor, a leglassabb út felül: autóval, és busszal / villamossal.
- A csíkos narancs rész az, amit a dugóban állnak.

## 3. Egy sorra kattintva: miből áll össze az idő

![Részletek](03-miert.jpg)

- A térképen kirajzolódik, ki honnan jön oda.
- „Miért van így?”: legfeljebb három ok. **Csak ok, tipp nincs.**

## 4. „Hogyan működik?”: hét rövid oldal

Oldalanként egy rajz és pár mondat, a játék valódi szabályaival és számaival. Bármikor megnyitható, magától nem ugrik fel.

| | |
|---|---|
| ![](04-ki-indul-el.jpg) | ![](05-auto-vagy-busz.jpg) |
| ![](06-miert-nem-busz.jpg) | ![](07-mitol-lesz-dugo.jpg) |
| ![](08-busz-villamos-metro.jpg) | ![](09-aru-a-piacon.jpg) |
| ![](10-mikor-zar-be.jpg) | |

## Megjegyzések a megépítéshez

- Az okokhoz a szimulációnak meg kell tudnia mondani, miért nincs út a vonalakkal: nincs megálló a háznál / a célnál, nem köti össze vonal, 5 mezőnél közelebb van, vagy megszakadt a vonal. Ezt a `Transit.route` ma csak `null`-lal jelzi.
- A leírás számai a kód állandóiból jöjjenek (`PARKING`, `WALK_FAR`, `RIDES`, `SHUT`…), ne kézzel beírva: így hangolás után is igazak.
- Egy nap a városban egy másodperc normál sebességen. Az utazási idő „mp”, a zárva tartás „nap”; a vonalak kártyáján a „naponta” is legyen „mp”.
- Az idők pár másodpercenként frissüljenek, ne képkockánként.
- A piac sorában az üres polc oka is itt legyen: kevés az áru a kapuknál, nincs szabad furgon, vagy dugóban áll.
- Nem része: tippek, házak fölötti kiírás, buszsáv.
