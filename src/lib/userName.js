/**
 * The name to greet a signed-in person by, or null.
 *
 * Supabase keeps a person's name in `user_metadata`, filled in by the identity
 * provider: Google sends `full_name` (and `name`). Email links carry none.
 * Home and Profile used to read `user.full_name`, a field left over from the
 * platform BillTap started on that a Supabase user never has, so every person
 * was "Hi there" and "You" (found 1 Dec 2026).
 *
 * @param {any} user  the Supabase user, or null
 * @returns {string | null}
 */
export function displayName(user) {
  const meta = user?.user_metadata || {};
  const name = [meta.full_name, meta.name, user?.full_name].find((v) => typeof v === "string" && v.trim());
  return name ? name.trim() : null;
}

/** @param {any} user @returns {string | null} */
export function firstName(user) {
  const name = displayName(user);
  return name ? name.split(/\s+/)[0] : null;
}
