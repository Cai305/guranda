import { CommonActions, StackActions } from '@react-navigation/native';

/**
 * Closes a picker or editor and hands its result to the screen that opened it.
 *
 * `navigate(screen, params)` opens a NEW copy of that screen, which starts
 * empty: the draft, the clips and settings such as "contacts only" are lost.
 * This goes back to the copy that is already there and adds the result to its
 * params. Returns false when no such screen is open.
 */
export function returnWithResult(navigation: any, screenName: string, params: Record<string, unknown>): boolean {
  const state = navigation.getState();

  // The screen may sit inside a tab or a nested stack, so search downwards,
  // remembering which navigator holds it.
  const find = (route: any, navigatorKey: string): { source: string; target: string } | null => {
    const nested = route.state?.routes ?? [];
    for (let i = nested.length - 1; i >= 0; i -= 1) {
      const found = find(nested[i], route.state.key);
      if (found) return found;
    }
    return route.name === screenName ? { source: route.key, target: navigatorKey } : null;
  };

  for (let i = state.index - 1; i >= 0; i -= 1) {
    const found = find(state.routes[i], state.key);
    if (!found) continue;
    navigation.dispatch(StackActions.pop(state.index - i));
    // Without naming the navigator, a nested screen never receives the result.
    navigation.dispatch({ ...CommonActions.setParams(params), ...found });
    return true;
  }
  return false;
}
