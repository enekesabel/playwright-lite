import { useId } from "react";
import { Badge } from "../components/ui/badge.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { Label } from "../components/ui/label.tsx";
import { cn } from "../lib/utils.ts";
import type { Project, Task } from "./model.ts";

function TaskRow({
  task,
  project,
  onToggle,
}: {
  task: Task;
  project: Project | undefined;
  onToggle: (id: number, done: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Checkbox
        id={id}
        checked={task.done}
        onCheckedChange={(checked) => onToggle(task.id, checked === true)}
      />
      <Label
        htmlFor={id}
        className={cn(
          "flex-1 cursor-pointer py-0.5 font-normal",
          task.done && "text-muted-foreground line-through"
        )}
      >
        {task.title}
      </Label>
      {project && <Badge variant="secondary">{project.name}</Badge>}
    </li>
  );
}

export function TaskList({
  tasks,
  projects,
  empty,
  onToggle,
}: {
  tasks: Task[];
  /** Labels each task with its project; left out where they all share one. */
  projects?: Project[];
  empty: string;
  onToggle: (id: number, done: boolean) => void;
}) {
  if (tasks.length === 0)
    return (
      <p className="bg-card text-muted-foreground rounded-xl border px-4 py-7 text-center text-sm shadow-sm">
        {empty}
      </p>
    );
  return (
    <ul
      className="bg-card divide-y overflow-hidden rounded-xl border shadow-sm"
      aria-label="Tasks"
    >
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          project={projects?.find((project) => project.id === task.projectId)}
          onToggle={onToggle}
        />
      ))}
    </ul>
  );
}
