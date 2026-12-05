// A sum of many terms as one FFmpeg expression. FFmpeg reads "a+b+c+…" as a chain nested as deep as it has terms, and
// newer FFmpeg builds (the Mac app's) refuse an expression past about 100 levels: the render stops with "Cannot
// allocate memory" before its first frame (a 1.6 s eased zoom is 97 terms). Grouped in a balanced tree of brackets,
// the same sum stays a few levels deep however many terms it has. No imports: any module can use it.

/** The terms added up (empty: "0"): up to 16 as they are, "a+b+c"; more in bracketed groups of 4, a balanced tree. */
export function sumExpr(terms: string[]): string {
  if (!terms.length) return "0";
  if (terms.length <= 16) return terms.join("+");
  return grouped(terms);
}
function grouped(terms: string[]): string {
  if (terms.length <= 4) return terms.length === 1 ? terms[0] : `(${terms.join("+")})`;
  const groups: string[] = [];
  for (let i = 0; i < terms.length; i += 4) groups.push(grouped(terms.slice(i, i + 4)));
  return grouped(groups);
}

/** How deep FFmpeg nests an expression: brackets, plus the longest run of + or * at one level (for the tests). */
export function exprDepth(e: string): number {
  let best = 0;
  const stack: number[] = [0];
  for (const c of e) {
    if (c === "(") stack.push(0);
    else if (c === ")") stack.pop();
    else if (c === "+" || c === "*") stack[stack.length - 1]++;
    best = Math.max(best, stack.length - 1 + stack[stack.length - 1]);
  }
  return best;
}
