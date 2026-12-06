import { previewMediaType } from '@gamedevpl/contract';

export function isSourceAsset(file: { path: string; encoding?: string }) {
  if (previewMediaType(file.path)) return true;
  if (file.encoding) return file.encoding === 'base64';
  // Older Studio responses only identify binary files by path.
  return !/\.(?:[cm]?[jt]sx?|json|css|html?|md|txt|svg|xml|ya?ml|toml|csv|glsl|wgsl|frag|vert)$/i.test(file.path);
}
