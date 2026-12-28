/**
 * Tutorial — `Intro`: how the game works, page by page (industries → stops →
 * lines → the city; money; power; the goal). From the help (H); it pauses the
 * game while open. The first steps of a new game: Guide.tsx.
 */

import { useState } from 'react';
import { CITY_LEVELS, TOP_LEVEL } from '../sim';
import { usePause } from './Guide';
import './tutorial.css';

// ------------------------------------------------------------------- intro

interface Page {
  title: string;
  body: JSX.Element;
}

const PAGES: Page[] = [
  {
    title: '📖 Így működik a játék',
    body: (
      <>
        <p>
          Szállítási vállalatot vezetsz: utakat és síneket építesz, kamion- és vonatjáratokat indítasz az iparágak és a város
          között, és ebből keresel.
        </p>
        <p className="tut__goal">
          🎯 A cél: az üres telekből legyen <b>{CITY_LEVELS[TOP_LEVEL].name.toLowerCase()}</b>, {CITY_LEVELS[TOP_LEVEL].people.toLocaleString('hu-HU')} lakossal. Deszkából és
          áruból alapítod meg a várost, aztán {TOP_LEVEL} szinten át te fejleszted. A cél után is játszhatsz tovább.
        </p>
      </>
    ),
  },
  {
    title: '🏭 Termelés → megálló → járat',
    body: (
      <>
        <ol>
          <li>
            Az <b>iparágak</b> termelnek, de csak akkor, ha van mellettük <b>megálló</b>: kamionrakodó (4) vagy vasútállomás (3) az
            épület valamelyik oldalán.
          </li>
          <li>
            A megállókat <b>úttal</b> (E földút: olcsó, de lassú, a kamionok jobban kopnak · 1 főút; húzással) vagy <b>sínnel</b> (2) kötöd össze. A földút később főúttal ráhúzva felújítható.
          </li>
          <li>
            A <b>Járatok</b> panelen (J) indítasz járatot: kattints sorban a megállókra. A jármű felrakja, amit egy későbbi megálló
            átvesz, és ott leadja.
          </li>
          <li>
            A leszállításért <b>fizetnek</b>: minél messzebbre és minél gyorsabban viszed, annál többet.
          </li>
          <li>
            Egy épületre <b>kattintva</b> látod a megállóit: beállíthatod, melyik a <b>be</b> (alapanyag) és melyik a <b>ki</b>{' '}
            (termék), és több kimenő megállónál az arányt.
          </li>
        </ol>
      </>
    ),
  },
  {
    title: '🔗 Ellátási láncok',
    body: (
      <>
        <ul className="tut__chains">
          <li>🪓 Fatelep → 🟫 deszka → ⚙️ gyár → 📦 áru → 🏙️ város</li>
          <li>🪓 Fatelep → 🟫 deszka → 🏙️ város</li>
          <li>⛏️ Bánya → 🪨 szén → ⚡ erőmű → áram → 🏙️ város (az erőművet bent te rakod össze, az áram magától eljut a városba)</li>
        </ul>
        <p>
          A <b>bánya üresen indul</b>: lépj be (V, majd kattints rá), és nyisd meg: járat, bányász, csille, kas. A telepek idővel elfogynak, ezért néha nézz le.
        </p>
        <p>
          A <b>fatelep</b> ugyanígy: bent favágó, ló, a fűrészsor négy gépe és egy ültető kell. A kivágott fák helyén új erdő nő, de ehhez idő kell: ne vágj többet, mint amennyi visszanő.
        </p>
        <p>
          A <b>gyár</b> is üresen indul: bent te rakod össze a <b>gyártósort</b> (fűrész → összeszerelő → csomagoló → rakodó, szalaggal). Amíg nincs kész, a deszka csak gyűlik.
        </p>
        <p>
          Hogy egy hely mennyit termel, azon múlik, <b>mit építettél benne</b>: bent bármikor bővítheted. Ami nem fér a megállóba, azt meg sem termeli, ezért vidd el (🚚 % az épület fölött: ennyit viszel el).
        </p>
        <p>
          Tipp: a Járatok panelen a <b>„Csak tele induljon”</b> beállítással a jármű megvárja, amíg megtelik.
        </p>
      </>
    ),
  },
  {
    title: '🏙️ A város',
    body: (
      <>
        <p>
          A város eleinte <b>magától nő</b>. Kb. 1600 lakos fölött viszont csak akkor nő tovább, ha kapja, amire szüksége van:
        </p>
        <ul>
          <li>
            📦 <b>áru</b> és 🟫 <b>deszka</b> — megállót a város (a szürke négyzet) bármelyik szélére rakhatsz;
          </li>
          <li>
            ⚡ <b>áram</b> — legalább 80%-ban. Az erőművet bent, gépenként rakod össze, és a várossal együtt bővíted; télen harmadával több áram kell.
          </li>
        </ul>
        <p>A város fölötti kártyán látod, mennyit kér és mennyit kapott ebben a hónapban.</p>
      </>
    ),
  },
  {
    title: '💰 Pénz',
    body: (
      <>
        <ul>
          <li>Az építés és a járművek pénzbe kerülnek.</li>
          <li>
            Minden hónap végén levonják a <b>fenntartást</b> (utak, sínek, megállók) és a járművek <b>üzemeltetését</b>.
          </li>
          <li>
            A <b>Pénzügyek</b> panelen (P) látod a könyvelést, és ott vehetsz fel <b>hitelt</b>.
          </li>
          <li className="tut__warn">
            Ha <b>6 egymást követő hónap</b> végén mínuszban vagy, csődbe mész — vége a játéknak.
          </li>
        </ul>
        <p>
          📜 A <b>Szerződések</b> (I) panelen havonta jönnek ajánlatok: ha időre odaviszed a kért mennyiséget, a szokásos ár mellé jutalom
          jár, késésnél kötbér.
        </p>
        <p>
          🔔 Ha valami leáll (nincs alapanyag, nincs út, dugó van), a <b>csengő</b> jelzi, és megmutatja, hol. Járatonként a Járatok panel
          mutatja a bevételt és a kihasználtságot.
        </p>
      </>
    ),
  },
  {
    title: '🎮 Irányítás',
    body: (
      <div className="tut__keys">
        <div>
          <kbd>W A S D</kbd> kamera mozgatása
        </div>
        <div>
          <kbd>Jobb húzás</kbd> forgatás · <kbd>Görgő</kbd> közelítés
        </div>
        <div>
          <kbd>1–9</kbd> építőeszközök (lent) · <kbd>Esc</kbd> mégse
        </div>
        <div>
          <kbd>Szóköz</kbd> szünet · <kbd>T</kbd> gyorsítás (vagy a ⏸ ▶ ⏩ gombok bal fent)
        </div>
        <div>
          <kbd>J</kbd> Járatok · <kbd>P</kbd> Pénzügyek · <kbd>I</kbd> Szerződések · <kbd>K</kbd> statisztika · <kbd>M</kbd> mentés, új játék, beállítások
        </div>
        <div>
          <kbd>H</kbd> súgó (innen ez a leírás is újra elérhető)
        </div>
        <p>
          ⚙️ <b>Beállítások</b> (M): <b>grafika</b> — ha akad a játék, válaszd az „Energiatakarékos” fokozatot; <b>kamera</b> sebessége; a
          görgő az <b>egér felé zoomoljon</b>-e.
        </p>
        <p>
          💬 Hibát találtál vagy ötleted van? A jobb felső ☰ menüben a <b>Visszajelzés</b> gombbal írd meg (GitHub-fiók kell). A játék percenként
          magától ment. Jó szállítást!
        </p>
      </div>
    ),
  },
];

