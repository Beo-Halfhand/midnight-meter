/**
 * Masks secrets in everything this process writes to stdout and stderr.
 * Library log lines bypass a script's own logging: polkadot's RPC-CORE and API-WS loggers print
 * "disconnected from wss://…?project_id=…" straight to console.error from the wallet SDK's WsProvider.
 * It also writes out control characters (all but line breaks and tabs), so nothing a library repeats from a node, an indexer or a contract
 * can clear the screen or move the cursor.
 * Import it FIRST, before anything that can log. Public addresses are not masked; they are meant to be printed.
 */
const PATTERNS = [
  [/project_id(=|%3D)[^&\s"'<>:,;)]+/gi, "project_id$1***"],
  [/night(preprod|preview|mainnet)[A-Za-z0-9]{32}/g, "night$1****"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "uuid-***"],
];
const CONTROL = [/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`];
export const redact = (s) => [...PATTERNS, CONTROL].reduce((t, [re, to]) => t.replace(re, to), String(s));
/** One line to the screen with nothing masked, only made harmless: for words somebody has to read in full before paying. */
const out = process.stdout.write.bind(process.stdout);
export const show = (s, done) => out(String(s).replace(...CONTROL) + "\n", done);

for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream);
  stream.write = (chunk, ...rest) => write(typeof chunk === "string" || Buffer.isBuffer(chunk) ? redact(chunk.toString()) : chunk, ...rest);
}
