import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ReactFlow, ReactFlowProvider, Background, BackgroundVariant, MiniMap, MarkerType, useReactFlow, useStore, type NodeChange, type Connection } from '@xyflow/react';
import { LibraryMark } from './LibraryChart';
import { BoardMap } from './BoardMap';
import { ArrowUp, ArrowDown, Pencil, BookOpen, Feather, Plus, StickyNote, ChevronDown, ChevronRight, Check, CheckCheck, FileText, Network, Trash2, RotateCcw, ArrowUpRight, X, Minus, Maximize, MousePointer2, Link2, PanelLeft, CircleHelp, Sun, Moon, PanelRight } from 'lucide-react';
import { Link, useBlocker } from 'react-router';
import { manuscriptLimits, sceneStatuses, type Position, type SavedChapter, type SceneFields, type Viewport } from '../shared/manuscript';
import type { DraftOffer } from './draftRecovery';
import { ApiError } from './api';
import SceneEditor from './SceneEditor';
import StoryCard, { type StoryNode } from './StoryCard';
import { demoBook, removeCards, wordCount, type Book, type Card, type Status, type Link as BoardLink } from './model';
import { bookRepository } from './repository';
import { preferences } from './preferences';
const nodeTypes = { story: StoryCard };
type Selection = {
  kind: 'card' | 'link';
  id: string;
} | null;
interface SavedBoardActions {
  projectId: string;
  save: { status: string; error: string; conflict: boolean; canRetry: boolean };
  recovery: {
    offers: DraftOffer[];
    backedUp: boolean;
    error: boolean;
    inspect: (draft: DraftOffer) => { available: boolean; stale: boolean; canRecover: boolean };
    recover: (draft: DraftOffer) => boolean;
    discard: (draft: DraftOffer) => void;
  };
  reorderChapters: (ids: string[]) => Promise<void>;
  reorderScenes: (chapterId: string, ids: string[]) => Promise<void>;
  moveSceneToChapter: (id: string, chapterId: string) => Promise<void>;
  createChapter: (title: string) => Promise<SavedChapter>;
  renameChapter: (id: string, title: string) => Promise<{ title: string }>;
  deleteChapter: (id: string) => Promise<void>;
  createScene: (chapterId: string, position: Position) => Promise<Card>;
  createNote: (position: Position) => Promise<Card>;
  createConnection: (source: string, target: string) => Promise<BoardLink>;
  updateConnection: (id: string, label: string) => void;
  deleteConnection: (id: string) => Promise<void>;
  saveViewport: (viewport: Viewport) => void;
  updateScene: (id: string, patch: Partial<SceneFields>) => void;
  moveScene: (id: string, position: Position) => void;
  deleteScene: (id: string) => Promise<void>;
  retry: () => void;
}

function ZoomReadout() {
  const percent = useStore(state => Math.round(state.transform[2] * 100));
  return <span>{percent}%</span>;
}

function MoveButtons({ label, index, length, disabled, onMove }: {
  label: string;
  index: number;
  length: number;
  disabled: boolean;
  onMove: (step: -1 | 1) => void;
}) {
  return <>
    <button className="subtle-button" aria-label={`Move ${label} up`} disabled={disabled || index === 0}
      onClick={() => onMove(-1)} title="Move up"><ArrowUp size={16} /></button>
    <button className="subtle-button" aria-label={`Move ${label} down`} disabled={disabled || index === length - 1}
      onClick={() => onMove(1)} title="Move down"><ArrowDown size={16} /></button>
  </>;
}

