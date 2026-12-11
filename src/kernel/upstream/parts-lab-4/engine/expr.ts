/**
 * Безопасный вычислитель выражений для JSON-каталога.
 * Тригонометрия — в ГРАДУСАХ (инженерная привычка).
 * Поддержка: числа, строки, массивы, + - * / % ^, сравнения, && || !, тернарный ?:,
 * вызовы функций и индексирование a[i].
 */

export type Scope = Record<string, any>;
type Node = (s: Scope) => any;

interface Tok {
  t: "num" | "id" | "str" | "op" | "end";
  v: any;
}

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

let tableResolver: ((name: string) => any) | null = null;
export function setTableResolver(fn: (name: string) => any) {
  tableResolver = fn;
}

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] || ""))) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ t: "num", v: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: "id", v: m[0] });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== c) s += src[j++];
      out.push({ t: "str", v: s });
      i = j + 1;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
      out.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if ("+-*/%^()[],?:<>!".includes(c)) {
      out.push({ t: "op", v: c });
      i++;
      continue;
    }
    throw new Error(`Недопустимый символ «${c}» в выражении: ${src}`);
  }
  out.push({ t: "end", v: null });
  return out;
}

const num = (x: any): number => (typeof x === "number" ? x : Number(x));

const FN: Record<string, (a: any[], s: Scope) => any> = {
  sin: (a) => Math.sin(num(a[0]) * D2R),
  cos: (a) => Math.cos(num(a[0]) * D2R),
  tan: (a) => Math.tan(num(a[0]) * D2R),
  asin: (a) => Math.asin(num(a[0])) * R2D,
  acos: (a) => Math.acos(num(a[0])) * R2D,
  atan: (a) => Math.atan(num(a[0])) * R2D,
  atan2: (a) => Math.atan2(num(a[0]), num(a[1])) * R2D,
  rad: (a) => num(a[0]) * D2R,
  deg: (a) => num(a[0]) * R2D,
  sqrt: (a) => Math.sqrt(num(a[0])),
  abs: (a) => Math.abs(num(a[0])),
  sign: (a) => Math.sign(num(a[0])),
  pow: (a) => Math.pow(num(a[0]), num(a[1])),
  exp: (a) => Math.exp(num(a[0])),
  log: (a) => Math.log(num(a[0])),
  hypot: (a) => Math.hypot(...a.map(num)),
  floor: (a) => Math.floor(num(a[0])),
  ceil: (a) => Math.ceil(num(a[0])),
  round: (a) => {
    const n = a[1] == null ? 0 : num(a[1]);
    const k = Math.pow(10, n);
    return Math.round(num(a[0]) * k) / k;
  },
  min: (a) => Math.min(...(Array.isArray(a[0]) ? a[0] : a).map(num)),
  max: (a) => Math.max(...(Array.isArray(a[0]) ? a[0] : a).map(num)),
  clamp: (a) => Math.min(Math.max(num(a[0]), num(a[1])), num(a[2])),
  mod: (a) => ((num(a[0]) % num(a[1])) + num(a[1])) % num(a[1]),
  lerp: (a) => num(a[0]) + (num(a[1]) - num(a[0])) * num(a[2]),
  /** эвольвентная функция inv(α) = tg α − α(рад); α в градусах, результат в радианах */
  inv: (a) => Math.tan(num(a[0]) * D2R) - num(a[0]) * D2R,
  nearest: (a) => {
    const x = num(a[0]);
    const list: number[] = a[1];
    let best = list[0];
    for (const v of list) if (Math.abs(v - x) < Math.abs(best - x)) best = v;
    return best;
  },
  between: (a) => (a[0] as number[]).filter((v) => v >= num(a[1]) - 1e-9 && v <= num(a[2]) + 1e-9),
  at: (a) => a[0][Math.max(0, Math.min(a[0].length - 1, Math.floor(num(a[1]))))],
  len: (a) => a[0].length,
  has: (a) => (a[0] as any[]).includes(a[1]),
  range: (a) => {
    const out: number[] = [];
    const s = a[2] == null ? 1 : num(a[2]);
    for (let v = num(a[0]); v <= num(a[1]) + 1e-9; v += s) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  },
  str: (a) => String(a[0]),
  fmt: (a) => {
    const d = a[1] == null ? 2 : num(a[1]);
    return String(parseFloat(num(a[0]).toFixed(d)));
  },
  tbl: (a) => {
    if (!tableResolver) throw new Error("tbl(): таблицы не подключены");
    const t = tableResolver(String(a[0]));
    if (!t) throw new Error(`tbl(): нет таблицы «${a[0]}»`);
    const row = t.rows[String(a[1])];
    if (!row) throw new Error(`tbl(): нет строки «${a[1]}» в «${a[0]}»`);
    const ci = t.cols.indexOf(String(a[2]));
    if (ci < 0) throw new Error(`tbl(): нет колонки «${a[2]}» в «${a[0]}»`);
    return row[ci];
  },
};

