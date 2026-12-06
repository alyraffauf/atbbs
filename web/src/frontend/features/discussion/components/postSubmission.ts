import type { PostSubmission } from "@atbbs/core/discussion";

const TID_ALPHABET = "234567abcdefghijklmnopqrstuvwxyz";
let lastTimestamp = 0n;
let clockId: bigint | undefined;

export function newPostSubmission(): PostSubmission {
  const now = Date.now();
  const timestamp = BigInt(now) * 1000n;
  lastTimestamp = timestamp > lastTimestamp ? timestamp : lastTimestamp + 1n;
  clockId ??= BigInt(crypto.getRandomValues(new Uint16Array(1))[0] & 1023);

  let value = (lastTimestamp << 10n) | clockId;
  let rkey = "";
  for (let digit = 0; digit < 13; digit++) {
    rkey = TID_ALPHABET[Number(value & 31n)] + rkey;
    value >>= 5n;
  }
  return { rkey, createdAt: new Date(now).toISOString() };
}
