// The local R2 bucket behind the MEDIA binding, emptied, with each call the Worker makes to it noted.
// The tests and the Worker share an isolate, so spying on the binding's class catches the Worker's calls.
import { env } from "cloudflare:test";
import { vi } from "vitest";

const METHODS = ["get", "head", "put", "delete", "createMultipartUpload", "resumeMultipartUpload"] as const;

export type TestBucket = Awaited<ReturnType<typeof testBucket>>;

export async function testBucket() {
  const calls: { method: string; key: string }[] = [];
  const failures: Error[] = [];
  let watching = false;
  const bucket = Object.getPrototypeOf(env.MEDIA) as Record<string, (...args: unknown[]) => unknown>;
  for (const method of METHODS) {
    const real = bucket[method]!;
    vi.spyOn(bucket, method).mockImplementation(function (this: R2Bucket, ...args: unknown[]) {
      if (!watching) return real.apply(this, args);
      calls.push({ method, key: String(args[0]) });
      const failure = failures.shift();
      if (failure) return Promise.reject(failure);
      return real.apply(this, args);
    });
  }
  // The test's own look at the bucket, which isn't noted.
  async function quietly<T>(look: () => Promise<T>): Promise<T> {
    watching = false;
    try {
      return await look();
    } finally {
      watching = true;
    }
  }
  const keys = async () => (await env.MEDIA.list()).objects.map(({ key }) => key);
  await quietly(async () => env.MEDIA.delete(await keys()));

  return {
    calls,
    keys,
    // The next call to the bucket fails with this.
    failNext: (message = "We encountered an internal error. (10001)") => failures.push(new Error(message)),
    store: (key: string, bytes: Uint8Array) => quietly(() => env.MEDIA.put(key, bytes)),
    object: (key: string) =>
      quietly(async () => {
        const stored = await env.MEDIA.get(key);
        return stored && { bytes: new Uint8Array(await stored.arrayBuffer()), type: stored.httpMetadata?.contentType };
      }),
  };
}
