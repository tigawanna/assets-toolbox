// Package svgraster renders SVG documents to images in pure Go by running
// resvg (compiled to WebAssembly, from the MPL-2.0 @resvg/resvg-wasm package)
// inside the wazero runtime. No cgo, no external processes.
//
// The wasm module was built with wasm-bindgen, so this file supplies the small
// slice of the JavaScript glue it expects: an object heap for the values it
// passes across the boundary (strings, Uint8Arrays, arrays, iterators) and the
// handful of `wbg` imports that operate on them.
package svgraster

import (
	"bytes"
	"compress/gzip"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"math"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
)

//go:embed resvg.wasm.gz
var compressedModule []byte

// MaxDimension bounds the rendered size so a hostile viewBox cannot exhaust memory.
const MaxDimension = 8192

var (
	compileOnce sync.Once
	compileErr  error
	runtime     wazero.Runtime
	compiled    wazero.CompiledModule
)

func load() error {
	compileOnce.Do(func() {
		reader, err := gzip.NewReader(bytes.NewReader(compressedModule))
		if err != nil {
			compileErr = fmt.Errorf("svgraster: open module: %w", err)
			return
		}
		wasm, err := io.ReadAll(reader)
		if err != nil {
			compileErr = fmt.Errorf("svgraster: read module: %w", err)
			return
		}
		ctx := context.Background()
		config := wazero.NewRuntimeConfig()
		// Compiling resvg takes over a second; the on-disk cache makes every
		// launch after the first one start rendering in milliseconds.
		if base, err := os.UserCacheDir(); err == nil {
			if cache, err := wazero.NewCompilationCacheWithDir(filepath.Join(base, "assets-toolbox", "wazero")); err == nil {
				config = config.WithCompilationCache(cache)
			}
		}
		runtime = wazero.NewRuntimeWithConfig(ctx, config)
		compiled, err = runtime.CompileModule(ctx, wasm)
		if err != nil {
			compileErr = fmt.Errorf("svgraster: compile module: %w", err)
			return
		}
		compileErr = registerHost(ctx, runtime, compiled)
	})
	return compileErr
}

// Size returns the intrinsic width and height of an SVG document.
func Size(ctx context.Context, svg []byte) (float64, float64, error) {
	session, err := open(ctx)
	if err != nil {
		return 0, 0, err
	}
	defer session.close(ctx)
	tree, err := session.parse(ctx, svg, `{"font":{"loadSystemFonts":false}}`)
	if err != nil {
		return 0, 0, err
	}
	defer session.call(ctx, "__wbg_resvg_free", uint64(tree))
	return session.size(ctx, tree)
}

// RenderContain rasterizes svg so it fits inside a size×size square while
// keeping its aspect ratio, like sharp's `fit: "contain"`. The returned image
// is at most size×size; the caller centres it.
func RenderContain(ctx context.Context, svg []byte, size int) (image.Image, error) {
	if size < 1 || size > MaxDimension {
		return nil, fmt.Errorf("svgraster: size %d out of range", size)
	}
	session, err := open(ctx)
	if err != nil {
		return nil, err
	}
	defer session.close(ctx)

	options := `{"font":{"loadSystemFonts":false}}`
	probe, err := session.parse(ctx, svg, options)
	if err != nil {
		return nil, err
	}
	width, height, err := session.size(ctx, probe)
	session.call(ctx, "__wbg_resvg_free", uint64(probe))
	if err != nil {
		return nil, err
	}
	fit := map[string]any{"mode": "width", "value": size}
	if height > width {
		fit = map[string]any{"mode": "height", "value": size}
	}
	encoded, err := json.Marshal(map[string]any{
		"fitTo": fit,
		"font":  map[string]any{"loadSystemFonts": false},
	})
	if err != nil {
		return nil, err
	}
	tree, err := session.parse(ctx, svg, string(encoded))
	if err != nil {
		return nil, err
	}
	defer session.call(ctx, "__wbg_resvg_free", uint64(tree))
	return session.render(ctx, tree)
}

// session is one module instance with its own JS-style object heap. A fresh
// instance per render keeps wasm memory from growing across jobs; compiling is
// the expensive step and happens once.
type session struct {
	module api.Module
	heap   *objectHeap
}

