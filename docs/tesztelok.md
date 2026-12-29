# Külső tesztelők

A tesztelő egyetlen linket kap: **https://baratfalvipeter.github.io/Transit-Builder-Web/teszt/**
(`public/teszt/`). Ott van az indítás, a 🐞 gomb használata és a nyolc kérdés; a válaszokat egy gombbal kimásolja, és a hibák fájljával együtt elküldi.

## Az üzenet, amit átküldhetsz

> Szia! Csinálok egy böngészős építős-szállítós játékot, és kellene valaki, aki még sosem látta. Kb. egy óra, számítógép és egér kell hozzá, telepíteni nem kell semmit.
>
> Itt minden le van írva: https://baratfalvipeter.github.io/Transit-Builder-Web/teszt/
>
> A végén két dolgot küldj vissza: a válaszaidat és a 🐞 gombbal letöltött fájlt. Légy őszinte, a rossz vélemény is segít!

## Tanácsok

- **2–3 ember elég** elsőre, és ne egyszerre: az első után javítani lehet, amin a többi is elakadna.
- Legyen köztük olyan is, aki nem játszik ilyen játékkal, és ha lehet, egy **Windowsos** gép is.
- **Ne segíts közben.** Ha mellette ülsz, csak nézd és jegyezd fel, hol áll meg, hol kattint rossz helyre.

## Ha megjött a fájl

`npm run reports -- <fájl.html>`: kiírja a megjegyzéseket, a képek és a mentések a `renders/reports/` mappába kerülnek.
Az „itt hagytam abba” bejegyzés mentéséből látszik, meddig jutott, mennyi pénze volt, és mit épített.

| Mit nézünk? | Hol látszik? |
|---|---|
| végigért-e a négy fejezeten, és mennyi idő alatt | 1. kérdés, a bejegyzés „Fejezet” sora |
| ugyanott akad-e el több ember | 2. kérdés, 🐞 képek |
| van-e üresjárat | 3. kérdés |
| kevés vagy sok a pénz | 6. kérdés, a mentés statisztikája |
| bírja-e a gépe | 7. kérdés, a bejegyzés „Képernyő” sora (grafika) |
