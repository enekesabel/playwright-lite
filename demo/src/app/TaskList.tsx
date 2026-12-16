import type { Project, Task } from "./model.ts";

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
  if (tasks.length === 0) return <p className="empty">{empty}</p>;
  return (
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
          {projects && (
            <span className="badge">
              {projects.find((project) => project.id === task.projectId)?.name}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
