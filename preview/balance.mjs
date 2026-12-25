#!/usr/bin/env node
// Syncs the throwaway wallet and prints what it holds. Reads only; sends nothing.
import { openWallet, address, balancesLine } from './wallet.mjs'; import { plain } from './lib/client.mjs';
const w = await openWallet((m) => console.log(`[${new Date().toISOString().slice(11, 19)}Z] ${plain(m)}`)); console.log(`${await address()} · ${balancesLine(await w.latest())}`); await w.close(); process.exit(0);
