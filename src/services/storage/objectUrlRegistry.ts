/**
 * Centralized registry ensuring every created ObjectURL is eventually revoked
 * to prevent memory leaks during long editing sessions.
 */
class ObjectUrlRegistry {
  private readonly urls = new Map<string, string>();

  register(key: string, blob: Blob): string {
    const existing = this.urls.get(key);
    if (existing) {
      URL.revokeObjectURL(existing);
    }
    const url = URL.createObjectURL(blob);
    this.urls.set(key, url);
    return url;
  }

  get(key: string): string | undefined {
    return this.urls.get(key);
  }

  revoke(key: string): void {
    const url = this.urls.get(key);
    if (url) {
      URL.revokeObjectURL(url);
      this.urls.delete(key);
    }
  }

  revokeAll(): void {
    for (const url of this.urls.values()) {
      URL.revokeObjectURL(url);
    }
    this.urls.clear();
  }
}

export const objectUrlRegistry = new ObjectUrlRegistry();
