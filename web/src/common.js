// Small shared helpers for the page: the address's switches and loading binary and JSON data.
const q = new URLSearchParams(location.search);
export const params = { shot: q.has('shot'), t: q.has('t') ? parseFloat(q.get('t')) : null, get: k => q.get(k) };

export async function loadBin(url, Type = Float32Array) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  return new Type(await r.arrayBuffer());
}
export const loadJSON = async url => (await fetch(url)).json();
