// A small evaluator for GitHub Actions `${{ }}` expressions: literals, contexts, operators and the
// common functions. Anything it cannot know locally (step outputs, hashFiles) evaluates to ''.

export type Status = { success: boolean; failure: boolean };
export type Context = Record<string, unknown>;

type Token =
  | { t: "str"; v: string }
  | { t: "num"; v: number }
  | { t: "id"; v: string }
  | { t: "op"; v: string };

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === "'") {
      let value = "";
      i++;
      while (i < src.length) {
        if (src[i] === "'" && src[i + 1] === "'") {
          value += "'";
          i += 2;
        } else if (src[i] === "'") {
          break;
        } else {
          value += src[i++];
        }
      }
      i++;
      tokens.push({ t: "str", v: value });
    } else if (
      /[0-9]/.test(c) ||
      (c === "-" && /[0-9]/.test(src[i + 1] ?? ""))
    ) {
      const match = /^-?(0x[0-9a-f]+|[0-9]*\.?[0-9]+(e[+-]?[0-9]+)?)/i.exec(
        src.slice(i),
      );
      const text = match?.[0] ?? c;
      tokens.push({ t: "num", v: Number(text) });
      i += text.length;
    } else if (/[A-Za-z_]/.test(c)) {
      const match = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(src.slice(i));
      const text = match?.[0] ?? c;
      tokens.push({ t: "id", v: text });
      i += text.length;
    } else {
      const two = src.slice(i, i + 2);
      if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) {
        tokens.push({ t: "op", v: two });
        i += 2;
      } else {
        tokens.push({ t: "op", v: c });
        i++;
      }
    }
  }
  return tokens;
}

const truthy = (v: unknown) =>
  !(
    v === false ||
    v === 0 ||
    v === "" ||
    v === null ||
    v === undefined ||
    Number.isNaN(v)
  );

const toNumber = (v: unknown): number => {
  if (v === null || v === undefined || v === false) return 0;
  if (v === true) return 1;
  if (typeof v === "number") return v;
  if (typeof v === "string") return v.trim() === "" ? 0 : Number(v);
  return Number.NaN;
};

const str = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
};

// GitHub compares strings case-insensitively and coerces mixed types to numbers
function compare(a: unknown, b: unknown): number {
  if (typeof a === "string" && typeof b === "string") {
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x === y ? 0 : x < y ? -1 : 1;
  }
  const x = toNumber(a);
  const y = toNumber(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
  return x === y ? 0 : x < y ? -1 : 1;
}

function get(value: unknown, key: string): unknown {
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (key in record) return record[key];
    const match = Object.keys(record).find(
      (k) => k.toLowerCase() === key.toLowerCase(),
    );
    return match ? record[match] : undefined;
  }
  return undefined;
}

