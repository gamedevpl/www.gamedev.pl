// Polish translations for catalog genre strings (normalized lowercase lookup).
const PL_GENRES: Readonly<Record<string, string>> = {
  '3d battle sandbox': 'Piaskownica bitewna 3D',
  '3d first-person arena shooter': 'Strzelanka arena 3D',
  '4x strategy': 'Strategia 4X',
  'abstract board game': 'Gra planszowa',
  action: 'Akcja',
  'action rpg / loot': 'Action RPG',
  'action-adventure': 'Akcja i przygoda',
  adventure: 'Przygodowa',
  arcade: 'Zręcznościowa',
  'arcade chase (3d)': 'Pościg 3D',
  'arcade herd brawl (3d)': 'Bijatyka 3D',
  'artillery duel': 'Pojedynek artyleryjski',
  'box-pushing puzzle': 'Łamigłówka sokoban',
  'business tycoon': 'Tycoon biznesowy',
  'card solitaire': 'Pasjans karciany',
  'city builder': 'Budowa miasta',
  'digital ccg': 'Karcianka',
  'farming sim': 'Symulator farmy',
  fighting: 'Bijatyka',
  'first-person shooter': 'Strzelanka FPS',
  'flight combat': 'Walki powietrzne',
  'flight combat & carrier strategy': 'Lotnictwo i lotniskowiec',
  'flight simulator': 'Symulator lotu',
  'god game': 'Symulator boga',
  'grid dungeon crawler': 'Dungeon crawler',
  'idle incremental': 'Idle / klikacz',
  'immersive sim': 'Immersive sim',
  'interface adventure': 'Przygoda interfejsowa',
  jrpg: 'JRPG',
  'life simulation': 'Symulator życia',
  'match-3 puzzle': 'Łamigłówka dopasuj-3',
  'maze game': 'Labirynt',
  metroidvania: 'Metroidvania',
  'monster collecting': 'Kolekcjonowanie stworów',
  'music construction puzzle': 'Łamigłówka muzyczna',
  'open world action': 'Akcja w otwartym świecie',
  party: 'Imprezowa',
  'photography (3d)': 'Fotografia 3D',
  'physics construction': 'Konstrukcja fizyczna',
  pinball: 'Flipper',
  platformer: 'Platformówka',
  'point-and-click adventure': 'Przygodówka point & click',
  'programming and automation': 'Programowanie i automatyzacja',
  puzzle: 'Łamigłówka',
  racing: 'Wyścigi',
  'rally time trial (3d)': 'Rajdy 3D',
  'real-time squad command': 'Taktyka drużynowa',
  'real-time strategy': 'Strategia RTS',
  rhythm: 'Rytmiczna',
  'rhythm / music': 'Rytm i muzyka',
  roguelike: 'Roguelike',
  'roguelite deckbuilder': 'Deckbuilder roguelite',
  rpg: 'RPG',
  'run and gun': 'Strzelanka platformowa',
  'sandbox crafting': 'Piaskownica i crafting',
  shooter: 'Strzelanka',
  soulslike: 'Soulslike',
  'space trading and combat': 'Kosmos: handel i walka',
  strategy: 'Strategia',
  'survival horror': 'Survival horror',
  'tactical shooter': 'Taktyczna strzelanka',
  'text adventure': 'Gra tekstowa',
  'third-person shooter': 'Strzelanka TPP',
  'top-down stealth': 'Skradanka',
  'tower defense': 'Obrona wieży',
  'turn-based strategy': 'Strategia turowa',
  'vertical shmup': 'Strzelanka kosmiczna',
  'visual novel': 'Powieść wizualna',
  'voxel sandbox': 'Piaskownica wokselowa',
  'walking simulator': 'Symulator chodzenia',
  'western rpg': 'RPG',
  'word game': 'Gra słowna',
};

const PL_TOKENS: ReadonlyArray<[RegExp, string]> = [
  [/\bracing\b/gi, 'wyścigi'],
  [/\bshooter\b/gi, 'strzelanka'],
  [/\bpuzzle\b/gi, 'łamigłówka'],
  [/\bstrategy\b/gi, 'strategia'],
  [/\badventure\b/gi, 'przygodowa'],
  [/\barcade\b/gi, 'zręcznościowa'],
  [/\bsimulator\b/gi, 'symulator'],
  [/\bplatformer\b/gi, 'platformówka'],
  [/\baction\b/gi, 'akcja'],
  [/\bparty\b/gi, 'imprezowa'],
  [/\brhythm\b/gi, 'rytmiczna'],
];

// Translates a catalog genre string when Polish is active.
export function localizeGenre(genre: string | undefined | null, language: string | undefined | null): string {
  const raw = (genre ?? '').trim();
  if (!raw) return '';
  if (!language || !language.toLowerCase().startsWith('pl')) return raw;
  const exact = PL_GENRES[raw.toLowerCase()];
  if (exact) return exact;
  let result = raw;
  for (const [pattern, replacement] of PL_TOKENS) {
    result = result.replace(pattern, replacement);
  }
  return result.charAt(0).toUpperCase() + result.slice(1);
}
