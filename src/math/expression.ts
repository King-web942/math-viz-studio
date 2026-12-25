export type AstNode =
  | { type: 'number'; value: number }
  | { type: 'constant'; name: 'pi' | 'e' }
  | { type: 'variable'; name: string }
  | { type: 'unary'; op: '+' | '-'; operand: AstNode }
  | { type: 'binary'; op: '+' | '-' | '*' | '/' | '^'; left: AstNode; right: AstNode }
  | { type: 'call'; name: BuiltinFnName; args: AstNode[] };

export type BuiltinFnName =
  | 'sin'
  | 'cos'
  | 'tan'
  | 'asin'
  | 'acos'
  | 'atan'
  | 'sinh'
  | 'cosh'
  | 'tanh'
  | 'exp'
  | 'ln'
  | 'log'
  | 'sqrt'
  | 'abs'
  | 'floor'
  | 'ceil'
  | 'sign';

export type InequalityOp = '>=' | '<=' | '>' | '<';

export interface ParseOptions {
  /** Independent variables allowed in the expression (e.g. ['x'], ['x', 'y'], ['t'], ['theta']). */
  variables?: readonly string[];
  /** Optional explicit parameter allowlist; otherwise any unknown single letter is auto-extracted. */
  allowAutoParams?: boolean;
}

export interface CompiledExpression {
  raw: string;
  normalized: string;
  ast: AstNode;
  variables: string[];
  /** Auto-detected single-letter parameters sorted alphabetically. */
  params: string[];
  latex: string;
  evaluate: (scope: Record<string, number>) => number;
}

export type ParseResult =
  | { ok: true; expr: CompiledExpression }
  | { ok: false; error: string; normalized: string };

export interface CompiledInequality {
  raw: string;
  normalized: string;
  op: InequalityOp;
  lhs: CompiledExpression;
  rhs: CompiledExpression;
  params: string[];
  latex: string;
  test: (scope: Record<string, number>) => boolean;
  /** Returns signed margin (positive inside feasible side, negative outside, NaN if undefined). */
  margin: (scope: Record<string, number>) => number;
}

export type InequalityParseResult =
  | { ok: true; inequality: CompiledInequality }
  | { ok: false; error: string; normalized: string };

const BUILTIN_FUNCTIONS = new Set<string>([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'exp',
  'ln',
  'log',
  'sqrt',
  'abs',
  'floor',
  'ceil',
  'sign',
]);

const FUNCTION_ALIASES: Record<string, BuiltinFnName> = {
  arcsin: 'asin',
  arccos: 'acos',
  arctan: 'atan',
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
};

const KNOWN_MULTI_WORDS = ['theta', 'pi'] as const;

/**
 * Normalizes Chinese/full-width symbols, superscripts, π/θ, and √ into clean ASCII math.
 */
export function normalizeExpressionInput(raw: string): string {
  let out = raw.replace(/[\u200B-\u200D\uFEFF]/g, '');

  // Convert full-width ASCII variants (！..～) to standard half-width ASCII
  out = out.replace(/[\uFF01-\uFF5E]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  );
  out = out.replace(/\u3000/g, ' ');

  // Map Chinese/Unicode punctuation & operators
  out = out
    .replace(/[（【［\[｛]/g, '(')
    .replace(/[）】］\]｝]/g, ')')
    .replace(/[×·•＊]/g, '*')
    .replace(/[÷／]/g, '/')
    .replace(/[＋]/g, '+')
    .replace(/[－—–−]/g, '-')
    .replace(/[，、]/g, ',')
    .replace(/[。．]/g, '.')
    .replace(/[≥≧]/g, '>=')
    .replace(/[≤≦]/g, '<=')
    .replace(/[＞]/g, '>')
    .replace(/[＜]/g, '<')
    .replace(/[＝]/g, '=')
    .replace(/[＾]/g, '^');

  // Pad Greek symbols so adjacent variables like 2πx cleanly tokenize as 2 * pi * x
  out = out.replace(/[πΠ]/g, ' pi ').replace(/[θΘ]/g, ' theta ');

  // Convert √(...) or √token to sqrt(...)
  out = out.replace(/√\s*\(/g, 'sqrt(');
  out = out.replace(/√\s*([a-zA-Z]+|\d+(?:\.\d+)?)/g, 'sqrt($1)');

  // Convert consecutive Unicode superscripts (e.g., x² -> x^2, x²³ -> x^23)
  out = out.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (seq) => {
    const digits = Array.from(seq)
      .map((c) => SUPERSCRIPT_MAP[c] ?? c)
      .join('');
    return `^${digits}`;
  });

  // Strip optional leading assignment like "y = " or "f(x) = " or "z = " when pure expression requested
  return out.replace(/\s+/g, ' ').trim();
}

function stripOptionalAssignment(normalized: string): string {
  // Do NOT strip inequalities
  if (/[<>]=?/.test(normalized)) return normalized;
  const match = normalized.match(/^(?:[a-zA-Z](?:\s*\([^)]*\))?)\s*=\s*(.+)$/);
  return match ? match[1].trim() : normalized;
}

type Token =
  | { type: 'number'; value: number; raw: string }
  | { type: 'ident'; name: string; followedByParen: boolean }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

