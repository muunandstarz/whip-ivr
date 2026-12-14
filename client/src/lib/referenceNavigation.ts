import {
  navItemActive,
  referenceResources,
  type ReferenceResource,
} from "@shared/claimsDeskNavigation";

export type ReferenceLink = Pick<
  ReferenceResource,
  "href" | "label" | "external"
>;
export function referenceNavigationLinks(
  group: ReferenceResource["group"],
  admin: boolean,
  isImpersonating: boolean
): ReferenceLink[] {
  return referenceResources({ authenticated: true, admin, isImpersonating })
    .filter(resource => resource.group === group)
    .map(({ href, label, external }) => ({
      href,
      label,
      ...(external ? { external } : {}),
    }));
}

/** Liability's three entries share a pathname: reference mode, not a prefix,
 * determines the selected shortcut. State selection does not change its group. */
export function referenceLinkActive(
  location: string,
  href: string,
  search: string
) {
  const path = location.split("?")[0];
  const target = href.split(/[?#]/)[0];
  if (target !== "/kb/liability-guide")
    return navItemActive(location, href, search);
  if (path !== target) return false;
  const current = new URLSearchParams(search).getAll("reference");
  const expected = new URL(
    href,
    "https://reference.invalid"
  ).searchParams.getAll("reference");
  return (
    current.length === expected.length &&
    current.every((value, index) => value === expected[index])
  );
}
