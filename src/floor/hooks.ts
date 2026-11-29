// The git hooks the floor answers. One list, because four places have to agree on it:
// the shims init and update install, the shim entry points, doctor's wiring check, and
// uninstall's restore. A hook added in one of them and forgotten in another is a floor
// that silently does not run.

/** Every hook `ai-eng git <hook>` answers. */
export const FLOOR_HOOKS = ["pre-commit", "commit-msg", "pre-push"] as const;
