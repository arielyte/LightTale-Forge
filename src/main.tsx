// Import React tools for state, events, or rendering.
import React, { lazy, Suspense } from 'react';
// Import the React tool that mounts the app in the page.
import ReactDOM from 'react-dom/client';
// Import tools for links, page routes, and navigation.
import { createBrowserRouter, createRoutesFromElements, RouterProvider, Link, Navigate, Route } from 'react-router';
import { ProjectList } from './ProjectList';
import { ExistingProject, NewProject } from './ProjectPages';
import { AuthPage, RequireSession, Workspace } from './Workspace';
// Load the styles from @xyflow/react/dist/style.css.
import '@xyflow/react/dist/style.css';
// Load the styles from ./styles.css.
import './styles.css';
// Load the styles from ./theme.css.
import './theme.css';
// Load the styles from ./library.css.
import './library.css';
import './living-atlas.css';

// Download the demo board code when someone first opens the demo.
const DemoApp = lazy(() => import('./App').then(module => ({ default: module.DemoApp })));
// Download the saved-board code only when someone visits a project workspace.
const SavedWorkspace = lazy(() => import('./SavedWorkspace').then(module => ({ default: module.SavedWorkspace })));
// Show this message while the board code is downloading.
const loadingBoard = <p role="status" className="workspace-content">Loading the board…</p>;

const router = createBrowserRouter(createRoutesFromElements(<>
      {/* Show this screen at /demo. */}
      <Route path="/demo" element={<Suspense fallback={loadingBoard}><DemoApp /></Suspense>} />
      {/* Show this screen at /login. */}
      <Route element={<Workspace />}>
        <Route index element={<Navigate to="/projects" replace />} />
        {/* Show this screen at /login. */}
        <Route path="/login" element={<AuthPage key="login" />} />
        {/* Show this screen at /register. */}
        <Route path="/register" element={<AuthPage key="register" register />} />
        {/* Show this screen at /projects. */}
        <Route element={<RequireSession />}>
          {/* Show this screen at /projects. */}
          <Route path="/projects" element={<ProjectList />} />
          {/* Show this screen at /projects/new. */}
          <Route path="/projects/new" element={<NewProject />} />
          {/* Show this screen at /projects/:id. */}
          <Route path="/projects/:id" element={<ExistingProject key="details" />} />
          {/* Show this screen at /projects/:projectId/workspace. */}
          <Route path="/projects/:projectId/workspace" element={<Suspense fallback={loadingBoard}><SavedWorkspace /></Suspense>} />
          {/* Show this screen at /projects/:id/edit. */}
          <Route path="/projects/:id/edit" element={<ExistingProject key="edit" edit />} />
        </Route>
        {/* Show this screen at *. */}
        <Route path="*" element={<><h1>Page not found</h1><Link to="/projects">Go to projects</Link></>} />
      </Route>
</>));

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>
  <RouterProvider router={router} />
</React.StrictMode>);
