import { test } from "node:test";
import assert from "node:assert/strict";
import { CloudSync } from "../src/cloud.js";
import { createSyncModel } from "../src/sync-model.js";
import { validateSleep, normalizeSleepRows } from "../src/sleep-model.js";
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
  const snap = (uid, collection) => ({
    metadata: { fromCache: false, hasPendingWrites: false },
    docs: [...db.values()]
      .filter((x) => x.uid === uid && x.collection === collection)
      .map((x) => ({ data: () => x.data })),
  });
  const broadcast = () => {
    for (const l of [...listeners]) queueMicrotask(() => l.next(snap(l.uid,l.collection)));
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
        collection: (_, a, uid, collection) => ({ uid, collection }),
        doc: (_, a, uid, collection, id) => ({ uid, id, collection }),
        onSnapshot: (col, opts, next, error) => {
          if (col.uid !== owner.uid) {
            queueMicrotask(() => error({ code: "permission-denied" }));
            return () => {};
          }
          const l = { uid: col.uid, collection: col.collection, next };
          listeners.add(l);
          queueMicrotask(() => next(snap(col.uid,col.collection)));
          return () => listeners.delete(l);
        },
        writeBatch: () => {
          const ops = [];
          return {
            set: (ref, data) => ops.push({ ref, data }),
            commit: async () => {
              if (failWrites) throw { code: "unavailable" };
              for (const { ref, data } of ops)
                db.set(`${ref.uid}/${ref.collection}/${ref.id}`, { uid: ref.uid, collection:ref.collection, data });
              broadcast();
            },
          };
        },
        serverTimestamp: () => "TIME",
      };
    },
  };
}
function browser(server, guest = [], initial = owner, backing = new Map(), options = {}) {
  const out = { rows: [], status: null, backing };
  const storage = {
    getItem: (k) => backing.get(k),
    setItem: (k, v) => backing.set(k, v),
    removeItem: (k) => backing.delete(k),
  };
  out.sync = new CloudSync({
    storage,
    ...options,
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

test("sleep collection syncs edit and tombstone separately from workouts", async () => {
  const options = {collectionName:"sleep",model:createSyncModel({normalizeRows:normalizeSleepRows,validate:validateSleep,keyPrefix:"ironlog.sleep.cloud.v1"})};
  const server=fakeServer(), phone=browser(server,[],owner,new Map(),options),
    pc=browser(server,[],owner,new Map(),options), training=browser(server);
  await phone.sync.start();await pc.sync.start();await training.sync.start();await sleep();
  const entry=validateSleep({date:"2026-12-29",bedtime:"23:00",wakeTime:"07:30",quality:4,notes:""});
  phone.sync.commit([entry]);await sleep();assert.deepEqual(pc.rows,[entry]);assert.equal(training.rows.length,0);
  pc.sync.commit([validateSleep({...entry,quality:5})]);await sleep();assert.equal(phone.rows[0].quality,5);
  phone.sync.commit([]);await sleep();assert.equal(pc.rows.length,0);
  assert.equal(phone.status.kind,"synced");
});

test("whole-workout deletion syncs every set tombstone and keeps other workouts and sleep", async () => {
  const {removeWorkout,sessionKey}=await import("../src/model.js");
  const server=fakeServer(), phone=browser(server), pc=browser(server);
  const a=row("set-a"), b={...row("set-b"),exercise:"Fly"}, c={...row("set-c"),session:"Legs"};
  const opts={collectionName:"sleep",model:createSyncModel({normalizeRows:normalizeSleepRows,validate:validateSleep,keyPrefix:"ironlog.sleep.cloud.v1"})};
  const sleeping=browser(server,[],owner,new Map(),opts);
  await sleeping.sync.start();await sleep();
  const entry=validateSleep({date:"2026-12-29",bedtime:"23:00",wakeTime:"07:30",quality:4,notes:""});
  sleeping.sync.commit([entry]);await sleep();
  await phone.sync.start();await pc.sync.start();await sleep();
  phone.sync.commit([a,b,c]);await sleep();assert.equal(pc.rows.length,3);
  pc.sync.commit(removeWorkout(pc.rows,sessionKey(a)));await sleep();
  assert.deepEqual(phone.rows.map(r=>r.id),["set-c"]);
  assert.deepEqual(pc.rows.map(r=>r.id),["set-c"]);
  assert.deepEqual(sleeping.rows,[entry]);
  assert.equal(phone.status.kind,"synced");
});

import {validateTemplate, normalizeTemplates, fromWorkout, templateDraft} from "../src/templates.js";
test("templates sync independently, with fresh draft ids and ordered sets",async()=>{
  const server=fakeServer();
  const opts={collectionName:"templates",model:createSyncModel({
    normalizeRows:normalizeTemplates,validate:validateTemplate,keyPrefix:"ironlog.templates.cloud.v1"
  })};
  const a=browser(server,[],owner,new Map(),opts),b=browser(server,[],owner,new Map(),opts);
  const workouts=browser(server), outsider=browser(server,[],other,new Map(),opts);
  for(const client of [a,b,workouts,outsider]) await client.sync.start();
  await sleep();
  const sets=[{...row("second",80),set:2,notes:"private",rpe:8},row("first",70)];
  const t=fromWorkout(sets,"Test");
  a.sync.commit([t]);await sleep();
  assert.deepEqual(b.rows,[t]);
  assert.equal(outsider.sync.active,false);
  assert.equal(outsider.rows.length,0);
  const draft=templateDraft(b.rows[0]);
  assert.deepEqual(draft.exercises[0].sets.map(s=>s.weight_kg),["70","80"]);
  assert.equal(draft.exercises[0].notes,"");
  assert.equal(draft.exercises[0].sets[1].rpe,"");
  assert.notEqual(draft.exercises[0].sets[0].id,templateDraft(t).exercises[0].sets[0].id);
  b.sync.commit([{...t,name:"Renamed"}]);await sleep();
  assert.equal(a.rows[0].name,"Renamed");
  assert.equal(workouts.rows.length,0);
  assert.throws(()=>fromWorkout(sets," "));
});
