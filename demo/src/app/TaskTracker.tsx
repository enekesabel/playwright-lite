import { useState, useSyncExternalStore, type FormEvent } from "react";

type Task = { id: number; title: string; project: string; done: boolean };

type Settings = {
  displayName: string;
  emailNotifications: boolean;
  defaultProject: string;
  theme: "Light" | "Dark";
};

const routes = ["inbox", "projects", "settings"] as const;
type Route = (typeof routes)[number];

const initialTasks: Task[] = [
  { id: 1, title: "Water the plants", project: "Garden", done: false },
  { id: 2, title: "Book the dentist", project: "Home", done: false },
  { id: 3, title: "Send the weekly report", project: "Work", done: true },
];

function currentRoute(): Route {
  const name = location.hash.replace(/^#\/?/, "");
  return routes.find((route) => route === name) ?? "inbox";
}

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Hash routing keeps every page in one document, which is all an in-page agent can drive. */
function useRoute() {
  return useSyncExternalStore(subscribeToHash, currentRoute);
}

function NavLink({ route, current }: { route: Route; current: Route }) {
  return (
    <a
      href={`#/${route}`}
      aria-current={route === current ? "page" : undefined}
      className="nav-link"
    >
      {route[0].toUpperCase() + route.slice(1)}
    </a>
  );
}

function Inbox({
  tasks,
  onToggle,
  onAdd,
}: {
  tasks: Task[];
  onToggle: (id: number, done: boolean) => void;
  onAdd: (title: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const open = tasks.filter((task) => !task.done).length;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    onAdd(draft.trim());
    setDraft("");
  };
  return (
    <section className="page">
      <h1>Inbox</h1>
      <p className="muted">
        {open} open {open === 1 ? "task" : "tasks"}
      </p>
      <ul className="tasks" aria-label="Tasks">
        {tasks.map((task) => (
          <li key={task.id} className={task.done ? "task done" : "task"}>
            <label>
              <input
                type="checkbox"
                checked={task.done}
                onChange={(event) => onToggle(task.id, event.target.checked)}
              />
              {task.title}
            </label>
            <span className="badge">{task.project}</span>
          </li>
        ))}
      </ul>
      <form className="add-form" onSubmit={submit}>
        <label className="field">
          New task
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="What needs doing?"
          />
        </label>
        <button type="submit">Add task</button>
      </form>
    </section>
  );
}

function Projects({
  projects,
  tasks,
  onCreate,
}: {
  projects: string[];
  tasks: Task[];
  onCreate: (name: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = draft.trim();
    if (!name || projects.includes(name)) return;
    onCreate(name);
    setDraft("");
  };
  return (
    <section className="page">
      <h1>Projects</h1>
      <div className="cards">
        {projects.map((project) => {
          const own = tasks.filter((task) => task.project === project);
          const open = own.filter((task) => !task.done).length;
          return (
            <article key={project} className="card">
              <h2>{project}</h2>
              <p className="muted">
                {open} open · {own.length - open} done
              </p>
            </article>
          );
        })}
      </div>
      <form className="add-form" onSubmit={submit}>
        <label className="field">
          New project
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Project name"
          />
        </label>
        <button type="submit">Create project</button>
      </form>
    </section>
  );
}

function SettingsPage({
  settings,
  projects,
  onChange,
}: {
  settings: Settings;
  projects: string[];
  onChange: (settings: Settings) => void;
}) {
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  return (
    <section className="page">
      <h1>Settings</h1>
      <div className="settings">
        <label className="field">
          Display name
          <input
            value={settings.displayName}
            onChange={(event) => set({ displayName: event.target.value })}
          />
        </label>
        <label className="toggle">
          <input
            type="checkbox"
            checked={settings.emailNotifications}
            onChange={(event) =>
              set({ emailNotifications: event.target.checked })
            }
          />
          Email notifications
        </label>
        <label className="field">
          Default project
          <select
            value={settings.defaultProject}
            onChange={(event) => set({ defaultProject: event.target.value })}
          >
            {projects.map((project) => (
              <option key={project}>{project}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Theme
          <select
            value={settings.theme}
            onChange={(event) =>
              set({ theme: event.target.value as Settings["theme"] })
            }
          >
            <option>Light</option>
            <option>Dark</option>
          </select>
        </label>
      </div>
    </section>
  );
}

/** The sample app the agent drives: a small task tracker with three hash-routed pages. */
export function TaskTracker() {
  const route = useRoute();
  const [tasks, setTasks] = useState(initialTasks);
  const [projects, setProjects] = useState(["Home", "Garden", "Work"]);
  const [settings, setSettings] = useState<Settings>({
    displayName: "Sam",
    emailNotifications: false,
    defaultProject: "Home",
    theme: "Light",
  });

  const addTask = (title: string) =>
    setTasks((current) => [
      ...current,
      {
        id: Math.max(0, ...current.map((task) => task.id)) + 1,
        title,
        project: settings.defaultProject,
        done: false,
      },
    ]);
  const toggleTask = (id: number, done: boolean) =>
    setTasks((current) =>
      current.map((task) => (task.id === id ? { ...task, done } : task))
    );

  return (
    <div id="app" className={`app theme-${settings.theme.toLowerCase()}`}>
      <header className="topbar">
        <span className="brand">Tasks</span>
        <nav aria-label="Main">
          {routes.map((name) => (
            <NavLink key={name} route={name} current={route} />
          ))}
        </nav>
        <span className="muted user">{settings.displayName}</span>
      </header>
      <main>
        {route === "inbox" && (
          <Inbox tasks={tasks} onToggle={toggleTask} onAdd={addTask} />
        )}
        {route === "projects" && (
          <Projects
            projects={projects}
            tasks={tasks}
            onCreate={(name) => setProjects((current) => [...current, name])}
          />
        )}
        {route === "settings" && (
          <SettingsPage
            settings={settings}
            projects={projects}
            onChange={setSettings}
          />
        )}
      </main>
    </div>
  );
}
