// Expressions of prototype actions ("set variable" values and conditions):
// numbers, "text", true/false, variables written as {Name}, arithmetic
// (+ - * / %), comparisons (== != < > <= >=), && || ! and parentheses.
// A + with text joins as text.

export type Value = string | number | boolean;
type Node =
  | { k: 'lit'; v: Value }
  | { k: 'var'; name: string }
  | { k: 'un'; op: '!' | '-'; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node };

export type Parsed = { ok: true; node: Node } | { ok: false; error: string };

const TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\{[^{}]+\})|(&&|\|\||==|!=|<=|>=|[-+*/%<>!()])|([A-Za-zÀ-ÿ_][\wÀ-ÿ]*))/y;

function tokenize(src: string): { toks: string[]; error?: string } {
  const toks: string[] = [];
  TOKEN.lastIndex = 0;
  let at = 0;
  while (at < src.length) {
    if (/^\s*$/.test(src.slice(at))) break;
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    if (!m) return { toks, error: `Não entendi "${src.slice(at).trim().slice(0, 12)}"` };
    toks.push(m[0].trim());
    at = TOKEN.lastIndex;
  }
  return { toks };
}

const PREC: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };

/** Parse an expression; the error says what went wrong (shown in the panel). */
export function parseExpr(src: string): Parsed {
  const { toks, error } = tokenize(src);
  if (error) return { ok: false, error };
  if (!toks.length) return { ok: false, error: 'Expressão vazia' };
  let i = 0;
  const fail = (msg: string): never => {
    throw new Error(msg);
  };
  const primary = (): Node => {
    const t = toks[i++];
    if (t === undefined) return fail('A expressão termina cedo demais');
    if (t === '(') {
      const n = binary(0);
      if (toks[i++] !== ')') fail('Falta fechar o parêntese');
      return n;
    }
    if (t === '!' || t === '-') return { k: 'un', op: t, a: primary() };
    if (/^[\d.]/.test(t)) return { k: 'lit', v: parseFloat(t) };
    if (t[0] === '"' || t[0] === "'") return { k: 'lit', v: t.slice(1, -1).replace(/\\(.)/g, '$1') };
    if (t[0] === '{') return { k: 'var', name: t.slice(1, -1).trim() };
    if (t === 'true' || t === 'verdadeiro') return { k: 'lit', v: true };
    if (t === 'false' || t === 'falso') return { k: 'lit', v: false };
    return fail(`"${t}" não é um valor (variáveis vão entre chaves: {Nome})`);
  };
  const binary = (min: number): Node => {
    let a = primary();
    for (;;) {
      const op = toks[i];
      const p = PREC[op];
      if (p === undefined || p < min) break;
      i++;
      a = { k: 'bin', op, a, b: binary(p + 1) };
    }
    return a;
  };
  try {
    const node = binary(0);
    if (i < toks.length) return { ok: false, error: `Sobrou "${toks[i]}"` };
    return { ok: true, node };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** The variable names an expression reads. */
export function namesIn(n: Node, out: string[] = []): string[] {
  if (n.k === 'var') out.push(n.name);
  else if (n.k === 'un') namesIn(n.a, out);
  else if (n.k === 'bin') (namesIn(n.a, out), namesIn(n.b, out));
  return out;
}

const truthy = (v: Value) => (typeof v === 'string' ? v !== '' : typeof v === 'number' ? v !== 0 : v);
const num = (v: Value) => (typeof v === 'number' ? v : typeof v === 'boolean' ? +v : parseFloat(v) || 0);

/** Evaluate a parsed expression; unknown variables are an error. */
export function evaluate(n: Node, lookup: (name: string) => Value | undefined): Value {
  switch (n.k) {
    case 'lit':
      return n.v;
    case 'var': {
      const v = lookup(n.name);
      if (v === undefined) throw new Error(`Variável {${n.name}} não existe`);
      return v;
    }
    case 'un': {
      const a = evaluate(n.a, lookup);
      return n.op === '!' ? !truthy(a) : -num(a);
    }
    case 'bin': {
      if (n.op === '&&') return truthy(evaluate(n.a, lookup)) && truthy(evaluate(n.b, lookup));
      if (n.op === '||') return truthy(evaluate(n.a, lookup)) || truthy(evaluate(n.b, lookup));
      const a = evaluate(n.a, lookup),
        b = evaluate(n.b, lookup);
      switch (n.op) {
        case '+':
          return typeof a === 'string' || typeof b === 'string' ? `${typeof a === 'number' ? +a.toFixed(6) : a}${typeof b === 'number' ? +b.toFixed(6) : b}` : num(a) + num(b);
        case '-':
          return num(a) - num(b);
        case '*':
          return num(a) * num(b);
        case '/':
          return num(b) === 0 ? 0 : num(a) / num(b);
        case '%':
          return num(b) === 0 ? 0 : num(a) % num(b);
        case '==':
          return typeof a === typeof b ? a === b : num(a) === num(b);
        case '!=':
          return typeof a === typeof b ? a !== b : num(a) !== num(b);
        case '<':
          return typeof a === 'string' && typeof b === 'string' ? a < b : num(a) < num(b);
        case '>':
          return typeof a === 'string' && typeof b === 'string' ? a > b : num(a) > num(b);
        case '<=':
          return typeof a === 'string' && typeof b === 'string' ? a <= b : num(a) <= num(b);
        case '>=':
          return typeof a === 'string' && typeof b === 'string' ? a >= b : num(a) >= num(b);
      }
      throw new Error(`Operador ${n.op}`);
    }
  }
}

export { truthy };
