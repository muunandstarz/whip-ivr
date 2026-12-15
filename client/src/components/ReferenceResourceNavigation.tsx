import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ChevronDown, ExternalLink } from "lucide-react";
import {
  referenceLinkActive,
  referenceNavigationLinks,
  type ReferenceLink,
} from "@/lib/referenceNavigation";

const focus =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const ReferenceNavigationVisibility = createContext(true);

export function ReferenceResourceDropdown({
  label,
  links,
  sidebar = false,
  onNavigate,
}: {
  label: string;
  links: ReferenceLink[];
  sidebar?: boolean;
  onNavigate?: () => void;
}) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const visible = useContext(ReferenceNavigationVisibility);
  const pinned = useRef(false);
  const [location] = useLocation();
  const search = useSearch();
  const routeKey = `${location}?${search}`;
  const close = () => {
    if (panel.current?.contains(document.activeElement))
      trigger.current?.focus();
    pinned.current = false;
    setOpen(false);
  };
  useEffect(() => {
    close();
  }, [routeKey]);
  useEffect(() => {
    if (!visible) close();
  }, [visible]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (
        event.target instanceof Node &&
        !group.current?.contains(event.target)
      )
        close();
    };
    // On phones these menus flow vertically. Collapsing at pointerdown can
    // move the tapped sibling before pointerup and swallow its native click.
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [open]);
  const categories = new URLSearchParams(search).getAll("category");
  const active =
    links.some(
      link => !link.external && referenceLinkActive(location, link.href, search)
    ) ||
    (location.replace(/\/$/, "") === "/reference-hub" &&
      categories.length === 1 &&
      categories[0] === label);
  const colors = sidebar
    ? "text-slate-200 hover:bg-white/10 hover:text-white focus-visible:ring-white"
    : "border border-border bg-card text-card-foreground hover:bg-accent";
  return (
    <div
      ref={group}
      className={sidebar ? "min-w-0" : "relative"}
      onPointerOver={event => {
        if (
          !sidebar &&
          event.pointerType === "mouse" &&
          window.matchMedia("(hover: hover) and (pointer: fine)").matches
        )
          setOpen(true);
      }}
      onPointerLeave={() => {
        if (
          !sidebar &&
          !pinned.current &&
          !group.current?.contains(document.activeElement)
        )
          close();
      }}
      onBlur={event => {
        if (
          !sidebar &&
          !pinned.current &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          close();
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          close();
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        id={`${id}-trigger`}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-links`}
        aria-current={active ? "location" : undefined}
        onClick={() => {
          if (sidebar ? open : pinned.current) close();
          else {
            pinned.current = true;
            setOpen(true);
          }
        }}
        className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm ${focus} ${colors} ${sidebar && active ? "bg-white/15" : ""}`}
      >
        {label}
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 ${open ? "rotate-180" : ""}`}
        />
      </button>
      <ul
        ref={panel}
        id={`${id}-links`}
        hidden={!open}
        aria-labelledby={`${id}-trigger`}
        className={
          sidebar
            ? "ml-3 space-y-1 border-l border-white/15 pl-2"
            : "mt-1 w-full rounded-xl border border-border bg-card p-2 shadow-lg"
        }
      >
        {(sidebar || open ? links : []).map(link => {
          const current =
            !link.external && referenceLinkActive(location, link.href, search);
          const props = {
            href: link.href,
            onClick: () => {
              close();
              onNavigate?.();
            },
            "aria-current": current ? ("page" as const) : undefined,
            className: `flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm ${focus} ${sidebar ? "text-slate-200 hover:bg-white/10 focus-visible:ring-white" : "text-card-foreground hover:bg-accent"} ${current ? (sidebar ? "bg-white/15 font-medium" : "bg-accent font-medium") : ""}`,
          };
          return (
            <li key={link.href}>
              {link.external ? (
                <a {...props} target="_blank" rel="noopener noreferrer">
                  {link.label}
                  <ExternalLink
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span className="sr-only">Opens in a new tab</span>
                </a>
              ) : (
                <Link {...props}>{link.label}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** No calculator links here: the main sidebar already owns that group. */
export default function ReferenceResourceNavigation({
  admin,
  isImpersonating,
  sidebar = false,
  onNavigate,
}: {
  admin: boolean;
  isImpersonating: boolean;
  sidebar?: boolean;
  onNavigate?: () => void;
}) {
  const [location] = useLocation();
  const search = useSearch();
  const knowledge = referenceNavigationLinks(
    "Knowledge & policies",
    admin,
    isImpersonating
  );
  const direct = knowledge.filter(link =>
    ["Coverage Reference", "Total Recon Repairs"].includes(link.label)
  );
  return (
    <div
      className={
        sidebar
          ? "space-y-1"
          : "grid grid-cols-1 items-start gap-2 sm:grid-cols-2 xl:grid-cols-4"
      }
      aria-label="Quick reference resources"
    >
      {!sidebar && (
        <ReferenceResourceDropdown
          label="Featured calculators"
          links={referenceNavigationLinks(
            "Featured calculators",
            admin,
            isImpersonating
          )}
        />
      )}
      <ReferenceResourceDropdown
        label="Liability & recovery"
        links={referenceNavigationLinks(
          "Liability & recovery",
          admin,
          isImpersonating
        )}
        sidebar={sidebar}
        onNavigate={onNavigate}
      />
      {direct.map(link => (
        <Link
          key={link.href}
          href={link.href}
          onClick={onNavigate}
          aria-current={
            referenceLinkActive(location, link.href, search)
              ? "page"
              : undefined
          }
          className={`inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm ${focus} ${sidebar ? "flex text-slate-200 hover:bg-white/10 focus-visible:ring-white" : "border border-border bg-card hover:bg-accent"}`}
        >
          {link.label}
        </Link>
      ))}
      {sidebar && (
        <ReferenceResourceDropdown
          label="Knowledge & policies"
          links={knowledge.filter(link => !direct.includes(link))}
          sidebar
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
