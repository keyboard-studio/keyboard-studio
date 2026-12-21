export interface KpsFontEntry {
  /** VFS path, keyboard-root-relative: "shared/fonts/sil/andika_subsets/AndikaAfr-R.ttf" */
  vfsPath: string;
  /** Repo-relative path: "release/shared/fonts/sil/andika_subsets/AndikaAfr-R.ttf" */
  ttfRelPath: string;
  /** True if referenced by <OSKFont>/<DisplayFont> (vs <File>-only). */
  isOskFont: boolean;
  family?: string;
}

/**
 * The fonts the starting keyboard's `.kps` packages, as the produced package must re-declare them
 * (criteria 8 "all required fonts", 9 font licensing, 10 "font is selected").
 */
export interface PackageFontSet {
  files: string[];
  /** The `<OSKFont>` selection, when the base made one (one of `files`). */
  oskFont?: string;
  displayFont?: string;
}

export interface KpsStylesheetEntry {
  vfsPath: string;
  cssRelPath: string;
  cssText: string;
}
