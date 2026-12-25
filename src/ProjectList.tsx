// Import React tools for state, events, or rendering.
import { type PointerEvent, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
// Import icons used by the page.
import { ArrowUpRight, BookOpen, Compass, Ellipsis, LayoutGrid, List, Plus, RefreshCw, Search, X } from 'lucide-react';
// Import tools for links, page routes, and navigation.
import { Link } from 'react-router';
// Reuse the data types shared by the browser and server.
import type { Project } from '../shared/contracts';
import { api } from './api';
import { LibraryChart } from './LibraryChart';

// Fetch the user's projects and choose between loading, error, empty, and collection screens.
export function ProjectList() {
  // Store the projects after they load.
  const [projects, setProjects] = useState<Project[] | null>(null);
  // Keep error details so the page can show them.
  const [error, setError] = useState('');
  // Change this number when the user wants to try loading again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Create a way to cancel the request when the page closes or loads again.
    const controller = new AbortController();
    api.list(controller.signal).then(({ projects }) => {
      if (!controller.signal.aborted) setProjects(projects);
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [attempt]);

  return <>
    {/* Show the projects heading and the link to create a project. */}
    <div className="library-horizon">
      <LibraryChart />
      <div className="library-width">
        <h1>Your projects</h1>
        {/* Link to /projects/new. */}
        <Link className="library-primary" to="/projects/new"><Plus size={20} aria-hidden />New project</Link>
      </div>
    </div>
    <div className="library-width">
      {/* Show a message instead of the project list when needed. */}
      {error ? <div className="library-message">
        <Compass size={38} aria-hidden />
        <h2>Projects unavailable</h2>
        <p role="alert">{error}</p>
        <button onClick={() => { setError(''); setAttempt(value => value + 1); }}>
          <RefreshCw size={16} aria-hidden />Try again
        </button>
      </div> : !projects ? <div className="library-message" role="status">
        <Compass className="library-needle" size={38} aria-hidden />
        <p>Loading projects…</p>
      </div> : projects.length === 0 ? <div className="library-message">
        <img className="journal" src="/library/journal.webp" alt="" />
        <h2>A blank page awaits</h2>
        <p>Create your first project to start organizing a story.</p>
        {/* Link to /demo. */}
        <Link to="/demo">Explore the board demo <ArrowUpRight size={17} aria-hidden /></Link>
      </div> : <Collection projects={projects} />}
    </div>
  </>;
}

// Choose decorative plates before filtering so search never reshuffles the artwork.
const plates = ['voyage', 'summit', 'celestial', 'woodland'];
type Entry = Project & { illustration: string };

// Measure the stationary wrapper, never the tilted artwork. No React updates on movement.
function lightCover(event: PointerEvent<HTMLSpanElement>) {
  if (event.pointerType !== 'mouse' || !window.matchMedia(
    '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)'
  ).matches) return;
  const cover = event.currentTarget;
  const { left, top, width, height } = cover.getBoundingClientRect();
  if (!cover.hasAttribute('data-lit')) cover.setAttribute('data-lit', '');
  cover.style.setProperty('--light-x', String((event.clientX - left) / width - .5));
  cover.style.setProperty('--light-y', String((event.clientY - top) / height - .5));
}

const ProjectEntry = memo(function ProjectEntry({ project, featured, preview }: {
  featured: boolean;
  project: Entry;
  preview: (project: Entry) => void;
}) {
  return <li>
    <Link className="library-entry" to={'/projects/' + project.id} aria-label={project.title}>
      <span className={featured ? 'library-cover pearl-cover' : 'library-cover'}
        onPointerMove={featured ? lightCover : undefined}
        onPointerLeave={featured ? event => event.currentTarget.removeAttribute('data-lit') : undefined}>
        <span className="cover-print"><img loading="lazy" decoding="async" src={project.illustration} alt="" /></span>
      </span>
      {/* Show the project title and description beside the cover. */}
      <span className="library-copy">
        <strong dir="auto">{project.title}</strong>
        <span dir="auto">{project.description || 'No description yet.'}</span>
      </span>
    </Link>
    <button aria-label={'Quick view of ' + project.title} aria-haspopup="dialog"
      onClick={() => preview({ ...project })}><Ellipsis aria-hidden size={22} /></button>
  </li>;
});

// Show the project list with search, a grid or list setting, and quick view.
function Collection({ projects }: { projects: Project[] }) {
  // Remember the text typed into the search box.
  const [query, setQuery] = useState('');
  // Remember whether to show the list layout.
  const [list, setList] = useState(false);
  // Remember the project that is open in quick view.
  const [selected, setSelected] = useState<Entry | null>(null);
  // Keep a reference to search across renders.
  const search = useRef<HTMLInputElement>(null);
  // Pick each project's cover from the repeating list before filtering the results.
  const entries = useMemo(() => projects.map((project, index) => ({
    ...project, illustration: '/library/' + plates[index % plates.length] + '.webp',
  })), [projects]);
  // Trim the search and make it lowercase so spaces and capitalization do not affect matches.
  const term = query.trim().toLowerCase();
  // Keep entries whose title or description contains the search text.
  const matches = term ? entries.filter(project =>
    project.title.toLowerCase().includes(term) || project.description.toLowerCase().includes(term)) : entries;

  // Clear the search and move keyboard focus back to the search box.
  function clearSearch() {
    setQuery('');
    search.current?.focus();
  }

  return <>
    {/* Group the project search and layout controls. */}
    <div className="library-tools">
      <h2 aria-live="polite">{term ? 'Results' : 'Collection'} <span>{matches.length}</span></h2>
      <div className="library-search">
        <Search size={18} aria-hidden />
        {/* Label this field “Search projects” for assistive tools. */}
        <input type="search" placeholder="Search projects" aria-label="Search projects" ref={search}
          value={query} onChange={event => setQuery(event.target.value)} />
        {/* Give the user a way to clear search. */}
        {query && <button aria-label="Clear search" onClick={clearSearch}><X size={17} aria-hidden /></button>}
      </div>
      <div className="library-views" role="group" aria-label="Project layout">
        {/* Give the user a way to grid view. */}
        <button aria-label="Grid view" aria-pressed={!list} onClick={() => setList(false)}>
          <LayoutGrid size={18} aria-hidden />
        </button>
        {/* Give the user a way to list view. */}
        <button aria-label="List view" aria-pressed={list} onClick={() => setList(true)}>
          <List size={20} aria-hidden />
        </button>
      </div>
    </div>
    {matches.length ? <ul className={list ? 'library-items library-list' : 'library-items'}>
      {matches.map(project => <ProjectEntry key={project.id} project={project} featured={!list && project === entries[0]} preview={setSelected} />)}
    </ul> : <div className="library-message">
      <Search size={32} aria-hidden />
      <h2>No matching projects</h2>
      <p>Try another title or a word from the description.</p>
      <button onClick={clearSearch}>Show all projects</button>
    </div>}
    {selected && <QuickView item={selected} />}
  </>;
}

// Open a project preview with links to its workspace, details, and edit page.
function QuickView({ item }: { item: Entry }) {
  // Keep a reference to ref across renders.
  const ref = useRef<HTMLDialogElement>(null);
  // Leave the closed dialog mounted for its native exit transition.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.scrollTop = 0;
  }, [item]);
  const path = '/projects/' + item.id;
  return <dialog ref={ref} className="library-dialog" aria-labelledby="quick-title"
    onClick={event => { if (event.target === ref.current) ref.current.close(); }}>
    <div>
      <img src={item.illustration} alt="" />
      {/* Give the user a way to close. */}
      <button aria-label="Close" onClick={() => ref.current?.close()}><X size={20} aria-hidden /></button>
      {/* Show the selected project details and the links available in quick view. */}
      <div className="library-summary">
        <h2 id="quick-title" dir="auto">{item.title}</h2>
        <p dir="auto">{item.description || 'No description yet.'}</p>
        <div>
          <Link className="library-primary" to={path + '/workspace'}><BookOpen size={18} aria-hidden />Open workspace</Link>
          <Link to={path}>Project details</Link>
          <Link to={path + '/edit'}>Edit project</Link>
        </div>
      </div>
    </div>
  </dialog>;
}