class Parser {
  private i = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly ctx: Context,
    private readonly status: Status,
  ) {}

  parse(): unknown {
    const value = this.or();
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private isOp(v: string): boolean {
    const t = this.peek();
    return t?.t === "op" && t.v === v;
  }

  private or(): unknown {
    let left = this.and();
    while (this.isOp("||")) {
      this.i++;
      const right = this.and();
      left = truthy(left) ? left : right;
    }
    return left;
  }

  private and(): unknown {
    let left = this.equality();
    while (this.isOp("&&")) {
      this.i++;
      const right = this.equality();
      left = truthy(left) ? right : left;
    }
    return left;
  }

  private equality(): unknown {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (t?.t !== "op" || !["==", "!=", "<", ">", "<=", ">="].includes(t.v))
        return left;
      this.i++;
      const right = this.unary();
      const c = compare(left, right);
      left =
        t.v === "=="
          ? c === 0
          : t.v === "!="
            ? c !== 0
            : t.v === "<"
              ? c < 0
              : t.v === ">"
                ? c > 0
                : t.v === "<="
                  ? c <= 0
                  : c >= 0;
    }
  }

  private unary(): unknown {
    if (this.isOp("!")) {
      this.i++;
      return !truthy(this.unary());
    }
    return this.member(this.primary());
  }

  private member(value: unknown): unknown {
    let current = value;
    for (;;) {
      if (this.isOp(".")) {
        this.i++;
        const t = this.tokens[this.i++];
        if (t?.t === "op" && t.v === "*") {
          current =
            current && typeof current === "object"
              ? Object.values(current)
              : [];
        } else {
          current = get(current, t ? String(t.v) : "");
        }
      } else if (this.isOp("[")) {
        this.i++;
        const key = this.or();
        if (this.isOp("]")) this.i++;
        current = Array.isArray(current)
          ? current[toNumber(key)]
          : get(current, str(key));
      } else {
        return current;
      }
    }
  }

  private args(): unknown[] {
    const list: unknown[] = [];
    this.i++; // (
    while (this.peek() && !this.isOp(")")) {
      list.push(this.or());
      if (this.isOp(",")) this.i++;
    }
    this.i++; // )
    return list;
  }

  private primary(): unknown {
    const t = this.tokens[this.i++];
    if (!t) return null;
    if (t.t === "str" || t.t === "num") return t.v;
    if (t.t === "op" && t.v === "(") {
      const value = this.or();
      if (this.isOp(")")) this.i++;
      return value;
    }
    if (t.t === "id") {
      const name = t.v.toLowerCase();
      if (name === "true") return true;
      if (name === "false") return false;
      if (name === "null") return null;
      if (this.isOp("(")) return this.call(name, this.args());
      return get(this.ctx, t.v);
    }
    return null;
  }

  private call(name: string, a: unknown[]): unknown {
    switch (name) {
      case "success":
        return this.status.success;
      case "failure":
        return this.status.failure;
      case "always":
        return true;
      case "cancelled":
        return false;
      case "contains":
        return Array.isArray(a[0])
          ? a[0].some((x) => compare(x, a[1]) === 0)
          : str(a[0]).toLowerCase().includes(str(a[1]).toLowerCase());
      case "startswith":
        return str(a[0]).toLowerCase().startsWith(str(a[1]).toLowerCase());
      case "endswith":
        return str(a[0]).toLowerCase().endsWith(str(a[1]).toLowerCase());
      case "format":
        return str(a[0]).replace(/\{(\d+)\}/g, (_, n) => str(a[Number(n) + 1]));
      case "join":
        return Array.isArray(a[0])
          ? a[0].map(str).join(a.length > 1 ? str(a[1]) : ",")
          : str(a[0]);
      case "tojson":
        return JSON.stringify(a[0] ?? null, null, 2);
      case "fromjson":
        try {
          return JSON.parse(str(a[0]));
        } catch {
          return null;
        }
      default:
        return "";
    }
  }
}

export function evaluate(
  src: string,
  ctx: Context,
  status: Status = { success: true, failure: false },
): unknown {
  return new Parser(tokenize(src), ctx, status).parse();
}

const EXPR = /\$\{\{([\s\S]*?)\}\}/g;

// replaces every ${{ }} in a string with its value, as GitHub does before a step runs
export function interpolate(text: string, ctx: Context): string {
  return text.replace(EXPR, (_, src: string) => str(evaluate(src, ctx)));
}

// a whole-string expression keeps its type (matrix arrays, fromJSON objects)
export function resolve(value: unknown, ctx: Context): unknown {
  if (typeof value !== "string") return value;
  const whole = /^\s*\$\{\{([\s\S]*)\}\}\s*$/.exec(value);
  if (whole && !whole[1].includes("}}")) return evaluate(whole[1], ctx);
  return interpolate(value, ctx);
}

// an `if:` has an implicit success() unless it calls a status function;
// returns whether it runs after earlier steps passed, and after one failed
export function condition(
  raw: unknown,
  ctx: Context,
): { ifOk: boolean; ifFailed: boolean } {
  if (raw === undefined || raw === null || raw === "")
    return { ifOk: true, ifFailed: false };
  if (typeof raw === "boolean") return { ifOk: raw, ifFailed: false };
  const text = String(raw).replace(/^\s*\$\{\{([\s\S]*)\}\}\s*$/, "$1");
  const usesStatus = /\b(success|failure|always|cancelled)\s*\(/i.test(text);
  const src = usesStatus ? text : `success() && (${text})`;
  return {
    ifOk: truthy(evaluate(src, ctx, { success: true, failure: false })),
    ifFailed: truthy(evaluate(src, ctx, { success: false, failure: true })),
  };
}

export { str as toText };
