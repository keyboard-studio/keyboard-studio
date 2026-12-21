export interface KpsFontEntry {
  vfsPath: string;
  ttfRelPath: string;
  isOskFont: boolean;
  family?: string;
}

export interface KpsStylesheetEntry {
  vfsPath: string;
  cssRelPath: string;
  cssText: string;
}
