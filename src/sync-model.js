import { normalizeRows, uid, validate } from "./model.js";

export const emptyState = () => ({
  version: 1,
  authorized: false,
  remote: [],
  pending: [],
});
export const wrapper = (id, row) => ({
  id,
  deleted: row === null,
  row,
  op: uid(),
});
const mapRecords = (items) => new Map(items.map((item) => [item.id, item]));
export function createSyncModel({normalizeRows, validate, keyPrefix}) {
const accountKey = id => `${keyPrefix}.${id}`;
function cleanRecord(record) {
  if (
    !record ||
    typeof record.id !== "string" ||
    typeof record.op !== "string" ||
    typeof record.deleted !== "boolean"
  )
    throw new Error("Invalid synced record.");
  const row = record.deleted ? null : validate(record.row);
  if (row && row.id !== record.id)
    throw new Error("Mismatched synced record ID.");
  return { id: record.id, op: record.op, deleted: record.deleted, row };
}
function loadAccount(storage, id) {
  const encoded = storage.getItem(accountKey(id));
  if (!encoded) return emptyState();
  const raw = JSON.parse(encoded);
  if (
    raw.version !== 1 ||
    !Array.isArray(raw.remote) ||
    !Array.isArray(raw.pending)
  )
    throw new Error("Cloud cache format not recognized.");
  return {
    version: 1,
    authorized: !!raw.authorized,
    remote: raw.remote.map(cleanRecord),
    pending: raw.pending.map(cleanRecord),
  };
}
function persistAccount(storage, id, state) {
  storage.setItem(accountKey(id), JSON.stringify(state));
}
function visibleRows(state) {
  const all = mapRecords(state.remote);
  for (const op of state.pending) all.set(op.id, op);
  return [...all.values()].filter((r) => !r.deleted).map((r) => r.row);
}
// Queue only the sets actually changed; never overwrite another device's entire log.
function queueChanges(state, nextRows) {
  const before = new Map(visibleRows(state).map((r) => [r.id, r])),
    after = new Map(normalizeRows(nextRows).map((r) => [r.id, r])),
    pending = mapRecords(state.pending);
  for (const [id, row] of after) {
    if (
      !before.has(id) ||
      JSON.stringify(before.get(id)) !== JSON.stringify(row)
    )
      pending.set(id, wrapper(id, row));
  }
  for (const id of before.keys()) {
    if (!after.has(id)) pending.set(id, wrapper(id, null));
  }
  return { ...state, pending: [...pending.values()] };
}
// Tombstones stop migration from resurrecting an old deleted set.
function acceptServer(state, records, guestRows = []) {
  const remote = records.map(cleanRecord),
    known = mapRecords(remote),
    pending = mapRecords(state.pending);
  for (const row of normalizeRows(guestRows)) {
    if (!known.has(row.id) && !pending.has(row.id))
      pending.set(row.id, wrapper(row.id, row));
  }
  return { ...state, authorized: true, remote, pending: [...pending.values()] };
}
function confirmWrites(state, sent, baseline = null) {
  const pending = mapRecords(state.pending),
    remote = mapRecords(state.remote);
  for (const record of sent) {
    const observed = remote.get(record.id);
    if (
      !baseline ||
      !observed ||
      observed.op === record.op ||
      observed.op === baseline.get(record.id)
    )
      remote.set(record.id, record);
    if (pending.get(record.id)?.op === record.op) pending.delete(record.id);
  }
  return {
    ...state,
    remote: [...remote.values()],
    pending: [...pending.values()],
  };
}

return {accountKey,loadAccount,persistAccount,visibleRows,queueChanges,acceptServer,confirmWrites,emptyState};
}
export const workoutSyncModel = createSyncModel({normalizeRows,validate,keyPrefix:"ironlog.cloud.v1"});
export const {accountKey,loadAccount,persistAccount,visibleRows,queueChanges,acceptServer,confirmWrites} = workoutSyncModel;
