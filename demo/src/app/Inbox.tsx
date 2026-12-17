import { useId, useState, type FormEvent } from "react";
import { Button } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Input } from "../components/ui/input.tsx";
import { Label } from "../components/ui/label.tsx";
import { Dropdown } from "./Dropdown.tsx";
import { filters, type Filter, type Project, type Task } from "./model.ts";
import { PageHeader } from "./PageHeader.tsx";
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
  const ids = { show: useId(), title: useId(), project: useId() };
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
    <section className="space-y-4">
      <PageHeader
        title="Inbox"
        subtitle={`${open} open ${open === 1 ? "task" : "tasks"}`}
      >
        <div className="flex items-center gap-2">
          <Label htmlFor={ids.show} className="text-muted-foreground">
            Show
          </Label>
          <Dropdown
            id={ids.show}
            value={filter}
            options={filters.map((name) => ({ value: name, label: name }))}
            onChange={(value) => onFilter(value as Filter)}
            className="bg-card w-28"
          />
        </div>
      </PageHeader>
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
      <Card className="py-0">
        {/* In a narrow column the task's title takes its own line. */}
        <form
          className="flex flex-wrap items-end gap-3 p-4 @lg:flex-nowrap"
          onSubmit={submit}
        >
          <div className="grid w-full gap-2 @lg:w-auto @lg:flex-1">
            <Label htmlFor={ids.title}>New task</Label>
            <Input
              id={ids.title}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="What needs doing?"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={ids.project}>Project</Label>
            <Dropdown
              id={ids.project}
              value={String(projectId)}
              options={projects
                .filter((project) => !project.archived)
                .map((project) => ({
                  value: String(project.id),
                  label: project.name,
                }))}
              onChange={(value) => setProjectId(Number(value))}
              className="w-36"
            />
          </div>
          <Button type="submit">Add task</Button>
        </form>
      </Card>
    </section>
  );
}
