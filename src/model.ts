export type Status = 'Outline' | 'Draft' | 'Revised';
export type Card = {
  id: string;
  kind: 'scene' | 'note';
  title: string;
  text: string;
  status: Status;
  position: {
    x: number;
    y: number;
  };
};
export type Chapter = {
  id: string;
  title: string;
  sceneIds: string[];
};
export type Link = {
  id: string;
  source: string;
  target: string;
  label: string;
};
export type Book = {
  version: 1;
  title: string;
  cards: Card[];
  chapters: Chapter[];
  links: Link[];
  viewport?: {
    x: number;
    y: number;
    zoom: number;
  };
};
export const wordCount = (text: string) => text.trim() ? text.trim().split(/\s+/u).length : 0;
export const removeCards = (book: Book, ids: string[]): Book => ({ ...book, cards: book.cards.filter(c => !ids.includes(c.id)), links: book.links.filter(e => !ids.includes(e.source) && !ids.includes(e.target)), chapters: book.chapters.map(c => ({ ...c, sceneIds: c.sceneIds.filter(id => !ids.includes(id)) })) });
export function demoBook(): Book {
  return {
    version: 1, title: 'The Cartographer of Lost Things',
    chapters: [
      { id: 'ch1', title: 'The things we leave behind', sceneIds: ['s1', 's2'] },
      { id: 'ch2', title: 'A map of the missing', sceneIds: ['s3', 's4'] },
    ],
    cards: [
      { id: 's1', kind: 'scene', title: 'The shop at the end of the rain', status: 'Revised', position: { x: 0, y: 0 }, text: 'By the time Mara found the shop, the rain had washed the names from every street.\n\nA brass bell sounded above her head. Inside, maps hung like drying laundry, their rivers stitched in silver thread. The old man behind the counter looked up as though she were late.\n\n“Most people come here looking for a place,” he said. “You look like you have lost something else.”\n\nMara closed her hand around the little compass in her coat. Its needle had not moved since her brother disappeared.' },
      { id: 's2', kind: 'scene', title: 'A compass that points to yesterday', status: 'Draft', position: { x: 365, y: 65 }, text: 'The cartographer laid the compass on a blank sheet of paper. For the first time in seven years, its needle trembled.\n\n“It does not point north,” he said. “It points to the last place you were happy.”\n\nMara almost laughed. Then a thin blue line appeared beneath the glass, tracing a path toward the orchard behind her childhood home. She remembered the apples, the broken swing, and a promise she had tried very hard to forget.' },
      { id: 's3', kind: 'scene', title: 'The orchard remembers', status: 'Outline', position: { x: 35, y: 370 }, text: 'Mara returns to the orchard at dusk. The trees are older, but the broken swing is exactly as she remembers it.\n\nBeneath its seat she finds her brother’s initials and a small carved door. When she opens it, she hears the brass bell from the shop. Someone on the other side is holding their breath.' },
      { id: 's4', kind: 'scene', title: 'Where the lost things go', status: 'Outline', position: { x: 400, y: 435 }, text: 'Beyond the little door lies a city built from forgotten things: single gloves, unfinished letters, the last words of old songs.\n\nMara finds her brother tending a tree of silver maps. He has grown older too. The compass finally points north, and she understands that finding him was only the beginning of bringing him home.' },
      { id: 'n1', kind: 'note', title: 'Worldbuilding', status: 'Outline', position: { x: -290, y: 55 }, text: 'The maps reveal what people have lost, not where they want to go. Every journey asks for a memory in return.' },
      { id: 'n2', kind: 'note', title: 'Continuity', status: 'Outline', position: { x: 740, y: 255 }, text: 'Mara keeps the compass in her LEFT coat pocket. Its needle only moves when she tells the truth.' },
      { id: 'n3', kind: 'note', title: 'A thread to follow', status: 'Outline', position: { x: -265, y: 440 }, text: 'The brass bell should sound again at the orchard door. A small, familiar detail that makes the impossible feel like coming home.' },
    ],
    links: [
      { id: 'e1', source: 's1', target: 's2', label: 'sets up' },
      { id: 'e2', source: 's2', target: 's4', label: 'pays off in' },
      { id: 'e3', source: 'n2', target: 's2', label: 'continuity reminder' },
      { id: 'e4', source: 'n3', target: 's3', label: 'references' },
      { id: 'e5', source: 's1', target: 's3', label: 'happens before' },
    ],
  };
}
