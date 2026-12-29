import { firebaseConfig } from "./cloud-config.js";
import { workoutSyncModel } from "./sync-model.js?v=1.3.0";

// A server-acknowledged state is required before accepting a new account. No
// credential, email whitelist, or service-account secret is shipped to the app.
export class CloudSync {
  constructor({
    storage,
    guestRows,
    onRows,
    onStatus,
    model = workoutSyncModel,
    collectionName = "sets",
    sdkLoader = () => import("./vendor/firebase.bundle.js"),
  }) {
    Object.assign(this, { storage, guestRows, onRows, onStatus, sdkLoader, model, collectionName });
    this.user = null;
    this.state = this.model.emptyState();
    this.ready = false;
    this.active = false;
    this.flushRunning = false;
    this.error = null;
    this.unsubscribe = null;
    this.generation = 0;
    this.initialSnapshot = false;
  }
  status(message, kind = "info") {
    this.onStatus({
      message,
      kind,
      ready: this.ready,
      signedIn: !!this.user,
      active: this.active,
      pending: this.state.pending.length,
    });
  }
  async start() {
    try {
      const sdk = await this.sdkLoader();
      this.sdk = sdk;
      const app = sdk.initializeApp(firebaseConfig);
      this.auth = sdk.getAuth(app);
      this.db = sdk.getFirestore(app);
      this.ready = true;
      this.status("Checking sign-in…");
      sdk.onAuthStateChanged(
        this.auth,
        (user) => this.onAuth(user),
        () =>
          this.status(
            "Sign-in unavailable. Local saving still works.",
            "error",
          ),
      );
    } catch (e) {
      this.ready = false;
      this.status("Cloud sync unavailable. Local saving still works.", "error");
    }
  }
  async login() {
    if (!this.ready || this.user) return;
    try {
      this.status("Opening Google sign-in…");
      const provider = new this.sdk.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await this.sdk.signInWithPopup(this.auth, provider);
    } catch (e) {
      this.status(
        e.code === "auth/popup-closed-by-user"
          ? "Sign-in cancelled. Local saving still works."
          : e.code === "auth/popup-blocked"
            ? "Allow the Google sign-in pop-up and try again."
            : "Google sign-in failed. Try again when online.",
        "error",
      );
    }
  }
  async logout() {
    if (!this.ready || !this.user) return;
    this.checkLogout();
    const accountId = this.user.uid;
    await this.sdk.signOut(this.auth);
    this.clearCache(accountId);
  }
  checkLogout() {
    if (!this.user) return;
    this.state = this.model.loadAccount(this.storage, this.user.uid);
    if (this.state.pending.length)
      throw new Error(
        "Unsynced changes are saved on this browser. Reconnect and wait for sync before signing out.",
      );
  }
  clearCache(accountId) {
    this.storage.removeItem?.(this.model.accountKey(accountId));
  }
  onAuth(user) {
    this.generation++;
    const gen = this.generation;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.active = false;
    this.user = user;
    this.initialSnapshot = false;
    this.flushRunning = false;
    this.error = null;
    this.state = this.model.emptyState();
    if (!user) {
      this.onRows(this.guestRows(), { active: false });
      this.status("Sign in to sync your phone and PC", "local");
      return;
    }
    try {
      this.state = this.model.loadAccount(this.storage, user.uid);
    } catch (e) {
      this.status(
        "Cloud cache could not be opened. Existing data kept.",
        "error",
      );
      return;
    }
    if (this.state.authorized) {
      this.active = true;
      this.onRows(this.model.visibleRows(this.state), { active: true });
    }
    this.status("Connecting to your private history…");
    const col = this.sdk.collection(this.db, "users", user.uid, this.collectionName);
    this.unsubscribe = this.sdk.onSnapshot(
      col,
      { includeMetadataChanges: true },
      (snap) => {
        if (
          gen !== this.generation ||
          snap.metadata.fromCache ||
          snap.metadata.hasPendingWrites
        )
          return;
        try {
          const latest = this.model.loadAccount(this.storage, user.uid);
          this.state = this.model.acceptServer(
            latest,
            snap.docs.map((d) => d.data()),
            this.initialSnapshot ? [] : this.guestRows(),
          );
          this.model.persistAccount(this.storage, user.uid, this.state);
          this.initialSnapshot = true;
          this.active = true;
          this.error = null;
          this.onRows(this.model.visibleRows(this.state), { active: true });
          this.reportSync();
          this.flush(gen);
        } catch (e) {
          this.status(
            "Sync paused. Your saved data is still on this device.",
            "error",
          );
        }
      },
      (e) => {
        if (gen !== this.generation) return;
        this.error = e;
        this.active = this.state.authorized;
        this.status(
          e.code === "permission-denied"
            ? "This Google account is not authorized for Ironlog. Sign out and use your own account."
            : "Cloud connection failed. Local changes are preserved.",
          "error",
        );
      },
    );
  }
  reportSync() {
    if (!this.active || this.error) return;
    if (this.state.pending.length)
      this.status(
        `Sync pending · ${this.state.pending.length} change${this.state.pending.length === 1 ? "" : "s"} saved locally`,
        "pending",
      );
    else if (
      this.initialSnapshot &&
      (typeof navigator === "undefined" || navigator.onLine !== false)
    )
      this.status("✓ Synced across your devices", "synced");
    else this.status("Offline · showing your saved history", "pending");
  }
  currentRows() {
    if (!this.active || !this.user) return this.guestRows();
    this.state = this.model.loadAccount(this.storage, this.user.uid);
    return this.model.visibleRows(this.state);
  }
  commit(next) {
    if (!this.active || !this.user) return false;
    const latest = this.model.loadAccount(this.storage, this.user.uid);
    this.state = this.model.queueChanges(latest, next);
    this.model.persistAccount(this.storage, this.user.uid, this.state);
    this.onRows(this.model.visibleRows(this.state), { active: true });
    this.reportSync();
    this.flush(this.generation);
    return true;
  }
  refreshFromStorage(event) {
    if (this.active && this.user && event.key === this.model.accountKey(this.user.uid)) {
      try {
        this.state = this.model.loadAccount(this.storage, this.user.uid);
        this.onRows(this.model.visibleRows(this.state), { active: true });
        this.reportSync();
        this.flush(this.generation);
      } catch (e) {
        this.status("Could not reload synced cache.", "error");
      }
    }
  }
  async flush(gen) {
    if (
      gen !== this.generation ||
      !this.active ||
      !this.user ||
      !this.initialSnapshot ||
      this.flushRunning ||
      this.error
    )
      return;
    this.flushRunning = true;
    const user = this.user;
    try {
      while (gen === this.generation) {
        let latest = this.model.loadAccount(this.storage, user.uid);
        const sent = latest.pending.slice(0, 100);
        if (!sent.length) break;
        const baseline = new Map(
          latest.remote.map((record) => [record.id, record.op]),
        );
        const batch = this.sdk.writeBatch(this.db);
        for (const item of sent) {
          const ref = this.sdk.doc(
            this.db,
            "users",
            user.uid,
            this.collectionName,
            encodeURIComponent(item.id),
          );
          batch.set(ref, { ...item, updatedAt: this.sdk.serverTimestamp() });
        }
        await batch.commit();
        if (gen !== this.generation) return;
        latest = this.model.loadAccount(this.storage, user.uid);
        this.state = this.model.confirmWrites(latest, sent, baseline);
        this.model.persistAccount(this.storage, user.uid, this.state);
        this.onRows(this.model.visibleRows(this.state), { active: true });
        this.reportSync();
      }
    } catch (e) {
      if (gen === this.generation) {
        this.error = e;
        this.status(
          e.code === "permission-denied"
            ? "Sync denied. Local changes are preserved; sign in using the authorized account."
            : "Cloud sync paused. Changes remain saved locally.",
          "error",
        );
      }
    } finally {
      if (gen === this.generation) {
        this.flushRunning = false;
        this.reportSync();
      }
    }
  }
  reconnect() {
    if (!this.user) return;
    if (this.error) {
      this.onAuth(this.user);
      return;
    }
    this.flush(this.generation);
    this.reportSync();
  }
}
