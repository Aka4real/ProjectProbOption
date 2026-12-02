import {
  type AccountChangeCallback,
  type Commitment,
  Connection,
  type PublicKey,
  type SendOptions,
} from "@solana/web3.js";

export type RpcProviderName = "orbitflare" | "helius" | "fallback";

export interface RpcFailoverConfig {
  /** Primary read/WS endpoint (OrbitFlare 7-day plan, Dec 2-8). Optional. */
  orbitflareRpcUrl?: string;
  orbitflareWsUrl?: string;
  /** Primary staked tx send & Dec 9-15 failover endpoint (Helius Developer Plan). */
  heliusRpcUrl?: string;
  heliusWsUrl?: string;
  /** Last-resort public RPC URL (e.g. https://api.devnet.solana.com). */
  fallbackRpcUrl?: string;
  fallbackWsUrl?: string;
  commitment?: Commitment;
  /** Consecutive errors on OrbitFlare before tripping to Helius (default: 2). */
  consecutiveErrorThreshold?: number;
  /** Cooldown before probing OrbitFlare again after transient errors (default: 60s). */
  cooldownMs?: number;
  /** Injectable clock for deterministic unit testing. */
  nowMs?: () => number;
  /** Optional custom Connection factory for unit tests. */
  connectionFactory?: (rpcUrl: string, wsUrl: string | undefined, commitment: Commitment) => Connection;
}

export interface RpcFailoverStatus {
  activeReadProvider: RpcProviderName;
  sendProvider: RpcProviderName;
  consecutiveErrors: number;
  tripped: boolean;
  stickyTripped: boolean;
  trippedAtMs: number | null;
  lastError: string | null;
}

export interface FailoverSubscription {
  unsubscribe(): Promise<void>;
  getProvider(): RpcProviderName;
  /** Exposed for health monitors / tests to force failover on WS drop. */
  reportError(err: unknown): void;
}

function defaultConnectionFactory(
  rpcUrl: string,
  wsUrl: string | undefined,
  commitment: Commitment,
): Connection {
  return new Connection(rpcUrl, {
    commitment,
    wsEndpoint: wsUrl,
  });
}

/** Detects HTTP 429 rate-limit or 401/403 expired-plan responses in RPC error messages/objects. */
export function classifyRpcError(err: unknown): {
  isRateLimit: boolean;
  isAuthExpired: boolean;
  message: string;
} {
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: unknown }).status)
      : typeof err === "object" && err !== null && "statusCode" in err
        ? Number((err as { statusCode?: unknown }).statusCode)
        : NaN;

  const message = err instanceof Error ? err.message : String(err);
  const isRateLimit =
    status === 429 || /\b429\b|too many requests|rate.?limit/i.test(message);
  const isAuthExpired =
    status === 401 ||
    status === 403 ||
    /\b401\b|\b403\b|unauthorized|forbidden|api key.*(invalid|expired)|plan expired/i.test(message);

  return { isRateLimit, isAuthExpired, message };
}

/**
 * Dual-RPC Failover Manager:
 * - Reads & WebSocket subscriptions prefer OrbitFlare when configured & healthy.
 * - Staked transaction submission ALWAYS targets Helius when configured.
 * - Automatically fails over reads & WS to Helius after 2 consecutive errors OR immediately
 *   on HTTP 429 / 401 / 403 (preventing downtime when OrbitFlare's 7-day plan expires).
 */
export class RpcFailoverManager {
  private readonly orbitflareConn: Connection | null;
  private readonly heliusConn: Connection | null;
  private readonly fallbackConn: Connection | null;
  private readonly commitment: Commitment;
  private readonly errorThreshold: number;
  private readonly cooldownMs: number;
  private readonly nowMs: () => number;

  private consecutiveErrors = 0;
  private tripped = false;
  private stickyTripped = false;
  private trippedAtMs: number | null = null;
  private lastError: string | null = null;

