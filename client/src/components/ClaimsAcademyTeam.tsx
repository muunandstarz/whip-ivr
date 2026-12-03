import { Users } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { academyStatus } from "./ClaimsAcademyProtocol";

/** Mounted only in native Admin View. Preview never mounts this query. */
export default function ClaimsAcademyTeam() {
  const query = trpc.training.academyTeam.useQuery(undefined, { retry: false });
  return (
    <section
      className="ca-surface ca-team"
      aria-labelledby="academy-team-title"
    >
      <header className="ca-section-heading">
        <div>
          <p className="ca-kicker">Native Admin View</p>
          <h2 id="academy-team-title">
            <Users size={20} aria-hidden="true" /> Team academy progress
          </h2>
        </div>
        <span className="ca-pill">36 modules · saved accounts</span>
      </header>
      <p className="ca-muted ca-small">
        Real roster and account records only. Open a member’s details for all 36
        modules. Finished means an attempt reached the end; passed means the
        saved knowledge check met 70%. Legacy self-reported items are excluded.
      </p>
      {query.isLoading && <p role="status">Loading team progress…</p>}
      {query.error && (
        <p role="alert">
          Team progress is unavailable. No totals have been assumed.{" "}
          <button
            className="ca-button"
            type="button"
            onClick={() => void query.refetch()}
          >
            Retry team progress
          </button>
        </p>
      )}
      {!query.error && query.data && (
        <>
          {query.data.members.length === 0 && (
            <p>No team members are available in the current roster.</p>
          )}
          <div className="ca-team-members">
            {query.data.members.map(member => (
              <details className="ca-team-member" key={member.key}>
                <summary>
                  <span>
                    <strong>{member.name}</strong>
                    <small>
                      {member.role}
                      {member.accountCount === 0
                        ? " · No linked account · progress unknown"
                        : member.accountCount > 1
                          ? ` · ${member.accountCount} linked accounts (combined reporting)`
                          : " · Linked account"}
                      {member.identityConfirmationRequired
                        ? " · Identity confirmation required"
                        : ""}
                    </small>
                  </span>
                  <span className="ca-team-count">
                    {member.accountCount === 0
                      ? "Unknown"
                      : `${member.completed} / ${query.data!.total} passed · ${member.finished} finished`}
                  </span>
                </summary>
                <div
                  className="ca-team-table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label={`${member.name} academy module progress`}
                >
                  <table>
                    <caption className="sr-only">
                      Saved progress for {member.name}; all academy modules in
                      manifest order
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Module</th>
                        <th scope="col">Status</th>
                        <th scope="col">Knowledge check</th>
                        <th scope="col">Slide visibility</th>
                      </tr>
                    </thead>
                    <tbody>
                      {member.modules.map(module => (
                        <tr key={module.id}>
                          <th scope="row">
                            {module.title}
                            <small>{module.track}</small>
                          </th>
                          <td>
                            {member.accountCount === 0
                              ? "Unknown · no linked account"
                              : academyStatus(module)}
                          </td>
                          <td>
                            {member.accountCount === 0 ||
                            module.correct === null ||
                            module.total === null
                              ? "—"
                              : `${module.correct}/${module.total}`}
                          </td>
                          <td>
                            {member.accountCount > 0 && module.slide > 0
                              ? `${module.slide}/${module.slides} · reopening restarts`
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