type sessionKey struct{}

func open(ctx context.Context) (*session, error) {
	if err := load(); err != nil {
		return nil, err
	}
	s := &session{heap: newObjectHeap()}
	ctx = context.WithValue(ctx, sessionKey{}, s)
	module, err := runtime.InstantiateModule(ctx, compiled, wazero.NewModuleConfig().WithName(""))
	if err != nil {
		return nil, fmt.Errorf("svgraster: instantiate: %w", err)
	}
	s.module = module
	return s, nil
}

func (s *session) close(ctx context.Context) {
	if s.module != nil {
		_ = s.module.Close(ctx)
	}
}

func (s *session) withSession(ctx context.Context) context.Context {
	return context.WithValue(ctx, sessionKey{}, s)
}

func (s *session) call(ctx context.Context, name string, params ...uint64) ([]uint64, error) {
	fn := s.module.ExportedFunction(name)
	if fn == nil {
		return nil, fmt.Errorf("svgraster: missing export %s", name)
	}
	results, err := fn.Call(s.withSession(ctx), params...)
	if err != nil {
		return nil, fmt.Errorf("svgraster: %s: %w", name, err)
	}
	return results, nil
}

// withReturn runs fn with a 16-byte return area carved from the shadow stack,
// mirroring wasm-bindgen's `__wbindgen_add_to_stack_pointer(-16)` pattern.
func (s *session) withReturn(ctx context.Context, fn func(retptr uint32) error) ([3]uint32, error) {
	var out [3]uint32
	results, err := s.call(ctx, "__wbindgen_add_to_stack_pointer", api.EncodeI32(-16))
	if err != nil {
		return out, err
	}
	retptr := uint32(results[0])
	defer s.call(ctx, "__wbindgen_add_to_stack_pointer", api.EncodeI32(16))
	if err := fn(retptr); err != nil {
		return out, err
	}
	memory := s.module.Memory()
	for i := range out {
		value, ok := memory.ReadUint32Le(retptr + uint32(i*4))
		if !ok {
			return out, errors.New("svgraster: return area out of bounds")
		}
		out[i] = value
	}
	return out, nil
}

func (s *session) passString(ctx context.Context, value string) (uint32, uint32, error) {
	results, err := s.call(ctx, "__wbindgen_malloc", uint64(len(value)), 1)
	if err != nil {
		return 0, 0, err
	}
	ptr := uint32(results[0])
	if !s.module.Memory().Write(ptr, []byte(value)) {
		return 0, 0, errors.New("svgraster: string write out of bounds")
	}
	return ptr, uint32(len(value)), nil
}

func (s *session) parse(ctx context.Context, svg []byte, options string) (uint32, error) {
	optionsPtr, optionsLen, err := s.passString(ctx, options)
	if err != nil {
		return 0, err
	}
	svgIndex := s.heap.add(string(svg))
	out, err := s.withReturn(ctx, func(retptr uint32) error {
		_, err := s.call(ctx, "resvg_new", uint64(retptr), uint64(svgIndex), uint64(optionsPtr), uint64(optionsLen), 0)
		return err
	})
	if err != nil {
		return 0, err
	}
	if out[2] != 0 {
		return 0, fmt.Errorf("svgraster: invalid SVG: %s", s.heap.message(s.heap.take(out[1])))
	}
	return out[0], nil
}

func (s *session) size(ctx context.Context, tree uint32) (float64, float64, error) {
	w, err := s.call(ctx, "resvg_width", uint64(tree))
	if err != nil {
		return 0, 0, err
	}
	h, err := s.call(ctx, "resvg_height", uint64(tree))
	if err != nil {
		return 0, 0, err
	}
	width := float64(api.DecodeF32(w[0]))
	height := float64(api.DecodeF32(h[0]))
	if !(width > 0) || !(height > 0) || math.IsInf(width, 0) || math.IsInf(height, 0) {
		return 0, 0, errors.New("svgraster: SVG has no usable width or height")
	}
	return width, height, nil
}

