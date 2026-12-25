#!/usr/bin/env node
// Makes the THROWAWAY wallet, once: keys/wallet-seed (32 random bytes, mode 600, never overwritten, never printed). Prints only the
// public address, and keeps it in state/address.json.
import { writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { newSeed, address, SDIR } from './wallet.mjs'; import { NETWORK } from './net.mjs';
const made = newSeed(), a = await address(); if (!a.startsWith(`mn_addr_${NETWORK}1`)) throw new Error('the address came out in an unexpected form');
writeFileSync(join(SDIR, 'address.json'), JSON.stringify({ network: NETWORK, unshielded: a }, null, 1) + '\n'); console.log(made ? 'made keys/wallet-seed (mode 600, not shown)' : 'keys/wallet-seed was there already; not touched'); console.log(`address: ${a}`);
process.exit(0);
