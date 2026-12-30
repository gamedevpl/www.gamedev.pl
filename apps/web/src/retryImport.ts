const RETRY_DELAYS_MS = [400, 1200];

// One dropped request must not cost the visitor the page.
export async function retryImport<T>(load: () => Promise<T>): Promise<T> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await load();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return load();
}
