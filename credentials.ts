/**
 * Local credential vault.
 *
 * Keys bound in the Credential Uplink are kept on the device so the agent can
 * talk to the provider directly (useful when the Python core is not running
 * on this machine, e.g. a phone). When the KHAN AI core is reachable the same
 * key is also sent to the core, which keeps its own encrypted-at-rest copy in
 * its local database.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const STORE_KEY = "khan.credentials.v1";

export interface LocalKey {
  name: string;
  value: string;
  savedAt: string;
}

let cache: LocalKey[] | null = null;

async function read(): Promise<LocalKey[]> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(STORE_KEY);
    cache = raw ? (JSON.parse(raw) as LocalKey[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

async function write(list: LocalKey[]) {
  cache = list;
  try {
    await AsyncStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

export async function listLocalKeys(): Promise<LocalKey[]> {
  return read();
}

export async function getLocalKey(name: string): Promise<string> {
  const list = await read();
  return list.find((k) => k.name === name)?.value ?? "";
}

export async function setLocalKey(name: string, value: string) {
  const list = await read();
  const next = list.filter((k) => k.name !== name);
  next.push({ name, value, savedAt: new Date().toISOString() });
  await write(next);
}

export async function clearLocalKey(name: string) {
  const list = await read();
  await write(list.filter((k) => k.name !== name));
}

export function maskKey(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "*".repeat(value.length);
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}
