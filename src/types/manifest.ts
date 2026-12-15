export interface PackageManifest {
  name: string;
  versions: Array<VersionManifest>;
}

export interface VersionManifest {
  version: string;
  codemodPath: string;
  transforms: Array<TransformManifest>;
  /** The codemod needs the user's charts setup, supplied with the `--charts` argument */
  requiresChartsArgument?: boolean;
}

export interface TransformManifest {
  name: string;
  description: string;
}