function isLetter(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function tokenizeRaw(
  input: string,
  variables: Set<string>,
): { ok: true; tokens: Token[] } | { ok: false; error: string } {
  const tokens: Token[] = [];
  const delimStack: Array<'(' | '|'> = [];
  let prevKind: 'start' | 'op' | 'lparen' | 'comma' | 'fn' | 'value_end' = 'start';
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (ch === ' ') {
      i += 1;
      continue;
    }

    if (isDigit(ch) || (ch === '.' && i + 1 < len && isDigit(input[i + 1]))) {
      const start = i;
      while (i < len && isDigit(input[i])) i += 1;
      if (i < len && input[i] === '.') {
        i += 1;
        while (i < len && isDigit(input[i])) i += 1;
      }
      // Scientific notation like 1e-3 or 2E4
      if (
        i < len &&
        (input[i] === 'e' || input[i] === 'E') &&
        ((i + 1 < len && isDigit(input[i + 1])) ||
          (i + 2 < len && (input[i + 1] === '+' || input[i + 1] === '-') && isDigit(input[i + 2])))
      ) {
        i += 1;
        if (input[i] === '+' || input[i] === '-') i += 1;
        while (i < len && isDigit(input[i])) i += 1;
      }
      const raw = input.slice(start, i);
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        return { ok: false, error: `数字 "${raw}" 格式无效或超出范围` };
      }
      tokens.push({ type: 'number', value, raw });
      prevKind = 'value_end';
      continue;
    }

    if (isLetter(ch)) {
      const start = i;
      while (i < len && (isLetter(input[i]) || isDigit(input[i]) || input[i] === '_')) {
        i += 1;
      }
      const rawIdent = input.slice(start, i);
      const lower = rawIdent.toLowerCase();

      // Peek whether '(' immediately follows (ignoring spaces)
      let p = i;
      while (p < len && input[p] === ' ') p += 1;
      const followedByParen = p < len && input[p] === '(';

      const aliasedFn = FUNCTION_ALIASES[lower];
      if (aliasedFn) {
        tokens.push({ type: 'ident', name: aliasedFn, followedByParen });
        prevKind = 'fn';
        continue;
      }

      if (BUILTIN_FUNCTIONS.has(lower)) {
        tokens.push({ type: 'ident', name: lower, followedByParen });
        prevKind = 'fn';
        continue;
      }

      if (lower === 'pi' || lower === 'e' || variables.has(lower)) {
        tokens.push({ type: 'ident', name: lower, followedByParen });
        prevKind = 'value_end';
        continue;
      }

      // Single-letter unknown parameter (e.g., a, b, c, k, p)
      if (lower.length === 1 && isLetter(lower)) {
        tokens.push({ type: 'ident', name: lower, followedByParen });
        prevKind = 'value_end';
        continue;
      }

      // Unknown multi-letter identifier followed immediately by '(' -> report spelling error!
      if (followedByParen) {
        return {
          ok: false,
          error: `未识别的函数 "${rawIdent}"，请检查拼写（例如 sin、cos、tan、arcsin、arccos、arctan、ln、log、exp、sqrt、abs）`,
        };
      }

      // Otherwise split multi-letter product like xy, ax, kx, rtheta into implicit multiplication tokens
      if (/^[a-zA-Z]+$/.test(rawIdent)) {
        let j = 0;
        while (j < lower.length) {
          let matchedWord: string | null = null;
          for (const word of KNOWN_MULTI_WORDS) {
            if (lower.startsWith(word, j)) {
              matchedWord = word;
              break;
            }
          }
          if (matchedWord) {
            tokens.push({ type: 'ident', name: matchedWord, followedByParen: false });
            j += matchedWord.length;
          } else {
            tokens.push({ type: 'ident', name: lower[j], followedByParen: false });
            j += 1;
          }
        }
        prevKind = 'value_end';
        continue;
      }

      return { ok: false, error: `无法识别的符号 "${rawIdent}"，请确认是否漏掉了乘号或括号` };
    }

    if (ch === '|') {
      const top = delimStack.length > 0 ? delimStack[delimStack.length - 1] : null;
      if (top === '|' && prevKind === 'value_end') {
        delimStack.pop();
        tokens.push({ type: 'rparen' });
        prevKind = 'value_end';
      } else {
        delimStack.push('|');
        tokens.push({ type: 'ident', name: 'abs', followedByParen: true });
        tokens.push({ type: 'lparen' });
        prevKind = 'lparen';
      }
      i += 1;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      prevKind = 'op';
      i += 1;
      continue;
    }

    if (ch === '(') {
      delimStack.push('(');
      tokens.push({ type: 'lparen' });
      prevKind = 'lparen';
      i += 1;
      continue;
    }

    if (ch === ')') {
      const top = delimStack.length > 0 ? delimStack[delimStack.length - 1] : null;
      if (top === '|') {
        return {
          ok: false,
          error: '括号与绝对值符号交叉不匹配，请检查 "( )" 与 "| |" 是否成对嵌套',
        };
      }
      if (top === '(') delimStack.pop();
      tokens.push({ type: 'rparen' });
      prevKind = 'value_end';
      i += 1;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma' });
      prevKind = 'comma';
      i += 1;
      continue;
    }

    if (ch === '=') {
      return { ok: false, error: '此处只需输入等号右边的表达式，不要包含多余的 "="' };
    }

    if (ch === '>' || ch === '<') {
      return { ok: false, error: '当前输入框不支持不等号，请在不等式约束模式下使用' };
    }

    return { ok: false, error: `包含不支持的字符 "${ch}"，请用数学键盘输入或检查输入法` };
  }

  if (delimStack.includes('|')) {
    return {
      ok: false,
      error: '绝对值符号 "|" 未成对闭合或内部为空，请检查是否缺少对应的 "|"',
    };
  }

  return { ok: true, tokens };
}

function canEndPrimary(tok: Token): boolean {
  if (tok.type === 'number' || tok.type === 'rparen') return true;
  if (tok.type === 'ident') {
    return !BUILTIN_FUNCTIONS.has(tok.name);
  }
  return false;
}

function canStartPrimary(tok: Token): boolean {
  return tok.type === 'number' || tok.type === 'ident' || tok.type === 'lparen';
}

