import { workspaceInviteInput } from "@shared/avowWorkspace";

export const MAX_MEMBER_INVITES = 500;
export const MAX_MEMBER_INVITE_INPUT = 256_000;
export const MEMBER_INVITE_GREETING = "Team member";

export type MemberInviteRecipient = { name: string; email: string };
export type MemberInviteEntry = {
  raw: string;
  recipient?: MemberInviteRecipient;
  error?: string;
  duplicate?: boolean;
};
export type ParsedMemberInvites = {
  entries: MemberInviteEntry[];
  fatalError?: string;
};

// Delimiters inside a quoted display name (e.g. "Doe, Jane") are not separators.
// This is intentionally not an RFC mailbox/CSV importer: one bare email or
// optional Name <email> per entry, and only the shared company input contract.
function splitEntries(raw: string) {
  const entries: string[] = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i <= raw.length; i++) {
    const character = raw[i];
    if (character === '"') quoted = !quoted;
    if (
      i === raw.length ||
      character === "\n" ||
      character === "\r" ||
      (!quoted && (character === "," || character === ";"))
    ) {
      const entry = raw.slice(start, i).trim();
      if (entry) entries.push(entry);
      start = i + 1;
      // Never allocate an unbounded list for a paste with many short entries.
      if (entries.length > MAX_MEMBER_INVITES) break;
      if (character === "\n" || character === "\r") quoted = false;
    }
  }
  return entries;
}

export function parseMemberInvites(raw: string): ParsedMemberInvites {
  if (raw.length > MAX_MEMBER_INVITE_INPUT) {
    return {
      entries: [],
      fatalError: `Paste no more than ${MAX_MEMBER_INVITE_INPUT.toLocaleString("en-US")} characters at once. Nothing will be sent.`,
    };
  }
  const tokens = splitEntries(raw);
  if (tokens.length > MAX_MEMBER_INVITES) {
    return {
      entries: [],
      fatalError: `Use at most ${MAX_MEMBER_INVITES} entries per batch, including duplicates. Split this paste into smaller batches. Nothing will be sent.`,
    };
  }
  const seen = new Set<string>();
  return {
    entries: tokens.map(token => {
      const display = token.match(/^([^<>]+)\s*<([^<>]+)>$/);
      const result = workspaceInviteInput.safeParse({
        email: display ? display[2].trim() : token,
        name: display
          ? display[1]
              .trim()
              .replace(/^"(.*)"$/, "$1")
              .trim()
          : MEMBER_INVITE_GREETING,
      });
      if (!result.success) {
        return {
          raw: token,
          error: result.error.issues.map(issue => issue.message).join(" "),
        };
      }
      const duplicate = seen.has(result.data.email);
      seen.add(result.data.email);
      return { raw: token, recipient: result.data, duplicate };
    }),
  };
}

export type MemberInviteExclusion = {
  raw: string;
  email?: string;
  reason: string;
};
export function memberInviteExclusion(
  email: string,
  invitations: readonly { email: string; status: string }[],
  attempted: ReadonlySet<string>,
  members: readonly {
    email: string | null;
    role: string;
    active: boolean;
  }[] = []
): string | undefined {
  if (attempted.has(email))
    return "Already attempted in this session; review the record, do not resend.";
  const live = invitations.find(
    row =>
      row.email.toLowerCase() === email &&
      ["pending", "uncertain"].includes(row.status)
  );
  if (live) return `Existing ${live.status} invitation; do not resend.`;
  if (
    members.some(
      row =>
        row.email?.toLowerCase() === email &&
        row.role !== "none" &&
        (row.active || row.role === "admin")
    )
  ) {
    return "Existing workspace member or administrator; no member invitation needed.";
  }
}

export function reviewMemberInvites(
  parsed: ParsedMemberInvites,
  invitations: readonly { email: string; status: string }[],
  attempted: ReadonlySet<string>,
  members: readonly {
    email: string | null;
    role: string;
    active: boolean;
  }[] = []
) {
  const eligible: MemberInviteRecipient[] = [];
  const excluded: MemberInviteExclusion[] = [];
  for (const entry of parsed.entries) {
    const reason =
      entry.error ||
      (entry.duplicate
        ? "Duplicate address in this paste."
        : entry.recipient &&
          memberInviteExclusion(
            entry.recipient.email,
            invitations,
            attempted,
            members
          ));
    if (reason)
      excluded.push({ raw: entry.raw, email: entry.recipient?.email, reason });
    else if (entry.recipient) eligible.push(entry.recipient);
  }
  return { eligible, excluded };
}

// Retain rejected, failed, uncertain and excluded drafts verbatim by entry.
// Remove all spellings/duplicates of only confirmed provider-accepted addresses.
export function removeAcceptedMemberInvites(
  parsed: ParsedMemberInvites,
  accepted: ReadonlySet<string>
) {
  return parsed.entries
    .filter(entry => !entry.recipient || !accepted.has(entry.recipient.email))
    .map(entry => entry.raw)
    .join("\n");
}
