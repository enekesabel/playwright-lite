import type { ReactNode } from "react";

/** A page's title, the line under it, and what sits at its right. */
export function PageHeader({
  title,
  badge,
  subtitle,
  children,
}: {
  title: string;
  badge?: ReactNode;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex items-end justify-between gap-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {badge}
        </div>
        <p className="text-muted-foreground text-sm">{subtitle}</p>
      </div>
      {children}
    </header>
  );
}
