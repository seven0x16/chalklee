import type { WordAsset } from "../model";
import { maxWsdAssetBytes, WsdAssetLimitError } from "./limits";

// Match the rendered image, including its crop, filters and transform.
// The hash only selects candidates. Always compare the actual bytes.
function keyOf({ mime, bytes }: WordAsset) {
  let hash = 0;
  for (let i = 0; i < bytes.length; i++) hash = (Math.imul(hash, 31) + bytes[i]) | 0;
  return mime + ":" + bytes.length + ":" + hash;
}

function equal(a: Uint8Array, b: Uint8Array) {
  if (a === b) return true;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Each occurrence keeps its own placement. Only the image bytes and
 * the asset index used for preview and conversion are shared. */
export class WsdAssets {
  readonly items: WordAsset[] = [];
  private readonly indices = new Map<string, number[]>();
  private readonly keys = new WeakMap<WordAsset, string>();
  private bytes = 0;

  constructor(private readonly limit = maxWsdAssetBytes) {}

  add(asset: WordAsset) {
    const index = this.tryAdd(asset);
    if (index === undefined) throw new WsdAssetLimitError();
    return index;
  }

  tryAdd(asset: WordAsset) {
    const key = this.keys.get(asset) ?? keyOf(asset), candidates = this.indices.get(key);
    if (candidates) {
      for (const index of candidates) if (equal(this.items[index].bytes, asset.bytes)) return index;
    }
    if (this.bytes + asset.bytes.length > this.limit) return;
    this.bytes += asset.bytes.length;
    const index = this.items.push(asset) - 1;
    this.keys.set(asset, key);
    if (candidates) candidates.push(index);
    else this.indices.set(key, [index]);
    return index;
  }

  // A partially read form must not leave unused pictures in a text document.
  rollback(start: number) {
    while (this.items.length > start) {
      const asset = this.items.pop()!;
      this.bytes -= asset.bytes.length;
      const key = this.keys.get(asset)!, candidates = this.indices.get(key)!;
      candidates.pop();
      if (!candidates.length) this.indices.delete(key);
    }
  }
}