func (s *session) render(ctx context.Context, tree uint32) (image.Image, error) {
	out, err := s.withReturn(ctx, func(retptr uint32) error {
		_, err := s.call(ctx, "resvg_render", uint64(retptr), uint64(tree))
		return err
	})
	if err != nil {
		return nil, err
	}
	if out[2] != 0 {
		return nil, fmt.Errorf("svgraster: render: %s", s.heap.message(s.heap.take(out[1])))
	}
	rendered := out[0]
	defer s.call(ctx, "__wbg_renderedimage_free", uint64(rendered))

	w, err := s.call(ctx, "renderedimage_width", uint64(rendered))
	if err != nil {
		return nil, err
	}
	h, err := s.call(ctx, "renderedimage_height", uint64(rendered))
	if err != nil {
		return nil, err
	}
	if uint32(w[0]) > MaxDimension || uint32(h[0]) > MaxDimension {
		return nil, fmt.Errorf("svgraster: rendered size %dx%d exceeds %d", uint32(w[0]), uint32(h[0]), MaxDimension)
	}

	out, err = s.withReturn(ctx, func(retptr uint32) error {
		_, err := s.call(ctx, "renderedimage_asPng", uint64(retptr), uint64(rendered))
		return err
	})
	if err != nil {
		return nil, err
	}
	if out[2] != 0 {
		return nil, fmt.Errorf("svgraster: encode: %s", s.heap.message(s.heap.take(out[1])))
	}
	encoded, ok := s.heap.take(out[0]).([]byte)
	if !ok {
		return nil, errors.New("svgraster: renderer returned no PNG bytes")
	}
	img, err := png.Decode(bytes.NewReader(encoded))
	if err != nil {
		return nil, fmt.Errorf("svgraster: decode rendered PNG: %w", err)
	}
	return img, nil
}

// --- wasm-bindgen object heap -------------------------------------------------

// Values the module can hold handles to.
type (
	jsError    string
	jsMemory   struct{}
	jsBuffer   struct{} // the ArrayBuffer behind wasm memory
	memoryView struct{ offset, length uint32 }
	jsArray    struct{ items []any }
	jsIterator struct {
		array *jsArray
		next  int
	}
	iterResult struct {
		done  bool
		value any
	}
	undefinedT struct{}
)

var undefined = undefinedT{}

// objectHeap mirrors wasm-bindgen's heap: indices below 132 are reserved
// (128 = undefined, 129 = null, 130 = true, 131 = false).
type objectHeap struct {
	slots []any
	free  []uint32
}

const heapReserved = 132

func newObjectHeap() *objectHeap {
	slots := make([]any, heapReserved)
	for i := range slots {
		slots[i] = undefined
	}
	slots[129] = nil
	slots[130] = true
	slots[131] = false
	return &objectHeap{slots: slots}
}

func (h *objectHeap) add(value any) uint32 {
	if n := len(h.free); n > 0 {
		index := h.free[n-1]
		h.free = h.free[:n-1]
		h.slots[index] = value
		return index
	}
	h.slots = append(h.slots, value)
	return uint32(len(h.slots) - 1)
}

func (h *objectHeap) get(index uint32) any {
	if int(index) >= len(h.slots) {
		return undefined
	}
	return h.slots[index]
}

func (h *objectHeap) drop(index uint32) {
	if index < heapReserved || int(index) >= len(h.slots) {
		return
	}
	h.slots[index] = undefined
	h.free = append(h.free, index)
}

func (h *objectHeap) take(index uint32) any {
	value := h.get(index)
	h.drop(index)
	return value
}

func (h *objectHeap) message(value any) string {
	switch v := value.(type) {
	case jsError:
		return string(v)
	case string:
		return v
	default:
		return fmt.Sprintf("%v", v)
	}
}

// --- host imports -------------------------------------------------------------

func sessionFrom(ctx context.Context) *session {
	s, _ := ctx.Value(sessionKey{}).(*session)
	if s == nil {
		panic("svgraster: host call without a session")
	}
	return s
}

func readString(m api.Module, ptr, length uint32) string {
	data, ok := m.Memory().Read(ptr, length)
	if !ok {
		panic("svgraster: string read out of bounds")
	}
	return string(data)
}

type hostFunc func(ctx context.Context, m api.Module, stack []uint64)

