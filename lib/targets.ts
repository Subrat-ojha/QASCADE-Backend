export function targetUrls(text: string): string[] {
  const pattern = /(?:^|[\s("'<\[])(https?:\/\/[^\s<>"`]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(?::\d+)?(?:[/?#][^\s<>"`]*)?|localhost(?::\d+)(?:[/?#][^\s<>"`]*)?)/gi;
  const urls = new Set<string>();
  for (const match of text.matchAll(pattern)) {
    const candidate = match[1].replace(/[),.;\]]+$/, "");
    const scheme = /^localhost(?::|\/|$)/i.test(candidate) ? "http://" : "https://";
    try {
      const url = new URL(/^https?:\/\//i.test(candidate) ? candidate : `${scheme}${candidate}`);
      if ((url.protocol === "http:" || url.protocol === "https:") && url.hostname && !url.username && !url.password) urls.add(url.href);
    } catch {
      // Malformed targets are clarified by the composer rather than guessed.
    }
  }
  return [...urls];
}