class Parser {
  i = 0;
  constructor(
    private toks: Tok[],
    private src: string,
  ) {}
  peek() {
    return this.toks[this.i];
  }
  isOp(v: string) {
    const t = this.peek();
    return t.t === "op" && t.v === v;
  }
  expect(v: string) {
    if (!this.isOp(v)) throw new Error(`Ожидалось «${v}» в выражении: ${this.src}`);
    this.i++;
  }
  parse(): Node {
    const n = this.ternary();
    if (this.peek().t !== "end") throw new Error(`Лишние символы в выражении: ${this.src}`);
    return n;
  }
  ternary(): Node {
    const c = this.or();
    if (this.isOp("?")) {
      this.i++;
      const a = this.ternary();
      this.expect(":");
      const b = this.ternary();
      return (s) => (c(s) ? a(s) : b(s));
    }
    return c;
  }
  or(): Node {
    let l = this.and();
    while (this.isOp("||")) {
      this.i++;
      const L = l;
      const r = this.and();
      l = (s) => L(s) || r(s);
    }
    return l;
  }
  and(): Node {
    let l = this.eq();
    while (this.isOp("&&")) {
      this.i++;
      const L = l;
      const r = this.eq();
      l = (s) => L(s) && r(s);
    }
    return l;
  }
  eq(): Node {
    let l = this.rel();
    while (this.isOp("==") || this.isOp("!=")) {
      const op = this.peek().v;
      this.i++;
      const L = l;
      const r = this.rel();
      l = op === "==" ? (s) => L(s) == r(s) : (s) => L(s) != r(s);
    }
    return l;
  }
  rel(): Node {
    let l = this.add();
    while (this.isOp("<") || this.isOp(">") || this.isOp("<=") || this.isOp(">=")) {
      const op = this.peek().v;
      this.i++;
      const L = l;
      const r = this.add();
      if (op === "<") l = (s) => L(s) < r(s);
      else if (op === ">") l = (s) => L(s) > r(s);
      else if (op === "<=") l = (s) => L(s) <= r(s);
      else l = (s) => L(s) >= r(s);
    }
    return l;
  }
  add(): Node {
    let l = this.mul();
    while (this.isOp("+") || this.isOp("-")) {
      const op = this.peek().v;
      this.i++;
      const L = l;
      const r = this.mul();
      l = op === "+" ? (s) => L(s) + r(s) : (s) => L(s) - r(s);
    }
    return l;
  }
  mul(): Node {
    let l = this.unary();
    while (this.isOp("*") || this.isOp("/") || this.isOp("%")) {
      const op = this.peek().v;
      this.i++;
      const L = l;
      const r = this.unary();
      if (op === "*") l = (s) => L(s) * r(s);
      else if (op === "/") l = (s) => L(s) / r(s);
      else l = (s) => L(s) % r(s);
    }
    return l;
  }
  unary(): Node {
    if (this.isOp("-")) {
      this.i++;
      const u = this.unary();
      return (s) => -u(s);
    }
    if (this.isOp("+")) {
      this.i++;
      return this.unary();
    }
    if (this.isOp("!")) {
      this.i++;
      const u = this.unary();
      return (s) => !u(s);
    }
    return this.pow();
  }
  pow(): Node {
    const base = this.postfix();
    if (this.isOp("^")) {
      this.i++;
      const e = this.unary();
      return (s) => Math.pow(base(s), e(s));
    }
    return base;
  }
  postfix(): Node {
    let n = this.primary();
    while (this.isOp("[")) {
      this.i++;
      const idx = this.ternary();
      this.expect("]");
      const N = n;
      n = (s) => N(s)[idx(s)];
    }
    return n;
  }
  primary(): Node {
    const t = this.peek();
    if (t.t === "num") {
      this.i++;
      const v = t.v;
      return () => v;
    }
    if (t.t === "str") {
      this.i++;
      const v = t.v;
      return () => v;
    }
    if (t.t === "id") {
      this.i++;
      const name: string = t.v;
      if (this.isOp("(")) {
        this.i++;
        const args: Node[] = [];
        if (!this.isOp(")")) {
          args.push(this.ternary());
          while (this.isOp(",")) {
            this.i++;
            args.push(this.ternary());
          }
        }
        this.expect(")");
        const f = FN[name];
        if (!f) throw new Error(`Неизвестная функция ${name}() в выражении: ${this.src}`);
        return (s) => f(args.map((a) => a(s)), s);
      }
      return (s) => {
        if (name in s) return s[name];
        if (name === "pi" || name === "PI") return Math.PI;
        if (name === "true") return true;
        if (name === "false") return false;
        throw new Error(`Неизвестная переменная «${name}» в выражении: ${this.src}`);
      };
    }
    if (this.isOp("(")) {
      this.i++;
      const n = this.ternary();
      this.expect(")");
      return n;
    }
    if (this.isOp("[")) {
      this.i++;
      const items: Node[] = [];
      if (!this.isOp("]")) {
        items.push(this.ternary());
        while (this.isOp(",")) {
          this.i++;
          items.push(this.ternary());
        }
      }
      this.expect("]");
      return (s) => items.map((a) => a(s));
    }
    throw new Error(`Неожиданный токен в выражении: ${this.src}`);
  }
}

