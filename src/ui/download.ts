/** Files the player gets from the game: the bug reports, the saved game. */

import { saveFileName, type SaveData } from '../sim';

export function downloadFile(name: string, text: string, type: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export const saveToFile = (s: SaveData): void => downloadFile(saveFileName(s), JSON.stringify(s), 'application/json');
