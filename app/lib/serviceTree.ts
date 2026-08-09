import type {
  ServiceVariant,
  ShopCategoryNode,
  ShopCategoryTree,
  ShopService,
} from '~/types/api/client'

/**
 * Joining the category tree (§7a) to the flat service list (§7), and the two
 * ways the booking screen presents what comes out.
 *
 * All pure, so the selector can be reasoned about — and tested — without a
 * shop, a store or a component.
 */

/**
 * A category with the services that actually arrived in the shop card. Branches
 * carry no services of their own; leaves carry no children.
 */
export interface ServiceGroup {
  id: number
  /** null on the synthetic catch-all, whose label is the caller's to localize. */
  name: string | null
  depth: number
  services: ShopService[]
  children: ServiceGroup[]
  /** This group and everything below it — what the "· 4" counter shows. */
  totalServices: number
}

/**
 * Negative so it cannot collide with a real category id, which is what the
 * `v-for` keys and the expanded-set are keyed on.
 */
export const UNFILED_GROUP_ID = -1

function countServices(group: ServiceGroup): number {
  return group.services.length + group.children.reduce((n, c) => n + c.totalServices, 0)
}

/**
 * This group's id and every id beneath it.
 *
 * Folding a category has to fold its whole subtree, or re-opening it later
 * restores branches the client had already closed — state they last saw shut,
 * springing back open.
 */
export function groupIdsUnder(group: ServiceGroup): number[] {
  return [group.id, ...group.children.flatMap(groupIdsUnder)]
}

/** Every variant under a group, its own and its descendants'. */
export function variantIdsUnder(group: ServiceGroup): number[] {
  return [
    ...group.services.flatMap((service) => service.variants.map((v) => v.variantId)),
    ...group.children.flatMap(variantIdsUnder),
  ]
}

/**
 * Does anything chosen live under this group?
 *
 * Recursive rather than shallow, and that is the point: the picker shows one
 * level at a time now, so a service selected three levels down is off screen.
 * Without this the row leading to it looks untouched and the only way to find a
 * selection again is to open every branch.
 */
export function groupHoldsSelection(group: ServiceGroup, selectedIds: number[]): boolean {
  if (selectedIds.length === 0) return false
  const chosen = new Set(selectedIds)
  return variantIdsUnder(group).some((id) => chosen.has(id))
}

/**
 * Depth-first, dropping anything with nothing bookable under it.
 *
 * The server prunes empty branches already, but it prunes against its own view
 * of the catalog. This prunes against *this response*: a leaf naming a service
 * the shop card did not send would otherwise render as a category you can open
 * and find empty.
 */
function toGroup(node: ShopCategoryNode, byId: Map<number, ShopService>): ServiceGroup | null {
  const children = node.children
    .map((child) => toGroup(child, byId))
    .filter((child): child is ServiceGroup => child !== null)

  // serviceIds is documented as leaf-only, but a branch that carries some is
  // still telling us something true — read it either way rather than trusting
  // isLeaf to be the only signal.
  const services = (node.serviceIds ?? [])
    .map((id) => byId.get(id))
    .filter((service): service is ShopService => service !== undefined)

  const group: ServiceGroup = {
    id: node.id,
    name: node.name,
    depth: node.depthLevel,
    services,
    children,
    totalServices: 0,
  }
  group.totalServices = countServices(group)
  return group.totalServices === 0 ? null : group
}

/**
 * The catalog as groups, or an empty array when there is nothing to group by —
 * in which case the caller renders the flat list, which the API doc calls for
 * explicitly when `categories` comes back empty.
 *
 * Every service in `services` lands somewhere. A service the tree never
 * mentions is not dropped: it joins the unfiled group alongside the ones the
 * server listed there. Losing one would make it unbookable, and the client has
 * no other route to its variants.
 */
export function buildServiceGroups(
  tree: ShopCategoryTree | null,
  services: ShopService[],
): ServiceGroup[] {
  if (!tree || tree.categories.length === 0) return []

  const byId = new Map(services.map((service) => [service.serviceId, service]))

  const groups = tree.categories
    .map((node) => toGroup(node, byId))
    .filter((group): group is ServiceGroup => group !== null)

  const filed = new Set<number>()
  const walk = (group: ServiceGroup) => {
    for (const service of group.services) filed.add(service.serviceId)
    group.children.forEach(walk)
  }
  groups.forEach(walk)

  const unfiled = services.filter((service) => !filed.has(service.serviceId))
  if (unfiled.length > 0) {
    groups.push({
      id: UNFILED_GROUP_ID,
      name: null,
      depth: 0,
      services: unfiled,
      children: [],
      totalServices: unfiled.length,
    })
  }

  return groups
}

