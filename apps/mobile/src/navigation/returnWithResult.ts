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

  // The screen may sit inside a tab or a nested stack, so search downwards.
  const keyIn = (route: any): string | null => {
    const nested = route.state?.routes ?? [];
    for (let i = nested.length - 1; i >= 0; i -= 1) {
      const key = keyIn(nested[i]);
      if (key) return key;
    }
    return route.name === screenName ? route.key : null;
  };

  for (let i = state.index - 1; i >= 0; i -= 1) {
    const key = keyIn(state.routes[i]);
    if (!key) continue;
    navigation.dispatch(StackActions.pop(state.index - i));
    navigation.dispatch({ ...CommonActions.setParams(params), source: key });
    return true;
  }
  return false;
}
