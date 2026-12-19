interface ClipboardLike {
  readText?: () => Promise<string>;
}

interface ReadClipboardDeps {
  clipboard?: ClipboardLike;
  prompt?: (message: string) => string | null;
}

/**
 * Reads text from the clipboard, falling back to a manual prompt when the
 * Clipboard API is unavailable (non-secure context / blocked) or rejected.
 * Returns null when nothing could be read or the prompt was cancelled.
 */
export async function readClipboardText(
  deps: ReadClipboardDeps = {}
): Promise<string | null> {
  const clipboard =
    deps.clipboard ??
    (typeof navigator !== 'undefined' ? navigator.clipboard : undefined);
  const prompt =
    deps.prompt ??
    (typeof window !== 'undefined' && typeof window.prompt === 'function'
      ? window.prompt.bind(window)
      : undefined);

  if (clipboard?.readText) {
    try {
      return await clipboard.readText();
    } catch {
      // Clipboard access can be denied (permissions, iframe, insecure origin).
    }
  }

  if (!prompt) {
    return null;
  }

  return prompt('Paste magnet link');
}
