import { MINI_APP_IDS, getModule } from './modules';

// Derives {routeName: moduleId} straight from the existing module registry
// instead of a hand-maintained duplicate list — adding a new mini-app to
// modules.ts automatically gets contextual news coverage here too. A route
// that goes through the tabs ({name:'Main', params:{screen:'Chat'}}) is
// followed down to the innermost `screen` name, since that's the registered
// route name a navigation state listener sees.
function innermostRouteName(route: { name: string; params?: any }): string {
  let current = route;
  while (current.params && typeof current.params === 'object' && typeof current.params.screen === 'string') {
    current = { name: current.params.screen, params: current.params.params };
  }
  return current.name;
}

export const MINI_APP_ROUTE_TO_ID: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const id of MINI_APP_IDS) {
    const module = getModule(id);
    if (module?.route) {
      map[innermostRouteName(module.route)] = id;
    }
  }
  return map;
})();

export function miniAppIdForRoute(routeName: string | undefined): string | null {
  if (!routeName) return null;
  return MINI_APP_ROUTE_TO_ID[routeName] ?? null;
}
