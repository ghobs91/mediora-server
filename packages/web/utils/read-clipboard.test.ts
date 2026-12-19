import { describe, expect, it, vi } from 'vitest';

import { readClipboardText } from './read-clipboard';

describe('readClipboardText', () => {
  it('returns clipboard text when the Clipboard API is available', async () => {
    const prompt = vi.fn();
    const result = await readClipboardText({
      clipboard: { readText: async () => 'magnet:?xt=1' },
      prompt,
    });

    expect(result).toBe('magnet:?xt=1');
    expect(prompt).not.toHaveBeenCalled();
  });

  it('falls back to prompt when navigator.clipboard is undefined', async () => {
    const prompt = vi.fn(() => 'magnet:?xt=1');
    const result = await readClipboardText({ clipboard: undefined, prompt });

    expect(result).toBe('magnet:?xt=1');
    expect(prompt).toHaveBeenCalledWith('Paste magnet link');
  });

  it('falls back to prompt when reading the clipboard is rejected', async () => {
    const prompt = vi.fn(() => 'magnet:?xt=2');
    const result = await readClipboardText({
      clipboard: {
        readText: async () => {
          throw new DOMException('Read permission denied.', 'NotAllowedError');
        },
      },
      prompt,
    });

    expect(result).toBe('magnet:?xt=2');
    expect(prompt).toHaveBeenCalledWith('Paste magnet link');
  });

  it('returns null when the prompt is cancelled', async () => {
    const result = await readClipboardText({
      clipboard: undefined,
      prompt: () => null,
    });

    expect(result).toBeNull();
  });
});
