const S32 = "234567abcdefghijklmnopqrstuvwxyz";

export function newTid(): string {
  const micros = BigInt(Date.now()) * BigInt(1000) + BigInt(Math.floor(Math.random() * 1000));
  let n = (micros << BigInt(10)) | BigInt(Math.floor(Math.random() * 1024));
  let out = "";
  for (let i = 0; i < 13; i++) {
    out = S32[Number(n & BigInt(31))] + out;
    n >>= BigInt(5);
  }
  return out;
}