// hostImplementations maps wasm-bindgen import names to Go implementations.
// Keys ending in "_" are prefixes: wasm-bindgen appends a hash to them. The
// three `__wbg_new_<hash>` constructors are told apart by arity in resolveHost.
var hostImplementations = map[string]hostFunc{
	"__wbindgen_memory": func(ctx context.Context, m api.Module, stack []uint64) {
		stack[0] = uint64(sessionFrom(ctx).heap.add(jsMemory{}))
	},
	"__wbg_buffer_": func(ctx context.Context, m api.Module, stack []uint64) {
		stack[0] = uint64(sessionFrom(ctx).heap.add(jsBuffer{}))
	},
	"__wbg_newwithbyteoffsetandlength_": func(ctx context.Context, m api.Module, stack []uint64) {
		stack[0] = uint64(sessionFrom(ctx).heap.add(memoryView{offset: uint32(stack[1]), length: uint32(stack[2])}))
	},
	"__wbindgen_object_drop_ref": func(ctx context.Context, m api.Module, stack []uint64) {
		sessionFrom(ctx).heap.drop(uint32(stack[0]))
	},
	"__wbg_values_": func(ctx context.Context, m api.Module, stack []uint64) {
		heap := sessionFrom(ctx).heap
		array, _ := heap.get(uint32(stack[0])).(*jsArray)
		if array == nil {
			array = &jsArray{}
		}
		stack[0] = uint64(heap.add(&jsIterator{array: array}))
	},
	"__wbg_next_": func(ctx context.Context, m api.Module, stack []uint64) {
		heap := sessionFrom(ctx).heap
		iterator, _ := heap.get(uint32(stack[0])).(*jsIterator)
		result := iterResult{done: true, value: undefined}
		if iterator != nil && iterator.next < len(iterator.array.items) {
			result = iterResult{value: iterator.array.items[iterator.next]}
			iterator.next++
		}
		stack[0] = uint64(heap.add(result))
	},
	"__wbg_done_": func(ctx context.Context, m api.Module, stack []uint64) {
		result, _ := sessionFrom(ctx).heap.get(uint32(stack[0])).(iterResult)
		if result.done {
			stack[0] = 1
		} else {
			stack[0] = 0
		}
	},
	"__wbg_value_": func(ctx context.Context, m api.Module, stack []uint64) {
		heap := sessionFrom(ctx).heap
		result, _ := heap.get(uint32(stack[0])).(iterResult)
		stack[0] = uint64(heap.add(result.value))
	},
	"__wbg_instanceof_Uint8Array_": func(ctx context.Context, m api.Module, stack []uint64) {
		switch sessionFrom(ctx).heap.get(uint32(stack[0])).(type) {
		case []byte, memoryView:
			stack[0] = 1
		default:
			stack[0] = 0
		}
	},
	"__wbindgen_string_get": func(ctx context.Context, m api.Module, stack []uint64) {
		s := sessionFrom(ctx)
		retptr := uint32(stack[0])
		var ptr, length uint32
		if value, ok := s.heap.get(uint32(stack[1])).(string); ok {
			malloc := m.ExportedFunction("__wbindgen_malloc")
			results, err := malloc.Call(ctx, uint64(len(value)), 1)
			if err != nil {
				panic(err)
			}
			ptr = uint32(results[0])
			length = uint32(len(value))
			if !m.Memory().Write(ptr, []byte(value)) {
				panic("svgraster: string_get write out of bounds")
			}
		}
		m.Memory().WriteUint32Le(retptr, ptr)
		m.Memory().WriteUint32Le(retptr+4, length)
	},
	"__wbindgen_string_new": func(ctx context.Context, m api.Module, stack []uint64) {
		value := readString(m, uint32(stack[0]), uint32(stack[1]))
		stack[0] = uint64(sessionFrom(ctx).heap.add(value))
	},
	"__wbg_push_": func(ctx context.Context, m api.Module, stack []uint64) {
		heap := sessionFrom(ctx).heap
		array, _ := heap.get(uint32(stack[0])).(*jsArray)
		if array == nil {
			panic("svgraster: push on a non-array")
		}
		array.items = append(array.items, heap.get(uint32(stack[1])))
		stack[0] = uint64(len(array.items))
	},
	"__wbg_length_": func(ctx context.Context, m api.Module, stack []uint64) {
		switch v := sessionFrom(ctx).heap.get(uint32(stack[0])).(type) {
		case []byte:
			stack[0] = uint64(len(v))
		case memoryView:
			stack[0] = uint64(v.length)
		case *jsArray:
			stack[0] = uint64(len(v.items))
		default:
			stack[0] = 0
		}
	},
	"__wbg_set_": func(ctx context.Context, m api.Module, stack []uint64) {
		heap := sessionFrom(ctx).heap
		target, ok := heap.get(uint32(stack[0])).(memoryView)
		if !ok {
			panic("svgraster: set on a non-memory view")
		}
		var source []byte
		switch v := heap.get(uint32(stack[1])).(type) {
		case []byte:
			source = v
		case memoryView:
			data, ok := m.Memory().Read(v.offset, v.length)
			if !ok {
				panic("svgraster: set source out of bounds")
			}
			source = append([]byte(nil), data...)
		default:
			panic("svgraster: set from a non-byte value")
		}
		offset := uint32(stack[2])
		if uint64(offset)+uint64(len(source)) > uint64(target.length) {
			panic("svgraster: set overflows its view")
		}
		if !m.Memory().Write(target.offset+offset, source) {
			panic("svgraster: set out of bounds")
		}
	},
	"__wbindgen_throw": func(ctx context.Context, m api.Module, stack []uint64) {
		panic(errors.New("svgraster: " + readString(m, uint32(stack[0]), uint32(stack[1]))))
	},
}

