// The git hooks the floor answers. One list, because five places have to agree on it:
// the shims init and update install, the shim entry points, doctor's wiring check, and
// uninstall's restore. A hook added in one of them and forgotten in another is a floor
// that silently does not run.

/** Every hook `ai-eng git <hook>` answers. `prepare-commit-msg` is the quiet one: it
 *  judges nothing and only records how git made the message, which is the one signal
 *  that tells an amend from a new commit. */
export const FLOOR_HOOKS = ["pre-commit", "prepare-commit-msg", "commit-msg", "pre-push"] as const;
