import { getAddress, type Address } from "viem";

export type NetworkName = "mainnet" | "testnet";

/** Celo-side constants per network. Asset addresses from x402.celo.org/skill.md. */
export const CHAINS = {
  mainnet: {
    chainId: 42220,
    caip2: "eip155:42220" as const,
    rpcUrl: "https://forno.celo.org",
    facilitator: "https://api.x402.celo.org",
    explorer: "https://celoscan.io",
    // USD₮ on Celo: 6 decimals, EIP-3009. EIP-712 name is "Tether USD", not the symbol.
    usdt: getAddress("0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e"),
    usdtDomain: { name: "Tether USD", version: "1" },
  },
  testnet: {
    chainId: 11142220,
    caip2: "eip155:11142220" as const,
    rpcUrl: "https://forno.celo-sepolia.celo-testnet.org",
    facilitator: "https://api.x402.sepolia.celo.org",
    explorer: "https://celo-sepolia.blockscout.com",
    // Celo Sepolia has test USDC, not USDT. Same 6 decimals.
    usdt: getAddress("0x01C5C0122039549AD1493B8220cABEdD739BC44E"),
    usdtDomain: { name: "USDC", version: "2" },
  },
} as const;

/** ERC-8004 identity registry (same address on Celo mainnet and BNB). */
export const ERC8004_REGISTRY = getAddress("0x8004A169FB4a3325136EB29fA0ceB6D2e539a432");

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export function network(): NetworkName {
  return env("NETWORK") === "testnet" ? "testnet" : "mainnet";
}

export function chain() {
  return CHAINS[network()];
}

/** USDT has 6 decimals: "0.10" -> 100000n */
export function usdtToUnits(amount: string | number): bigint {
  const [whole, frac = ""] = String(amount).split(".");
  const padded = (frac + "000000").slice(0, 6);
  return BigInt(whole || "0") * 1_000_000n + BigInt(padded);
}

export function unitsToUsdt(units: bigint | string): string {
  const u = BigInt(units);
  const whole = u / 1_000_000n;
  const frac = (u % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export const settings = {
  attributionCode: () => env("ATTRIBUTION_CODE"),
  payTo: (): Address | undefined => {
    const v = env("PAY_TO");
    return v ? getAddress(v) : undefined;
  },
  x402ApiKey: () => env("X402_API_KEY"),
  defaultPriceUnits: () => usdtToUnits(env("DEFAULT_PRICE_USDT") ?? "0.10"),
  minPriceUnits: 10_000n, // 0.01
  maxPriceUnits: 5_000_000n, // 5.00
  refundAfterMs: () => Number(env("REFUND_AFTER_HOURS") ?? "72") * 3_600_000,
  dailyLimitPerHuman: () => Number(env("DAILY_LIMIT_PER_HUMAN") ?? "1"),
  tickSecret: () => env("AGENT_TICK_SECRET"),
  teamAddresses: (): Set<string> =>
    new Set(
      (env("TEAM_ADDRESSES") ?? "")
        .split(",")
        .map((a) => a.trim().toLowerCase())
        .filter(Boolean),
    ),
  selfTeamAgentId: () => env("SELF_TEAM_AGENT_ID"),
  kv: () => {
    const url = env("KV_REST_API_URL") ?? env("UPSTASH_REDIS_REST_URL");
    const token = env("KV_REST_API_TOKEN") ?? env("UPSTASH_REDIS_REST_TOKEN");
    return url && token ? { url, token } : undefined;
  },
  sessionCapUnits: () => usdtToUnits(env("SESSION_CAP_USDT") ?? "2"),
  sessionExpiryHours: () => Number(env("SESSION_EXPIRY_HOURS") ?? "168"),
};

/** ERC-8021 codes must match [a-z0-9_]{1,32}. */
export function assertAttributionCode(code: string | undefined): string {
  if (!code) {
    throw new Error(
      "ATTRIBUTION_CODE is not set. ERC-8021 tags cannot be added after the first transaction: set it before sending anything.",
    );
  }
  if (!/^[a-z0-9_]{1,32}$/.test(code)) {
    throw new Error(`ATTRIBUTION_CODE "${code}" must match [a-z0-9_]{1,32}`);
  }
  return code;
}