  constructor(config: RpcFailoverConfig) {
    this.commitment = config.commitment ?? "confirmed";
    this.errorThreshold = config.consecutiveErrorThreshold ?? 2;
    this.cooldownMs = config.cooldownMs ?? 60_000;
    this.nowMs = config.nowMs ?? (() => Date.now());
    const factory = config.connectionFactory ?? defaultConnectionFactory;

    this.orbitflareConn = config.orbitflareRpcUrl
      ? factory(config.orbitflareRpcUrl, config.orbitflareWsUrl, this.commitment)
      : null;
    this.heliusConn = config.heliusRpcUrl
      ? factory(config.heliusRpcUrl, config.heliusWsUrl, this.commitment)
      : null;
    this.fallbackConn = config.fallbackRpcUrl
      ? factory(config.fallbackRpcUrl, config.fallbackWsUrl, this.commitment)
      : null;

    if (!this.orbitflareConn && !this.heliusConn && !this.fallbackConn) {
      throw new Error(
        "RpcFailoverManager requires at least one of orbitflareRpcUrl, heliusRpcUrl, or fallbackRpcUrl",
      );
    }
  }

  private getBackupConnection(): { provider: RpcProviderName; connection: Connection } | null {
    if (this.heliusConn) return { provider: "helius", connection: this.heliusConn };
    if (this.fallbackConn) return { provider: "fallback", connection: this.fallbackConn };
    return null;
  }

  private isOrbitflareAvailable(): boolean {
    if (!this.orbitflareConn) return false;
    if (this.stickyTripped) return false;
    if (!this.tripped) return true;
    // Allow half-open recovery probe after cooldown expires
    if (this.trippedAtMs !== null && this.nowMs() - this.trippedAtMs >= this.cooldownMs) {
      return true;
    }
    return false;
  }

  public getActiveReadProvider(): RpcProviderName {
    if (this.isOrbitflareAvailable()) return "orbitflare";
    if (this.heliusConn) return "helius";
    if (this.fallbackConn) return "fallback";
    return "orbitflare";
  }

  public getReadConnection(): Connection {
    const active = this.getActiveReadProvider();
    if (active === "orbitflare" && this.orbitflareConn) return this.orbitflareConn;
    if (active === "helius" && this.heliusConn) return this.heliusConn;
    if (this.fallbackConn) return this.fallbackConn;
    return (this.heliusConn ?? this.orbitflareConn)!;
  }

  /** Always prefers Helius Developer Plan staked endpoint for transaction submission. */
  public getSendConnection(): Connection {
    if (this.heliusConn) return this.heliusConn;
    if (this.orbitflareConn) return this.orbitflareConn;
    return this.fallbackConn!;
  }

  public getSendProvider(): RpcProviderName {
    if (this.heliusConn) return "helius";
    if (this.orbitflareConn) return "orbitflare";
    return "fallback";
  }

  public getStatus(): RpcFailoverStatus {
    return {
      activeReadProvider: this.getActiveReadProvider(),
      sendProvider: this.getSendProvider(),
      consecutiveErrors: this.consecutiveErrors,
      tripped: this.tripped,
      stickyTripped: this.stickyTripped,
      trippedAtMs: this.trippedAtMs,
      lastError: this.lastError,
    };
  }

  /** Records a failure on the primary (OrbitFlare) connection and evaluates the circuit breaker. */
  public recordPrimaryFailure(err: unknown): boolean {
    const info = classifyRpcError(err);
    this.lastError = info.message;
    this.consecutiveErrors += 1;

    if (info.isAuthExpired) {
      this.tripped = true;
      this.stickyTripped = true;
      this.trippedAtMs = this.nowMs();
      return true;
    }

    if (info.isRateLimit || this.consecutiveErrors >= this.errorThreshold) {
      this.tripped = true;
      this.trippedAtMs = this.nowMs();
      return true;
    }

    return false;
  }

  public recordPrimarySuccess(): void {
    this.consecutiveErrors = 0;
    if (!this.stickyTripped) {
      this.tripped = false;
      this.trippedAtMs = null;
    }
  }

  /** Manually reset circuit breaker state (e.g. after rotating an expired OrbitFlare key). */
  public resetFailover(): void {
    this.consecutiveErrors = 0;
    this.tripped = false;
    this.stickyTripped = false;
    this.trippedAtMs = null;
    this.lastError = null;
  }