/** The window: pages, back / next. */
export function Intro({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState(0);
  usePause();
  const last = page === PAGES.length - 1;
  const p = PAGES[page];
  return (
    <div className="tut-intro">
      <div className="tut-intro__card ui-help__card">
        <div className="tut-intro__head">
          <span>{p.title}</span>
          <span className="tut-intro__count">
            {page + 1} / {PAGES.length}
          </span>
        </div>
        <div className="tut-intro__body">{p.body}</div>
        <div className="tut-intro__dots">
          {PAGES.map((_, i) => (
            <button key={i} type="button" className={i === page ? 'is-on' : ''} onClick={() => setPage(i)} aria-label={`${i + 1}. oldal`} />
          ))}
        </div>
        <div className="tut-intro__foot">
          <button type="button" className="tut-btn tut-btn--ghost" onClick={onClose}>
            Bezárás
          </button>
          <span className="tut-intro__spacer" />
          {page > 0 && (
            <button type="button" className="tut-btn" onClick={() => setPage(page - 1)}>
              ← Vissza
            </button>
          )}
          <button type="button" className="tut-btn tut-btn--main" onClick={() => (last ? onClose() : setPage(page + 1))}>
            {last ? 'Rendben' : 'Tovább →'}
          </button>
        </div>
      </div>
    </div>
  );
}
