// A name written in the other direction (an English name on a Hebrew screen, or the reverse) is
// isolated, so punctuation such as the dot in "Noa R." stays on the correct side of the name.
// For plain text inside a sentence; where the name is its own element, wrap it in <bdi> instead.
export function isolateName(name: string, lang: 'en' | 'he'): string {
  const foreign = lang === 'he' ? /[A-Za-z]/ : /[֐-׿]/
  return foreign.test(name) ? `⁨${name}⁩` : name
}
