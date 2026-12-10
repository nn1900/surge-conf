// Single source of truth for browser routes and the production SPA fallback.
export const routes = Object.freeze({ overview: '/', settings: '/settings' })
export const isPagePath = path => Object.values(routes).includes(path === '/' ? path : path.replace(/\/$/, ''))
