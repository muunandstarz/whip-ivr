import { useMemo, type CSSProperties } from "react";
import {
  BookOpen,
  Check,
  Circle,
  ExternalLink,
  GraduationCap,
  Loader2,
  Undo2,
  Users,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import WhipLayout from "@/components/WhipLayout";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { useTheme } from "@/contexts/ThemeContext";
import { trpc } from "@/lib/trpc";

/** Query is mounted only in native Admin View, never while previewing a handler. */
function TeamCompletion() {
  const query = trpc.training.teamCompletion.useQuery(
    { previewHandlerId: null },
    { retry: false }
  );
  return (
    <section
      className="training-card p-5 sm:p-6"
      aria-labelledby="training-team-title"
    >
      <div className="mb-2 flex items-center gap-2">
        <Users size={20} aria-hidden="true" />
        <h2
          id="training-team-title"
          className="training-heading text-lg font-semibold"
        >
          Team completion
        </h2>
      </div>
      <p className="mb-5 text-sm training-secondary">
        Self-reported progress from saved team accounts. Members without a
        linked account are Not started. Multiple linked accounts are disclosed;
        a saved completion on any linked account counts.
      </p>
      {query.isLoading && (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Loading team completion…
        </p>
      )}
      {query.error && (
        <div role="alert" className="text-sm">
          <p>
            Team completion could not be loaded. No completion totals are shown.
          </p>
          <Button
            variant="outline"
            className="mt-3 training-button"
            onClick={() => void query.refetch()}
          >
            Retry team completion
          </Button>
        </div>
      )}
      {!query.error &&
        query.data &&
        (query.data.members.length === 0 ? (
          <p className="text-sm">
            No team members are available in the current roster.
          </p>
        ) : (
          <div
            className="overflow-x-auto rounded-xl border training-border"
            role="region"
            aria-label="Team completion table"
            tabIndex={0}
          >
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                One row per team member and one column per training module.
                Completion is self-reported.
              </caption>
              <thead className="training-tint">
                <tr>
                  <th scope="col" className="min-w-52 p-4 font-medium">
                    Team member
                  </th>
                  {query.data.modules.map(module => (
                    <th
                      scope="col"
                      key={module.id}
                      className="min-w-48 p-4 font-medium"
                    >
                      {module.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {query.data.members.map(member => (
                  <tr key={member.key} className="border-t training-border">
                    <th scope="row" className="p-4 font-medium">
                      <span className="block">{member.name}</span>
                      <span className="training-secondary mt-1 block text-xs font-normal">
                        {member.role}
                        {member.accountCount === 0
                          ? " · No linked account"
                          : member.accountCount > 1
                            ? ` · ${member.accountCount} linked accounts`
                            : ""}
                      </span>
                    </th>
                    {member.modules.map(module => (
                      <td key={module.id} className="p-4">
                        <span className="inline-flex items-center gap-2">
                          {module.complete ? (
                            <Check size={16} aria-hidden="true" />
                          ) : (
                            <Circle size={14} aria-hidden="true" />
                          )}
                          {module.complete ? "Complete" : "Not started"}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  );
}

export default function Training() {
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const { theme } = useTheme();
  const utils = trpc.useUtils();
  const input = useMemo(
    () => ({
      previewHandlerId: isImpersonating ? (impersonating?.id ?? null) : null,
    }),
    [isImpersonating, impersonating?.id]
  );
  const summary = trpc.training.getSummary.useQuery(input, {
    enabled: !!user,
    retry: false,
  });
  const nativeAdmin =
    user?.role === "admin" &&
    !isImpersonating &&
    summary.data?.canViewTeam === true;
  const completion = trpc.training.setComplete.useMutation({
    onSuccess: async () => {
      await utils.training.getSummary.invalidate();
      if (nativeAdmin) await utils.training.teamCompletion.invalidate();
    },
  });
  const canWrite = !isImpersonating && summary.data?.viewer.canWrite === true;
  const palette =
    theme === "dark"
      ? {
          background: "#0f1629",
          card: "#17213b",
          text: "#f1f5ff",
          secondary: "#c1cbe1",
          border: "#566582",
          tint: "#232f4e",
          accent: "#c7d2fe",
          button: "#c7d2fe",
          buttonText: "#101a36",
        }
      : theme === "high-contrast"
        ? {
            background: "#ffffff",
            card: "#ffffff",
            text: "#000000",
            secondary: "#000000",
            border: "#000000",
            tint: "#ffffff",
            accent: "#000000",
            button: "#000000",
            buttonText: "#ffffff",
          }
        : {
            background: "#eef1f8",
            card: "#ffffff",
            text: "#0e1330",
            secondary: "#4b5874",
            border: "#dde2f0",
            tint: "#eef1ff",
            accent: "#3730a3",
            button: "#3730a3",
            buttonText: "#ffffff",
          };
  const style = {
    "--training-bg": palette.background,
    "--training-card": palette.card,
    "--training-text": palette.text,
    "--training-secondary": palette.secondary,
    "--training-border": palette.border,
    "--training-tint": palette.tint,
    "--training-accent": palette.accent,
    "--training-button": palette.button,
    "--training-button-text": palette.buttonText,
    fontFamily: "Inter, sans-serif",
  } as CSSProperties;
  return (
    <WhipLayout>
      <div
        className="claims-training min-h-full p-4 sm:p-6 lg:p-8"
        style={style}
      >
        <style>{`
          .claims-training { background: var(--training-bg); color: var(--training-text); }
          .claims-training .training-heading { font-family: 'Plus Jakarta Sans', Inter, sans-serif; }
          .claims-training .training-card { background: var(--training-card); border: 1px solid var(--training-border); border-radius: 16px; box-shadow: 0 1px 3px rgb(14 19 48 / 10%); }
          .claims-training .training-secondary { color: var(--training-secondary); }
          .claims-training .training-tint { background: var(--training-tint); color: var(--training-text); }
          .claims-training .training-border { border-color: var(--training-border); }
          .claims-training .training-button { border-color: var(--training-secondary); color: var(--training-text); box-shadow: none; }
          .claims-training .training-button:hover { background: var(--training-tint); }
          .claims-training .training-primary { background: var(--training-button); color: var(--training-button-text); box-shadow: none; }
          .claims-training .training-primary:hover { opacity: .9; }
          .claims-training :is(a, button, [tabindex]):focus-visible { outline: 2px solid var(--training-accent); outline-offset: 3px; }
          .claims-training .training-link { color: var(--training-accent); }
          @media (forced-colors: active) { .claims-training .training-card { border: 1px solid CanvasText; } }
        `}</style>
        <div className="mx-auto max-w-7xl space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="training-secondary mb-2 text-xs font-medium uppercase tracking-wider">
                Learn
              </p>
              <h1 className="training-heading text-3xl font-semibold">
                Training
              </h1>
              <p className="training-secondary mt-2 max-w-2xl text-sm">
                Build your claims knowledge. Mark a module complete after your
                training, and undo it whenever you need.
              </p>
            </div>
            <span className="training-tint inline-flex h-12 w-12 items-center justify-center rounded-2xl">
              <GraduationCap size={25} aria-hidden="true" />
            </span>
          </header>
          {summary.isLoading && (
            <div className="training-card p-6" role="status">
              <Loader2
                className="mr-2 inline animate-spin"
                size={18}
                aria-hidden="true"
              />
              Loading your saved training progress…
            </div>
          )}
          {summary.error && (
            <div className="training-card p-6" role="alert">
              <h2 className="training-heading font-semibold">
                Training progress unavailable
              </h2>
              <p className="training-secondary mt-2 text-sm">
                Your saved progress could not be loaded. No progress has been
                assumed.
              </p>
              <Button
                variant="outline"
                className="mt-4 training-button"
                onClick={() => void summary.refetch()}
              >
                Retry loading progress
              </Button>
            </div>
          )}
          {!summary.error && summary.data && (
            <>
              <section
                className="training-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6"
                aria-label="Your training progress"
              >
                <div>
                  <h2
                    className="training-heading text-xl font-semibold"
                    aria-live="polite"
                  >
                    {summary.data.completed} of {summary.data.total} modules
                    complete
                  </h2>
                  <p className="training-secondary mt-1 text-sm">
                    {summary.data.viewer.isPreview
                      ? `${summary.data.viewer.name} · Read-only Handler Preview`
                      : "Your saved, self-reported completion"}
                  </p>
                </div>
                <div className="min-w-44">
                  <progress
                    className="h-2 w-full"
                    style={{ accentColor: palette.accent }}
                    max={summary.data.total || 1}
                    value={summary.data.completed}
                    aria-label={`${summary.data.completed} of ${summary.data.total} modules complete`}
                  />
                </div>
                {summary.data.viewer.isPreview &&
                  !summary.data.viewer.accountLinked && (
                    <p className="training-secondary w-full text-sm">
                      This member has no linked account. No completion has been
                      recorded.
                    </p>
                  )}
              </section>
              {(isImpersonating || summary.data.viewer.isPreview) && (
                <p role="status" className="training-secondary text-sm">
                  Handler Preview is read-only. Exit Handler View to update your
                  own training. Team completion is not available in preview.
                </p>
              )}
              {completion.error && (
                <p role="alert" className="training-card p-4 text-sm">
                  Your change could not be saved. Saved progress is unchanged.
                  Please try again.
                </p>
              )}
              <section
                aria-label="Training modules"
                className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3"
              >
                {summary.data.modules.map(module => (
                  <article
                    key={module.id}
                    className="training-card flex flex-col gap-4 p-5 sm:p-6"
                    aria-labelledby={`training-${module.id}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="training-tint flex h-10 w-10 items-center justify-center rounded-xl">
                        <BookOpen size={20} aria-hidden="true" />
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                        {module.complete ? (
                          <Check size={15} aria-hidden="true" />
                        ) : (
                          <Circle size={13} aria-hidden="true" />
                        )}
                        {module.complete ? "Complete" : "Not started"}
                      </span>
                    </div>
                    <div>
                      <h2
                        id={`training-${module.id}`}
                        className="training-heading text-lg font-semibold leading-snug"
                      >
                        {module.title}
                      </h2>
                      <p className="training-secondary mt-2 text-sm">
                        {module.audiences.join(" · ")}
                      </p>
                    </div>
                    <div className="flex-1 text-sm">
                      {module.sourceHref ? (
                        <a
                          href={module.sourceHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="training-link inline-flex items-center gap-2 rounded font-medium underline underline-offset-4"
                        >
                          Open existing training{" "}
                          <ExternalLink size={14} aria-hidden="true" />
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      ) : (
                        <p className="training-secondary">
                          Training content not linked yet. Your team will
                          provide the materials.
                        </p>
                      )}
                    </div>
                    {module.complete && module.completedAt !== null && (
                      <p className="training-secondary text-xs">
                        Marked complete{" "}
                        {new Date(module.completedAt).toLocaleDateString()}
                      </p>
                    )}
                    <Button
                      className={
                        module.complete
                          ? "training-button w-full font-medium"
                          : "training-primary w-full font-medium"
                      }
                      variant={module.complete ? "outline" : "default"}
                      aria-label={`${module.complete ? "Undo completion" : "Mark complete"}: ${module.title}`}
                      disabled={!canWrite || completion.isPending}
                      onClick={() =>
                        completion.mutate({
                          moduleId: module.id,
                          complete: !module.complete,
                          previewHandlerId: null,
                        })
                      }
                    >
                      {completion.isPending &&
                      completion.variables?.moduleId === module.id ? (
                        <Loader2
                          size={16}
                          className="animate-spin"
                          aria-hidden="true"
                        />
                      ) : module.complete ? (
                        <Undo2 size={16} aria-hidden="true" />
                      ) : (
                        <Check size={16} aria-hidden="true" />
                      )}
                      {completion.isPending &&
                      completion.variables?.moduleId === module.id
                        ? "Saving…"
                        : module.complete
                          ? "Undo completion"
                          : "Mark complete"}
                    </Button>
                  </article>
                ))}
              </section>
              <p className="training-secondary text-xs">
                Completion is your acknowledgement of training, not an
                assessment or certification. Modules without linked materials
                can be completed after team-provided training.
              </p>
              {nativeAdmin && <TeamCompletion />}
            </>
          )}
        </div>
      </div>
    </WhipLayout>
  );
}
