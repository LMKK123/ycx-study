export function validateAssetBase(value) {
  if (!value) return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('书库存储地址必须是无凭据、无查询参数的 HTTPS 地址');
  }
  return `${url.href.replace(/\/+$/, '')}/`;
}

export function resolveAssetUrl(path, base) {
  if (typeof path !== 'string' || !path || !path.startsWith('library/') ||
      path.split('/').some(part => !part || part === '.' || part === '..') ||
      /[\\%?#:\x00-\x1f]/.test(path)) {
    throw new Error('书库资源路径无效');
  }
  return new URL(path.split('/').map(encodeURIComponent).join('/'), base).href;
}
