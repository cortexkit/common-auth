export interface ImportReference {
  specifier: string
  start: number
  end: number
}

interface Token {
  text: string
  start: number
  end: number
  endsCondition: boolean
}

// This tokenizer handles the grammar subset used by our TUI sources. Bun's
// scanImports does not give us the offsets needed to rewrite module strings.
// If a dynamic import cannot be classified as a string literal, fail the build
// rather than guessing which module to copy.
export function parseImports(
  code: string,
  filename: string,
): ImportReference[] {
  const tokens: Token[] = []
  let position = 0
  const scan = (templateExpression = false): void => {
    let depth = 0
    const conditions: boolean[] = []
    let previous: Token | undefined
    let beforePrevious: Token | undefined
    const push = (start: number, endsCondition = false) => {
      const token = {
        text: code.slice(start, position),
        start,
        end: position,
        endsCondition,
      }
      tokens.push(token)
      beforePrevious = previous
      previous = token
    }
    while (position < code.length) {
      const start = position
      const character = code.charAt(position)
      if (/\s/.test(character)) {
        position++
        continue
      }
      if (code.startsWith('//', position)) {
        position = code.indexOf('\n', position)
        if (position < 0) position = code.length
        continue
      }
      if (code.startsWith('/*', position)) {
        const end = code.indexOf('*/', position + 2)
        position = end < 0 ? code.length : end + 2
        continue
      }
      if (character === '"' || character === "'") {
        position++
        while (position < code.length) {
          const next = code[position++]
          if (next === '\\') position++
          else if (next === character) break
        }
        push(start)
        continue
      }
      if (character === '`') {
        position++
        push(start)
        while (position < code.length) {
          if (code[position] === '\\') {
            position += 2
            continue
          }
          if (code[position] === '`') {
            position++
            break
          }
          if (code.startsWith('${', position)) {
            position += 2
            scan(true)
            continue
          }
          position++
        }
        continue
      }
      // After a statement condition, a slash can start a regex statement.
      // After an ordinary call or grouped expression, it represents division.
      if (
        character === '/' &&
        (!previous ||
          previous.endsCondition ||
          [
            '=',
            '(',
            '[',
            '{',
            ',',
            ':',
            ';',
            'return',
            '=>',
            '!',
            '&&',
            '||',
          ].includes(previous.text))
      ) {
        position++
        let inClass = false
        while (position < code.length) {
          const next = code[position++]
          if (next === '\\') {
            position++
            continue
          }
          if (next === '[') inClass = true
          if (next === ']') inClass = false
          if (next === '/' && !inClass) break
        }
        while (/[a-z]/i.test(code[position] ?? '') && position < code.length)
          position++
        push(start)
        continue
      }
      if (templateExpression && character === '}' && depth === 0) {
        position++
        return
      }
      if (character === '{') depth++
      if (character === '}') depth--
      if (character === '(')
        conditions.push(
          previous !== undefined &&
            ['if', 'while', 'for', 'with'].includes(previous.text) &&
            beforePrevious?.text !== '.',
        )
      const endsCondition = character === ')' && (conditions.pop() ?? false)
      if (/[\w$]/.test(character)) {
        position++
        while (position < code.length && /[\w$]/.test(code.charAt(position)))
          position++
      } else position++
      push(start, endsCondition)
    }
  }
  scan()
  const references: ImportReference[] = []
  const add = (token: Token) => {
    if (!/^["']/.test(token.text)) return false
    const specifier = token.text.slice(1, -1).replace(/\\(['"\\])/g, '$1')
    references.push({ specifier, start: token.start, end: token.end })
    return true
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) continue
    if (token.text !== 'import' && token.text !== 'export') continue
    if (tokens[i - 1]?.text === '.') continue
    const next = tokens[i + 1]
    if (!next || next.text === '.') continue
    if (token.text === 'import' && next.text === '(') {
      const argument = tokens[i + 2]
      if (
        !argument ||
        !/^["']/.test(argument.text) ||
        ![')', ','].includes(tokens[i + 3]?.text ?? '')
      ) {
        throw new Error(
          `Non-literal dynamic import in ${filename}: ${code.slice(next.end, code.indexOf(')', next.end))}`,
        )
      }
      add(argument)
    } else if (/^["']/.test(next.text)) {
      add(next)
    } else if (
      ['{', '*', 'type'].includes(next.text) ||
      token.text === 'import'
    ) {
      // Keywords such as `from` can be binding names. The source follows a
      // `from` outside the named bindings, immediately before a module string.
      let inBindings = false
      for (let j = i + 1; j < tokens.length; j++) {
        const candidate = tokens[j]
        if (!candidate) continue
        if (candidate.text === '{') inBindings = true
        if (candidate.text === '}') inBindings = false
        if (inBindings) continue
        if (
          candidate.text === ';' ||
          candidate.text === 'import' ||
          candidate.text === 'export'
        )
          break
        if (candidate.text === 'from') {
          const source = tokens[j + 1]
          if (source && add(source)) {
            i = j + 1
            break
          }
        }
      }
    }
  }
  return references
}

export function isBareSpecifier(specifier: string): boolean {
  return (
    !specifier.startsWith('.') &&
    !specifier.startsWith('/') &&
    !specifier.includes(':')
  )
}
