import { useState, type FormEvent } from "react";
import { filters, type Filter, type Project, type Task } from "./model.ts";
import { TaskList } from "./TaskList.tsx";

export function Inbox({
  tasks,
  projects,
  defaultProjectId,
  filter,
  onFilter,
  onToggle,
  onAdd,
}: {
  tasks: Task[];
  projects: Project[];
  defaultProjectId: number;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  onToggle: (id: number, done: boolean) => void;
  onAdd: (title: string, projectId: number) => void;
}) {
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState(defaultProjectId);
  const open = tasks.filter((task) => !task.done).length;
  const listed = tasks.filter(
    (task) => filter === "All" || task.done === (filter === "Done")
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    onAdd(title.trim(), projectId);
    setTitle("");
    setProjectId(defaultProjectId);
  };
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Inbox</h1>
          <p className="subtitle">
            {open} open {open === 1 ? "task" : "tasks"}
          </p>
        </div>
        <label className="inline-field">
          Show
          <select
            value={filter}
            onChange={(event) => onFilter(event.target.value as Filter)}
          >
            {filters.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </header>
      <TaskList
        tasks={listed}
        projects={projects}
        empty={
          filter === "All"
            ? "No tasks yet."
            : `No ${filter.toLowerCase()} tasks.`
        }
        onToggle={onToggle}
      />
      <form className="card form-row" onSubmit={submit}>
        <label className="field grow">
          New task
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What needs doing?"
          />
        </label>
        <label className="field">
          Project
          <select
            value={projectId}
            onChange={(event) => setProjectId(Number(event.target.value))}
          >
            {projects
              .filter((project) => !project.archived)
              .map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
          </select>
        </label>
        <button className="button primary" type="submit">
          Add task
        </button>
      </form>
    </section>
  );
}
