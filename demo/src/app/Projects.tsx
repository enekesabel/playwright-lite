import { ArrowLeftIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Input } from "../components/ui/input.tsx";
import { Label } from "../components/ui/label.tsx";
import { isFreeName, projectPath, type Project, type Task } from "./model.ts";
import { PageHeader } from "./PageHeader.tsx";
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
  const nameId = useId();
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
    <section className="space-y-4">
      <PageHeader title="Projects" subtitle={`${active.length} active`} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
        {active.map((project) => (
          <article key={project.id}>
            {/* The whole card opens the project. */}
            <Card className="hover:border-ring/40 has-[a:focus-visible]:ring-ring/50 relative h-full gap-1.5 px-5 py-4 transition-[border-color,box-shadow] has-[a:focus-visible]:ring-[3px]">
              <h2 className="leading-none font-semibold">
                <a
                  href={projectPath(project)}
                  className="outline-none after:absolute after:inset-0 after:rounded-[inherit]"
                >
                  {project.name}
                </a>
              </h2>
              <p className="text-muted-foreground text-sm">
                {counts(tasks, project)}
              </p>
            </Card>
          </article>
        ))}
      </div>
      <Card className="py-0">
        <form className="flex items-end gap-3 p-4" onSubmit={submit}>
          <div className="grid flex-1 gap-2">
            <Label htmlFor={nameId}>New project</Label>
            <Input
              id={nameId}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Project name"
            />
          </div>
          <Button type="submit">Create project</Button>
        </form>
      </Card>
      {archived.length > 0 && (
        <>
          <h2 className="text-muted-foreground pt-4 text-sm font-medium">
            Archived
          </h2>
          <ul className="flex flex-wrap gap-2">
            {archived.map((project) => (
              <li key={project.id}>
                <Badge
                  asChild
                  variant="outline"
                  className="bg-card text-muted-foreground rounded-full px-3 py-1 text-sm"
                >
                  <a href={projectPath(project)}>{project.name}</a>
                </Badge>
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
  const nameId = useId();
  const [name, setName] = useState(project?.name ?? "");
  const back = (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className="text-muted-foreground -ml-3"
    >
      <a href="#/projects">
        <ArrowLeftIcon aria-hidden />
        All projects
      </a>
    </Button>
  );
  if (!project)
    return (
      <section className="space-y-4">
        {back}
        <h1 className="text-2xl font-semibold tracking-tight">
          No such project
        </h1>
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
    <section className="space-y-4">
      {back}
      <PageHeader
        title={project.name}
        badge={project.archived && <Badge variant="secondary">Archived</Badge>}
        subtitle={counts(tasks, project)}
      />
      <TaskList
        tasks={tasks.filter((task) => task.projectId === project.id)}
        empty="No tasks in this project yet."
        onToggle={onToggle}
      />
      <Card className="gap-0 divide-y py-0">
        <form className="flex items-end gap-3 p-4" onSubmit={rename}>
          <div className="grid flex-1 gap-2">
            <Label htmlFor={nameId}>Project name</Label>
            <Input
              id={nameId}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <Button variant="outline" type="submit">
            Rename
          </Button>
        </form>
        <div className="flex items-center justify-between gap-4 p-4">
          <p className="text-muted-foreground text-sm">
            {project.archived
              ? "This project is out of your lists. Its tasks stay in the Inbox."
              : "Archiving takes the project out of your lists. Its tasks stay in the Inbox."}
          </p>
          <Button
            variant="outline"
            type="button"
            disabled={lastActive}
            title={lastActive ? "Keep at least one active project" : undefined}
            // Takes pointer events while disabled, so its title still shows.
            className="disabled:pointer-events-auto disabled:cursor-not-allowed"
            onClick={() => onArchive(!project.archived)}
          >
            {project.archived ? "Restore project" : "Archive project"}
          </Button>
        </div>
      </Card>
    </section>
  );
}
