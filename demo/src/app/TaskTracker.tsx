import { CheckIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { cn } from "../lib/utils.ts";
import { DropdownContainer } from "./Dropdown.tsx";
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

/** A main navigation link, styled as one of shadcn's tabs. */
function NavLink({ page, current }: { page: Page; current: Page }) {
  return (
    <a
      href={`#/${page}`}
      aria-current={page === current ? "page" : undefined}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 aria-[current=page]:bg-card aria-[current=page]:text-foreground rounded-md px-3 py-1 text-sm font-medium transition-[color,box-shadow] outline-none focus-visible:ring-[3px] aria-[current=page]:shadow-sm dark:aria-[current=page]:bg-input/30"
    >
      {page[0].toUpperCase() + page.slice(1)}
    </a>
  );
}

/** The sample app the agent drives: a small task tracker on hash-routed pages. */
export function TaskTracker() {
  const route = useRoute();
  const [tasks, setTasks] = useState(initialTasks);
  const [projects, setProjects] = useState(initialProjects);
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [filter, setFilter] = useState<Filter>("All");
  const [appElement, setAppElement] = useState<HTMLElement | null>(null);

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
    <div
      id="app"
      ref={setAppElement}
      className={cn(
        `theme-${settings.theme.toLowerCase()}`,
        // A container, so the app fits the column the chat leaves it rather than the window.
        "bg-background text-foreground @container flex-1"
      )}
    >
      <header className="bg-card flex h-14 items-center gap-3 border-b px-4 @lg:gap-6 @lg:px-8">
        <span className="flex items-center gap-2 text-[15px] font-semibold">
          <span className="bg-primary text-primary-foreground grid size-6 place-items-center rounded-md">
            <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden />
          </span>
          Tasks
        </span>
        <nav
          aria-label="Main"
          className="bg-muted flex items-center gap-0.5 rounded-lg p-[3px]"
        >
          {pages.map((page) => (
            <NavLink
              key={page}
              page={page}
              current={route.page === "project" ? "projects" : route.page}
            />
          ))}
        </nav>
        <span className="text-muted-foreground ml-auto flex shrink-0 items-center gap-2 text-sm whitespace-nowrap">
          <span
            className="bg-primary/10 text-primary grid size-7 place-items-center rounded-full text-xs font-semibold"
            aria-hidden="true"
          >
            {settings.displayName.trim()[0]?.toUpperCase()}
          </span>
          {settings.displayName}
        </span>
      </header>
      <main className="max-w-3xl px-4 py-8 @lg:px-8">
        <DropdownContainer value={appElement}>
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
        </DropdownContainer>
      </main>
    </div>
  );
}
