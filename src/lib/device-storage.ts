/**
 * Versioned JSON on this device, separate for each account. The version is part of the key, so an app
 * version that does not know a newer format never reads, overwrites or deletes it.
 *
 * On web, call these from effects or event handlers only: `localStorage` does not exist while the
 * server renders.
 */
function keyOf(userId: string, name: string): string {
  return `follow:v1:${userId}:${name}`;
}

/** The stored value, or `null` when there is none or `isValid` rejects it. */
export function readStored<T>(
  userId: string,
  name: string,
  isValid: (value: unknown) => value is T
): T | null {
  const key = keyOf(userId, name);
  try {
    const raw = globalThis.localStorage?.getItem(key) ?? null;
    if (raw === null) {
      return null;
    }
    const value: unknown = JSON.parse(raw);
    if (isValid(value)) {
      return value;
    }
    console.warn(`[device-storage] ${key} has an unexpected shape`);
  } catch (error) {
    console.warn(`[device-storage] reading ${key} failed`, error);
  }
  return null;
}

/** Stores a value and returns whether it was saved. */
export function writeStored(userId: string, name: string, value: unknown): boolean {
  const key = keyOf(userId, name);
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`[device-storage] writing ${key} failed`, error);
    return false;
  }
}

/** Names of the user's stored values that start with `prefix`. */
export function storedNames(userId: string, prefix: string): string[] {
  const userPrefix = keyOf(userId, '');
  const names: string[] = [];
  try {
    const storage = globalThis.localStorage;
    const length = storage?.length ?? 0;
    for (let index = 0; index < length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(userPrefix + prefix)) {
        names.push(key.slice(userPrefix.length));
      }
    }
  } catch (error) {
    console.warn(`[device-storage] listing ${userPrefix}${prefix} failed`, error);
  }
  return names;
}

/** Removes a value and returns whether it is gone. */
export function removeStored(userId: string, name: string): boolean {
  const key = keyOf(userId, name);
  try {
    globalThis.localStorage.removeItem(key);
    return true;
  } catch (error) {
    console.warn(`[device-storage] removing ${key} failed`, error);
    return false;
  }
}
