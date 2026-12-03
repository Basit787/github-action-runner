// Helper scripts copied into the sandbox. They run with the sandbox's own Node, so secret values
// are only ever read from the environment there and never written into a plan file.

// timestamps every output line, masks secret values, appends to the run log
export const MASK_JS = `const fs = require("fs");
const out = process.argv[2];
const secrets = Object.entries(process.env)
  .filter(([k, v]) => k.startsWith("WR_S_") && v)
  .flatMap(([, v]) => [v, ...v.split(/\\r?\\n/).filter((x) => x.trim().length >= 4)])
  .sort((a, b) => b.length - a.length);
const mask = (line) => secrets.reduce((l, s) => l.split(s).join("***"), line);
let buf = "";
function flush() {
  const parts = buf.split("\\n");
  buf = parts.pop();
  if (!parts.length) return;
  fs.appendFileSync(out, parts.map((l) => new Date().toISOString() + " " + mask(l.replace(/\\r$/, ""))).join("\\n") + "\\n");
}
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { buf += d; flush(); });
process.stdin.on("end", () => { if (buf) { buf += "\\n"; flush(); } });
`;

// writes a step's script with its secret placeholders filled from the environment
export const FILL_JS = `const fs = require("fs");
const [, , src, dst] = process.argv;
const text = fs.readFileSync(src, "utf8").replace(/__WR_S_(\\d+)__/g, (_, n) => process.env["WR_S_" + n] ?? "");
fs.writeFileSync(dst, text, { mode: 0o700 });
`;

// turns a step's $GITHUB_ENV file (NAME=value and NAME<<EOF blocks) into export lines
export const ENV_JS = `const fs = require("fs");
let text = "";
try { text = fs.readFileSync(process.argv[2], "utf8"); } catch {}
const lines = text.split(/\\r?\\n/);
const q = (v) => "'" + v.replace(/'/g, "'\\\\''") + "'";
const ok = (n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n);
const out = [];
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (!line) continue;
  const heredoc = /^([^=<]+)<<(.+)$/.exec(line);
  if (heredoc) {
    const values = [];
    for (i++; i < lines.length && lines[i] !== heredoc[2]; i++) values.push(lines[i]);
    if (ok(heredoc[1])) out.push("export " + heredoc[1] + "=" + q(values.join("\\n")));
    continue;
  }
  const eq = line.indexOf("=");
  if (eq > 0 && ok(line.slice(0, eq))) out.push("export " + line.slice(0, eq) + "=" + q(line.slice(eq + 1)));
}
process.stdout.write(out.join("\\n") + "\\n");
`;
