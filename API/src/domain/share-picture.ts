/** The picture a shared link shows, in the size Facebook and messaging apps ask for. */
export const SHARE_PICTURE_SIZE = { width: 1200, height: 630 } as const;

export interface SharePictureText {
  readonly title: string;
  /** One or two short lines under it. */
  readonly lines: readonly string[];
}

export interface SharePictures {
  /** A PNG of `SHARE_PICTURE_SIZE`. */
  draw(text: SharePictureText): Promise<Buffer<ArrayBuffer>>;
}