const cache = new Map<string, Node>();

export function compile(src: string): Node {
  let n = cache.get(src);
  if (!n) {
    n = new Parser(tokenize(src), src).parse();
    cache.set(src, n);
  }
  return n;
}

export function evaluate(src: string, scope: Scope): any {
  return compile(src)(scope);
}

/** Число → число; строка → выражение; массив → поэлементно; объект → как есть */
export function ev(v: any, scope: Scope): any {
  if (typeof v === "number" || typeof v === "boolean" || v == null) return v;
  if (typeof v === "string") return evaluate(v, scope);
  if (Array.isArray(v)) return v.map((x) => ev(x, scope));
  return v;
}

export function evNum(v: any, scope: Scope, fallback = 0): number {
  if (v == null) return fallback;
  const r = ev(v, scope);
  const n = Number(r);
  if (!Number.isFinite(n)) throw new Error(`Выражение «${String(v)}» не является числом (${String(r)})`);
  return n;
}

/** Шаблон «Болт M{size}×{l}» — в фигурных скобках выражения */
export function template(tpl: string, scope: Scope): string {
  return tpl.replace(/\{([^}]+)\}/g, (_m, e) => {
    try {
      const v = evaluate(e, scope);
      return typeof v === "number" ? String(parseFloat(v.toFixed(3))) : String(v);
    } catch {
      return "?";
    }
  });
}
