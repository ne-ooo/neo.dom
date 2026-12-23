# Performance benchmarks

Run the benchmark suite with:

```bash
lpm run bench -- --run
```

## Environment

- **Package:** `@lpm.dev/neo.dom@1.0.0`
- **Dependency:** `parse5@8.0.1`
- **Runtime:** Node.js `v24.22.1`
- **OS / Arch:** macOS `27.2.1` (`darwin arm64`)
- **Methodology:** Baseline (`2b222d4`) and optimized measurements were collected in separate runs of `lpm run bench -- --run` (Vitest `3.2.7`). Every fixture selects the intended element rather than a leading text node, and every measured result updates a benchmark sink. `innerHTML` is **uncached**.

## HTML Parsing (`test/benchmarks/parsing.bench.ts`)

| Benchmark | Baseline (`2b222d4`) | Optimized | Speedup |
|---|---:|---:|---:|
| Simple HTML | 186,739 ops/s | 662,686 ops/s | 3.55× |
| Complex HTML | 25,221 ops/s | 71,178 ops/s | 2.82× |
| HTML with entities | 181,755 ops/s | 541,426 ops/s | 2.98× |
| Large HTML (100 elements) | 8,817 ops/s | 22,002 ops/s | 2.50× |
| Deeply nested HTML (20 levels) | 51,159 ops/s | 131,403 ops/s | 2.57× |
| Many attributes (20 attrs) | 56,408 ops/s | 126,988 ops/s | 2.25× |
| Document-level comments (10,000 nodes) | 124.7 ops/s | 428.9 ops/s | 3.44× |
| Wide document (20,000 elements, `parse5` baseline) | 265.4 ops/s | 242.3 ops/s | — |
| Wide document (20,000 elements, `neo.dom`) | 47.7 ops/s | 174.1 ops/s | 3.65× |
| Foster parenting (10,000 repetitions) | 39.8 ops/s | 221.5 ops/s | 5.57× |

> Note: In Vitest TypeScript execution above, `Wide document (20,000 elements)` is `1.39×` of raw `parse5` (`5.74 ms` vs `4.13 ms`, improved from `5.56×`). Against the built ESM output (`dist/index.js`), `neo.dom` parses the 20,000-element wide document in `4.58 ms` vs `4.25 ms` for raw `parse5` (`1.08×`), and foster parenting (10,000 repetitions) in `3.74 ms` vs `45.24 ms` for raw `parse5` (`12.1×` faster).

## DOM Construction & Mutations (`test/benchmarks/mutations.bench.ts`)

| Benchmark | Baseline (`2b222d4`) | Optimized | Speedup |
|---|---:|---:|---:|
| Construct 10,000 text leaves | 221.3 ops/s | 1,949.9 ops/s | 8.81× |
| Construct 10,000 attribute-less elements | 131.6 ops/s | 1,491.6 ops/s | 11.34× |
| Create 10,000 common elements through `Document` | 129.0 ops/s | 1,654.5 ops/s | 12.82× |
| Ignore 50,000 replacements for a detached element | 84,857 ops/s | 87,028 ops/s | 1.03× |
| Set and remove 4,000 attributes in insertion order | 597.2 ops/s | 1,889.5 ops/s | 3.16× |
| Replace one node with 2,000 nodes as one batch | 651.2 ops/s | 2,819.6 ops/s | 4.33× |
| Replace one node with 2,000 existing siblings as one batch | 463.6 ops/s | 1,841.8 ops/s | 3.97× |
| Replace with 100 occurrences of one 10,000-child fragment | 90.8 ops/s | 395.0 ops/s | 4.35× |
| Re-append an unchanged tail in 100,000 siblings | 15.28M ops/s | 22.57M ops/s | 1.48× |
| Deep-clone 50,000 wide leaves | 28.2 ops/s | 365.9 ops/s | 12.98× |

## HTML Serialization (`test/benchmarks/serialization.bench.ts`)

| Benchmark | Baseline (`2b222d4`) | Optimized | Speedup |
|---|---:|---:|---:|
| Serialize simple element | 1.25M ops/s | 4.02M ops/s | 3.21× |
| Serialize complex element | 133.6k ops/s | 424.9k ops/s | 3.18× |
| Serialize element with attributes | 1.12M ops/s | 3.45M ops/s | 3.09× |
| Serialize large document (100 elements) | 19.2k ops/s | 67.5k ops/s | 3.52× |
| `element.innerHTML` getter (uncached) | 139.0k ops/s | 451.1k ops/s | 3.24× |
| Serialize programmatic element (4,000 attributes) | 3,696 ops/s | 8,968 ops/s | 2.43× |
| Serialize 10,000 empty elements | 329.5 ops/s | 1,596.0 ops/s | 4.84× |
| Escape large mixed text payload in one pass | 36.3 ops/s | 85.0 ops/s | 2.34× |
| Escape large mixed attribute payload in one pass | 30.6 ops/s | 89.8 ops/s | 2.93× |

## DOM Traversal (`test/benchmarks/traversal.bench.ts`)

| Benchmark | Baseline (`2b222d4`) | Optimized | Speedup |
|---|---:|---:|---:|
| Iterate all nodes (medium tree) | 1.15M ops/s | 1.41M ops/s | 1.22× |
| Iterate elements only (medium tree) | 1.14M ops/s | 1.40M ops/s | 1.22× |
| Iterate large tree (100 elements) | 383.0k ops/s | 413.3k ops/s | 1.08× |
| Iterate deep tree (20 levels) | 1.46M ops/s | 1.48M ops/s | 1.01× |
| Iterate with filter (medium tree) | 720.0k ops/s | 954.0k ops/s | 1.33× |
| Bidirectional iteration | 548.3k ops/s | 956.3k ops/s | 1.74× |
| Follow `nextSibling` links (20,000 siblings) | 27,761 ops/s | 21,261 ops/s | 0.77× |
| `TreeWalker.previousNode` (accepted tail fast path) | 7.99M ops/s | 12.25M ops/s | 1.53× |
| `TreeWalker.previousNode` (full 50,000-child skipped scan) | 380.0 ops/s | 808.3 ops/s | 2.13× |

## Benchmark Design Notes

- `neo.dom` does not cache `innerHTML`; every `innerHTML` measurement runs full serialization.
- The parsing suite includes a raw `parse5` baseline, a 20,000-element wide document, 10,000 document-level comments, and 10,000 foster-parenting repetitions.
- The mutation suite covers lazy leaf construction, 4,000 attribute set/remove cycles, batched 2,000-node replacements, 100 repeated references to one 10,000-child fragment, same-position tail re-appends in 100,000 siblings, and deep-cloning 50,000 wide leaves.
- The serialization suite measures uncached `innerHTML`, 4,000 programmatic attributes, 10,000 empty elements without collection allocation, and one-pass escaping on large mixed text and attribute payloads.
- The traversal suite measures `NodeIterator` forward/backward/filtered walks, 20,000 sibling links, and `TreeWalker.previousNode` on both an accepted tail and a 50,000-child skipped scan.
