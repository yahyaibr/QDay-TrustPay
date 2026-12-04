import { getAddress, isAddress, parseAbi, zeroAddress, type Abi } from "viem";

import registryAbi from "@/lib/abis/IdentityRegistry.json";
import escrowAbi from "@/lib/abis/CommerceEscrow.json";
import factoryAbi from "@/lib/abis/CommerceAccountFactory.json";
import accountAbi from "@/lib/abis/CommerceAccount.json";

export const REGISTRY = {
  address: "0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc",
  abi: registryAbi as Abi,
} as const;

export const ESCROW = {
  address: "0x14189945a10B4F41d8ca7eC8780F00A04269CcdD",
  abi: escrowAbi as Abi,
} as const;

export const TUSD8 = {
  address: "0x456569838f1d43009A91ebA4263147Afd7233483",
  abi: parseAbi([
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)",
    "function approve(address,uint256) returns (bool)",
    "function decimals() view returns (uint8)",
    "function symbol() view returns (string)"
  ]),
} as const;

const configuredFactory = process.env.NEXT_PUBLIC_COMMERCE_ACCOUNT_FACTORY ?? "";
export const COMMERCE_ACCOUNT_FACTORY = {
  address: isAddress(configuredFactory) ? getAddress(configuredFactory) : zeroAddress,
  abi: factoryAbi as Abi,
};
export const COMMERCE_ACCOUNT_ABI = accountAbi as Abi;
