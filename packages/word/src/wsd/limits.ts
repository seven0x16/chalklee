// Keep the input limit in sync with single-document conversion. Check it
// before cloning the tab's buffer, and also for direct parser callers.
export const maxWsdFileBytes = 100 * 1024 * 1024;
export const maxWsdPictureBytes = 16 * 1024 * 1024;

export function checkWsdSize(bytes: number) {
  if (bytes > maxWsdFileBytes) throw new Error("这份 EE 原稿超过 100 MB，请在 EE 中拆分后再打开。");
}

/** Distinguish an image budget failure from a structural limit such as row count. */
export class WsdOutputSizeError extends Error {
  constructor() {
    super("EE 文档不能超过 100 MB，单张图片不能超过 16 MB。请压缩图片或拆分后再导出。");
  }
}

export function checkWsdImageSize(bytes: number, total: number) {
  if (bytes > maxWsdPictureBytes || total > maxWsdFileBytes) throw new WsdOutputSizeError();
}

// Embedded bitmap data grows by a third when encoded in a standalone SVG.
// Allow room for the surrounding artwork, but bound the retained result
// even when a small file expands into many different drawings.
export const maxWsdAssetBytes = 144 * 1024 * 1024;

export class WsdAssetLimitError extends Error {
  constructor() {
    super("这份 EE 原稿的插图展开后超过 144 MB，请在 EE 中压缩图片或拆分文档后再打开。");
  }
}