/** One row of the expanded view: a service paired with one of its variants. */
export interface ServiceCombination {
  serviceId: number
  serviceName: string
  variant: ServiceVariant
}

/**
 * Every service × variant pair, flattened. This is the list the collapsed view
 * hides behind a disclosure per service; the toggle exists because a client who
 * knows exactly what they want should not have to open four of them.
 */
export function serviceCombinations(services: ShopService[]): ServiceCombination[] {
  return services.flatMap((service) =>
    service.variants.map((variant) => ({
      serviceId: service.serviceId,
      serviceName: service.serviceName,
      variant,
    })),
  )
}

/** A chosen variant, with the service name it needs to make sense on its own. */
export interface SelectedLine {
  variantId: number
  serviceId: number
  serviceName: string
  variantName: string
  /** How many of this variant are booked. Always at least 1. */
  quantity: number
  /** Unit figures — multiply by `quantity` for what the line costs and takes. */
  price: number
  durationMinutes: number
}

/** How many times a variant appears in the selection bag. */
function countIn(selectedIds: number[], variantId: number): number {
  let count = 0
  for (const id of selectedIds) if (id === variantId) count++
  return count
}

/**
 * What the client has chosen, in catalog order rather than the order they
 * happened to tap — a summary that reshuffles itself as you add to it is
 * harder to check than one that does not.
 *
 * A service appears once per chosen *variant*, because a service may be booked
 * more than once with different variants. A variant chosen repeatedly stays one
 * line and carries its `quantity`: three haircuts are "× 3", not three
 * identical rows the client has to count.
 *
 * `price` and `durationMinutes` stay per unit. Callers multiply — see
 * `lineTotal` — so the line can show both the unit price and the extended one.
 */
export function selectedLines(services: ShopService[], selectedIds: number[]): SelectedLine[] {
  return services.flatMap((service) =>
    service.variants
      .map((variant) => ({ variant, quantity: countIn(selectedIds, variant.variantId) }))
      .filter(({ quantity }) => quantity > 0)
      .map(({ variant, quantity }) => ({
        variantId: variant.variantId,
        serviceId: service.serviceId,
        serviceName: service.serviceName,
        variantName: variant.variantName,
        quantity,
        price: variant.price,
        durationMinutes: variant.durationMinutes,
      })),
  )
}

/** What a line actually costs and takes, quantity included. */
export function lineTotal(line: SelectedLine): { price: number; durationMinutes: number } {
  return {
    price: line.price * line.quantity,
    durationMinutes: line.durationMinutes * line.quantity,
  }
}

/**
 * How a chosen line is named wherever it is listed back to the client.
 *
 * The service name is always carried, because a variant name on its own often
 * does not say what was bought: with option sets the variant is named for the
 * combination — "Длинные + Вечерний" — and nothing in it mentions the haircut.
 * The two are only collapsed when the variant name already *is* the service
 * name, which is what a single-variant service sends, and which would otherwise
 * read as "Борода · Борода".
 *
 * Note this is for lists built from the *shop card*. An appointment's
 * `variantName` arrives already prefixed by the server ("Стрижка: Классическая")
 * and must not be prefixed twice.
 */
export function serviceLineLabel(serviceName: string, variantName: string): string {
  return variantName === serviceName ? serviceName : `${serviceName} · ${variantName}`
}

/**
 * A service with one variant is not a choice, and rendering a disclosure over
 * it only adds a tap. Its row selects directly.
 */
export function hasChoice(service: ShopService): boolean {
  return service.variants.length > 1
}

/**
 * How many bookings of this service are in the selection — counting repeats.
 *
 * The badge on a collapsed row answers "how many of this am I buying", so a
 * variant chosen three times counts three, exactly as three different variants
 * would. Counting distinct variants instead would show "1" on a row whose price
 * had just tripled.
 */
export function chosenCountOf(service: ShopService, selectedIds: number[]): number {
  const ids = new Set(service.variants.map((variant) => variant.variantId))
  return selectedIds.filter((id) => ids.has(id)).length
}
