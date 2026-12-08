// GitHub Pages 项目站点部署在 /aiwebsite/ 子路径下，所有站内链接都要带上 BASE_URL
const rawBase = import.meta.env.BASE_URL;
export const basePath = rawBase.endsWith('/') ? rawBase : `${rawBase}/`; // 始终以 / 结尾
export const withBase = (path: string) => `${basePath}${path.replace(/^\//, '')}`;
