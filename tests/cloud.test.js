import { test } from "node:test";
import assert from "node:assert/strict";
import { CloudSync } from "../src/cloud.js";
import { validate } from "../src/model.js";
const owner = { uid: "owner" },
  other = { uid: "other" };
const row = (id, weight = 100) =>
  validate({
    id,
    date: "2026-12-29",
    session: "Push",
    exercise: "Bench",
    set: 1,
    weight_kg: weight,
    reps: 5,
  });
const sleep = () => new Promise((r) => setTimeout(r, 15));
function fakeServer() {
  const db = new Map(),
    listeners = new Set();
  let failWrites = false;
  const snap = (uid) => ({
    metadata: { fromCache: false, hasPendingWrites: false },
    docs: [...db.values()]
      .filter((x) => x.uid === uid)
      .map((x) => ({ data: () => x.data })),
  });
  const broadcast = () => {
    for (const l of [...listeners]) queueMicrotask(() => l.next(snap(l.uid)));
  };
  return {
    fail(v) {
      failWrites = v;
    },
    sdk(initial) {
      const auth = { currentUser: initial };
      let cb;
      return {
        initializeApp: () => ({}),
        getAuth: () => auth,
        getFirestore: () => db,
        GoogleAuthProvider: class {
          setCustomParameters() {}
        },
        signInWithPopup: async () => {
          auth.currentUser = owner;
          cb(owner);
        },
        onAuthStateChanged: (_, fn) => {
          cb = fn;
          fn(auth.currentUser);
        },
        signOut: async () => {
          auth.currentUser = null;
          cb(null);
        },
        collection: (_, a, uid) => ({ uid }),
        doc: (_, a, uid, b, id) => ({ uid, id }),
        onSnapshot: (col, opts, next, error) => {
          if (col.uid !== owner.uid) {
            queueMicrotask(() => error({ code: "permission-denied" }));
            return () => {};
          }
          const l = { uid: col.uid, next };
          listeners.add(l);
          queueMicrotask(() => next(snap(col.uid)));
          return () => listeners.delete(l);
        },
        writeBatch: () => {
          const ops = [];
          return {
            set: (ref, data) => ops.push({ ref, data }),
            commit: async () => {
              if (failWrites) throw { code: "unavailable" };
              for (const { ref, data } of ops)
                db.set(`${ref.uid}/${ref.id}`, { uid: ref.uid, data });
              broadcast();
            },
          };
        },
        serverTimestamp: () => "TIME",
      };
    },
  };
}
function browser(server, guest = [], initial = owner, backing = new Map()) {
  const out = { rows: [], status: null, backing };
  const storage = {
    getItem: (k) => backing.get(k),
    setItem: (k, v) => backing.set(k, v),
    removeItem: (k) => backing.delete(k),
  };
  out.sync = new CloudSync({
    storage,
    guestRows: () => guest,
    onRows: (r) => (out.rows = r),
    onStatus: (s) => (out.status = s),
    sdkLoader: async () => server.sdk(initial),
  });
  return out;
}
test("two browser accounts receive same history and preserve edits/deletions", async () => {
  const server = fakeServer(),
    phone = browser(server, [row("phone")]),
    pc = browser(server, [row("pc")]);
  await phone.sync.start();
  await sleep();
  await pc.sync.start();
  await sleep();
  assert.deepEqual(phone.rows.map((r) => r.id).sort(), ["pc", "phone"]);
  assert.deepEqual(pc.rows.map((r) => r.id).sort(), ["pc", "phone"]);
  phone.sync.commit(
    phone.rows.map((r) => (r.id === "phone" ? row("phone", 125) : r)),
  );
  await sleep();
  assert.equal(pc.rows.find((r) => r.id === "phone").weight_kg, 125);
  pc.sync.commit(pc.rows.filter((r) => r.id !== "phone"));
  await sleep();
  assert.deepEqual(
    phone.rows.map((r) => r.id),
    ["pc"],
  );
  assert.equal(phone.status.kind, "synced");
  await pc.sync.logout();
  assert.deepEqual(
    pc.rows.map((r) => r.id),
    ["pc"],
  );
});
test("offline failure retains outbox across reload and is sent after reconnect", async () => {
  const server = fakeServer(),
    phone = browser(server);
  await phone.sync.start();
  await sleep();
  server.fail(true);
  phone.sync.commit([row("offline")]);
  await sleep();
  assert.equal(phone.status.kind, "error");
  assert.equal(phone.rows.length, 1);
  const reopened = browser(server, [], owner, phone.backing);
  await reopened.sync.start();
  await sleep();
  assert.equal(reopened.rows.length, 1);
  server.fail(false);
  reopened.sync.reconnect();
  await sleep();
  const pc = browser(server);
  await pc.sync.start();
  await sleep();
  assert.deepEqual(
    pc.rows.map((r) => r.id),
    ["offline"],
  );
});
test("connection by unauthorized account never activates or uploads guest data", async () => {
  const server = fakeServer(),
    outside = browser(server, [row("outsider")], other);
  await outside.sync.start();
  await sleep();
  assert.equal(outside.sync.active, false);
  assert.equal(outside.status.kind, "error");
  const own = browser(server);
  await own.sync.start();
  await sleep();
  assert.equal(own.rows.length, 0);
});
