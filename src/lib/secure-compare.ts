import { createHash, timingSafeEqual } from "node:crypto";

const md5 = (text: string) => createHash("md5").update(text).digest("hex");

// As ActiveSupport::SecurityUtils.secure_compare: digests compared in constant time, then the strings.
export function secureCompare(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(md5(a)), Buffer.from(md5(b))) && a === b;
}
