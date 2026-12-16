import { useState, useSyncExternalStore } from "react";
import { Inbox } from "./Inbox.tsx";
import {
  initialProjects,
  initialSettings,
  initialTasks,
  nextId,
  pages,
  parseRoute,
  type Filter,
  type Page,
  type Settings,
} from "./model.ts";
import { ProjectPage, Projects } from "./Projects.tsx";
import { SettingsPage } from "./SettingsPage.tsx";

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Hash routing keeps every page in one document, which is all an in-page agent can drive. */
function useRoute() {
  return parseRoute(useSyncExternalStore(subscribeToHash, () => location.hash));
}

function NavLink({ page, current }: { page: Page; current: Page }) {
  return (
    <a
      href={`#/${page}`}
      aria-current={page === current ? "page" : undefined}
      className="nav-link"
    >
      {page[0].toUpperCase() + page.slice(1)}
    </a>
  );
}

const checkIcon = (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path
      d="M3.5 8.5l3 3 6-7"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** The sample app the agent drives: a small task tracker on hash-routed pages. */
export function TaskTracker() {
  const route = useRoute();
  const [tasks, setTasks] = useState(initialTasks);
  const [projects, setProjects] = useState(initialProjects);
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [filter, setFilter] = useState<Filter>("All");

  const active = projects.filter((project) => !project.archived);
  // The setting may name a project archived since; new tasks then go to the first active one.
  const defaultProjectId = (
    active.find((project) => project.id === settings.defaultProjectId) ??
    active[0]
  ).id;

  const addTask = (title: string, projectId: number) =>
    setTasks((current) => [
      ...current,
      { id: nextId(current), title, projectId, done: false },
    ]);
  const toggleTask = (id: number, done: boolean) =>
    setTasks((current) =>
      current.map((task) => (task.id === id ? { ...task, done } : task))
    );
  const updateProject = (
    id: number,
    patch: { name?: string; archived?: boolean }
  ) =>
    setProjects((current) =>
      current.map((project) =>
        project.id === id ? { ...project, ...patch } : project
      )
    );

  return (
    <div id="app" className={`app theme-${settings.theme.toLowerCase()}`}>
      <header className="topbar">
        <span className="brand">
          <span className="brand-mark">{checkIcon}</span>
          Tasks
        </span>
        <nav aria-label="Main">
          {pages.map((page) => (
            <NavLink
              key={page}
              page={page}
              current={route.page === "project" ? "projects" : route.page}
            />
          ))}
        </nav>
        <span className="user">
          <span className="avatar" aria-hidden="true">
            {settings.displayName.trim()[0]?.toUpperCase()}
          </span>
          {settings.displayName}
        </span>
      </header>
      <main>
        {route.page === "inbox" && (
          <Inbox
            tasks={tasks}
            projects={projects}
            defaultProjectId={defaultProjectId}
            filter={filter}
            onFilter={setFilter}
            onToggle={toggleTask}
            onAdd={addTask}
          />
        )}
        {route.page === "projects" && (
          <Projects
            projects={projects}
            tasks={tasks}
            onCreate={(name) =>
              setProjects((current) => [
                ...current,
                { id: nextId(current), name, archived: false },
              ])
            }
          />
        )}
        {route.page === "project" && (
          <ProjectPage
            key={route.id}
            project={projects.find((project) => project.id === route.id)}
            projects={projects}
            tasks={tasks}
            onToggle={toggleTask}
            onRename={(name) => updateProject(route.id, { name })}
            onArchive={(archived) => updateProject(route.id, { archived })}
          />
        )}
        {route.page === "settings" && (
          <SettingsPage
            settings={settings}
            projects={projects}
            defaultProjectId={defaultProjectId}
            onChange={setSettings}
          />
        )}
      </main>
    </div>
  );
}
