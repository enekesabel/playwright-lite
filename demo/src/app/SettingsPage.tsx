import type { Project, Settings } from "./model.ts";

export function SettingsPage({
  settings,
  projects,
  defaultProjectId,
  onChange,
}: {
  settings: Settings;
  projects: Project[];
  defaultProjectId: number;
  onChange: (settings: Settings) => void;
}) {
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="subtitle">Changes apply right away.</p>
        </div>
      </header>
      <div className="card">
        <label className="card-row">
          Display name
          <input
            value={settings.displayName}
            onChange={(event) => set({ displayName: event.target.value })}
          />
        </label>
        <label className="card-row">
          Email notifications
          <input
            type="checkbox"
            checked={settings.emailNotifications}
            onChange={(event) =>
              set({ emailNotifications: event.target.checked })
            }
          />
        </label>
        <label className="card-row">
          Default project
          <select
            value={defaultProjectId}
            onChange={(event) =>
              set({ defaultProjectId: Number(event.target.value) })
            }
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
        <label className="card-row">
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
