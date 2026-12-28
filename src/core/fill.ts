/** Whether a text is a web address that Discord accepts. */
export const isLink = (text: string) => /^https?:\/\//i.test(text) && URL.canParse(text);

/** Fills {placeholders} in one pass, so a server named "{user}" isn't expanded again. */
export const fill = (template: string, values: Record<string, string>, limit = 2000) =>
  template.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match).slice(0, limit);