function insertImplicitMultiplication(tokens: Token[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    if (out.length > 0) {
      const prev = out[out.length - 1];
      if (canEndPrimary(prev) && canStartPrimary(cur)) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

class Parser {
  private pos = 0;
  private readonly params = new Set<string>();

  constructor(
    private readonly tokens: Token[],
    private readonly variables: Set<string>,
    private readonly allowAutoParams: boolean,
  ) {}

  parse(): { ast: AstNode; params: string[] } {
    if (this.tokens.length === 0) {
      throw new Error('表达式不能为空');
    }
    const ast = this.parseExpr();
    if (this.pos < this.tokens.length) {
      const stray = this.tokens[this.pos];
      if (stray.type === 'rparen') {
        throw new Error('括号不匹配：存在多余的右括号 ")"');
      }
      if (stray.type === 'comma') {
        throw new Error('逗号只能用于函数参数分隔');
      }
      throw new Error('表达式末尾存在无法解析的多余符号');
    }
    return { ast, params: Array.from(this.params).sort() };
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const tok = this.tokens[this.pos];
    this.pos += 1;
    return tok;
  }

  private parseExpr(): AstNode {
    let left = this.parseTerm();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseTerm();
        left = { type: 'binary', op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseTerm(): AstNode {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok && tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        this.consume();
        const right = this.parseUnary();
        left = { type: 'binary', op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): AstNode {
    const tok = this.peek();
    if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      this.consume();
      const operand = this.parseUnary();
      return tok.value === '+' ? operand : { type: 'unary', op: '-', operand };
    }
    return this.parsePower();
  }

  private parsePower(): AstNode {
    const base = this.parsePrimary();
    const tok = this.peek();
    if (tok && tok.type === 'op' && tok.value === '^') {
      this.consume();
      const exponent = this.parseUnary();
      return { type: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  private parsePrimary(): AstNode {
    const tok = this.peek();
    if (!tok) {
      throw new Error('表达式不完整，末尾缺少运算数或括号');
    }

    if (tok.type === 'number') {
      this.consume();
      return { type: 'number', value: tok.value };
    }

    if (tok.type === 'lparen') {
      this.consume();
      const inner = this.parseExpr();
      const closing = this.peek();
      if (!closing || closing.type !== 'rparen') {
        throw new Error('括号不匹配：缺少右括号 ")"');
      }
      this.consume();
      return inner;
    }

    if (tok.type === 'ident') {
      this.consume();
      const name = tok.name;

      if (BUILTIN_FUNCTIONS.has(name)) {
        const next = this.peek();
        if (!next || next.type !== 'lparen') {
          throw new Error(`函数 ${name} 后需要括号，例如 ${name}(x)`);
        }
        this.consume(); // '('
        const args: AstNode[] = [];
        if (this.peek()?.type === 'rparen') {
          throw new Error(`函数 ${name}() 参数不能为空`);
        }
        args.push(this.parseExpr());
        while (this.peek()?.type === 'comma') {
          this.consume();
          args.push(this.parseExpr());
        }
        const closeParen = this.peek();
        if (!closeParen || closeParen.type !== 'rparen') {
          throw new Error(`函数 ${name}(...) 缺少右括号 ")"`);
        }
        this.consume();

        if (name === 'log') {
          if (args.length < 1 || args.length > 2) {
            throw new Error('log 函数支持 1 个参数（默认底 10）或 2 个参数 log(x, 底数)');
          }
        } else if (args.length !== 1) {
          throw new Error(`函数 ${name} 需要且仅需要 1 个参数`);
        }

        return { type: 'call', name: name as BuiltinFnName, args };
      }

      if (name === 'pi' || name === 'e') {
        return { type: 'constant', name };
      }

      if (this.variables.has(name)) {
        return { type: 'variable', name };
      }

      if (this.allowAutoParams && name.length === 1 && isLetter(name)) {
        this.params.add(name);
        return { type: 'variable', name };
      }

      throw new Error(`未识别的变量或参数 "${name}"`);
    }

    if (tok.type === 'op') {
      throw new Error(`运算符 "${tok.value}" 前后缺少数字或变量，请补全后再试`);
    }

    throw new Error('公式写法有误，请检查括号、绝对值竖线与运算符是否完整');
  }
}

function evalBuiltin(name: BuiltinFnName, args: number[]): number {
  const x = args[0];
  if (!Number.isFinite(x)) return Number.NaN;

  switch (name) {
    case 'sin':
      return Math.sin(x);
    case 'cos':
      return Math.cos(x);
    case 'tan': {
      const c = Math.cos(x);
      return Math.abs(c) < 1e-7 ? Number.NaN : Math.sin(x) / c;
    }
    case 'asin':
      return x < -1 || x > 1 ? Number.NaN : Math.asin(x);
    case 'acos':
      return x < -1 || x > 1 ? Number.NaN : Math.acos(x);
    case 'atan':
      return Math.atan(x);
    case 'sinh':
      return Math.sinh(x);
    case 'cosh':
      return Math.cosh(x);
    case 'tanh':
      return Math.tanh(x);
    case 'exp': {
      if (x > 700) return Number.NaN;
      return Math.exp(x);
    }
    case 'ln':
      return x <= 0 ? Number.NaN : Math.log(x);
    case 'log': {
      if (args.length === 2) {
        const base = args[1];
        if (!Number.isFinite(base) || base <= 0 || Math.abs(base - 1) < 1e-12 || x <= 0) {
          return Number.NaN;
        }
        return Math.log(x) / Math.log(base);
      }
      return x <= 0 ? Number.NaN : Math.log10(x);
    }
    case 'sqrt':
      return x < 0 ? Number.NaN : Math.sqrt(x);
    case 'abs':
      return Math.abs(x);
    case 'floor':
      return Math.floor(x);
    case 'ceil':
      return Math.ceil(x);
    case 'sign':
      return Math.sign(x);
  }
}

export function evaluateAst(node: AstNode, scope: Record<string, number>): number {
  let result: number;
  switch (node.type) {
    case 'number':
      result = node.value;
      break;
    case 'constant':
      result = node.name === 'pi' ? Math.PI : Math.E;
      break;
    case 'variable': {
      const val = scope[node.name];
      result = typeof val === 'number' ? val : Number.NaN;
      break;
    }
    case 'unary': {
      const v = evaluateAst(node.operand, scope);
      result = node.op === '-' ? -v : v;
      break;
    }
    case 'binary': {
      const l = evaluateAst(node.left, scope);
      const r = evaluateAst(node.right, scope);
      if (!Number.isFinite(l) || !Number.isFinite(r)) return Number.NaN;
      if (node.op === '+') result = l + r;
      else if (node.op === '-') result = l - r;
      else if (node.op === '*') result = l * r;
      else if (node.op === '/') {
        result = Math.abs(r) < 1e-12 ? Number.NaN : l / r;
      } else {
        // Safe real power handling
        if (l < 0 && !Number.isInteger(r)) return Number.NaN;
        if (l === 0 && r < 0) return Number.NaN;
        result = Math.pow(l, r);
      }
      break;
    }
    case 'call': {
      const evalArgs = node.args.map((a) => evaluateAst(a, scope));
      result = evalBuiltin(node.name, evalArgs);
      break;
    }
  }
  return Number.isFinite(result) ? result : Number.NaN;
}

function getPrecedence(node: AstNode): number {
  switch (node.type) {
    case 'binary':
      if (node.op === '+' || node.op === '-') return 1;
      if (node.op === '*' || node.op === '/') return 2;
      return 3;
    case 'unary':
      return 2.5;
    default:
      return 4;
  }
}

export function astToLatex(node: AstNode): string {
  switch (node.type) {
    case 'number':
      return Number.isInteger(node.value)
        ? String(node.value)
        : Number(node.value.toPrecision(6)).toString();
    case 'constant':
      return node.name === 'pi' ? '\\pi' : 'e';
    case 'variable':
      return node.name === 'theta' ? '\\theta' : node.name;
    case 'unary': {
      const inner = astToLatex(node.operand);
      const wrap =
        node.operand.type === 'binary' && (node.operand.op === '+' || node.operand.op === '-');
      return `${node.op}${wrap ? `\\left(${inner}\\right)` : inner}`;
    }
    case 'binary': {
      if (node.op === '/') {
        return `\\frac{${astToLatex(node.left)}}{${astToLatex(node.right)}}`;
      }
      const lp = getPrecedence(node.left);
      const rp = getPrecedence(node.right);
      const cp = getPrecedence(node);

      const leftRaw = astToLatex(node.left);
      const rightRaw = astToLatex(node.right);

      if (node.op === '^') {
        const wrapL =
          node.left.type === 'binary' || node.left.type === 'unary' || node.left.type === 'call';
        return `${wrapL ? `\\left(${leftRaw}\\right)` : leftRaw}^{${rightRaw}}`;
      }

      const lStr = lp < cp ? `\\left(${leftRaw}\\right)` : leftRaw;
      const rStr =
        rp < cp || (rp === cp && node.op === '-') ? `\\left(${rightRaw}\\right)` : rightRaw;

      if (node.op === '*') {
        // Omit explicit \cdot for clean cases like 2x or 2\sin(x)
        const cleanImplicit =
          node.left.type === 'number' &&
          (node.right.type === 'variable' ||
            node.right.type === 'constant' ||
            node.right.type === 'call' ||
            (node.right.type === 'binary' &&
              node.right.op === '^' &&
              node.right.left.type === 'variable'));
        return cleanImplicit ? `${lStr}${rStr}` : `${lStr} \\cdot ${rStr}`;
      }

      return `${lStr} ${node.op} ${rStr}`;
    }
    case 'call': {
      const arg0 = astToLatex(node.args[0]);
      if (node.name === 'sqrt') return `\\sqrt{${arg0}}`;
      if (node.name === 'abs') return `\\left|${arg0}\\right|`;
      if (node.name === 'floor') return `\\left\\lfloor ${arg0} \\right\\rfloor`;
      if (node.name === 'ceil') return `\\left\\lceil ${arg0} \\right\\rceil`;
      if (node.name === 'exp') return `e^{${arg0}}`;
      if (node.name === 'log' && node.args.length === 2) {
        return `\\log_{${astToLatex(node.args[1])}}\\left(${arg0}\\right)`;
      }
      if (node.name === 'asin') return `\\arcsin\\left(${arg0}\\right)`;
      if (node.name === 'acos') return `\\arccos\\left(${arg0}\\right)`;
      if (node.name === 'atan') return `\\arctan\\left(${arg0}\\right)`;
      if (node.name === 'sign') return `\\operatorname{sgn}\\left(${arg0}\\right)`;
      return `\\${node.name}\\left(${arg0}\\right)`;
    }
  }
}

export function parseExpression(input: string, options: ParseOptions = {}): ParseResult {
  const varsList = (options.variables ?? ['x']).map((v) => v.toLowerCase());
  const variables = new Set<string>(varsList);
  const allowAutoParams = options.allowAutoParams ?? true;
  const normalized = stripOptionalAssignment(normalizeExpressionInput(input));

  if (!normalized) {
    return { ok: false, error: '请输入数学表达式', normalized };
  }

  const lexed = tokenizeRaw(normalized, variables);
  if (!lexed.ok) {
    return { ok: false, error: lexed.error, normalized };
  }

  const prepared = insertImplicitMultiplication(lexed.tokens);
  try {
    const parser = new Parser(prepared, variables, allowAutoParams);
    const { ast, params } = parser.parse();
    const latex = astToLatex(ast);
    return {
      ok: true,
      expr: {
        raw: input,
        normalized,
        ast,
        variables: [...varsList],
        params,
        latex,
        evaluate: (scope: Record<string, number>) => evaluateAst(ast, scope),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '表达式语法错误',
      normalized,
    };
  }
}

export function parseInequality(input: string, options: ParseOptions = {}): InequalityParseResult {
  const varsList = (options.variables ?? ['x', 'y']).map((v) => v.toLowerCase());
  const normalized = normalizeExpressionInput(input);
  if (!normalized) {
    return { ok: false, error: '请输入不等式（例如 y >= sin(x)）', normalized };
  }

  const match = normalized.match(/^(.+?)(>=|<=|>|<)(.+)$/);
  if (!match) {
    return {
      ok: false,
      error: '缺少不等号，请使用 ≥、≤、> 或 <（如 y <= 2 - x^2）',
      normalized,
    };
  }

  const rawLhs = match[1].trim();
  const op = match[2] as InequalityOp;
  const rawRhs = match[3].trim();

  if (/[<>]=?/.test(rawLhs) || /[<>]=?/.test(rawRhs)) {
    return { ok: false, error: '每条约束请只包含一个不等号（链式不等式请拆分为两条）', normalized };
  }

  const parsedLhs = parseExpression(rawLhs, { ...options, variables: varsList });
  if (!parsedLhs.ok) {
    return { ok: false, error: `不等式左侧有误：${parsedLhs.error}`, normalized };
  }
  const parsedRhs = parseExpression(rawRhs, { ...options, variables: varsList });
  if (!parsedRhs.ok) {
    return { ok: false, error: `不等式右侧有误：${parsedRhs.error}`, normalized };
  }

  const params = Array.from(new Set([...parsedLhs.expr.params, ...parsedRhs.expr.params])).sort();
  const opLatex =
    op === '>=' ? '\\ge' : op === '<=' ? '\\le' : op === '>' ? '>' : '<';
  const latex = `${parsedLhs.expr.latex} ${opLatex} ${parsedRhs.expr.latex}`;

  const margin = (scope: Record<string, number>): number => {
    const l = parsedLhs.expr.evaluate(scope);
    const r = parsedRhs.expr.evaluate(scope);
    if (!Number.isFinite(l) || !Number.isFinite(r)) return Number.NaN;
    return op === '>=' || op === '>' ? l - r : r - l;
  };

  const test = (scope: Record<string, number>): boolean => {
    const l = parsedLhs.expr.evaluate(scope);
    const r = parsedRhs.expr.evaluate(scope);
    if (!Number.isFinite(l) || !Number.isFinite(r)) return false;
    switch (op) {
      case '>=':
        return l >= r - 1e-12;
      case '<=':
        return l <= r + 1e-12;
      case '>':
        return l > r;
      case '<':
        return l < r;
    }
  };

  return {
    ok: true,
    inequality: {
      raw: input,
      normalized,
      op,
      lhs: parsedLhs.expr,
      rhs: parsedRhs.expr,
      params,
      latex,
      test,
      margin,
    },
  };
}

// =========================================================================
// Numerical Differentiation
// =========================================================================

export function numericalDerivative(
  fn: (x: number) => number,
  x: number,
  h = 1e-5,
): number {
  const fL = fn(x - h);
  const fR = fn(x + h);
  if (!Number.isFinite(fL) || !Number.isFinite(fR)) {
    const f0 = fn(x);
    if (!Number.isFinite(f0)) return Number.NaN;
    if (Number.isFinite(fR)) return (fR - f0) / h;
    if (Number.isFinite(fL)) return (f0 - fL) / h;
    return Number.NaN;
  }
  const d = (fR - fL) / (2 * h);
  // Guard against jump discontinuities generating massive artificial spikes
  if (!Number.isFinite(d) || Math.abs(d) > 1e5) return Number.NaN;
  return d;
}

export function numericalSecondDerivative(
  fn: (x: number) => number,
  x: number,
  h = 1e-3,
): number {
  const fL = fn(x - h);
  const f0 = fn(x);
  const fR = fn(x + h);
  if (!Number.isFinite(fL) || !Number.isFinite(f0) || !Number.isFinite(fR)) {
    return Number.NaN;
  }
  const d2 = (fR - 2 * f0 + fL) / (h * h);
  return Number.isFinite(d2) && Math.abs(d2) < 1e5 ? d2 : Number.NaN;
}

export function numericalPartialX(
  fn: (x: number, y: number) => number,
  x: number,
  y: number,
  h = 1e-4,
): number {
  return numericalDerivative((tx) => fn(tx, y), x, h);
}

export function numericalPartialY(
  fn: (x: number, y: number) => number,
  x: number,
  y: number,
  h = 1e-4,
): number {
  return numericalDerivative((ty) => fn(x, ty), y, h);
}

// =========================================================================
// Automatic Differentiation via Truncated Power Series (Jet arithmetic)
// Supports exact Taylor coefficients c_k = f^(k)(x0) / k! up to order N = 10
// =========================================================================

type Jet = Float64Array;

function makeConstJet(val: number, n: number): Jet {
  const j = new Float64Array(n + 1);
  j[0] = val;
  return j;
}

function isConstJet(j: Jet): boolean {
  for (let i = 1; i < j.length; i++) {
    if (Math.abs(j[i]) > 1e-15) return false;
  }
  return true;
}

function jetAdd(a: Jet, b: Jet, n: number): Jet {
  const out = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) out[i] = a[i] + b[i];
  return out;
}

function jetSub(a: Jet, b: Jet, n: number): Jet {
  const out = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) out[i] = a[i] - b[i];
  return out;
}

function jetScale(a: Jet, s: number, n: number): Jet {
  const out = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) out[i] = a[i] * s;
  return out;
}

function jetMul(a: Jet, b: Jet, n: number): Jet {
  const out = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) {
    let sum = 0;
    for (let j = 0; j <= k; j++) sum += a[j] * b[k - j];
    out[k] = sum;
  }
  return out;
}

function jetDiv(a: Jet, b: Jet, n: number): Jet | null {
  if (!Number.isFinite(b[0]) || Math.abs(b[0]) < 1e-12) return null;
  const out = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) {
    let sum = a[k];
    for (let j = 1; j <= k; j++) sum -= b[j] * out[k - j];
    out[k] = sum / b[0];
    if (!Number.isFinite(out[k])) return null;
  }
  return out;
}

function jetDeriv(a: Jet, n: number): Jet {
  const out = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) out[k] = a[k + 1] * (k + 1);
  return out;
}

function jetIntegrate(aPrime: Jet, c0: number, n: number): Jet {
  const out = new Float64Array(n + 1);
  out[0] = c0;
  for (let k = 1; k <= n; k++) out[k] = aPrime[k - 1] / k;
  return out;
}

function jetExp(u: Jet, n: number): Jet | null {
  if (!Number.isFinite(u[0]) || u[0] > 700) return null;
  const out = new Float64Array(n + 1);
  out[0] = Math.exp(u[0]);
  for (let k = 1; k <= n; k++) {
    let sum = 0;
    for (let j = 1; j <= k; j++) sum += j * u[j] * out[k - j];
    out[k] = sum / k;
    if (!Number.isFinite(out[k])) return null;
  }
  return out;
}

function jetLn(u: Jet, n: number): Jet | null {
  if (!Number.isFinite(u[0]) || u[0] <= 1e-12) return null;
  const du = jetDeriv(u, n);
  const q = jetDiv(du, u, n);
  if (!q) return null;
  return jetIntegrate(q, Math.log(u[0]), n);
}

function jetSinCos(u: Jet, n: number): { sin: Jet; cos: Jet } {
  const s = new Float64Array(n + 1);
  const c = new Float64Array(n + 1);
  s[0] = Math.sin(u[0]);
  c[0] = Math.cos(u[0]);
  for (let k = 1; k <= n; k++) {
    let sumS = 0;
    let sumC = 0;
    for (let j = 1; j <= k; j++) {
      sumS += j * u[j] * c[k - j];
      sumC -= j * u[j] * s[k - j];
    }
    s[k] = sumS / k;
    c[k] = sumC / k;
  }
  return { sin: s, cos: c };
}

function jetSinhCosh(u: Jet, n: number): { sinh: Jet; cosh: Jet } | null {
  if (!Number.isFinite(u[0]) || Math.abs(u[0]) > 700) return null;
  const sh = new Float64Array(n + 1);
  const ch = new Float64Array(n + 1);
  sh[0] = Math.sinh(u[0]);
  ch[0] = Math.cosh(u[0]);
  for (let k = 1; k <= n; k++) {
    let sumSh = 0;
    let sumCh = 0;
    for (let j = 1; j <= k; j++) {
      sumSh += j * u[j] * ch[k - j];
      sumCh += j * u[j] * sh[k - j];
    }
    sh[k] = sumSh / k;
    ch[k] = sumCh / k;
  }
  return { sinh: sh, cosh: ch };
}

function jetPowInt(base: Jet, exp: number, n: number): Jet | null {
  if (exp === 0) return makeConstJet(1, n);
  if (exp < 0) {
    const pos = jetPowInt(base, -exp, n);
    if (!pos) return null;
    return jetDiv(makeConstJet(1, n), pos, n);
  }
  let result = makeConstJet(1, n);
  let cur = base;
  let k = exp;
  while (k > 0) {
    if (k & 1) result = jetMul(result, cur, n);
    k >>= 1;
    if (k > 0) cur = jetMul(cur, cur, n);
  }
  return result;
}

function jetPow(u: Jet, v: Jet, n: number): Jet | null {
  if (isConstJet(v)) {
    const p = v[0];
    if (Number.isInteger(p) && Math.abs(p) <= 24) {
      return jetPowInt(u, p, n);
    }
    const lnU = jetLn(u, n);
    if (!lnU) return null;
    return jetExp(jetScale(lnU, p, n), n);
  }
  const lnU = jetLn(u, n);
  if (!lnU) return null;
  return jetExp(jetMul(v, lnU, n), n);
}

function evalAstJet(
  node: AstNode,
  variable: string,
  x0: number,
  params: Record<string, number>,
  n: number,
): Jet | null {
  switch (node.type) {
    case 'number':
      return makeConstJet(node.value, n);
    case 'constant':
      return makeConstJet(node.name === 'pi' ? Math.PI : Math.E, n);
    case 'variable': {
      if (node.name === variable) {
        const j = makeConstJet(x0, n);
        if (n >= 1) j[1] = 1;
        return j;
      }
      const pVal = params[node.name];
      if (!Number.isFinite(pVal)) return null;
      return makeConstJet(pVal, n);
    }
    case 'unary': {
      const inner = evalAstJet(node.operand, variable, x0, params, n);
      if (!inner) return null;
      return node.op === '-' ? jetScale(inner, -1, n) : inner;
    }
    case 'binary': {
      const l = evalAstJet(node.left, variable, x0, params, n);
      const r = evalAstJet(node.right, variable, x0, params, n);
      if (!l || !r) return null;
      if (node.op === '+') return jetAdd(l, r, n);
      if (node.op === '-') return jetSub(l, r, n);
      if (node.op === '*') return jetMul(l, r, n);
      if (node.op === '/') return jetDiv(l, r, n);
      return jetPow(l, r, n);
    }
    case 'call': {
      const u = evalAstJet(node.args[0], variable, x0, params, n);
      if (!u) return null;
      switch (node.name) {
        case 'sin':
          return jetSinCos(u, n).sin;
        case 'cos':
          return jetSinCos(u, n).cos;
        case 'tan': {
          const sc = jetSinCos(u, n);
          return jetDiv(sc.sin, sc.cos, n);
        }
        case 'exp':
          return jetExp(u, n);
        case 'ln':
          return jetLn(u, n);
        case 'log': {
          const lnU = jetLn(u, n);
          if (!lnU) return null;
          if (node.args.length === 2) {
            const b = evalAstJet(node.args[1], variable, x0, params, n);
            if (!b) return null;
            const lnB = jetLn(b, n);
            if (!lnB) return null;
            return jetDiv(lnU, lnB, n);
          }
          return jetScale(lnU, 1 / Math.LN10, n);
        }
        case 'sqrt':
          return jetPow(u, makeConstJet(0.5, n), n);
        case 'sinh': {
          const shch = jetSinhCosh(u, n);
          return shch ? shch.sinh : null;
        }
        case 'cosh': {
          const shch = jetSinhCosh(u, n);
          return shch ? shch.cosh : null;
        }
        case 'tanh': {
          const shch = jetSinhCosh(u, n);
          return shch ? jetDiv(shch.sinh, shch.cosh, n) : null;
        }
        case 'asin': {
          if (Math.abs(u[0]) >= 1 - 1e-10) return null;
          const oneMinusU2 = jetSub(makeConstJet(1, n), jetMul(u, u, n), n);
          const denom = jetPow(oneMinusU2, makeConstJet(0.5, n), n);
          if (!denom) return null;
          const q = jetDiv(jetDeriv(u, n), denom, n);
          return q ? jetIntegrate(q, Math.asin(u[0]), n) : null;
        }
        case 'acos': {
          if (Math.abs(u[0]) >= 1 - 1e-10) return null;
          const oneMinusU2 = jetSub(makeConstJet(1, n), jetMul(u, u, n), n);
          const denom = jetPow(oneMinusU2, makeConstJet(0.5, n), n);
          if (!denom) return null;
          const q = jetDiv(jetScale(jetDeriv(u, n), -1, n), denom, n);
          return q ? jetIntegrate(q, Math.acos(u[0]), n) : null;
        }
        case 'atan': {
          const onePlusU2 = jetAdd(makeConstJet(1, n), jetMul(u, u, n), n);
          const q = jetDiv(jetDeriv(u, n), onePlusU2, n);
          return q ? jetIntegrate(q, Math.atan(u[0]), n) : null;
        }
        case 'abs': {
          if (Math.abs(u[0]) < 1e-12) return null;
          return u[0] > 0 ? u : jetScale(u, -1, n);
        }
        case 'floor':
        case 'ceil':
        case 'sign': {
          // Locally constant away from integer jumps (null at exact jump points)
          if (node.name === 'sign' && Math.abs(u[0]) < 1e-12) return null;
          if (node.name !== 'sign' && Math.abs(u[0] - Math.round(u[0])) < 1e-12) return null;
          const v0 = node.name === 'floor' ? Math.floor(u[0]) : node.name === 'ceil' ? Math.ceil(u[0]) : Math.sign(u[0]);
          return makeConstJet(v0, n);
        }
      }
    }
  }
}

/**
 * Computes exact Taylor coefficients c_k = f^(k)(x0) / k! for k = 0..order (max order = 10)
 * using truncated power series automatic differentiation. Returns null if non-differentiable or outside domain at x0.
 */
export function computeTaylorJet(
  compiled: CompiledExpression,
  x0: number,
  order: number,
  params: Record<string, number> = {},
  variable = 'x',
): number[] | null {
  const n = Math.max(0, Math.min(10, Math.round(order)));
  const jet = evalAstJet(compiled.ast, variable, x0, params, n);
  if (!jet) return null;
  for (let i = 0; i <= n; i++) {
    if (!Number.isFinite(jet[i])) return null;
  }
  return Array.from(jet);
}

export function evaluateTaylorCoeffs(coeffs: readonly number[], x0: number, x: number): number {
  const dx = x - x0;
  let sum = 0;
  // Horner's method for numerical stability
  for (let k = coeffs.length - 1; k >= 0; k--) {
    sum = sum * dx + coeffs[k];
  }
  return sum;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Formats the non-negative magnitude of a Taylor polynomial coefficient into clean LaTeX.
 * Recognizes exact small-denominator fractions (e.g. 1/6, 1/120, 1/5040) and uses adaptive
 * significant figures / scientific notation for irrationals so high-order terms never become 0.000.
 */
export function formatTaylorCoeffMagnitudeLatex(absC: number): string {
  if (!Number.isFinite(absC) || absC < 1e-12) return '0';
  const roundedInt = Math.round(absC);
  if (Math.abs(absC - roundedInt) < 1e-9) {
    return String(roundedInt);
  }

  // Exact small-denominator rational recognition (d <= 120)
  for (let d = 2; d <= 120; d++) {
    const p = Math.round(absC * d);
    if (p > 0 && Math.abs(absC - p / d) < 1e-9) {
      const g = gcd(p, d);
      const rp = p / g;
      const rd = d / g;
      return rd === 1 ? String(rp) : `\\frac{${rp}}{${rd}}`;
    }
  }

  // Exact high-order factorial / small-numerator fractions (e.g. 1/720, 1/5040, 1/40320, 1/362880)
  const knownBigDenoms = [144, 160, 180, 192, 240, 320, 360, 480, 504, 600, 720, 840, 960, 1260, 1440, 1680, 2520, 5040, 10080, 40320, 362880, 3628800];
  for (const d of knownBigDenoms) {
    const p = Math.round(absC * d);
    if (p > 0 && p <= 12 && Math.abs(absC - p / d) < 1e-11) {
      const g = gcd(p, d);
      return `\\frac{${p / g}}{${d / g}}`;
    }
  }

  // Also catch general fractions with small numerator p <= 12 and denominator <= 10000
  if (absC < 0.1) {
    for (let p = 1; p <= 12; p++) {
      const d = Math.round(p / absC);
      if (d >= 2 && d <= 10000 && Math.abs(absC - p / d) < 1e-11) {
        const g = gcd(p, d);
        return `\\frac{${p / g}}{${d / g}}`;
      }
    }
  }

  // Adaptive significant digits for irrational coefficients
  if (absC >= 1e-3) {
    return Number(absC.toPrecision(3)).toString();
  }
  const exp = Math.floor(Math.log10(absC));
  const mantissa = (absC / Math.pow(10, exp)).toFixed(2).replace(/\.?0+$/, '');
  return `${mantissa} \\times 10^{${exp}}`;
}

export function formatTaylorJetLatex(
  coeffs: readonly number[],
  x0: number,
  maxVisibleTerms = 6,
): string {
  const order = Math.max(0, coeffs.length - 1);
  const dxVar =
    Math.abs(x0) < 1e-3
      ? 'x'
      : x0 > 0
        ? `(x - ${x0.toFixed(1)})`
        : `(x + ${(-x0).toFixed(1)})`;

  const terms: string[] = [];
  for (let k = 0; k < coeffs.length; k++) {
    const c = coeffs[k];
    if (Math.abs(c) < 1e-12) continue;
    const sign = terms.length === 0 ? (c < 0 ? '-' : '') : c < 0 ? ' - ' : ' + ';
    const mag = formatTaylorCoeffMagnitudeLatex(Math.abs(c));
    if (k === 0) {
      terms.push(`${sign}${mag || '0'}`);
    } else if (k === 1) {
      terms.push(`${sign}${mag === '1' ? '' : mag}${dxVar}`);
    } else {
      terms.push(`${sign}${mag === '1' ? '' : mag}${dxVar}^{${k}}`);
    }
    if (terms.length >= maxVisibleTerms && k < order) {
      terms.push(' + \\cdots');
      break;
    }
  }
  return terms.length > 0 ? `P_{${order}}(x) = ${terms.join('')}` : `P_{${order}}(x) = 0`;
}

// =========================================================================
// Adaptive Simpson Numerical Quadrature
// =========================================================================

function safeEvalIntegralPoint(fn: (x: number) => number, x: number): number {
  const v = fn(x);
  return Number.isFinite(v) ? v : Number.NaN;
}

function simpsonStep(fa: number, fm: number, fb: number, a: number, b: number): number {
  return ((b - a) / 6) * (fa + 4 * fm + fb);
}

/**
 * Adaptive Simpson numerical integration over [a, b].
 * Gracefully handles isolated NaN/discontinuity points and caps recursion depth.
 */
export function adaptiveSimpson(
  fn: (x: number) => number,
  a: number,
  b: number,
  tol = 1e-7,
  maxDepth = 13,
): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b - a) < 1e-12) {
    return 0;
  }
  const sign = b >= a ? 1 : -1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);

  // Split into initial sub-panels to avoid missing oscillatory features or narrow singularities
  const initialPanels = 16;
  const h = (hi - lo) / initialPanels;

  function recurse(
    x0: number,
    x2: number,
    f0: number,
    f1: number,
    f2: number,
    whole: number,
    eps: number,
    depth: number,
  ): number {
    const x1 = 0.5 * (x0 + x2);
    const xmL = 0.5 * (x0 + x1);
    const xmR = 0.5 * (x1 + x2);
    const fmL = safeEvalIntegralPoint(fn, xmL);
    const fmR = safeEvalIntegralPoint(fn, xmR);

    // If any endpoint is undefined (NaN), subdivide or return 0 on tiny undefined gap
    if (!Number.isFinite(f0) || !Number.isFinite(f1) || !Number.isFinite(f2) || !Number.isFinite(fmL) || !Number.isFinite(fmR)) {
      if (depth <= 2) {
        const finiteVals = [f0, fmL, f1, fmR, f2].filter((v) => Number.isFinite(v));
        if (finiteVals.length === 0) return 0;
        const avg = finiteVals.reduce((acc, v) => acc + v, 0) / finiteVals.length;
        return avg * (x2 - x0) * (finiteVals.length / 5);
      }
      const leftVal = recurse(x0, x1, f0, fmL, f1, 0, eps * 0.5, depth - 1);
      const rightVal = recurse(x1, x2, f1, fmR, f2, 0, eps * 0.5, depth - 1);
      return leftVal + rightVal;
    }

    const left = simpsonStep(f0, fmL, f1, x0, x1);
    const right = simpsonStep(f1, fmR, f2, x1, x2);
    const delta = left + right - whole;

    if (depth <= 0 || Math.abs(delta) <= 15 * eps) {
      return left + right + delta / 15;
    }

    return (
      recurse(x0, x1, f0, fmL, f1, left, eps * 0.5, depth - 1) +
      recurse(x1, x2, f1, fmR, f2, right, eps * 0.5, depth - 1)
    );
  }

  let total = 0;
  const panelTol = tol / initialPanels;
  for (let i = 0; i < initialPanels; i++) {
    const x0 = lo + i * h;
    const x2 = lo + (i + 1) * h;
    const x1 = 0.5 * (x0 + x2);
    const f0 = safeEvalIntegralPoint(fn, x0);
    const f1 = safeEvalIntegralPoint(fn, x1);
    const f2 = safeEvalIntegralPoint(fn, x2);
    const whole =
      Number.isFinite(f0) && Number.isFinite(f1) && Number.isFinite(f2)
        ? simpsonStep(f0, f1, f2, x0, x2)
        : Number.NaN;
    total += recurse(x0, x2, f0, f1, f2, whole, panelTol, maxDepth);
  }

  return Number.isFinite(total) ? sign * total : Number.NaN;
}
