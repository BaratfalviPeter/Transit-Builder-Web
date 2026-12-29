import { TerrainProvider } from './sim/useTerrain';
import { DEFAULT_MAP_SIZE } from './sim/terrain';
import { GameProvider } from './sim/useGameState';
import { TerraformPlanProvider } from './sim/useTerraformPlan';
import { PathPlanProvider } from './sim/usePathPlan';
import { PathPlanInfo } from './ui/PathPlanInfo';
import { GameCanvas } from './render/GameCanvas';
import { GameUI } from './ui/GameUI';
import { TerraformConfirm } from './ui/TerraformConfirm';
import { VisualTuner } from './ui/VisualTuner';
import { InteriorProvider, ProductionDriver } from './sim/useInterior';
import { TransportDriver, TransportProvider } from './sim/useTransport';
import { FactoryView } from './factory/FactoryView';
import { MineView } from './mine/MineView';
import { MillView } from './mill/MillView';
import { PlantView } from './plant/PlantView';
import { RefineryView } from './refinery/RefineryView';
import { TownView } from './town/TownView';
import { CityDriver, CityProvider, TownDriver } from './sim/useCityDevelopment';
import { ContractProvider, EventDriver } from './sim/useContracts';
import { START_MONEY } from './sim/guide';
import { GuideDriver } from './sim/useGuide';
import { PlayTimeDriver } from './sim/playTime';
import { GuideWin } from './ui/Guide';
import { CityWindows } from './ui/CityWindows';
import { MoneyWindows } from './ui/MoneyWindows';
import { BugReports } from './report/BugReports';
import { SlowNotice } from './render/quality';
import { FinanceDriver } from './sim/useFinance';
import { SaveProvider } from './sim/useSave';

/**
 * App root. Providers own the single simulation instances, shared between the
 * 3D canvas and the DOM overlays:
 *   - TerrainProvider: the 121×121 map (finer 2× subdivided grid) + roads/rail/industries + terraforming.
 *   - GameProvider: active tool, money/economy, and the in-game clock.
 *   - TerraformPlanProvider: the pending (select -> confirm -> build) terraform
 *     selection shared by the canvas grids and the confirm panel.
 *   - PathPlanProvider: the two-click (A → B) road/rail route planner shared
 *     by the canvas (input + hologram) and the cost/hint overlay.
 *   - InteriorProvider: the industries' production, and which industry's inside is
 *     open (from its panel), shown by <FactoryView> / <MineView> / <MillView> / <PlantView> / <RefineryView> / <TownView>.
 *   - TransportProvider: lines and trucks (network view in the side panel's
 *     "Járatok" tab).
 *   - SaveProvider: saving / loading in the browser (autosave; useSave()).
 *   - ContractProvider: the orders (contracts.ts); EventDriver feeds them and
 *     the alerts (alerts.ts: what stands still in the network).
 *   - CityWindows: founding the city and raising it a level (cityWindow.ts).
 *   - MoneyWindows: below zero (a loan), and bankruptcy.
 *   - GuideDriver: the first four chapters (guide.ts), shown by GameUI and <GuideWin>.
 *   - BugReports: the 🐞 button over every view (src/report/).
 *   - CityProvider: the city — growing buildings + its demand at the market
 *     (CityDriver steps it with the game clock).
 * The canvas fills the viewport; the GameUI (bars, tool dock, panels) and the
 * confirm panels overlay it.
 */
export default function App() {
  return (
    <TerrainProvider options={{ size: DEFAULT_MAP_SIZE }}>
      <GameProvider startingMoney={START_MONEY}>
        <TerraformPlanProvider>
          <PathPlanProvider>
            <InteriorProvider>
            <TransportProvider>
            <CityProvider>
            <ContractProvider>
            <SaveProvider>
            <CityDriver />
            <TownDriver />
            <FinanceDriver />
            <ProductionDriver />
            <TransportDriver />
            <EventDriver />
            <GuideDriver />
            <PlayTimeDriver />
            <GameCanvas />
            <GameUI />
            <TerraformConfirm />
            <PathPlanInfo />
            <VisualTuner />
            {/* The inside of a factory, mine, lumber mill or power plant (opened from its panel). */}
            <FactoryView />
            <MineView />
            <MillView />
            <PlantView />
            <RefineryView />
            <TownView />
            <CityWindows />
            <MoneyWindows />
            <GuideWin />
            <SlowNotice />
            <BugReports />
            </SaveProvider>
            </ContractProvider>
            </CityProvider>
            </TransportProvider>
            </InteriorProvider>
          </PathPlanProvider>
        </TerraformPlanProvider>
      </GameProvider>
    </TerrainProvider>
  );
}
