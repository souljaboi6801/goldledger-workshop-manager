/**
 * Group flat order rows into one entry per bill (billNo + tokenNo). Multi-item
 * orders share a billNo+tokenNo; this collapses them into a single group.
 *
 * Items within each group are sorted by id ASC so `primary` (items[0]) is the
 * SAME record everywhere — matching the complete-batch save logic, which writes
 * the consolidated completion figures (finishedWeight/wastage/totalWeight/
 * orderBalance) to the lowest-id row. Secondary rows store 0 for those fields by
 * design, so completion data must always be read from `primary`, never summed.
 */
export interface OrderGroup<T> {
  key: string;
  billNo: string;
  tokenNo: number;
  primary: T;   // lowest-id record — holds the real consolidated completion data
  items: T[];   // all items in the group, sorted by id ASC
}

export function groupOrdersByBill<T extends { id: string; billNo: string; tokenNo: number }>(
  orders: T[]
): OrderGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const o of orders) {
    const key = `${o.billNo}-${o.tokenNo}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(o);
  }
  const groups: OrderGroup<T>[] = [];
  for (const [key, items] of map) {
    items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    groups.push({ key, billNo: items[0].billNo, tokenNo: items[0].tokenNo, primary: items[0], items });
  }
  return groups;
}
