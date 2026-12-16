import { useId, type ReactNode } from "react";
import { Card } from "../components/ui/card.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { Input } from "../components/ui/input.tsx";
import { Label } from "../components/ui/label.tsx";
import { Dropdown } from "./Dropdown.tsx";
import type { Project, Settings } from "./model.ts";
import { PageHeader } from "./PageHeader.tsx";

/** One setting: its label, which names the control, and the control. */
function Row({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-15 items-center justify-between gap-4 px-5 py-3">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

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
  const ids = {
    name: useId(),
    email: useId(),
    project: useId(),
    theme: useId(),
  };
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  return (
    <section className="space-y-4">
      <PageHeader title="Settings" subtitle="Changes apply right away." />
      <Card className="gap-0 divide-y py-0">
        <Row id={ids.name} label="Display name">
          <Input
            id={ids.name}
            value={settings.displayName}
            onChange={(event) => set({ displayName: event.target.value })}
            className="w-60"
          />
        </Row>
        <Row id={ids.email} label="Email notifications">
          <Checkbox
            id={ids.email}
            checked={settings.emailNotifications}
            onCheckedChange={(checked) =>
              set({ emailNotifications: checked === true })
            }
          />
        </Row>
        <Row id={ids.project} label="Default project">
          <Dropdown
            id={ids.project}
            value={String(defaultProjectId)}
            options={projects
              .filter((project) => !project.archived)
              .map((project) => ({
                value: String(project.id),
                label: project.name,
              }))}
            onChange={(value) => set({ defaultProjectId: Number(value) })}
            className="w-60"
          />
        </Row>
        <Row id={ids.theme} label="Theme">
          <Dropdown
            id={ids.theme}
            value={settings.theme}
            options={["Light", "Dark"].map((theme) => ({
              value: theme,
              label: theme,
            }))}
            onChange={(value) => set({ theme: value as Settings["theme"] })}
            className="w-60"
          />
        </Row>
      </Card>
    </section>
  );
}
