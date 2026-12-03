/** Recognise web links only; stored text must never create executable links. */
export function noteLinkParts(text: string): { text: string; href?: string }[] {
  return text.split(/(https:\/\/[^\s<>]+)/g).filter(Boolean).map((part) => {
    if (!part.startsWith("https://")) return { text: part };
    try {
      const url = new URL(part);
      if (url.protocol !== "https:" || url.username || url.password) return { text: part };
      return { text: part, href: url.href };
    } catch {
      return { text: part };
    }
  });
}