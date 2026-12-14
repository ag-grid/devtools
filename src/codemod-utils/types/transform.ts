import { type FileMetadata } from '../../ast';
import { type UserConfig, type FsUtils } from '../../types';

export type AstTransformOptions = FileMetadata & AstTransformCliOptions;

export interface AstTransformCliOptions {
  fs: FsUtils;
  userConfig?: UserConfig;
}
