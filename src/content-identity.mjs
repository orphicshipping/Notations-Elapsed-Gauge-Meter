import {createHash} from 'node:crypto';

/** MicroGauge JSON encoding v1, not a cross-language canonicalization standard.
 * Object keys use JavaScript UTF-16 sort order; arrays retain order. JSON.stringify
 * renders strings and finite binary64 numbers, including -0 as 0. No Unicode
 * normalization. Reject lossy/non-JSON objects rather than silently dropping data.
 */
export function canonicalJSON(value) {
  function encode(item, depth) {
    if (depth > 32) throw new TypeError('Content identity nesting limit exceeded');
    if (item === null || typeof item === 'boolean' || typeof item === 'string') return JSON.stringify(item);
    if (typeof item === 'number' && Number.isFinite(item)) return JSON.stringify(item);
    if (typeof item !== 'object' || item === null) throw new TypeError('Content identity requires finite JSON data');
    if (Object.getOwnPropertySymbols(item).length) throw new TypeError('Symbol properties are not JSON data');
    const descriptors = Object.getOwnPropertyDescriptors(item);
    if (Object.values(descriptors).some(d => !Object.hasOwn(d, 'value'))) throw new TypeError('Accessors are not JSON data');
    if (Array.isArray(item)) {
      if (Object.keys(descriptors).length !== item.length + 1) throw new TypeError('Sparse or extended arrays are not JSON data');
      const values = [];
      for (let i = 0; i < item.length; i++) {
        if (!Object.hasOwn(descriptors, String(i))) throw new TypeError('Sparse arrays are not JSON data');
        values.push(encode(descriptors[i].value, depth + 1));
      }
      return '[' + values.join(',') + ']';
    }
    if (Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) throw new TypeError('Plain JSON objects required');
    if (Object.values(descriptors).some(d => !d.enumerable)) throw new TypeError('Hidden properties are not JSON data');
    return '{' + Object.keys(descriptors).sort().map(key => JSON.stringify(key) + ':' + encode(descriptors[key].value, depth + 1)).join(',') + '}';
  }
  return encode(value, 0);
}

export function contentSHA256(value) {
  return createHash('sha256').update(canonicalJSON(value), 'utf8').digest('hex');
}
