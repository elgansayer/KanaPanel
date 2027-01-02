/** One recognized text region, in normalized page coordinates from the top-left corner. */
export interface LocalOcrBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Native OCR does not report confidence. */
  confidence?: number;
}

export interface LocalOcrPage {
  text: string;
  boxes: LocalOcrBox[];
}
