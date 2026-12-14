// 坦克大战 Cloudflare Workers 自定义域名透明网关
// 将自定义域名收到的静态页面、排行榜 API（/api/*）与联机 WebSocket（/ws）透传至源站 Nginx。
// 源站地址通过 wrangler.jsonc 的 vars.ORIGIN_BASE_URL 配置，避免在源码中硬编码真实域名。

export default {
  async fetch(request, env) {
    const originBase = String(env?.ORIGIN_BASE_URL || '').replace(/\/+$/, '');
    if (!originBase) {
      return new Response('Missing ORIGIN_BASE_URL configuration', { status: 500 });
    }

    const incoming = new URL(request.url);
    const targetUrl = `${originBase}${incoming.pathname}${incoming.search}`;

    // 透传请求头并移除原始 Host，由 fetch 自动填充源站 Host（支持 WebSocket Upgrade 握手）
    const headers = new Headers(request.headers);
    headers.delete('host');

    const init = {
      method: request.method,
      headers,
      redirect: 'manual',
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
    }

    return fetch(targetUrl, init);
  },
};
