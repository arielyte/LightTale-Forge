// Replace this adapter with API calls when the Express/MongoDB backend is ready.
import { demoBook, type Book, type Card } from './model';
export const STORAGE_KEY = 'lighttale-forge.book.v1';
function validBook(value: unknown): value is Book {
  if (!value || typeof value !== 'object')
    return false;
  const b = value as Book;
  if (b.version !== 1 || typeof b.title !== 'string' || !Array.isArray(b.cards) || !Array.isArray(b.chapters) || !Array.isArray(b.links))
    return false;
  const validCard = (c: Card) => c && typeof c.id === 'string' && ['scene', 'note'].includes(c.kind) && typeof c.title === 'string' && typeof c.text === 'string' && ['Outline', 'Draft', 'Revised'].includes(c.status) && c.position && Number.isFinite(c.position.x) && Number.isFinite(c.position.y);
  if (!b.cards.every(validCard) || new Set(b.cards.map(c => c.id)).size !== b.cards.length)
    return false;
  const scenes = b.cards.filter(c => c.kind === 'scene').map(c => c.id);
  const order = b.chapters.flatMap(c => c?.sceneIds ?? []);
  return b.chapters.length > 0 && b.chapters.every(c => c && typeof c.id === 'string' && typeof c.title === 'string' && Array.isArray(c.sceneIds) && c.sceneIds.every(id => scenes.includes(id))) && new Set(order).size === order.length && scenes.every(id => order.includes(id)) && b.links.every(e => e && typeof e.id === 'string' && typeof e.label === 'string' && b.cards.some(c => c.id === e.source) && b.cards.some(c => c.id === e.target)) && (!b.viewport || (Number.isFinite(b.viewport.x) && Number.isFinite(b.viewport.y) && Number.isFinite(b.viewport.zoom) && b.viewport.zoom > 0));
}
export const bookRepository = {
  load(): {
    book: Book;
    warning: string | null;
  } {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw)
        return { book: demoBook(), warning: null };
      const book: unknown = JSON.parse(raw);
      if (!validBook(book))
        throw new Error('Invalid saved book');
      return { book, warning: null };
    }
    catch {
      return { book: demoBook(), warning: 'Saved data could not be read. A fresh demo has been opened.' };
    }
  },
  save(book: Book): void { localStorage.setItem(STORAGE_KEY, JSON.stringify(book)); },
};
