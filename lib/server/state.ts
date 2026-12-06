import { resetAdminTokenWarning } from "./adminAuth";
import { envInt } from "./env";
import { createLiveBrake, type LiveBrake } from "./liveBrake";
import { createLoginBrake, type LoginBrake } from "./loginBrake";
import { OpenBrake } from "./openBrake";
import {
  RUN_REQUESTS_PER_WINDOW,
  RUN_REQUESTS_WINDOW_MS,
  RequestBrake,
  SHARE_REQUESTS_PER_WINDOW,
  SHARE_REQUESTS_WINDOW_MS,
} from "./requestBrake";
import { createShareBrake, type ShareBrake } from "./shareBrake";
import { createShareSigner, type ShareSigner } from "./shareSigner";
import { createShareStore, type ShareStore } from "./shareStore";
import { FallbackRunStore, MemoryRunStore, createRunStore, type RunStore } from "./runStore";

// Everything the server remembers between requests, in one place. It hangs off globalThis so that
// development hot reloads don't wipe it. Each serverless instance has its own copy.

type ServerState = {
  startedAt: number;
  runLog: RunStore;
  liveLimiter: LiveBrake;
  /** Admin sign-in tries per address. Shared through the database when one is connected. */
  loginLimiter: LoginBrake;
  /** Hosted app links: where the apps are kept and how often links may be made. */
  shares: ShareStore;
  shareBrake: ShareBrake;
  /** Opens of hosted links per address, in this instance's memory on purpose (see lib/server/openBrake.ts). */
  openBrake: OpenBrake;
  /** Typed-idea run requests and link requests per address, counted in memory before the database is asked (lib/server/requestBrake.ts). */
  runRequests: RequestBrake;
  shareRequests: RequestBrake;
  shareSigner: ShareSigner;
  /**
   * The admin kill switch when there is no database: this instance's memory, read and written through
   * `liveLimiter`. With a database the pause is kept there instead (see lib/server/liveBrake.ts) and this stays false.
   */
  admin: { livePaused: boolean };
};

const g = globalThis as typeof globalThis & { __foundry?: ServerState };

/** Memory alone stays as is; a database gets the memory fallback around it. */
function openRunLog(): RunStore {
  const store = createRunStore();
  return store instanceof MemoryRunStore ? store : new FallbackRunStore(store);
}

export function serverState(): ServerState {
  if (g.__foundry) return g.__foundry;
  const admin = { livePaused: false };
  g.__foundry = {
    startedAt: Date.now(),
    runLog: openRunLog(),
    liveLimiter: createLiveBrake(
      {
        // A live run with tools costs roughly 20 cents, so these keep a bad day to a couple of dollars.
        perHour: envInt("FOUNDRY_LIVE_PER_HOUR", 2),
        // People on one Wi-Fi share an address; each browser gets its own perHour, up to this many for the network.
        perNetworkHour: envInt("FOUNDRY_LIVE_PER_NETWORK_HOUR", 6),
        perDay: envInt("FOUNDRY_LIVE_PER_DAY", 12),
      },
      process.env,
      admin,
    ),
    loginLimiter: createLoginBrake(),
    shares: createShareStore(),
    openBrake: new OpenBrake(),
    runRequests: new RequestBrake(RUN_REQUESTS_PER_WINDOW, RUN_REQUESTS_WINDOW_MS),
    shareRequests: new RequestBrake(SHARE_REQUESTS_PER_WINDOW, SHARE_REQUESTS_WINDOW_MS),
    shareSigner: createShareSigner(),
    // Links last up to SHARE_MAX_SECONDS, so the day total (not a separate cap) is what bounds how many exist at once.
    shareBrake: createShareBrake({
      perHour: envInt("FOUNDRY_SHARE_PER_HOUR", 5),
      perDay: envInt("FOUNDRY_SHARE_PER_DAY", 40),
    }),
    admin,
  };
  return g.__foundry;
}

/** Test helper: forget everything. */
export function resetServerState(): void {
  delete g.__foundry;
  resetAdminTokenWarning();
}
