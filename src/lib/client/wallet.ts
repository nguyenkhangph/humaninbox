"use client";
import { createWalletClient, custom, getAddress, type Address, type WalletClient } from "viem";
import { celo, celoSepolia } from "viem/chains";

type Eip1193 = { request(args: { method: string; params?: unknown[] }): Promise<unknown>; isMiniPay?: boolean };

declare global {
  interface Window {
    ethereum?: Eip1193;
  }
}

export const NETWORK = (process.env.NEXT_PUBLIC_NETWORK === "testnet" ? "testnet" : "mainnet") as "mainnet" | "testnet";
export const CHAIN = NETWORK === "mainnet" ? celo : celoSepolia;

export function hasWallet() {
  return typeof window !== "undefined" && !!window.ethereum;
}

export function isMiniPay() {
  return typeof window !== "undefined" && !!window.ethereum?.isMiniPay;
}

export type Connected = { address: Address; client: WalletClient };

export async function connectWallet(): Promise<Connected> {
  const eth = window.ethereum;
  if (!eth) throw new Error("No wallet found. Open this page in MiniPay, or a browser with a wallet.");
  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts?.[0]) throw new Error("Wallet did not share an account");
  const hex = `0x${CHAIN.id.toString(16)}`;
  try {
    const current = (await eth.request({ method: "eth_chainId" })) as string;
    if (current?.toLowerCase() !== hex) {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
    }
  } catch {
    await eth
      .request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: hex,
            chainName: CHAIN.name,
            nativeCurrency: CHAIN.nativeCurrency,
            rpcUrls: [CHAIN.rpcUrls.default.http[0]],
            blockExplorerUrls: [CHAIN.blockExplorers?.default.url],
          },
        ],
      })
      .catch(() => undefined);
  }
  const address = getAddress(accounts[0]);
  return { address, client: createWalletClient({ account: address, chain: CHAIN, transport: custom(eth) }) };
}

/** x402 needs { address, signTypedData }. The sender signs an EIP-3009 authorization: no gas. */
export function x402Signer(w: Connected) {
  return {
    address: w.address,
    signTypedData: (m: { domain: Record<string, unknown>; types: Record<string, unknown>; primaryType: string; message: Record<string, unknown> }) =>
      w.client.signTypedData({ account: w.address, ...(m as object) } as never),
  };
}

export async function signAuth(w: Connected, message: string) {
  const signature = await w.client.signMessage({ account: w.address, message });
  return btoa(JSON.stringify({ address: w.address, message, signature }));
}

export function short(a?: string | null, n = 4) {
  return a ? `${a.slice(0, 2 + n)}…${a.slice(-n)}` : "";
}

export function usdt(units: string | bigint) {
  const u = BigInt(units);
  const whole = u / 1_000_000n;
  const frac = (u % 1_000_000n).toString().padStart(6, "0").slice(0, 2);
  return `${whole}.${frac}`;
}

export const EXPLORER = NETWORK === "mainnet" ? "https://celoscan.io" : "https://celo-sepolia.blockscout.com";
