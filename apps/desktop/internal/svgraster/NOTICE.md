# resvg.wasm.gz

`resvg.wasm.gz` is `index_bg.wasm` from the npm package
[`@resvg/resvg-wasm`](https://www.npmjs.com/package/@resvg/resvg-wasm) 2.6.2,
gzip-compressed and otherwise unmodified. It is resvg compiled to WebAssembly
with wasm-bindgen.

- License: Mozilla Public License 2.0 (https://mozilla.org/MPL/2.0/)
- Source: https://github.com/yisibl/resvg-js (wasm build of https://github.com/linebender/resvg)

To update it, take `index_bg.wasm` from a newer release, gzip it with
`gzip -9 -c index_bg.wasm > resvg.wasm.gz`, and run `go test ./internal/svgraster`:
the host in `svgraster.go` matches wasm-bindgen imports by name prefix, so a new
import it does not know fails loudly at load time.
