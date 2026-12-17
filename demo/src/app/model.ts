export type Project = { id: number; name: string; archived: boolean };

export type Task = {
  id: number;
  title: string;
  projectId: number;
  done: boolean;
};

export type Settings = {
  displayName: string;
  emailNotifications: boolean;
  defaultProjectId: number;
  theme: "Light" | "Dark";
};

/** Which tasks the Inbox lists. */
export const filters = ["All", "Open", "Done"] as const;
export type Filter = (typeof filters)[number];

export const initialProjects: Project[] = [
  { id: 1, name: "Home", archived: false },
  { id: 2, name: "Garden", archived: false },
  { id: 3, name: "Work", archived: false },
];

export const initialTasks: Task[] = [
  { id: 1, title: "Water the plants", projectId: 2, done: false },
  { id: 2, title: "Book the dentist", projectId: 1, done: false },
  { id: 3, title: "Send the weekly report", projectId: 3, done: true },
];

export const initialSettings: Settings = {
  displayName: "Sam",
  emailNotifications: false,
  defaultProjectId: 1,
  theme: "Light",
};

export const pages = ["inbox", "projects", "settings"] as const;
export type Page = (typeof pages)[number];

export type Route = { page: Page } | { page: "project"; id: number };

/** `#/projects/2` is a project's own page; anything unknown is the Inbox. */
export function parseRoute(hash: string): Route {
  const [, name, id] = /^#\/([\w-]*)(?:\/(\d+))?$/.exec(hash) ?? [];
  if (name === "projects" && id) return { page: "project", id: Number(id) };
  return { page: pages.find((page) => page === name) ?? "inbox" };
}

export function projectPath(project: Project) {
  return `#/projects/${project.id}`;
}

/** A name a project may take: not empty, and not another project's. */
export function isFreeName(projects: Project[], name: string, own?: number) {
  return (
    name !== "" &&
    !projects.some((project) => project.id !== own && project.name === name)
  );
}

export function nextId(items: { id: number }[]) {
  return Math.max(0, ...items.map((item) => item.id)) + 1;
}
