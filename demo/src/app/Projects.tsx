import { useState, type FormEvent } from "react";
import { isFreeName, projectPath, type Project, type Task } from "./model.ts";
import { TaskList } from "./TaskList.tsx";

function counts(tasks: Task[], project: Project) {
  const own = tasks.filter((task) => task.projectId === project.id);
  const open = own.filter((task) => !task.done).length;
  return `${open} open · ${own.length - open} done`;
}

export function Projects({
  projects,
  tasks,
  onCreate,
}: {
  projects: Project[];
  tasks: Task[];
  onCreate: (name: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const active = projects.filter((project) => !project.archived);
  const archived = projects.filter((project) => project.archived);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = draft.trim();
    if (!isFreeName(projects, name)) return;
    onCreate(name);
    setDraft("");
  };
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Projects</h1>
          <p className="subtitle">{active.length} active</p>
        </div>
      </header>
      <div className="cards">
        {active.map((project) => (
          <article key={project.id} className="card project-card">
            <h2>
              <a href={projectPath(project)}>{project.name}</a>
            </h2>
            <p className="subtitle">{counts(tasks, project)}</p>
          </article>
        ))}
      </div>
      <form className="card form-row" onSubmit={submit}>
        <label className="field grow">
          New project
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Project name"
          />
        </label>
        <button className="button primary" type="submit">
          Create project
        </button>
      </form>
      {archived.length > 0 && (
        <>
          <h2 className="section-title">Archived</h2>
          <ul className="archived">
            {archived.map((project) => (
              <li key={project.id}>
                <a href={projectPath(project)}>{project.name}</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** A project's own page: its tasks, and renaming or archiving it. */
export function ProjectPage({
  project,
  projects,
  tasks,
  onToggle,
  onRename,
  onArchive,
}: {
  project: Project | undefined;
  projects: Project[];
  tasks: Task[];
  onToggle: (id: number, done: boolean) => void;
  onRename: (name: string) => void;
  onArchive: (archived: boolean) => void;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const back = (
    <a className="back-link" href="#/projects">
      <span aria-hidden="true">←</span> All projects
    </a>
  );
  if (!project)
    return (
      <section className="page">
        {back}
        <h1>No such project</h1>
      </section>
    );
  const lastActive =
    !project.archived && projects.filter((p) => !p.archived).length === 1;
  const rename = (event: FormEvent) => {
    event.preventDefault();
    const next = name.trim();
    if (next !== project.name && isFreeName(projects, next, project.id))
      onRename(next);
  };
  return (
    <section className="page">
      {back}
      <header className="page-header">
        <div>
          <div className="title-row">
            <h1>{project.name}</h1>
            {project.archived && <span className="badge">Archived</span>}
          </div>
          <p className="subtitle">{counts(tasks, project)}</p>
        </div>
      </header>
      <TaskList
        tasks={tasks.filter((task) => task.projectId === project.id)}
        empty="No tasks in this project yet."
        onToggle={onToggle}
      />
      <div className="card">
        <form className="form-row" onSubmit={rename}>
          <label className="field grow">
            Project name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <button className="button" type="submit">
            Rename
          </button>
        </form>
        <div className="card-row">
          <p className="subtitle">
            {project.archived
              ? "This project is out of your lists. Its tasks stay in the Inbox."
              : "Archiving takes the project out of your lists. Its tasks stay in the Inbox."}
          </p>
          <button
            className="button"
            type="button"
            disabled={lastActive}
            title={lastActive ? "Keep at least one active project" : undefined}
            onClick={() => onArchive(!project.archived)}
          >
            {project.archived ? "Restore project" : "Archive project"}
          </button>
        </div>
      </div>
    </section>
  );
}
