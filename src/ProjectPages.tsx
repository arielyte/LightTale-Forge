// Import React tools for state, events, or rendering.
import { useEffect, useRef, useState, type FormEvent } from 'react';
// Import tools for links, page routes, and navigation.
import { Link, useNavigate, useParams } from 'react-router';
import { limits, type Project, type ProjectInput } from '../shared/contracts';
// Import icons used by the page.
import { ArrowLeft, BookOpen, Pencil, Trash2 } from 'lucide-react';
import { AccountSpread, LibraryChart } from './LibraryChart';
import { api } from './api';

// Open the project form with blank fields.
export function NewProject() {
  return <ProjectForm />;
}

// Read the project ID from the URL and open its details or edit screen.
export function ExistingProject({ edit = false }: { edit?: boolean }) {
  const { id = '' } = useParams();
  return <ProjectResource key={id} id={id} edit={edit} />;
}

// Fetch one project and handle missing projects and loading errors.
function ProjectResource({ id, edit }: { id: string; edit: boolean }) {
  // Keep project in React state so changes can update the screen.
  const [project, setProject] = useState<Project | null>(null);
  // Keep error details so the page can show them.
  const [error, setError] = useState('');

  // Change this number when the user wants to try loading again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // Create a way to cancel the request when the page closes or loads again.
    const controller = new AbortController();
    api.details(id, controller.signal).then(({ project }) => {
      if (!controller.signal.aborted) setProject(project);
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [id, edit, attempt]);

  if (error) return <div className="library-message library-width">
    <p role="alert">{error}</p>
    <div className="workspace-actions">
      <button onClick={() => { setError(''); setAttempt(value => value + 1); }}>Try again</button>
      {/* Link to /projects. */}
      <Link to="/projects">All projects</Link>
    </div>
  </div>;
  if (!project) return <p role="status">Loading project…</p>;
  return edit ? <ProjectForm project={project} /> : <ProjectDetails project={project} />;
}

// Use the same form to create a project or edit an existing one.
function ProjectForm({ project }: { project?: Project }) {
  // Keep input in React state so changes can update the screen.
  const [input, setInput] = useState<ProjectInput>({
    title: project?.title ?? '',
    description: project?.description ?? '',
  });
  // Keep saving in React state so changes can update the screen.
  const [saving, setSaving] = useState(false);
  // Keep error details so the page can show them.
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const back = project ? `/projects/${project.id}` : '/projects';

  async function submit(event: FormEvent<HTMLFormElement>) {
    // Stop the browser from reloading the page when the form is submitted.
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    setError('');
    const data = { title: input.title.trim(), description: input.description.trim() };
    if (!data.title || data.title.length > limits.title || data.description.length > limits.description) {
      setError('Enter a title up to 120 characters and a description up to 2,000 characters.');
      return;
    }
    setSaving(true);
    try {
      const response = project ? await api.edit(project.id, data) : await api.create(data);
      if (form.isConnected) navigate(`/projects/${response.project.id}`, { replace: true });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the project.');
    } finally {
      setSaving(false);
    }
  }

  return <AccountSpread journal>
    <Link to={back}><ArrowLeft size={17} aria-hidden />{project ? 'Back to project' : 'All projects'}</Link>
    <h1>{project ? 'Edit project' : 'New project'}</h1>
    <form className="workspace-form" onSubmit={submit}>
      <label>Title<input readOnly={saving} value={input.title} onChange={(event) => setInput({ ...input, title: event.target.value })}
        required maxLength={limits.title} /></label>
      <label>Description <span>(optional)</span><textarea readOnly={saving} value={input.description}
        onChange={(event) => setInput({ ...input, description: event.target.value })}
        rows={6} maxLength={limits.description} /></label>
      {error && <p role="alert">{error}</p>}
      <div className="workspace-actions">
        <button className="library-primary" aria-busy={saving} disabled={saving}>{saving ? 'Saving…' : project ? 'Save changes' : 'Create project'}</button>
        <Link to={back}>Cancel</Link>
      </div>
    </form>
  </AccountSpread>;
}

// Show one project's details and provide its available actions.
function ProjectDetails({ project }: { project: Project }) {
  // Keep a reference to confirmation across renders.
  const confirmation = useRef<HTMLDialogElement>(null);
  // Keep deleting in React state so changes can update the screen.
  const [deleting, setDeleting] = useState(false);
  // Keep error details so the page can show them.
  const [error, setError] = useState('');
  const navigate = useNavigate();

  async function remove() {
    setError('');
    setDeleting(true);
    try {
      await api.remove(project.id);
      if (confirmation.current?.isConnected) navigate('/projects', { replace: true });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not delete the project.');
    } finally {
      setDeleting(false);
    }
  }

  return <article className="project-detail">
    {/* Show the projects heading and the link to create a project. */}
    <div className="library-horizon">
      <LibraryChart />
      <div className="library-width">
        {/* Link to /projects. */}
        <Link to="/projects"><ArrowLeft size={17} aria-hidden />All projects</Link>
        <h1 dir="auto">{project.title}</h1>
        <div className="workspace-actions">
          <Link className="library-primary" to={`/projects/${project.id}/workspace`}>
            <BookOpen size={18} aria-hidden />Open workspace
          </Link>
          <Link to={`/projects/${project.id}/edit`}><Pencil size={16} aria-hidden />Edit project</Link>
        </div>
      </div>
    </div>
    <div className="library-width project-body">
      <h2>Description</h2>
      <p dir="auto">{project.description || 'No description yet.'}</p>
      <div className="workspace-delete">
        <button className="delete-link" onClick={() => confirmation.current?.showModal()}>
          <Trash2 size={17} aria-hidden />Delete project
        </button>
      </div>
    </div>
    <dialog ref={confirmation} className="library-dialog delete-dialog" aria-labelledby="delete-heading"
      onCancel={event => { if (deleting) event.preventDefault(); }} onClose={() => setError('')}>
      <h2 id="delete-heading">Delete this project?</h2>
      <p>“{project.title}” and its manuscript will be deleted permanently.</p>
      {error && <p role="alert">{error}</p>}
      <div className="workspace-actions">
        <button disabled={deleting} onClick={() => confirmation.current?.close()}>Cancel</button>
        <button className="remove-project" disabled={deleting} aria-busy={deleting} onClick={() => void remove()}>
          {deleting ? 'Deleting…' : 'Confirm deletion'}
        </button>
      </div>
    </dialog>
  </article>;
}