function swapItems<T>(items: T[], index: number, step: -1 | 1) {
  const next = [...items];
  const target = index + step;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function BoardDialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const launcher = document.activeElement as HTMLElement | null;
    const dialog = ref.current!;
    dialog.showModal();
    return () => {
      dialog.close();
      launcher?.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className="modal" aria-labelledby="modal-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    {children}
  </dialog>;
}

export function DemoApp() {
  const [initial] = useState(() => bookRepository.load());
  return <ReactFlowProvider><App initial={initial.book} initialWarning={initial.warning} /></ReactFlowProvider>;
}

export default function App({ initial, initialWarning = null, saved }: {
  initial: Book;
  initialWarning?: string | null;
  saved?: SavedBoardActions;
}) {
  const [theme, setTheme] = useState(preferences.loadTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    preferences.saveTheme(theme);
  }, [theme]);
  const [book, setBook] = useState<Book>(initial);
  const [selection, setSelection] = useState<Selection>(saved ? null : { kind: 'card', id: 's1' });
  const [localSave, setLocalSave] = useState('Saved locally');

  const [warning, setWarning] = useState(initialWarning);
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [chapterForm, setChapterForm] = useState<{ id?: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const mutation = useRef(false);
  const [failedMutation, setFailedMutation] = useState<(() => Promise<void>) | null>(null);
  const [orderConflict, setOrderConflict] = useState(false);
  const [outlineFocus, setOutlineFocus] = useState<string | null>(null);
  const outlineRef = useRef<HTMLElement>(null);
  const hasPendingSaves = !!saved && (busy || !!failedMutation || saved.save.status !== 'Saved');
  const orderDisabled = busy || orderConflict;
  const saveState = saved ? failedMutation ? 'Save failed' : busy ? 'Saving' : saved.save.status : localSave;
  const blocker = useBlocker(hasPendingSaves);
  useEffect(() => {
    if (!outlineFocus || busy) return;
    // Keep focus in an editor if the writer started typing while the request was in flight.
    if (document.activeElement === document.body || outlineRef.current?.contains(document.activeElement)) {
      outlineRef.current?.querySelector<HTMLButtonElement>(`[data-outline-focus="${outlineFocus}"]`)?.focus();
    }
    setOutlineFocus(null);
  }, [outlineFocus, busy]);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (!busy && window.confirm('Some edits are still unsaved. Leave the workspace? Available browser backups will be kept.')) blocker.proceed();
    else blocker.reset();
  }, [blocker, busy]);
  function retrySaves() {
    if (failedMutation) void changeManuscript(failedMutation);
    saved?.retry();
  }
  useEffect(() => {
    if (!saved) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!busy && !failedMutation) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [!!saved, busy, failedMutation]);
  const isDemo = !saved;
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [showReset, setShowReset] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const inlineEditor = useRef<HTMLDivElement>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const detailsToggleRef = useRef<HTMLButtonElement>(null);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1024px)').matches);
  const [activeView, setActiveView] = useState<'outline' | 'board' | 'edit'>('board');
  const boardViewButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1024px)');
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  function switchView(view: 'outline' | 'board' | 'edit') {
    setActiveView(view);
    if (view === 'outline') setOutlineOpen(true);
    if (view === 'edit') setDetailsOpen(true);
  }
  function closeDetails() {
    if (compact) {
      switchView('board');
      boardViewButton.current?.focus();
      return;
    }
    setDetailsOpen(false);
    detailsToggleRef.current?.focus();
  }
  // React Flow's minimap needs the measured sizes; these are UI state, not book data.
  const [dimensions, setDimensions] = useState<Record<string, {
    width: number;
    height: number;
  }>>({});
  const boardRef = useRef<HTMLDivElement>(null);
  const viewportReady = useRef(false);
  const { fitView, getZoom, setCenter, screenToFlowPosition, zoomIn, zoomOut, setViewport } = useReactFlow<StoryNode>();
  const viewportDuration = () => saved && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450;
  const card = selection?.kind === 'card' ? book.cards.find(c => c.id === selection.id) : undefined;
  const link = selection?.kind === 'link' ? book.links.find(e => e.id === selection.id) : undefined;
  const scenes = book.cards.filter(c => c.kind === 'scene');
  const totalWords = scenes.reduce((n, c) => n + wordCount(c.text), 0);
  useEffect(() => {
    if (!isDemo) return;
    setLocalSave('Saving…');
    try {
      bookRepository.save(book);
    }
    catch {
      setLocalSave('Could not save');
      return;
    }
    const timer = window.setTimeout(() => setLocalSave('Saved locally'), 450);
    return () => window.clearTimeout(timer);
  }, [book, isDemo]);
  const nodes = useMemo<StoryNode[]>(() => book.cards.map(c => {
    const chapterIndex = book.chapters.findIndex(ch => ch.sceneIds.includes(c.id));
    const index = book.chapters[chapterIndex]?.sceneIds.indexOf(c.id) ?? 0;
    return { id: c.id, type: 'story', position: c.position, measured: dimensions[c.id], selected: selection?.kind === 'card' && selection.id === c.id, data: { card: c, connectable: true, chapter: `CH ${String(chapterIndex + 1).padStart(2, '0')}`, number: String(index + 1).padStart(2, '0') } };
  }), [book.cards, book.chapters, selection, dimensions, isDemo]);
  const edges = useMemo(() => book.links.map(e => ({
    ...e, selected: selection?.kind === 'link' && selection.id === e.id, type: 'default', markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15, color: 'var(--edge-color)' }, style: { stroke: 'var(--edge-color)', strokeWidth: theme === 'dark' ? 1.4 : 1.8 }, labelStyle: { fill: 'var(--edge-label)', fontSize: 11 }, labelBgStyle: { fill: 'var(--edge-label-bg)', fillOpacity: 1 }, labelBgPadding: [8, 5] as [
      number,
      number
    ], labelBgBorderRadius: 5
  })), [book.links, selection, theme]);
  const moveScene = saved?.moveScene;
  const onNodesChange = useCallback((changes: NodeChange<StoryNode>[]) => {
    const resized = changes.filter(c => c.type === 'dimensions');
    if (resized.length)
      setDimensions(prev => {
        let next = prev;
        for (const change of resized) {
          if (change.dimensions && (prev[change.id]?.width !== change.dimensions.width || prev[change.id]?.height !== change.dimensions.height)) {
            next = { ...next, [change.id]: change.dimensions };
          }
        }
        return next;
      });
    setBook(prev => {
      let next = prev;
      const removed = changes.filter(c => c.type === 'remove').map(c => c.id);
      if (isDemo && removed.length)
        next = removeCards(next, removed);
      const moved = changes.filter(c => c.type === 'position');
      if (moved.length)
        next = {
          ...next, cards: next.cards.map(c => {
            const change = moved.find(m => m.id === c.id);
            return change?.type === 'position' && change.position ? { ...c, position: change.position } : c;
          })
        };
      return next;
    });
    // Keyboard moves do not fire the drag-stop callback.
    for (const change of changes) {
      if (change.type === 'position' && change.dragging === undefined && change.position) {
        moveScene?.(change.id, change.position);
      }
    }
  }, [isDemo, moveScene]);
  // Item clicks explicitly open details, including clicks on the same selected item.
  // Visibility has no effect tied to selection, so closing the panel stays closed.
  function selectItem(item: NonNullable<Selection>) {
    setSelection(item);
    setDetailsOpen(true);
    if (compact) setActiveView('edit');
  }
  function navigate(id: string) {
    const c = book.cards.find(c => c.id === id);
    if (!c)
      return;
    selectItem({ kind: 'card', id });
    void setCenter(c.position.x + (c.kind === 'scene' ? 135 : 110), c.position.y + 105, { zoom: Math.max(getZoom(), 0.85), duration: viewportDuration() });
  }
  function updateCard(patch: Partial<SceneFields>) {
    if (!card) return;
    setBook(b => ({ ...b, cards: b.cards.map(c => c.id === card.id ? { ...c, ...patch } : c) }));
    saved?.updateScene(card.id, patch);
  }

  async function changeManuscript(work: () => Promise<void>) {
    if (mutation.current) return;
    mutation.current = true;
    setBusy(true);
    setWarning(null);
    setFailedMutation(null);
    try {
      await work();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ORDER_CONFLICT') {
        setOrderConflict(true);
      } else {
        setWarning(error instanceof Error ? error.message : 'Could not update the board.');
        setFailedMutation(() => work);
      }
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  function reorderChapter(index: number, step: -1 | 1) {
    if (!saved || orderDisabled) return;
    const chapters = swapItems(book.chapters, index, step);
    const ids = chapters.map(ch => ch.id);
    void changeManuscript(async () => {
      await saved.reorderChapters(ids);
      setBook(b => ({ ...b, chapters }));
      setOutlineFocus(book.chapters[index].id);
    });
  }

  function reorderScene(chapterId: string, index: number, step: -1 | 1) {
    if (!saved || orderDisabled) return;
    const chapter = book.chapters.find(ch => ch.id === chapterId)!;
    const ids = swapItems(chapter.sceneIds, index, step);
    void changeManuscript(async () => {
      await saved.reorderScenes(chapterId, ids);
      setBook(b => ({ ...b, chapters: b.chapters.map(ch => ch.id === chapterId ? { ...ch, sceneIds: ids } : ch) }));
      setOutlineFocus(chapter.sceneIds[index]);
    });
  }

  function moveSceneToChapter(id: string, sourceId: string, destinationId: string) {
    if (!saved || orderDisabled || !destinationId) return;
    void changeManuscript(async () => {
      await saved.moveSceneToChapter(id, destinationId);
      setBook(b => ({ ...b, chapters: b.chapters.map(ch => {
        if (ch.id === sourceId) return { ...ch, sceneIds: ch.sceneIds.filter(sceneId => sceneId !== id) };
        if (ch.id === destinationId) return { ...ch, sceneIds: [...ch.sceneIds, id] };
        return ch;
      }) }));
      setCollapsed(ids => ids.filter(id => id !== destinationId));
      setSelectedChapter(destinationId);
      setOutlineFocus(id);
    });
  }

  function submitChapter() {
    if (!saved || !chapterForm || (!chapterForm.id && orderConflict) || !chapterForm.title.trim()) return;
    const { id, title } = chapterForm;
    void changeManuscript(async () => {
      if (id) {
        const result = await saved.renameChapter(id, title);
        setBook(b => ({ ...b, chapters: b.chapters.map(ch => ch.id === id ? { ...ch, title: result.title } : ch) }));
      } else {
        const chapter = await saved.createChapter(title);
        setBook(b => ({ ...b, chapters: [...b.chapters, { id: chapter.id, title: chapter.title, sceneIds: [] }] }));
        setSelectedChapter(chapter.id);
      }
      setChapterForm(null);
    });
  }

  function deleteChapter(id: string) {
    if (!saved || orderDisabled || !window.confirm('Delete this chapter?')) return;
    void changeManuscript(async () => {
      await saved.deleteChapter(id);
      setBook(b => ({ ...b, chapters: b.chapters.filter(ch => ch.id !== id) }));
      setSelectedChapter(current => current === id ? null : current);
      setChapterForm(current => current?.id === id ? null : current);
    });
  }
  function createCard(kind: Card['kind']) {
    const rect = boardRef.current!.getBoundingClientRect();
    const position = screenToFlowPosition({ x: rect.left + rect.width / 2 - 130, y: rect.top + rect.height / 2 - 90 });
    if (saved) {
      const chapterId = selectedChapter;
      if (kind === 'note') {
        void changeManuscript(async () => {
          const note = await saved.createNote(position);
          setBook(b => ({ ...b, cards: [...b.cards, note] }));
          selectItem({ kind: 'card', id: note.id });
        });
        return;
      }
      if (!chapterId || orderDisabled) return;
      void changeManuscript(async () => {
        const scene = await saved.createScene(chapterId, position);
        setBook(b => ({ ...b, cards: [...b.cards, scene], chapters: b.chapters.map(ch =>
          ch.id === chapterId ? { ...ch, sceneIds: [...ch.sceneIds, scene.id] } : ch) }));
        setCollapsed(ids => ids.filter(id => id !== chapterId));
        selectItem({ kind: 'card', id: scene.id });
      });
      return;
    }
    const id = crypto.randomUUID();
    setBook(b => ({ ...b, cards: [...b.cards, { id, kind, title: kind === 'scene' ? 'Untitled scene' : 'New note', text: '', status: 'Outline', position }], chapters: kind === 'scene' ? b.chapters.map((ch, i) => i === b.chapters.length - 1 ? { ...ch, sceneIds: [...ch.sceneIds, id] } : ch) : b.chapters }));
    selectItem({ kind: 'card', id });
  }
  function connect(c: Connection) {
    if (!c.source || !c.target || c.source === c.target)
      return;
    if (saved) {
      void changeManuscript(async () => {
        const link = await saved.createConnection(c.source!, c.target!);
        setBook(b => ({ ...b, links: [...b.links, link] }));
        selectItem({ kind: 'link', id: link.id });
      });
      return;
    }
    const id = crypto.randomUUID();
    setBook(b => ({ ...b, links: [...b.links, { id, source: c.source!, target: c.target!, label: 'relates to' }] }));
    selectItem({ kind: 'link', id });
  }
  function deleteSelected() {
    if (!selection)
      return;
    if (saved) {
      const { id, kind } = selection;
      if (card?.kind === 'scene' && orderConflict) return;
      if (!window.confirm(`Delete this ${kind === 'link' ? 'connection' : card?.kind ?? 'card'}? Unsaved edits to it will be discarded.`)) return;
      void changeManuscript(async () => {
        if (kind === 'link') {
          await saved.deleteConnection(id);
          setBook(b => ({ ...b, links: b.links.filter(l => l.id !== id) }));
        } else {
          await saved.deleteScene(id);
          setBook(b => removeCards(b, [id]));
        }
        setSelection(current => current?.id === id ? null : current);
      });
      return;
    }
    setBook(b => selection.kind === 'card' ? removeCards(b, [selection.id]) : { ...b, links: b.links.filter(e => e.id !== selection.id) });
    setSelection(null);
  }
  const recovery = saved?.recovery;
  const recoveryMessage = recovery?.error ? 'Browser draft storage failed. Recent edits may not have a backup.'
    : recovery?.backedUp ? 'Draft backed up in this browser' : undefined;
  function recoverDraft(draft: DraftOffer) {
    if (!recovery?.recover(draft)) return;
    const { kind, entityId, fields } = draft.record;
    if (kind === 'connection') {
      setBook(b => ({ ...b, links: b.links.map(link => link.id === entityId ? { ...link, label: fields.label! } : link) }));
      selectItem({ kind: 'link', id: entityId });
    } else {
      setBook(b => ({ ...b, cards: b.cards.map(card => card.id === entityId ? { ...card, ...fields } : card) }));
      selectItem({ kind: 'card', id: entityId });
    }
  }
  const connected = card ? book.links.filter(e => e.source === card.id || e.target === card.id) : [];
  return <div className={saved ? "app-shell saved-story" : "app-shell"}>
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">
          {saved ? <LibraryMark /> : <Feather size={21} />}
        </div>
        <div>
          <strong>LightTale <span>Forge</span>
          </strong>
          {isDemo && <small>by arielyte</small>}
          <small>{saved ? <Link className="demo-exit" to={`/projects/${saved.projectId}`}>Project details</Link> : <>Local demo · <Link className="demo-exit" to="/projects">Projects</Link></>}</small>
        </div>
      </div>
      <div className="book-heading">
        <BookOpen size={16} />
        <input aria-label="Book title" title={saved ? book.title : undefined} value={book.title} readOnly={!!saved} onChange={e => setBook(b => ({ ...b, title: e.target.value }))} />
        {isDemo && <span className="project-tag">WRITING SPACE</span>}
      </div>
      <div className={`save-state ${saveState === 'Could not save' || saveState === 'Save failed' ? 'error' : ''}`}>
        <span className="save-dot" /><span role="status">{(saveState === 'Saved locally' || saveState === 'Saved') && <CheckCheck size={14} />}{saveState}</span>
        {(saved?.save.canRetry || failedMutation) && <button className="subtle-button" onClick={retrySaves} title={saved?.save.error}>Retry saves</button>}
      </div>
      <button className="theme-toggle" type="button" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setTheme(current => current === 'dark' ? 'light' : 'dark')}>
        {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
      </button>
    </header>
    {(recoveryMessage || recovery?.offers.length || showRecovery) ? <div className="draft-recovery-bar">
      {recoveryMessage && <span className={recovery?.error ? 'error' : undefined}
        role={recovery?.error ? 'alert' : undefined} aria-live="polite">{recoveryMessage}</span>}
      {(!!recovery?.offers.length || showRecovery) && <button className="note-button" onClick={() => setShowRecovery(true)}>Review drafts</button>}
    </div> : null}
    <nav className="workspace-views" aria-label="Workspace views">
      <button aria-pressed={activeView === 'outline'} onClick={() => switchView('outline')}>Outline</button>
      <button ref={boardViewButton} aria-pressed={activeView === 'board'} onClick={() => switchView('board')}>Board</button>
      <button aria-pressed={activeView === 'edit'} onClick={() => switchView('edit')}>Edit</button>
    </nav>
    <div data-view={activeView} className={`workspace ${outlineOpen ? '' : 'outline-hidden'} ${detailsOpen ? '' : 'details-hidden'}`}>
      <aside className="outline" ref={outlineRef} inert={compact && activeView !== 'outline'} aria-label="Manuscript outline">
        <div className="sidebar-heading">
          <span>MANUSCRIPT</span>
          <BookOpen size={15} />
        </div>
        <div className="manuscript-summary">
          <h2>{saved ? 'Outline' : 'Your story, taking shape.'}</h2>
          <p>{saved && <>{book.chapters.length} {book.chapters.length === 1 ? 'chapter' : 'chapters'} <span>·</span> </>}{scenes.length} {saved && scenes.length === 1 ? 'scene' : 'scenes'} <span>·</span> {totalWords.toLocaleString()} words</p>
        </div>
        {saved && <div className="chapter-tools">
          {book.chapters.length === 0 && <p>Your manuscript is empty.</p>}
          {chapterForm ? <form onSubmit={event => { event.preventDefault(); submitChapter(); }}>
            <label>Chapter title<input className="standard-input" autoFocus required maxLength={manuscriptLimits.title}
              value={chapterForm.title} onChange={event => setChapterForm({ ...chapterForm, title: event.target.value })} /></label>
            <div className="chapter-actions">
              <button className="note-button" disabled={busy || (!chapterForm.id && orderConflict) || !chapterForm.title.trim()}>{chapterForm.id ? 'Save title' : 'Create chapter'}</button>
              <button type="button" className="subtle-button" disabled={busy} onClick={() => setChapterForm(null)}>Cancel</button>
            </div>
          </form> : <button className="add-outline" disabled={orderDisabled} onClick={() => setChapterForm({ title: '' })}>
            <Plus size={15} />Create chapter
          </button>}
        </div>}
        <div className="chapter-list">{book.chapters.map((ch, index) => <section className="chapter" key={ch.id}>
          <button className="chapter-title" data-outline-focus={ch.id} onClick={() => setCollapsed(c => c.includes(ch.id) ? c.filter(id => id !== ch.id) : [...c, ch.id])} aria-expanded={!collapsed.includes(ch.id)}>{collapsed.includes(ch.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}<span>CHAPTER {String(index + 1).padStart(2, '0')}</span>
            <small>{ch.sceneIds.length}</small>
          </button>
          <p className="chapter-name">{ch.title}</p>
          {saved && <div className="chapter-actions">
            <button className="subtle-button" aria-pressed={selectedChapter === ch.id} aria-label={`Select chapter ${ch.title}`}
              onClick={() => setSelectedChapter(ch.id)}>{selectedChapter === ch.id ? 'Selected' : 'Select'}</button>
            <button className="subtle-button" disabled={busy} aria-label={`Rename chapter ${ch.title}`}
              onClick={() => setChapterForm({ id: ch.id, title: ch.title })} title="Rename chapter"><Pencil size={15} /></button>
            <button className="subtle-button" disabled={orderDisabled} aria-label={`Delete chapter ${ch.title}`}
              onClick={() => deleteChapter(ch.id)} title="Delete chapter"><Trash2 size={15} /></button>
            <MoveButtons label={`chapter ${ch.title}`} index={index} length={book.chapters.length}
              disabled={orderDisabled} onMove={step => reorderChapter(index, step)} />
          </div>}
          {!collapsed.includes(ch.id) && <div className="scene-list">{ch.sceneIds.map((id, i) => {
            const c = book.cards.find(c => c.id === id);
            if (!c) return null;
            const title = c.title || 'Untitled scene';
            const sceneButton = <button data-outline-focus={id} className={`outline-scene ${card?.id === id ? 'active' : ''}`} onClick={() => navigate(id)}>
              <span className={`outline-status ${c.status.toLowerCase()}`}>{c.status === 'Revised' ? <Check size={11} /> : <FileText size={11} />}</span>
              <span>{title}<small>{wordCount(c.text)} words</small>
              </span>
              <span className="scene-number">{String(i + 1).padStart(2, '0')}</span>
            </button>;
            if (!saved) return <Fragment key={id}>{sceneButton}</Fragment>;
            return <div className="outline-scene-row" key={id}>
              {sceneButton}
              <div className="scene-order-actions">
                <MoveButtons label={`scene ${title}`} index={i} length={ch.sceneIds.length}
                  disabled={orderDisabled} onMove={step => reorderScene(ch.id, i, step)} />
              </div>
              {card?.id === id && book.chapters.length > 1 && <form className="scene-order-actions" onSubmit={event => {
                event.preventDefault();
                moveSceneToChapter(id, ch.id, String(new FormData(event.currentTarget).get('chapter') ?? ''));
              }}>
                <label htmlFor={`destination-${id}`}>Destination chapter</label>
                <select id={`destination-${id}`} name="chapter" defaultValue="" required disabled={orderDisabled}>
                  <option value="" disabled>Choose chapter</option>
                  {book.chapters.filter(dest => dest.id !== ch.id).map(dest =>
                    <option key={dest.id} value={dest.id}>{dest.title}</option>)}
                </select>
                <button type="submit" className="subtle-button" disabled={orderDisabled}>Move scene</button>
              </form>}
            </div>;
          })}</div>}</section>)}</div>
        {saved && book.chapters.length > 0 && !selectedChapter && <p className="chapter-hint">Select a chapter to add a scene.</p>}
        {saved && <button className="add-outline compact-add-scene" disabled={!selectedChapter || orderDisabled}
          onClick={() => createCard('scene')}><Plus size={15} />New scene</button>}
        {isDemo && <button className="add-outline" onClick={() => createCard('scene')}>
          <Plus size={15} /> Add a scene</button>}
        {isDemo && <div className="outline-bottom">
          <div className="local-notice">
            <span className="save-dot" />
            <span>A space of your own<small>Stored in this browser</small>
            </span>
          </div>
          <button className="subtle-button" onClick={() => setShowReset(true)}>
            <RotateCcw size={14} />Reset demo</button>
        </div>}
      </aside>
      <main className="board-column" inert={compact && activeView !== 'board'} aria-label="Story board">
        <div className="board-toolbar">
          <div className="board-title">
            <button className="icon-button" aria-label="Toggle manuscript outline" title="Toggle outline" onClick={() => setOutlineOpen(v => !v)}>
              <PanelLeft size={17} />
            </button>
            <span className="toolbar-divider" />
            <Network size={16} />
            <strong>Story board</strong>
            <span className="board-badge">{book.cards.length} cards</span>
          </div>
          <div className="toolbar-actions">
            <button ref={detailsToggleRef} className="icon-button details-toggle" aria-label="Toggle details panel" title="Toggle details panel" aria-expanded={detailsOpen} aria-controls="details-panel" onClick={() => setDetailsOpen(open => !open)}>
              <PanelRight size={17} />
            </button>
            <button className="note-button" disabled={busy} onClick={() => createCard('note')}>
              <StickyNote size={14} />New note</button>
            <button className="primary-button" disabled={!!saved && (!selectedChapter || orderDisabled)} onClick={() => createCard('scene')}>
              <Plus size={15} />New scene</button>
          </div>
        </div>
        {orderConflict && <div className="order-conflict">
          <p role="alert">The manuscript order changed in another tab. Wait for saves to finish, then refresh the workspace.</p>
          <button className="note-button" disabled={hasPendingSaves} onClick={() => window.location.reload()}>
            Refresh workspace
          </button>
        </div>}
        <div className="board" ref={boardRef}>
          {saved && <BoardMap />}
          <ReactFlow<StoryNode> onInit={() => { viewportReady.current = true; }} nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={changes => {
            const ids = changes.filter(c => c.type === 'remove').map(c => c.id); if (isDemo && ids.length)
              setBook(b => ({ ...b, links: b.links.filter(e => !ids.includes(e.id)) }));
          }} onNodeClick={(_, n) => selectItem({ kind: 'card', id: n.id })} onEdgeClick={(_, e) => selectItem({ kind: 'link', id: e.id })} onPaneClick={() => setSelection(null)} onConnect={connect} onNodeDragStop={moveScene ? (_, node) => moveScene(node.id, node.position) : undefined} onMoveEnd={(_, viewport) => { if (isDemo) setBook(b => ({ ...b, viewport })); else if (viewportReady.current) saved?.saveViewport(viewport); }} defaultViewport={book.viewport} fitView={!book.viewport} fitViewOptions={{ padding: 0.15, maxZoom: 1 }} minZoom={0.3} maxZoom={1.6} colorMode={theme} deleteKeyCode={editorOpen || saved ? null : ['Backspace', 'Delete']} panOnDrag={!editorOpen} zoomOnScroll={!editorOpen} zoomOnPinch={!editorOpen} zoomOnDoubleClick={!editorOpen} nodesDraggable={!editorOpen} nodesConnectable={!editorOpen} elementsSelectable={!editorOpen} multiSelectionKeyCode={null} selectionKeyCode={null}>
            <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="var(--board-dot)" bgColor={saved ? "transparent" : "var(--bg-board)"} />
            <MiniMap<StoryNode> style={{ width: 133, height: 90 }} pannable={!editorOpen} zoomable={!editorOpen} position="bottom-right" nodeColor={n => n.data.card.kind === 'note' ? 'var(--minimap-note)' : 'var(--minimap-scene)'} maskColor="var(--minimap-mask)" />
          </ReactFlow>
          {isDemo ? <div className="board-caption">
            <span className="amber-line" />THE BIG PICTURE<small>Give your ideas room to connect.</small>
          </div> : !book.cards.length && <div className="board-start">
            <Feather size={30} />
            <h2>Start your story</h2>
            <p>{selectedChapter ? 'Add a scene or a note to the board.' : 'Create or select a chapter in the outline, or start with a note.'}</p>
          </div>}
          <div className="canvas-controls">
            <button aria-label="Zoom out" onClick={() => void zoomOut()}>
              <Minus size={15} />
            </button>
            <ZoomReadout />
            <button aria-label="Zoom in" onClick={() => void zoomIn()}>
              <Plus size={15} />
            </button>
            <i />
            <button aria-label="Fit all cards" title="Fit all cards" onClick={() => void fitView({ padding: .15, duration: viewportDuration() })}>
              <Maximize size={15} />
            </button>
          </div>
        </div>
        <footer className="board-footer">
          <span>
            <MousePointer2 size={12} />Drag to move <b>·</b> Scroll to zoom <b>·</b> Drag handles to connect</span>
          <button onClick={() => setShowHelp(true)}>
            <CircleHelp size={14} />Board guide</button>
        </footer>
      </main>
      {(detailsOpen || compact) && <aside className="inspector" id="details-panel" inert={compact && activeView !== 'edit'} aria-label="Edit selection">
        <div className="sidebar-heading">
          <span>{card?.kind === 'note' ? 'NOTE DETAILS' : link ? 'CONNECTION DETAILS' : 'SCENE DETAILS'}</span>
          <button className="icon-button" aria-label="Close details panel" title="Close details panel" onClick={closeDetails}>
            <X size={15} />
          </button>
        </div>
        {card ? <div ref={inlineEditor} className="inspector-content" key={card.id}>
          <div className="inspector-context">{card.kind === 'scene' ? <FileText size={14} /> : <StickyNote size={14} />}<span>{card.kind === 'scene' ? `CHAPTER ${String(book.chapters.findIndex(c => c.sceneIds.includes(card.id)) + 1).padStart(2, '0')}` : 'STICKY NOTE'}</span>
            <span className="editing-tag">EDITING</span>
          </div>
          <label className="field-label" htmlFor="card-title">{card.kind === 'scene' ? 'Scene title' : 'Note title'}</label>
          <input id="card-title" maxLength={saved ? manuscriptLimits.title : undefined} className="title-input" value={card.title} onChange={e => updateCard({ title: e.target.value })} placeholder="Untitled" />
          {card.kind === 'scene' && <div className="status-field">
            <label htmlFor="scene-status">Status</label>
            <select id="scene-status" value={card.status} onChange={e => updateCard({ status: e.target.value as Status })}>{sceneStatuses.map(s => <option key={s}>{s}</option>)}</select>
          </div>}
          <div className="writing-heading">
            <label className="field-label" htmlFor="card-text">{card.kind === 'scene' ? 'THE SCENE' : 'YOUR NOTE'}</label>
            <span>{wordCount(card.text)} words</span>
            {card.kind === 'scene' && <button className="open-editor-button" onClick={() => setEditorOpen(true)}><Maximize size={12} />Open editor</button>}
          </div>
          <textarea id="card-text" maxLength={saved ? manuscriptLimits.text : undefined} className={`writing-area ${card.kind === 'note' ? 'note-writing' : ''}`} value={card.text} placeholder={card.kind === 'scene' ? 'Every story begins with a sentence…' : 'Catch an idea before it slips away…'} onChange={e => updateCard({ text: e.target.value })} />
          <div className="writing-foot">
            {saved ? <span className={saveState === 'Save failed' ? 'error' : undefined}>
              {saveState === 'Saved' ? 'All changes saved' : saveState}
            </span> : <><Check size={11} /> Edits save automatically</>}</div>
          <div className="connections-heading">
            <span>
              <Link2 size={14} />CONNECTED ITEMS</span>
            <small>{connected.length}</small>
          </div>
          <div className="connected-list">{connected.length ? connected.map(e => {
            const other = book.cards.find(c => c.id === (e.source === card.id ? e.target : e.source))!;
            return <button key={e.id} onClick={() => navigate(other.id)}>
              <div className="connected-icon">{other.kind === 'scene' ? <FileText size={15} /> : <StickyNote size={15} />}</div>
              <span>
                <small>{e.source === card.id ? '→' : '←'} {e.label}</small>
                <strong>{other.title || 'Untitled'}</strong>
              </span>
              <ArrowUpRight size={14} />
            </button>;
          }) : <p className="empty-connections">Drag from a card’s right handle to another card’s left handle to connect ideas.</p>}</div>
          <button className="delete-button" disabled={busy || (card.kind === 'scene' && orderConflict)} onClick={deleteSelected}>
            <Trash2 size={14} />Delete {card.kind}</button>
        </div> : link ? <div className="inspector-content connection-editor">
          <div className="connection-symbol">
            <Link2 size={25} />
          </div>
          <h2>A thread in your story</h2>
          <p>Give this connection a little meaning.</p>
          <label className="field-label" htmlFor="connection-label">Connection label</label>
          <input id="connection-label" maxLength={saved ? manuscriptLimits.title : undefined} className="standard-input" value={link.label} onChange={e => { const label = e.target.value; setBook(b => ({ ...b, links: b.links.map(l => l.id === link.id ? { ...l, label } : l) })); saved?.updateConnection(link.id, label); }} list="link-labels" />
          <datalist id="link-labels">
            <option value="sets up" />
            <option value="references" />
            <option value="happens before" />
            <option value="pays off in" />
            <option value="continuity reminder" />
          </datalist>
          <div className="link-endpoints">{[link.source, link.target].map((id, i) => <div key={i}>
            <small>{i === 0 ? 'FROM' : 'TO'}</small>
            <button onClick={() => navigate(id)}>{book.cards.find(c => c.id === id)?.title || 'Untitled'}<ArrowUpRight size={14} />
            </button>
          </div>)}</div>
          <button className="delete-button" disabled={busy} onClick={deleteSelected}>
            <Trash2 size={14} />Delete connection</button>
        </div> : <div className="empty-inspector">
          <Feather size={30} />
          <h2>Follow a thread.</h2>
          <p>{isDemo ? 'Select a scene, note, or connection to make it your own.' : book.cards.length ? 'Select a scene, note, or connection to edit it.' : 'Create a chapter, then add your first scene.'}</p>
          {isDemo && <button className="note-button" onClick={() => createCard('scene')}>
            <Plus size={14} />Start a scene</button>}
        </div>}
        {isDemo && <div className="inspector-footer">
          <Feather size={13} />
          <span>A little structure. Endless possibility.</span>
        </div>}
      </aside>}
    </div>
    {editorOpen && card?.kind === 'scene' && <SceneEditor inlineEditor={saved ? inlineEditor : undefined} scene={card} saveState={saveState} saved={!!saved} retry={saved?.save.canRetry || failedMutation ? retrySaves : undefined} recoveryMessage={recoveryMessage} recoveryError={recovery?.error} onChange={updateCard} onClose={() => setEditorOpen(false)} />}
    {warning && <div className="warning" role="alert">{warning}<button aria-label="Dismiss warning" onClick={() => setWarning(null)}>
      <X size={15} />
    </button>
    </div>}
    {showRecovery && recovery && <BoardDialog onClose={() => setShowRecovery(false)}>
      <button autoFocus className="modal-close icon-button" aria-label="Close drafts" onClick={() => setShowRecovery(false)}><X size={18} /></button>
      <h2 id="modal-title">Unsaved drafts</h2>
      {recovery.error && <p role="alert">{recoveryMessage}</p>}
      {recovery.offers.length ? <p>Recover a draft to edit it here, then use Retry saves to save it to your project.</p>
        : <p>No more drafts to review.</p>}
      {recovery.offers.map(draft => {
        const { kind, entityId, fields, updatedAt } = draft.record;
        const { available, stale, canRecover } = recovery.inspect(draft);
        const itemName = kind === 'connection' ? book.links.find(link => link.id === entityId)?.label
          : book.cards.find(card => card.id === entityId)?.title;
        return <section className="draft-offer" key={draft.key}>
          <h3>{available ? itemName || 'Untitled ' + kind : 'Unavailable ' + kind}</h3>
          <p>{kind === 'connection' ? 'Connection' : kind === 'scene' ? 'Scene' : 'Note'} · {new Date(updatedAt).toLocaleString()}</p>
          {available && <dl>{Object.entries(fields).map(([name, value]) => <div key={name}>
            <dt>{name}</dt><dd>{value.length > 140 ? value.slice(0, 140) + '…' : value || '(cleared)'}</dd>
          </div>)}</dl>}
          {stale && <p>The server has a different revision. Saving this draft will require confirmation.</p>}
          {!available && <p>This item was deleted or is no longer available.</p>}
          {available && !canRecover && <p>Finish saving this item before recovering another draft.</p>}
          <div className="draft-offer-actions">
            <button className="primary-button" disabled={!canRecover || busy} onClick={() => recoverDraft(draft)}>Recover</button>
            <button className="note-button" onClick={() => recovery.discard(draft)}>Discard</button>
          </div>
        </section>;
      })}
    </BoardDialog>}
    {(showReset || showHelp) && <BoardDialog onClose={() => { setShowReset(false); setShowHelp(false); }}>
        <button autoFocus className="modal-close icon-button" aria-label="Close dialog" onClick={() => { setShowReset(false); setShowHelp(false); }}>
          <X size={18} />
        </button>{showReset ? <>
          <RotateCcw className="modal-icon" size={25} />
          <h2 id="modal-title">A fresh page?</h2>
          <p>Resetting restores the original demo book and removes your edits, cards, and connections from this browser. This cannot be undone.</p>
          <div className="modal-actions">
            <button className="note-button" onClick={() => setShowReset(false)}>Keep writing</button>
            <button className="primary-button" onClick={() => { setBook(demoBook()); setSelection({ kind: 'card', id: 's1' }); setShowReset(false); void setViewport({ x: 0, y: 0, zoom: 1 }); window.setTimeout(() => void fitView({ padding: .15, duration: 450 }), 60); }}>Reset demo</button>
          </div>
        </> : <>
          <Network className="modal-icon" size={25} />
          <h2 id="modal-title">Make room for your story.</h2>
          <p>Drag cards to arrange your ideas. Drag the empty canvas to pan, and scroll to zoom. Use the fit button to see everything.</p>
          {isDemo ? <>
            <p>Connect a card’s right dot to another card’s left dot. Click the line to name the relationship. You can also click one dot, then the other.</p>
            <p>Select anything to edit it in the right panel. Use Delete or Backspace, or the panel’s delete button, to remove it. Chapter order stays the same when you move cards.</p>
            <p>Your work saves in this browser. Use Reset demo to start over.</p>
          </> : <p>Select a chapter in the outline to add a scene. Scene and note edits save automatically. Drag handles to connect cards, then select a connection to edit its label. The board restores your saved pan and zoom. Moving cards keeps the manuscript order.</p>}
          <button className="primary-button" onClick={() => setShowHelp(false)}>Back to the board</button>
        </>}
    </BoardDialog>}
  </div>;
}