  /**
   * Executes a read call using the active read connection (OrbitFlare primary),
   * automatically failing over to Helius on 429/401 or 2 consecutive errors.
   */
  public async withReadFailover<T>(fn: (connection: Connection) => Promise<T>): Promise<T> {
    const provider = this.getActiveReadProvider();
    const conn = this.getReadConnection();

    try {
      const result = await fn(conn);
      if (provider === "orbitflare") {
        this.recordPrimarySuccess();
      }
      return result;
    } catch (err) {
      if (provider === "orbitflare") {
        const trippedNow = this.recordPrimaryFailure(err);
        const backup = this.getBackupConnection();
        if (backup && (trippedNow || this.tripped)) {
          return fn(backup.connection);
        }
      } else if (provider === "helius" && this.fallbackConn) {
        return fn(this.fallbackConn);
      }
      throw err;
    }
  }

  /**
   * Sends a signed serialized transaction via Helius staked send,
   * falling back cleanly if Helius is unavailable.
   */
  public async sendRawTransactionStaked(
    rawTransaction: Buffer | Uint8Array,
    options?: SendOptions,
  ): Promise<string> {
    const sendOpts: SendOptions = {
      skipPreflight: false,
      preflightCommitment: this.commitment,
      maxRetries: 3,
      ...options,
    };

    const primarySend = this.getSendConnection();
    try {
      return await primarySend.sendRawTransaction(rawTransaction, sendOpts);
    } catch (err) {
      const secondary =
        primarySend === this.heliusConn
          ? (this.orbitflareConn ?? this.fallbackConn)
          : this.fallbackConn;
      if (secondary && secondary !== primarySend) {
        return secondary.sendRawTransaction(rawTransaction, sendOpts);
      }
      throw err;
    }
  }

  /**
   * Subscribes to account changes on the active read WS provider and transparently
   * rebinds to Helius WS if OrbitFlare hits errors/disconnects.
   */
  public subscribeAccountWithFailover(
    pubkey: PublicKey,
    callback: AccountChangeCallback,
    commitment: Commitment = this.commitment,
  ): FailoverSubscription {
    let activeProvider = this.getActiveReadProvider();
    let activeConn = this.getReadConnection();
    let subId = activeConn.onAccountChange(pubkey, callback, commitment);

    const rebindToBackup = () => {
      const backup = this.getBackupConnection();
      if (!backup || backup.provider === activeProvider) return;
      const prevConn = activeConn;
      const prevSubId = subId;
      void prevConn.removeAccountChangeListener(prevSubId).catch(() => {});
      activeProvider = backup.provider;
      activeConn = backup.connection;
      subId = activeConn.onAccountChange(pubkey, callback, commitment);
    };

    return {
      async unsubscribe() {
        await activeConn.removeAccountChangeListener(subId);
      },
      getProvider() {
        return activeProvider;
      },
      reportError: (err: unknown) => {
        if (activeProvider === "orbitflare") {
          const trippedNow = this.recordPrimaryFailure(err);
          if (trippedNow) {
            rebindToBackup();
          }
        }
      },
    };
  }
}

/** Builds an `RpcFailoverManager` from environment variables matching `.env.example`. */
export function createRpcFailoverFromEnv(
  env: Record<string, string | undefined> = process.env,
  cluster: "devnet" | "mainnet-beta" = (env.CLUSTER as "devnet" | "mainnet-beta") ?? "devnet",
): RpcFailoverManager {
  if (cluster === "devnet") {
    return new RpcFailoverManager({
      orbitflareRpcUrl: env.ORBITFLARE_DEVNET_RPC_URL || undefined,
      orbitflareWsUrl: env.ORBITFLARE_DEVNET_WS_URL || undefined,
      heliusRpcUrl: env.HELIUS_DEVNET_RPC_URL || undefined,
      heliusWsUrl: env.HELIUS_DEVNET_WS_URL || undefined,
      fallbackRpcUrl: env.NEXT_PUBLIC_PUBLIC_RPC_URL || "https://api.devnet.solana.com",
    });
  }

  return new RpcFailoverManager({
    orbitflareRpcUrl: env.ORBITFLARE_RPC_URL || undefined,
    orbitflareWsUrl: env.ORBITFLARE_WS_URL || undefined,
    heliusRpcUrl: env.HELIUS_RPC_URL || undefined,
    heliusWsUrl: env.HELIUS_WS_URL || undefined,
    fallbackRpcUrl: "https://api.mainnet-beta.solana.com",
  });
}