func newErrorObject(ctx context.Context, m api.Module, stack []uint64) {
	message := readString(m, uint32(stack[0]), uint32(stack[1]))
	stack[0] = uint64(sessionFrom(ctx).heap.add(jsError(message)))
}

func newUint8ArrayCopy(ctx context.Context, m api.Module, stack []uint64) {
	heap := sessionFrom(ctx).heap
	var copied []byte
	switch v := heap.get(uint32(stack[0])).(type) {
	case memoryView:
		data, ok := m.Memory().Read(v.offset, v.length)
		if !ok {
			panic("svgraster: Uint8Array copy out of bounds")
		}
		copied = append([]byte(nil), data...)
	case []byte:
		copied = append([]byte(nil), v...)
	}
	stack[0] = uint64(heap.add(copied))
}

func newArray(ctx context.Context, m api.Module, stack []uint64) {
	stack[0] = uint64(sessionFrom(ctx).heap.add(&jsArray{}))
}

// registerHost exports every import the compiled module declares, matching
// each by its name prefix and signature so the hash suffixes wasm-bindgen
// appends do not need to be hard-coded.
func registerHost(ctx context.Context, r wazero.Runtime, module wazero.CompiledModule) error {
	builder := r.NewHostModuleBuilder("wbg")
	for _, definition := range module.ImportedFunctions() {
		moduleName, name, _ := definition.Import()
		if moduleName != "wbg" {
			return fmt.Errorf("svgraster: unexpected import module %q", moduleName)
		}
		impl := resolveHost(name, len(definition.ParamTypes()))
		if impl == nil {
			return fmt.Errorf("svgraster: no host implementation for %s", name)
		}
		builder.NewFunctionBuilder().
			WithGoModuleFunction(api.GoModuleFunc(impl), definition.ParamTypes(), definition.ResultTypes()).
			Export(name)
	}
	_, err := builder.Instantiate(ctx)
	return err
}

func resolveHost(name string, arity int) hostFunc {
	if strings.HasPrefix(name, "__wbg_new_") && !strings.HasPrefix(name, "__wbg_newwith") {
		switch arity {
		case 0:
			return newArray
		case 1:
			return newUint8ArrayCopy
		case 2:
			return newErrorObject
		}
		return nil
	}
	if impl, ok := hostImplementations[name]; ok {
		return impl
	}
	for prefix, impl := range hostImplementations {
		if strings.HasSuffix(prefix, "_") && strings.HasPrefix(name, prefix) {
			return impl
		}
	}
	return nil
}
