// React Navigation 7 pushes a second copy of a screen on `navigate`. For the
// tabs that meant a second copy of the whole app on top of the current screen,
// so "go home" after deleting something led back to it. Going to the tabs now
// closes what is above them instead.
export function backToTabs(original: any) {
  return {
    getStateForAction(state: any, action: any, options: any) {
      const toTabs = action.type === 'NAVIGATE' && action.payload?.name === 'Main';
      return original.getStateForAction(
        state,
        toTabs ? { ...action, payload: { ...action.payload, pop: true } } : action,
        options,
      );
    },
  };
}
