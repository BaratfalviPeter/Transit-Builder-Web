/**
 * wages — what the people in the industries earn. The figures of the insides
 * (a miner, a stoker, a machine's operator…) are what they get next to a
 * village; living in a bigger city costs more, so everybody asks for more
 * there. Machines instead of people are worth more and more, then.
 */

/** How many times the village's wages, by the city's level. */
export const WAGE_RATES = [1, 1, 1.5, 2, 2.5, 3] as const;
export const wageRate = (level: number): number => WAGE_RATES[Math.min(Math.max(0, level), WAGE_RATES.length - 1)];

/** Where people work, as the books list them. */
export const WORKPLACES = { mine: 'Bánya', mill: 'Fatelep', factory: 'Gyár', plant: 'Erőmű', refinery: 'Finomító' } as const;
export type Workplace = keyof typeof WORKPLACES;
