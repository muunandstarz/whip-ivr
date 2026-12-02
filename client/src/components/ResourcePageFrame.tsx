import { type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import "./resourcePresentation.css";

/** Shared presentation only: pages retain their own data, permissions and workflows. */
export default function ResourcePageFrame({ title, description, icon: Icon, actions, children, className, backHref = "/reference-hub", backLabel = "Reference Hub" }: {
  title: string;
  description: string;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className={cn("resource-page-frame mx-auto w-full space-y-5 py-5 text-foreground", className)}>
      <header className="resource-page-header space-y-4 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-sm sm:p-5">
        <Link href={backHref} className="resource-back-link inline-flex min-h-8 items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />{backLabel}
        </Link>
        <div className="resource-page-heading flex flex-wrap items-start justify-between gap-4">
          <div className="resource-page-title flex min-w-0 items-start gap-3">
            {Icon && <span className="resource-header-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Icon className="h-5 w-5" aria-hidden="true" /></span>}
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl" style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}>{title}</h1>
              <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>
            </div>
          </div>
          {actions && <div className="resource-page-actions flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </header>
      {children}
    </div>
  );
}
